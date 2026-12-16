import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, Notification, dialog, session, safeStorage, Tray, Menu, nativeImage, powerSaveBlocker, net, screen, WebContentsView } from 'electron';
import { blindar, ipcSeguro } from './blindagem.js';
import { carregarConfig, criarConfigInicial, salvarConfig, validarConfig, MAX_CONTAS } from './config.js';
import { normalizarPerfis, adicionarJogo, adicionarPerfil, adicionarConta, removerConta, removerPerfil, renomear, definirImagem, exemploIntocado, primeiroPerfil, BORDAS_DOCK } from './perfis.js';
import { Conta } from './conta.js';
import { calcularTelas, trocarDeLugar, MODOS } from './layout.js';
import { iniciarPainel } from './painel.js';
import { validarRegras, REGIOES } from './automacao.js';
import { validarOrcamento } from './rotom.js';
import { Lives } from './lives.js';
// Aviso de memória: acima disso (% da RAM do PC em uso), o launcher avisa e diz quanto é dele.
const AVISO_RAM_PC = 85;
import { Extensoes } from './extensoes.js';
import { validarAjustes, carregarAjustes, salvarAjustes, fpsAgora, contasParaRecarregar, contasPesadas, FPS, RECARGA_HORAS, VOLTAR_MINUTOS } from './ajustes.js';
import { Skins, paraTela, escreverArquivoSkin, lerImagem, CORES, ESTILOS, FONTES, ENFEITES, MAX_IMAGEM_SKIN, MAX_IMAGEM_PEQUENA, MAX_ARQUIVO_SKIN } from './skins.js';
import { validarLives } from './lives-regras.js';
import { validarTorre, nomeDoAlvo } from './torre.js';
import { Push, montarNotificacao } from './push.js';
import { memoriaDe } from './lives-leve.js';
import os from 'node:os';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { Hub, validarHub, novoSegredoInterno } from './hub.js';
import { Log, validarMonitor, iniciarMonitor, configurarInicioAutomatico, validarTunel, Tunel } from './operacao.js';
import { vigiarVersao } from './versao.js';
import { iniciarAtualizador, podeAtualizarSozinho } from './atualizador.js';
import atualizacoes from 'electron-updater';
const { autoUpdater } = atualizacoes;
let tunel = null;
let extensoes = null; // catálogo de extensões (baixadas da Chrome Web Store em dados/extensoes)
let hub = null;
const segredoInterno = novoSegredoInterno();

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALTURA_BARRA = 116; // barra do topo (64) + faixa das contas (52)
const DOCK = 64; // painel dos perfis (foguetes), na borda que a pessoa escolher
const RESPIRO = 6; // espaço entre a borda do cartão e a tela do jogo
const BORDA_ESTILO = { pixel: 2, fofo: 2 };
let telasAtuais = [];
const ACOES_PERMITIDAS = new Set(['recarregar', 'jogar-aqui', 'pausar', 'retomar', 'limpar-cache']);

// Não deixar o Chromium "congelar" as contas quando a janela está minimizada ou atrás de outra.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,SpareRendererForSitePerProcess');

// Só para desenvolvimento: LAUNCHER_DEPURAR=1 abre a depuração do Chromium em 127.0.0.1:9229 (ou na porta de LAUNCHER_DEPURAR_PORTA)
// (permite ler o texto das páginas para ajustar o leitor). Nunca ligar em produção.
if (process.env.LAUNCHER_DEPURAR === '1' && !app.isPackaged) app.commandLine.appendSwitch('remote-debugging-port', /^\d{4,5}$/.test(process.env.LAUNCHER_DEPURAR_PORTA || '') ? process.env.LAUNCHER_DEPURAR_PORTA : '9229');

// Travas de navegação, permissões e IPC para todas as janelas (ver blindagem.js).
const prefixoUi = blindar({ app, session, BrowserWindow, pastaUi: path.join(RAIZ, 'src', 'ui') });
const tratar = ipcSeguro(ipcMain, prefixoUi);

// Um launcher só: dois abririam as mesmas contas e uma pausaria a outra.
const instanciaUnica = app.requestSingleInstanceLock();
if (!instanciaUnica) app.quit();

let janela = null;
let config = null;
let contas = [];
let lives = null;
let push = null;
let log = null;
let ui = { modo: 'grid', ordem: [], foco: null, zoom: {}, skin: 'padrao', perfil: null, dock: 'esquerda', boasVindas: false, tutorial: false };
let pastaConfig = null;
let cobrindo = false; // a página está mostrando algo por cima das telas do jogo
let abrindoContas = null;
let skins = null; // skins prontas + as da pessoa (dados/skins)
let telaSkin = { moldura: 0, cantos: 0 }; // a skin em uso (ou a prévia do editor)
const atividade = [];

const pastaDados = () => path.join(app.getPath('userData'), 'dados');
const arquivoUi = () => path.join(pastaDados(), 'ui.json');

function carregarUi() {
  try {
    ui = { ...ui, ...JSON.parse(fs.readFileSync(arquivoUi(), 'utf8')) };
  } catch {
    /* primeira vez */
  }
  const ids = contas.map((c) => c.id);
  // Mantém a ordem salva, tira contas que sumiram do config e põe as novas no fim.
  ui.ordem = [...ui.ordem.filter((id) => ids.includes(id)), ...ids.filter((id) => !ui.ordem.includes(id))];
  if (!MODOS.includes(ui.modo)) ui.modo = 'grid';
  if (!BORDAS_DOCK.includes(ui.dock)) ui.dock = 'esquerda';
  if (!config.perfis.some((p) => p.id === ui.perfil)) ui.perfil = config.perfis[0] ? config.perfis[0].id : null;
}

// Filtros da automação upar × farmar, por conta (o que o usuário escolhe no painel).
const arquivoAutomacao = () => path.join(pastaDados(), 'automacao.json');

function carregarRegras(lista = contas) {
  let salvas = {};
  try {
    salvas = JSON.parse(fs.readFileSync(arquivoAutomacao(), 'utf8'));
  } catch {
    /* primeira vez */
  }
  for (const conta of lista) {
    try {
      conta.regras = validarRegras(salvas[conta.id] || {});
    } catch (erro) {
      conta.registrar(`filtros salvos inválidos, usando o padrão: ${erro.message}`);
      conta.regras = validarRegras({});
    }
  }
}

function salvarRegras(id, entrada) {
  const conta = acharConta(id);
  const regras = validarRegras(entrada);
  conta.definirRegras(regras);
  fs.writeFileSync(arquivoAutomacao(), JSON.stringify(Object.fromEntries(contas.map((c) => [c.id, c.regras])), null, 2));
  avisar(conta, 'Filtros da automação salvos', regras.ativa ? `Ligada: ${regras.modo === 'trocar' ? 'troca a hunt sozinha' : 'só avisa'}.` : 'Desligada.');
  return regras;
}

// Torre Eterna: por conta em dados/torre.json (ligada, andar alvo, minutos depois da virada das 18:00).
const arquivoTorre = () => path.join(pastaDados(), 'torre.json');

function carregarTorre(lista = contas) {
  let salvas = {};
  try {
    salvas = JSON.parse(fs.readFileSync(arquivoTorre(), 'utf8'));
  } catch {
    /* primeira vez */
  }
  for (const conta of lista) conta.definirTorre(salvas[conta.id] || {});
}

function salvarTorre(id, entrada) {
  const conta = acharConta(id);
  conta.definirTorre(validarTorre(entrada));
  fs.writeFileSync(arquivoTorre(), JSON.stringify(Object.fromEntries(contas.map((c) => [c.id, c.torre])), null, 2));
  avisar(conta, 'Torre salva', conta.torre.ligada ? `Sobe sozinha todo dia até ${nomeDoAlvo(conta.torre.alvo)}.` : 'Desligada.');
  return conta.torre;
}

// Lives da Twitch e da Kick: configuração por conta em dados/lives.json; o estado vem de Lives.
const arquivoLives = () => path.join(pastaDados(), 'lives.json');
const ACOES_LIVES = new Set(['salvar', 'entrar-twitch', 'entrar-kick', 'ja-entrei-twitch', 'ja-entrei-kick', 'mostrar']);

function carregarLives(lista = contas) {
  let salvas = {};
  try {
    salvas = JSON.parse(fs.readFileSync(arquivoLives(), 'utf8'));
  } catch {
    /* primeira vez */
  }
  for (const conta of lista) conta.lives = validarLives(salvas[conta.id] || {});
}

async function acaoLives(id, acao, dados) {
  if (!ACOES_LIVES.has(acao)) throw new Error('ação de lives não permitida');
  const conta = acharConta(id);
  if (acao === 'salvar') {
    conta.lives = validarLives(dados);
    fs.writeFileSync(arquivoLives(), JSON.stringify(Object.fromEntries(contas.map((c) => [c.id, c.lives])), null, 2));
    avisar(conta, 'Lives salvas', conta.lives.ligado ? 'Ligadas.' : 'Desligadas.');
    lives.verificar(conta).catch(() => {});
    lives.atualizarBarra();
    return 'lives salvas';
  }
  if (acao === 'mostrar') {
    lives.abrirJanela(true);
    return 'janela Lives aberta';
  }
  const [verbo, plataforma] = acao.startsWith('ja-entrei') ? ['ja', acao.split('-')[2]] : ['entrar', acao.split('-')[1]];
  if (verbo === 'entrar') {
    await lives.entrar(conta, plataforma);
    return `entre na ${plataforma === 'twitch' ? 'Twitch' : 'Kick'} na janela Lives do PC`;
  }
  const ok = await lives.jaEntrei(conta, plataforma);
  lives.verificar(conta).catch(() => {});
  return ok ? 'conectada ✓' : ok === false ? 'ainda aparece deslogada: confira na janela Lives' : 'ok';
}

// Sniper do Mercado: orçamento do dia por conta (dados/sniper.json); regras e radar ficam no storage da Rotom.
const arquivoSniper = () => path.join(pastaDados(), 'sniper.json');
const ACOES_SNIPER = new Set(['reposicao', 'orcamento', 'ligar', 'desligar', 'adicionar', 'remover', 'alternar', 'radar', 'radar-compra', 'radar-reposicao']);

function carregarOrcamentos(lista = contas) {
  let salvos = {};
  try {
    salvos = JSON.parse(fs.readFileSync(arquivoSniper(), 'utf8'));
  } catch {
    /* primeira vez */
  }
  for (const conta of lista) conta.definirOrcamento(salvos[conta.id] || {});
}

const sniper = {
  catalogo: (id) => acharConta(id).ponte().catalogo(),
  async acao(id, acao, dados) {
    if (!ACOES_SNIPER.has(acao)) throw new Error('ação do sniper não permitida');
    const conta = acharConta(id);
    if (acao !== 'orcamento') return conta.acaoSniper(acao, dados);
    conta.definirOrcamento(validarOrcamento(dados));
    fs.writeFileSync(arquivoSniper(), JSON.stringify(Object.fromEntries(contas.map((c) => [c.id, c.sniper.orcamento])), null, 2));
    await conta.verificarSniper().catch(() => {});
    const o = conta.sniper.orcamento;
    avisar(conta, 'Orçamento do sniper salvo', `${o.coinsPorDia.toLocaleString('pt-BR')} Coins e ${o.gemasPorDia.toLocaleString('pt-BR')} Gemas por dia.`);
    return 'orçamento salvo';
  },
};

async function listarAreas(id, regiao) {
  if (!REGIOES.includes(regiao)) throw new Error('região inválida');
  return acharConta(id).listarAreas(regiao);
}

function salvarUi() {
  ui.zoom = Object.fromEntries(contas.map((c) => [c.id, c.zoom]));
  fs.writeFileSync(arquivoUi(), JSON.stringify(ui, null, 2));
}

function avisar(conta, titulo, mensagem, { notificar = false, estado = null } = {}) {
  const item = { em: new Date().toISOString(), conta: conta ? conta.id : null, nomeConta: conta ? conta.nome : null, titulo, mensagem, estado };
  atividade.unshift(item);
  if (atividade.length > 200) atividade.length = 200;
  if (log) log.escrever('AVISO', `${conta ? conta.nome + ': ' : ''}${titulo} — ${mensagem}`);
  if (notificar && Notification.isSupported()) {
    new Notification({ title: conta ? `${conta.nome}: ${titulo}` : titulo, body: mensagem }).show();
  }
  // Celular: mesmo aviso por Web Push (com os botões de decisão quando a conta abriu em outro lugar).
  if (notificar && push) push.enviar(montarNotificacao(item)).catch(() => {});
  if (janela && !janela.isDestroyed()) janela.webContents.send('atividade', item);
}

// Contas do perfil que está na tela (as dos outros perfis seguem jogando, só não aparecem).
function idsVisiveis() {
  return ui.ordem.filter((id) => {
    const c = contas.find((x) => x.id === id);
    return c && c.perfil === ui.perfil;
  });
}

function aplicarLayout() {
  if (!janela || janela.isDestroyed()) return;
  const { width, height } = janela.getContentBounds();
  const m = Math.max(8, telaSkin.moldura || 0); // a moldura da skin: espaço em volta e entre os cartões das contas
  const a = { x: 0, y: ALTURA_BARRA, w: width, h: height - ALTURA_BARRA };
  if (ui.dock === 'esquerda') { a.x += DOCK; a.w -= DOCK; }
  else if (ui.dock === 'direita') a.w -= DOCK;
  else if (ui.dock === 'cima') { a.y += DOCK; a.h -= DOCK; }
  else a.h -= DOCK;
  const borda = BORDA_ESTILO[telaSkin.estilo] || 1;
  telasAtuais = calcularTelas({
    ids: idsVisiveis(),
    modo: ui.modo,
    foco: ui.foco,
    area: { x: a.x + m / 2, y: a.y + m / 2, w: a.w - m, h: a.h - m },
    espaco: m,
    borda,
    respiro: RESPIRO,
    semLeituras: contas.filter((c) => !c.jogo.automacao).map((c) => c.id),
  });
  const raio = telaSkin.estilo === 'pixel' ? 0 : Math.max(4, (telaSkin.cantos || 0) - RESPIRO);
  for (const conta of contas) {
    const tela = telasAtuais.find((x) => x.id === conta.id);
    if (tela) {
      conta.setBounds(tela.jogo);
      conta.setCantos(raio);
    }
    conta.setVisivel(!!tela && !cobrindo);
  }
  // A barra desenha os cartões (cabeçalho e leituras) nos mesmos lugares.
  janela.webContents.send('layout', { telas: telasAtuais, cantos: telaSkin.cantos || 0, dock: ui.dock, respiro: RESPIRO, raio });
}

// CPU e memória do launcher inteiro (todas as contas juntas), para a barra do topo.
function usoDoSistema() {
  try {
    const m = app.getAppMetrics();
    const cpu = m.reduce((s, p) => s + (p.cpu ? p.cpu.percentCPUUsage : 0), 0) / Math.max(1, os.cpus().length);
    const ramKb = m.reduce((s, p) => s + (p.memory ? p.memory.workingSetSize : 0), 0);
    const total = os.totalmem();
    return {
      cpu: Math.round(cpu),
      ramGb: Math.round((ramKb / 1024 / 1024) * 10) / 10,
      // Quanto do PC o launcher ocupa e quanto do PC está em uso (com os outros programas).
      ramPct: Math.round(((ramKb * 1024) / total) * 100),
      pcPct: Math.round((1 - os.freemem() / total) * 100),
      pcGb: Math.round((total / 1024 ** 3) * 10) / 10,
      livesGb: lives ? Math.round((lives.memoria().total / 1024) * 10) / 10 : 0,
    };
  } catch {
    return null;
  }
}

// Aplica a skin em uso (ou uma prévia do editor, que não fica salva).
function aplicarSkin(previa) {
  if (!skins) return;
  let t;
  try {
    t = paraTela(previa || skins.achar(ui.skin));
  } catch {
    t = paraTela(skins.achar('padrao'));
  }
  telaSkin = t;
  if (janela && !janela.isDestroyed()) {
    janela.setBackgroundColor(t.cores.fundo);
    janela.webContents.send('skin', t);
  }
  for (const w of [janela, janelaSkins, janelaAjustes, janelaCelular, lives && lives.janela]) pintarBarra(w);
  for (const w of [janelaSkins, janelaAjustes, janelaCelular, lives && lives.janela]) if (w && !w.isDestroyed()) w.webContents.send('skin', t);
  aplicarLayout();
}

async function lerArquivoEscolhido(titulo, filtros, max) {
  const r = await dialog.showOpenDialog(janelaSkins || janela, { title: titulo, properties: ['openFile'], filters: filtros });
  if (r.canceled || !r.filePaths[0]) return null;
  const tam = fs.statSync(r.filePaths[0]).size;
  if (tam > max) throw new Error('arquivo grande demais');
  return fs.readFileSync(r.filePaths[0]);
}

function registrarIpcSkins() {
  const lista = () => ({ atual: ui.skin, rotulos: CORES, opcoes: { estilo: ESTILOS, fonte: FONTES, enfeite: ENFEITES }, skins: skins.listar() });
  tratar('skin:abrir', () => abrirJanelaSkins());
  tratar('skin:listar', () => lista());
  tratar('skin:atual', () => telaSkin);
  tratar('skin:usar', (_e, id) => {
    ui.skin = skins.achar(String(id)).id;
    salvarUi();
    aplicarSkin();
    return lista();
  });
  tratar('skin:previa', (_e, skin) => aplicarSkin(skin));
  tratar('skin:cancelarPrevia', () => aplicarSkin());
  tratar('skin:salvar', (_e, skin, id) => {
    ui.skin = skins.salvar(skin, id == null ? undefined : String(id));
    salvarUi();
    aplicarSkin();
    return lista();
  });
  tratar('skin:apagar', (_e, id) => {
    skins.apagar(String(id));
    if (ui.skin === id) ui.skin = 'padrao';
    salvarUi();
    aplicarSkin();
    return lista();
  });
  tratar('skin:importar', async () => {
    const buf = await lerArquivoEscolhido('Importar skin', [{ name: 'Skin do StonksHUB', extensions: ['stonkskin', 'json'] }], MAX_ARQUIVO_SKIN);
    if (!buf) return lista();
    ui.skin = skins.importar(buf);
    salvarUi();
    aplicarSkin();
    return lista();
  });
  tratar('skin:exportar', async (_e, id) => {
    const s = skins.achar(String(id));
    const r = await dialog.showSaveDialog(janelaSkins || janela, {
      title: 'Exportar skin',
      defaultPath: `${s.nome.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'skin'}.stonkskin`,
      filters: [{ name: 'Skin do StonksHUB', extensions: ['stonkskin'] }],
    });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, escreverArquivoSkin(s));
    return true;
  });
  // tipo 'fundo' (até 2 MB) ou 'pequena' (logo e avatares, até 512 KB).
  tratar('skin:imagem', async (_e, tipo) => {
    const max = tipo === 'pequena' ? MAX_IMAGEM_PEQUENA : MAX_IMAGEM_SKIN;
    const buf = await lerArquivoEscolhido(tipo === 'pequena' ? 'Imagem do logo ou do avatar' : 'Imagem de fundo', [{ name: 'Imagem', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }], max);
    if (!buf) return null;
    return lerImagem(`data:image/png;base64,${buf.toString('base64')}`, max); // o tipo real sai dos bytes
  });
}

// Janelas sem a barra de título do sistema: os botões − □ × ficam por cima da página, na cor da skin
// (no Mac, os três círculos à esquerda). A página tem a própria barra, que arrasta a janela.
const PRELOAD = () => path.join(RAIZ, 'src', 'ui', 'preload.cjs');
function opcoesJanela(o = {}, altura = 40) {
  const c = telaSkin.cores || { fundo: '#0c0b0a', barra: '#0c0b0a', texto: '#f3eee6' };
  const barra = process.platform === 'darwin'
    ? { titleBarStyle: 'hiddenInset' }
    : { titleBarStyle: 'hidden', titleBarOverlay: { color: c.barra, symbolColor: c.texto, height: altura } };
  return { backgroundColor: c.fundo, ...barra, ...o, webPreferences: { preload: PRELOAD(), contextIsolation: true, sandbox: true, nodeIntegration: false, ...(o.webPreferences || {}) } };
}
function pintarBarra(w) {
  if (!w || w.isDestroyed() || process.platform === 'darwin' || !telaSkin.cores) return;
  try {
    w.setTitleBarOverlay({ color: telaSkin.cores.barra, symbolColor: telaSkin.cores.texto, height: w === janela ? 64 : 40 });
  } catch {
    /* janela sem barra própria */
  }
}

// Janela "Skins": escolher, criar, importar e exportar skins.
let janelaSkins = null;
function abrirJanelaSkins() {
  if (janelaSkins) return janelaSkins.focus();
  janelaSkins = new BrowserWindow(opcoesJanela({ width: 980, height: 780, parent: janela || undefined, title: 'StonksHUB · Skins' }));
  janelaSkins.removeMenu();
  janelaSkins.loadFile(path.join(RAIZ, 'src', 'ui', 'skins.html'));
  janelaSkins.on('closed', () => {
    janelaSkins = null;
    aplicarSkin(); // fechar o editor no meio desfaz a prévia
  });
}

function acharConta(id) {
  const conta = contas.find((c) => c.id === id);
  if (!conta) throw new Error('conta não encontrada');
  return conta;
}

function estadoGeral() {
  return {
    agora: new Date().toISOString(),
    ui: { modo: ui.modo, ordem: ui.ordem, foco: ui.foco, perfil: ui.perfil, dock: ui.dock },
    perfis: config.perfis.map((p) => {
      const j = config.jogos.find((x) => x.id === p.jogo);
      return { ...p, jogoNome: j ? j.nome : p.jogo, contas: config.contas.filter((c) => c.perfil === p.id).map((c) => c.id) };
    }),
    jogos: config.jogos.map((j) => ({ id: j.id, nome: j.nome, automacao: !!j.automacao })),
    maxContas: MAX_CONTAS,
    boasVindas: estadoBoasVindas(),
    tutorial: !!ui.tutorial,
    contas: ui.ordem.map((id) => {
      const c = acharConta(id);
      return { ...c.resumo(), perfil: c.perfil, automacaoJogo: !!c.jogo.automacao, lives: lives ? { regras: c.lives, ...lives.resumo(id) } : null };
    }),
    atividade: atividade.slice(0, 30),
    precos: config.precosEmGemas || {},
    telas: telasAtuais,
    cantos: telaSkin.cantos || 0,
    sistema: usoDoSistema(),
  };
}

async function executarAcao(id, nome) {
  if (!ACOES_PERMITIDAS.has(nome)) throw new Error('ação não permitida');
  return acharConta(id).acao(nome);
}

// ---------- perfis e contas: criar, renomear e remover sem mexer no config.json à mão ----------
function criarConta(def) {
  const c = new Conta(def, config.jogos.find((j) => j.id === def.jogo), config, pastaDados(), avisar);
  c.perfil = def.perfil;
  c.definirModoJogo(ajustes && ajustes.modoJogo);
  c.voltarSozinhoMin = () => (ajustes ? ajustes.voltarSozinhoMin : 0);
  return c;
}

// Troca o config pelo novo (já normalizado e conferido) e grava. O objeto é o mesmo: as contas guardam a referência.
function gravarConfig(novo) {
  const n = validarConfig(normalizarPerfis(novo));
  for (const k of Object.keys(config)) if (!(k in n)) delete config[k];
  Object.assign(config, n);
  salvarConfig(pastaConfig, config);
  for (const c of contas) {
    const def = config.contas.find((d) => d.id === c.id);
    if (def) {
      c.nome = def.nome || def.id;
      c.perfil = def.perfil;
    }
  }
}

async function abrirConta(conta) {
  if (conta.view) return;
  await extensoes.garantir(conta.jogo.extensoes || []);
  const pastas = (conta.jogo.extensoes || []).map((nome) => extensoes.pastaDe(nome));
  await conta.iniciar(janela, ui.zoom[conta.id] || 1, pastas);
  aplicarLayout();
  atualizarFps();
}

async function novaConta(def) {
  const conta = criarConta(def);
  carregarRegras([conta]);
  carregarOrcamentos([conta]);
  carregarLives([conta]);
  carregarTorre([conta]);
  contas.push(conta);
  ui.ordem.push(conta.id);
  salvarUi();
  await abrirConta(conta);
  if (lives) lives.atualizarBarra();
  return conta;
}

// Arquivos e sessões de uma conta removida: some o login salvo no launcher (a conta do jogo continua existindo).
async function esquecerConta(id) {
  for (const arq of [arquivoAutomacao(), arquivoTorre(), arquivoLives(), arquivoSniper()]) {
    try {
      const d = JSON.parse(fs.readFileSync(arq, 'utf8'));
      delete d[id];
      fs.writeFileSync(arq, JSON.stringify(d, null, 2));
    } catch {
      /* não existia */
    }
  }
  for (const n of [`${id}-lives.json`, `${id}.jsonl`]) fs.rm(path.join(pastaDados(), n), { force: true }, () => {});
  for (const p of [`persist:conta-${id}`, `persist:twitch-${id}`, `persist:kick-${id}`]) {
    const s = session.fromPartition(p);
    await s.clearStorageData().catch(() => {});
    await s.clearCache().catch(() => {});
  }
}

async function removerUmaConta(id) {
  const conta = acharConta(id);
  const { response } = await dialog.showMessageBox(janela, {
    type: 'warning',
    buttons: ['Remover', 'Cancelar'],
    defaultId: 1,
    cancelId: 1,
    title: 'Remover conta',
    message: `Remover "${conta.nome}" do launcher?`,
    detail: 'A tela dela fecha e o login salvo neste launcher é apagado (da conta do jogo, da Twitch e da Kick). A conta do jogo continua existindo.',
  });
  if (response !== 0) return false;
  gravarConfig(removerConta(config, id));
  if (lives) lives.fecharDaConta(id);
  if (conta.view && janela && !janela.isDestroyed()) janela.contentView.removeChildView(conta.view);
  conta.fechar();
  contas = contas.filter((c) => c !== conta);
  ui.ordem = ui.ordem.filter((x) => x !== id);
  if (ui.foco === id) ui.foco = null;
  salvarUi();
  aplicarLayout();
  await esquecerConta(id);
  avisar(null, 'Conta removida', `${conta.nome} saiu do launcher.`);
  return true;
}

// Jogo escolhido na tela: o PokeIdle do config ou um endereço https novo.
function jogoEscolhido(dados) {
  if (dados && dados.jogo === 'novo') {
    const r = adicionarJogo(config, { nome: dados.jogoNome, url: dados.url });
    return { base: r.config, jogo: r.jogo };
  }
  const jogo = String((dados && dados.jogo) || '');
  if (!config.jogos.some((j) => j.id === jogo)) throw new Error('Escolha um jogo.');
  return { base: config, jogo };
}

// Só para quem roda o launcher direto do código (desenvolvimento): LAUNCHER_SEM_LOGIN=1 deixa abrir as contas sem
// entrar com o e-mail. O instalado (empacotado) ignora isso: lá entrar com o e-mail é sempre obrigatório.
const semLoginNoCodigo = () => !app.isPackaged && process.env.LAUNCHER_SEM_LOGIN === '1';
const pcVinculado = () => semLoginNoCodigo() || (hub ? !!hub.dados : fs.existsSync(path.join(pastaDados(), 'hub.json')));

// Primeira abertura (ou a primeira desta versão): entrar no StonksHUB e escolher o jogo. Entrar com o e-mail é
// obrigatório: sem o PC vinculado a uma conta, as boas-vindas voltam (e as contas não abrem). Quem já tem o PC
// vinculado e contas de verdade não vê nada.
function precisaBoasVindas() {
  if (!pcVinculado()) return true;
  if (ui.boasVindas) return false;
  if (contas.length > 0 && !exemploIntocado(config)) {
    ui.boasVindas = true;
    salvarUi();
    return false;
  }
  return true;
}

function estadoBoasVindas() {
  const vinculado = !!(hub && hub.dados);
  return {
    precisa: precisaBoasVindas(),
    hub: vinculado ? 'vinculado' : hub ? 'desvinculado' : 'iniciando',
    precisaJogo: contas.length === 0 || exemploIntocado(config),
    jogos: config.jogos.map((j) => ({ id: j.id, nome: j.nome, automacao: !!j.automacao })),
  };
}

function concluirBoasVindas() {
  if (!pcVinculado()) throw new Error('Entre com o seu e-mail para usar o StonksHUB.');
  ui.boasVindas = true;
  salvarUi();
  if (!abrindoContas) abrindoContas = abrirContas().catch((e) => log.escrever('ERRO', `abrir as contas: ${e.message}`));
}

function registrarIpcPerfis() {
  tratar('perfil:escolher', (_e, id) => {
    if (!config.perfis.some((p) => p.id === id)) throw new Error('perfil não encontrado');
    ui.perfil = id;
    if (ui.foco && acharConta(ui.foco).perfil !== id) ui.foco = null;
    aplicarLayout();
    salvarUi();
    return true;
  });
  tratar('perfil:criar', async (_e, dados) => {
    const d = dados && typeof dados === 'object' ? dados : {};
    if (config.contas.length >= MAX_CONTAS) throw new Error(`O launcher já tem ${MAX_CONTAS} contas, o máximo pelos Termos do PokeIdle. Remova uma antes de criar outro perfil.`);
    const { base, jogo } = jogoEscolhido(d);
    const r1 = adicionarPerfil(base, { nome: d.nome, jogo });
    const r2 = adicionarConta(r1.config, { perfil: r1.perfil.id, nome: d.contaNome });
    gravarConfig(r2.config);
    ui.perfil = r1.perfil.id;
    ui.foco = null;
    await novaConta(config.contas.find((c) => c.id === r2.conta.id));
    return true;
  });
  tratar('perfil:renomear', (_e, id, nome) => {
    gravarConfig(renomear(config, 'perfil', String(id), nome));
    return true;
  });
  tratar('perfil:imagem', (_e, id, dados) => {
    gravarConfig(definirImagem(config, String(id), dados && typeof dados === 'object' ? dados : {}));
    return true;
  });
  tratar('tutorial:concluir', () => {
    ui.tutorial = true;
    salvarUi();
    return true;
  });
  tratar('perfil:apagar', (_e, id) => {
    gravarConfig(removerPerfil(config, String(id)));
    if (ui.perfil === id) ui.perfil = config.perfis[0].id;
    aplicarLayout();
    salvarUi();
    return true;
  });
  tratar('ui:dock', (_e, borda) => {
    if (!BORDAS_DOCK.includes(borda)) throw new Error('borda inválida');
    ui.dock = borda;
    aplicarLayout();
    salvarUi();
    return true;
  });
  tratar('conta:criar', async (_e, dados) => {
    const d = dados && typeof dados === 'object' ? dados : {};
    const r = adicionarConta(config, { perfil: String(d.perfil || ui.perfil), nome: d.nome });
    gravarConfig(r.config);
    ui.foco = null;
    await novaConta(config.contas.find((c) => c.id === r.conta.id));
    return true;
  });
  tratar('conta:renomear', (_e, id, nome) => {
    gravarConfig(renomear(config, 'conta', String(id), nome));
    if (lives) lives.atualizarBarra();
    return true;
  });
  tratar('conta:remover', (_e, id) => removerUmaConta(String(id)));
  tratar('ui:cobrir', (_e, sim) => {
    cobrindo = sim === true;
    aplicarLayout();
    return cobrindo;
  });
  // ---------- boas-vindas ----------
  tratar('boasvindas:estado', () => estadoBoasVindas());
  tratar('boasvindas:codigo', async (_e, email) => {
    if (!hub) throw new Error('O StonksHUB ainda está iniciando. Tente de novo em alguns segundos.');
    return hub.pedirCodigo(email);
  });
  tratar('boasvindas:entrar', async (_e, email, codigo) => {
    if (!hub) throw new Error('O StonksHUB ainda está iniciando. Tente de novo em alguns segundos.');
    const r = await hub.entrarComCodigo(email, codigo, os.hostname());
    return r && r.precisa2fa ? r : estadoHub();
  });
  tratar('boasvindas:2fa', async (_e, desafio, codigo) => {
    if (!hub) throw new Error('O StonksHUB ainda está iniciando.');
    await hub.segundoFator(desafio, codigo, os.hostname());
    return estadoHub();
  });
  tratar('boasvindas:jogo', async (_e, dados) => {
    if (!pcVinculado()) throw new Error('Entre com o seu e-mail para usar o StonksHUB.');
    const d = dados && typeof dados === 'object' ? dados : {};
    const { base, jogo } = jogoEscolhido(d);
    gravarConfig(primeiroPerfil(base, { jogo, perfilNome: d.perfilNome, contaNome: d.contaNome }));
    // Nenhuma conta abriu ainda (as boas-vindas seguram): refaz a lista com o config novo.
    for (const c of contas) if (c.view) throw new Error('as contas já estão abertas');
    contas = config.contas.map(criarConta);
    carregarRegras();
    carregarOrcamentos();
    carregarLives();
    carregarTorre();
    ui.ordem = contas.map((c) => c.id);
    ui.perfil = config.perfis[0].id;
    concluirBoasVindas();
    return true;
  });
  tratar('boasvindas:concluir', () => {
    concluirBoasVindas();
    return true;
  });
  // ---------- janela Lives ----------
  tratar('lives:janela', () => (lives ? lives.estadoJanela() : []));
  tratar('lives:entrar', (_e, id, p) => acaoLives(String(id), p === 'kick' ? 'entrar-kick' : 'entrar-twitch'));
  tratar('lives:jaEntrei', (_e, id, p) => acaoLives(String(id), p === 'kick' ? 'ja-entrei-kick' : 'ja-entrei-twitch'));
  tratar('lives:ligar', (_e, id, sim) => acaoLives(String(id), 'salvar', { ...acharConta(String(id)).lives, ligado: sim === true }));
  tratar('lives:canais', (_e, id, p, delta) => {
    const c = acharConta(String(id));
    if (p !== 'twitch' && p !== 'kick') throw new Error('plataforma inválida');
    const r = structuredClone(c.lives);
    r[p].canais = Math.max(0, Math.min(12, (r[p].canais || 0) + Math.sign(Number(delta) || 0)));
    r[p].ligado = r[p].canais > 0;
    return acaoLives(c.id, 'salvar', r);
  });
  tratar('lives:rects', (_e, rects) => {
    if (lives) lives.definirRects(rects);
    return true;
  });
}

function registrarIpc() {
  tratar('estado', () => estadoGeral());
  tratar('app:atualizacao', () => (atualizador ? atualizador.estado() : { fase: 'nada' }));
  tratar('app:atualizar', async () => {
    if (!atualizador || atualizador.estado().fase !== 'pronta') return { ok: false, motivo: 'Nenhuma atualização baixada.' };
    if (contas.some((c) => c.naTorre)) return { ok: false, motivo: 'Uma conta está subindo a torre. Atualize quando ela terminar.' };
    const { response } = await dialog.showMessageBox(janela, { type: 'question', buttons: ['Atualizar agora', 'Depois'], defaultId: 0, cancelId: 1, title: 'Atualizar o StonksHUB', message: `Instalar a versão ${atualizador.estado().versao}?`, detail: 'O launcher fecha, instala e abre de novo sozinho. As contas e os ajustes continuam.' });
    if (response !== 0) return { ok: false, motivo: 'cancelado' };
    saindo = true;
    return { ok: atualizador.instalar() };
  });
  tratar('hub:abrir', () => abrirJanelaCelular());
  tratar('hub:estado', () => estadoHub());
  tratar('hub:vincular', async (_e, codigo) => {
    if (!hub) throw new Error('StonksHUB indisponível (veja o log)');
    await hub.vincular(String(codigo || ''), os.hostname());
    return estadoHub();
  });
  tratar('hub:desvincular', () => {
    if (hub) hub.desvincular();
    return estadoHub();
  });
  tratar('ui:modo', (_e, modo) => {
    if (!MODOS.includes(modo)) throw new Error('modo inválido');
    ui.modo = modo;
    aplicarLayout();
    salvarUi();
  });
  tratar('ui:foco', (_e, id) => {
    acharConta(id);
    ui.foco = id;
    ui.modo = 'foco';
    aplicarLayout();
    salvarUi();
  });
  tratar('ui:trocar', (_e, a, b) => {
    ui.ordem = trocarDeLugar(ui.ordem, a, b);
    aplicarLayout();
    salvarUi();
  });
  tratar('conta:zoom', (_e, id, delta) => {
    const zoom = acharConta(id).mudarZoom(Math.sign(Number(delta)) * 0.1);
    salvarUi();
    return zoom;
  });
  tratar('conta:acao', (_e, id, nome) => executarAcao(id, nome));
  tratar('lives:mostrar', () => lives && lives.abrirJanela(true) && true);
  tratar('painel:abrir', (_e, parte) => abrirJanelaPainel(String(parte || '')));
  tratar('conta:extensao', (_e, id, qual) => abrirExtensaoDaConta(id, String(qual || '')));
  tratar('conta:detalhes', (_e, id) => detalhesDaConta(id));
  registrarIpcSkins();
  registrarIpcAjustes();
  registrarIpcPerfis();
}

async function abrirContas() {
  await extensoes.garantir(ui.ordem.flatMap((id) => acharConta(id).jogo.extensoes || []));
  // Uma de cada vez, para não pesar na máquina nem no servidor do jogo. Primeiro as do perfil na tela.
  const ordem = [...idsVisiveis(), ...ui.ordem.filter((id) => !idsVisiveis().includes(id))];
  for (const id of ordem) {
    const conta = contas.find((c) => c.id === id);
    if (!conta || conta.view) continue; // removida ou já aberta
    await abrirConta(conta);
    await new Promise((r) => setTimeout(r, 5_000));
  }
  atualizarSono();
  atualizarFps();
}

// Janela "Celular": vincula este PC ao StonksHUB e mostra o QR para levar a chave ao celular.
let janelaCelular = null;
function abrirJanelaCelular() {
  if (janelaCelular) return janelaCelular.focus();
  janelaCelular = new BrowserWindow(opcoesJanela({ width: 480, height: 760, parent: janela || undefined, title: 'StonksHUB · Celular' }));
  janelaCelular.removeMenu();
  janelaCelular.loadFile(path.join(RAIZ, 'src', 'ui', 'celular.html'));
  janelaCelular.on('closed', () => (janelaCelular = null));
}

// Janela de página web (painel, extensões) sem a barra de título do Windows. A janela em si é só uma faixa fina no
// topo (arrastar e os botões do sistema), na cor do topo da página; a página fica numa view logo abaixo, com o
// tamanho certo (sem mexer no CSS dela, então a rolagem e os layouts de altura cheia continuam iguais).
const ALTURA_FAIXA = 30;
// Roda na página: a cor de fundo do que está no topo dela (sobe pelos pais até achar uma cor sólida).
const COR_DO_TOPO = `(() => {
  const solida = (c) => c && c !== 'transparent' && !/rgba\\([^)]*,\\s*0\\)$/.test(c);
  let e = document.elementFromPoint(Math.round(innerWidth / 2), 1);
  for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (solida(c)) return c; }
  for (const x of [document.body, document.documentElement]) { const c = x && getComputedStyle(x).backgroundColor; if (solida(c)) return c; }
  return '';
})()`;
function corDoTexto(cor) {
  const m = String(cor).match(/\d+(\.\d+)?/g);
  if (!m || m.length < 3) return '#f3eee6';
  const [r, g, b] = m.map(Number);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#1a1714' : '#f3eee6';
}
function janelaWebSemBarra({ width, height, title, ses }) {
  // Tamanho moderado: nunca mais que 80% da área livre da tela onde está o launcher.
  const area = (janela && !janela.isDestroyed() ? screen.getDisplayMatching(janela.getBounds()) : screen.getPrimaryDisplay()).workAreaSize;
  width = Math.min(width, Math.round(area.width * 0.8));
  height = Math.min(height, Math.round(area.height * 0.8));
  const c = telaSkin.cores || { fundo: '#0c0b0a', barra: '#0c0b0a', texto: '#f3eee6' };
  const mac = process.platform === 'darwin';
  const w = new BrowserWindow({
    width, height, title, parent: janela || undefined, backgroundColor: c.fundo, autoHideMenuBar: true,
    ...(mac ? { titleBarStyle: 'hiddenInset' } : { titleBarStyle: 'hidden', titleBarOverlay: { color: c.fundo, symbolColor: c.texto, height: ALTURA_FAIXA } }),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  w.removeMenu();
  w.on('page-title-updated', (e) => e.preventDefault());
  // A faixa: uma página vazia que só pinta a cor e deixa arrastar.
  const pintarFaixa = (cor) => w.webContents.executeJavaScript(`document.documentElement.style.cssText = 'height:100%;margin:0;-webkit-app-region:drag;background:' + ${JSON.stringify(cor)}`).catch(() => {});
  w.loadURL('about:blank').then(() => pintarFaixa(c.fundo)).catch(() => {});
  const view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  view.setBackgroundColor(c.fundo);
  w.contentView.addChildView(view);
  const ajustar = () => {
    const [lw, la] = w.getContentSize();
    view.setBounds({ x: 0, y: ALTURA_FAIXA, width: lw, height: Math.max(0, la - ALTURA_FAIXA) });
  };
  ajustar();
  w.on('resize', ajustar);
  w.on('closed', () => { if (!view.webContents.isDestroyed()) view.webContents.close(); });
  view.webContents.on('dom-ready', async () => {
    const cor = (await view.webContents.executeJavaScript(COR_DO_TOPO).catch(() => '')) || c.fundo;
    if (!/^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\))$/i.test(cor) || w.isDestroyed()) return;
    pintarFaixa(cor);
    if (!mac && w.setTitleBarOverlay) w.setTitleBarOverlay({ color: cor.startsWith('#') ? cor : rgbParaHex(cor), symbolColor: corDoTexto(cor), height: ALTURA_FAIXA });
  });
  w.pagina = view.webContents;
  return w;
}
function rgbParaHex(cor) {
  const [r, g, b] = (String(cor).match(/\d+(\.\d+)?/g) || [0, 0, 0]).map((n) => Math.max(0, Math.min(255, Math.round(Number(n)))));
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

// Janela do painel (o mesmo do celular: automação, Mercado, Torre, extensões) aberta pelo menu da conta.
// Entra sem pedir a senha: o launcher cria uma sessão do painel e põe o cookie numa sessão só desta janela (na memória).
const PARTES_PAINEL = new Set(['automacao', 'lives', 'torre', 'mercado', 'extensoes', 'notificacoes', 'app']);
let painelLocal = null; // servidor do painel (com novaSessao e endereco)
let janelaPainel = null;
let tokenPainel = null;
async function abrirJanelaPainel(parte) {
  if (!PARTES_PAINEL.has(parte)) throw new Error('parte do painel inválida');
  if (!painelLocal || !painelLocal.listening) throw new Error('o painel não está rodando neste PC');
  const url = `${painelLocal.endereco}/app/#mais/${parte}`;
  if (janelaPainel && !janelaPainel.isDestroyed()) {
    await janelaPainel.pagina.loadURL(url);
    return janelaPainel.focus();
  }
  const ses = session.fromPartition('painel-launcher'); // sem "persist:": some ao fechar o launcher
  if (!tokenPainel) tokenPainel = painelLocal.novaSessao();
  await ses.cookies.set({ url: painelLocal.endereco, name: 'sessao', value: tokenPainel, httpOnly: true, sameSite: 'strict', path: '/' });
  janelaPainel = janelaWebSemBarra({ width: 460, height: 680, title: 'StonksHUB · Painel', ses });
  janelaPainel.on('closed', () => (janelaPainel = null));
  await janelaPainel.pagina.loadURL(url);
}

// Página de uma extensão da conta (cockpit da Rotom Sniper, menu do Radar) numa janela, na sessão da conta.
const PAGINAS_EXTENSAO = { rotom: ['cockpit.html', 'Rotom Sniper'], radar: ['popup.html', 'Radar de Mercado'] };
const janelasExtensao = new Map(); // `${conta}:${ext}` → janela
function abrirExtensaoDaConta(id, qual) {
  const conta = acharConta(id);
  const pagina = PAGINAS_EXTENSAO[qual];
  if (!pagina) throw new Error('extensão inválida');
  const extId = conta.extensoes[qual];
  if (!extId || !conta.view) throw new Error(`a ${pagina[1]} não está carregada nesta conta`);
  const chave = `${id}:${qual}`;
  const aberta = janelasExtensao.get(chave);
  if (aberta && !aberta.isDestroyed()) return aberta.focus();
  const w = janelaWebSemBarra({ width: qual === 'rotom' ? 980 : 400, height: qual === 'rotom' ? 660 : 600, title: `${pagina[1]} · ${conta.nome}`, ses: conta.view.webContents.session });
  w.on('closed', () => janelasExtensao.delete(chave));
  janelasExtensao.set(chave, w);
  w.pagina.loadURL(`chrome-extension://${extId}/${pagina[0]}`);
}

// CPU e memória de uma conta (o processo da página do jogo) e as extensões dela, para o menu da conta.
function detalhesDaConta(id) {
  const conta = acharConta(id);
  const pid = conta.view && !conta.view.webContents.isDestroyed() ? conta.view.webContents.getOSProcessId() : null;
  const p = pid ? app.getAppMetrics().find((m) => m.pid === pid) : null;
  return {
    cpu: p && p.cpu ? Math.round(p.cpu.percentCPUUsage / Math.max(1, os.cpus().length)) : null,
    ramMb: p && p.memory ? Math.round(p.memory.workingSetSize / 1024) : null,
    extensoes: Object.keys(conta.extensoes || {}),
  };
}

async function estadoHub() {
  if (!hub) return { estado: 'indisponível', vinculado: false };
  const r = hub.resumo();
  return { ...r, qr: r.link ? await QRCode.toDataURL(r.link, { margin: 1, width: 360, errorCorrectionLevel: 'M' }) : null };
}

// ---------- Ajustes: rodar no fundo, não dormir, início com o sistema, FPS, economia e recarga ----------
let ajustes = validarAjustes({});
let atualizador = null; // Windows/Linux instalado: baixa a versão nova e instala com o clique em Atualizar
let saindo = false; // "Sair" de verdade (menu do ícone ou fim do Windows), não só esconder
let tray = null;
let bloqueioSono = null;
let foraDaTelaDesde = null;
let ultimaRecarga = Date.now();
let recarregando = false;
let janelaAjustes = null;

function mostrarJanela() {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

function criarTray() {
  if (tray) return;
  // 16 px no Windows; no Mac a barra de menus pede 18 px; no Linux, 22 px.
  const lado = process.platform === 'darwin' ? 18 : process.platform === 'linux' ? 22 : 16;
  const icone = nativeImage.createFromPath(path.join(RAIZ, 'public', 'icones', 'icone-192.png')).resize({ width: lado, height: lado });
  tray = new Tray(icone);
  tray.setToolTip('StonksHUB · launcher rodando');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir o launcher', click: mostrarJanela },
    { type: 'separator' },
    { label: 'Sair do launcher (as contas param)', click: () => { saindo = true; app.quit(); } },
  ]));
  tray.on('click', mostrarJanela);
}

function esconderNoFundo() {
  criarTray();
  foraDaTelaDesde = foraDaTelaDesde || Date.now();
  janela.hide();
  if (!avisouFundo) {
    avisouFundo = true;
    avisar(null, 'Launcher continua rodando', 'As contas seguem jogando. Para abrir de novo ou sair, use o ícone perto do relógio.');
  }
}
let avisouFundo = false;

// Com conta aberta e "não deixar dormir" ligado, segura o repouso do PC (a tela pode apagar).
function atualizarSono() {
  const precisa = ajustes.naoDormir && contas.some((c) => c.webContents);
  if (precisa && bloqueioSono == null) bloqueioSono = powerSaveBlocker.start('prevent-app-suspension');
  if (!precisa && bloqueioSono != null) {
    powerSaveBlocker.stop(bloqueioSono);
    bloqueioSono = null;
  }
}

function atualizarFps() {
  const alvo = fpsAgora(ajustes, foraDaTelaDesde);
  for (const c of contas) c.aplicarFps(alvo);
}

// "Recarregar as contas sozinho": de tempos em tempos, uma por vez; pula a que você está usando.
async function talvezRecarregar() {
  if (!ajustes.recarregarHoras || recarregando || Date.now() - ultimaRecarga < ajustes.recarregarHoras * 3600_000) return;
  recarregando = true;
  ultimaRecarga = Date.now();
  try {
    const ids = contasParaRecarregar(contas.map((c) => ({ id: c.id, estado: c.estado(), ultimoToque: c.ultimoToque })), { modo: ui.modo, foco: ui.foco });
    for (const id of ids) {
      const c = contas.find((x) => x.id === id); // pode ter sido fechada no meio
      if (c) await c.recarregar('recarga automática').catch(() => {});
      await new Promise((r) => setTimeout(r, 60_000));
    }
  } finally {
    recarregando = false;
  }
}

// Conta que inchou de memória (acima de ~1,2 GB): recarrega só ela, uma por vez e no máximo a cada 30 min.
// Pula a que está na Torre, a que você está usando e a que você mexeu há pouco.
async function talvezRecarregarPesadas() {
  if (recarregando) return;
  const metricas = app.getAppMetrics();
  const lista = contas.map((c) => {
    let mb = 0;
    try {
      if (c.webContents) mb = memoriaDe(c.webContents, metricas);
    } catch {}
    return { id: c.id, estado: c.estado(), naTorre: c.naTorre, mb, ultimoToque: c.ultimoToque, recarregadaPorRamEm: c.recarregadaPorRamEm };
  });
  const [id] = contasPesadas(lista, { modo: ui.modo, foco: ui.foco });
  const c = id && contas.find((x) => x.id === id);
  if (!c) return;
  recarregando = true;
  try {
    c.recarregadaPorRamEm = Date.now();
    await c.recarregar(`memória alta: ${lista.find((x) => x.id === id).mb} MB`).catch(() => {});
  } finally {
    recarregando = false;
  }
}

function aplicarAjustes() {
  log.escrever('INFO', 'início automático:', configurarInicioAutomatico(app, ajustes.iniciarComSistema, ajustes.iniciarMinimizado));
  if (ajustes.rodarNoFundo) criarTray();
  else if (tray && janela && janela.isVisible()) {
    tray.destroy();
    tray = null;
  }
  atualizarSono();
  atualizarFps();
}

function abrirJanelaAjustes() {
  if (janelaAjustes) return janelaAjustes.focus();
  janelaAjustes = new BrowserWindow(opcoesJanela({ width: 900, height: 680, parent: janela || undefined, title: 'StonksHUB · Ajustes' }));
  janelaAjustes.removeMenu();
  janelaAjustes.loadFile(path.join(RAIZ, 'src', 'ui', 'ajustes.html'));
  janelaAjustes.on('closed', () => (janelaAjustes = null));
}

function registrarIpcAjustes() {
  const ler = () => ({ ajustes, fps: FPS, recarga: RECARGA_HORAS, voltar: VOLTAR_MINUTOS });
  tratar('ajustes:abrir', () => abrirJanelaAjustes());
  tratar('ajustes:ler', () => ler());
  tratar('ajustes:salvar', (_e, novos) => {
    const modoAntes = ajustes.modoJogo;
    ajustes = salvarAjustes(pastaDados(), { ...ajustes, ...(novos && typeof novos === 'object' ? novos : {}) });
    aplicarAjustes();
    if (ajustes.modoJogo && ajustes.modoJogo !== modoAntes) {
      for (const c of contas) {
        c.definirModoJogo(ajustes && ajustes.modoJogo);
        c.trocarModoJogoAgora().catch(() => {});
      }
    }
    return ler();
  });
}

function criarJanela() {
  janela = new BrowserWindow(opcoesJanela({ width: 1600, height: 960, minWidth: 980, minHeight: 620, show: !process.argv.includes('--oculto'), title: 'StonksHUB' }, 64));
  janela.removeMenu();
  janela.loadFile(path.join(RAIZ, 'src', 'ui', 'shell.html'));
  janela.webContents.on('did-finish-load', () => aplicarSkin());
  janela.on('resize', aplicarLayout);
  // "Continuar rodando ao fechar": o X só esconde; o launcher segue no ícone perto do relógio.
  janela.on('close', (e) => {
    if (!saindo && ajustes.rodarNoFundo) {
      e.preventDefault();
      esconderNoFundo();
    }
  });
  janela.on('session-end', () => (saindo = true)); // Windows desligando: fecha de verdade
  for (const ev of ['minimize', 'hide']) janela.on(ev, () => (foraDaTelaDesde = foraDaTelaDesde || Date.now()));
  for (const ev of ['restore', 'show']) janela.on(ev, () => { foraDaTelaDesde = null; atualizarFps(); });
  janela.on('closed', () => {
    janela = null;
    // A janela Lives só se esconde ao fechar; fechar a principal encerra o launcher.
    app.quit();
  });
}

async function principal() {
  try {
    // No instalado (app.asar), o config.json mora em %APPDATA%\StonksHUB; rodando do código (npm start), ao lado do app.
    // Só no desenvolvimento: LAUNCHER_PASTA_CONFIG aponta para outro config (testar a primeira abertura sem mexer no real).
    pastaConfig = app.isPackaged ? app.getPath('userData') : process.env.LAUNCHER_PASTA_CONFIG || RAIZ;
    if (app.isPackaged) criarConfigInicial(pastaConfig, path.join(RAIZ, 'config.example.json'), () => crypto.randomBytes(18).toString('base64url'));
    config = normalizarPerfis(carregarConfig(pastaConfig));
    // Configs antigos ganham os perfis: grava uma vez já no formato novo.
    const bruto = JSON.parse(fs.readFileSync(path.join(pastaConfig, 'config.json'), 'utf8'));
    if (JSON.stringify(bruto.perfis) !== JSON.stringify(config.perfis) || JSON.stringify(bruto.contas) !== JSON.stringify(config.contas)) salvarConfig(pastaConfig, config);
  } catch (erro) {
    dialog.showErrorBox('StonksHUB', String(erro.message || erro));
    app.quit();
    return;
  }
  fs.mkdirSync(pastaDados(), { recursive: true });
  log = new Log(path.join(pastaDados(), 'logs'), [config.painel.senha]);
  log.capturarConsole();
  log.escrever('INFO', 'launcher iniciando');
  let monitor = null;
  try {
    monitor = validarMonitor(config.monitor);
  } catch (erro) {
    log.escrever('ERRO', erro.message);
  }
  extensoes = new Extensoes({
    pastaDados: pastaDados(),
    pastaApp: path.join(RAIZ, 'extensoes'),
    versaoChrome: process.versions.chrome,
    registrar: (m) => log.escrever('INFO', m),
  });
  push = new Push({ pastaDados: pastaDados(), contato: config.painel.contatoPush, registrar: (m) => log.escrever('AVISO', m) });
  ajustes = carregarAjustes(pastaDados(), config);

  contas = config.contas.map(criarConta);
  skins = new Skins(pastaDados());
  carregarUi();
  carregarRegras();
  carregarOrcamentos();
  carregarLives();
  carregarTorre();
  lives = new Lives({ pastaDados: pastaDados(), avisar, listarContas: () => contas.filter((c) => c.jogo && c.jogo.automacao), opcoesJanela: (o) => opcoesJanela(o), aoCriarJanela: (w) => pintarBarra(w) });
  registrarIpc();
  criarJanela();
  aplicarAjustes();
  // Aberto pelo Windows com "iniciar minimizado": vai direto para o fundo (ícone) ou para a barra de tarefas.
  if (process.argv.includes('--oculto')) {
    if (ajustes.rodarNoFundo) {
      avisouFundo = true;
      esconderNoFundo();
    } else {
      janela.showInactive();
      janela.minimize();
    }
  }
  // A cada 15 s: segurar o repouso, FPS (economia fora da tela) e a recarga automática.
  setInterval(() => {
    atualizarSono();
    atualizarFps();
    talvezRecarregar().catch(() => {});
    talvezRecarregarPesadas().catch(() => {});
  }, 15_000);
  // Primeira abertura: as contas só abrem depois das boas-vindas (entrar no StonksHUB e escolher o jogo).
  if (!precisaBoasVindas()) abrindoContas = abrirContas().catch((e) => log.escrever('ERRO', `abrir as contas: ${e.message}`));

  const intervalo = Math.max(15, config.verificarACadaSegundos || 30) * 1000;
  setInterval(() => {
    contas.forEach((conta, i) => setTimeout(() => conta.verificar(), i * 2_000));
  }, intervalo);

  // Orçamento do sniper/radar: conferido a cada 15 s mesmo com a conta pausada, carregando ou sem automação.
  setInterval(() => {
    for (const conta of contas) conta.verificarSniper().catch((erro) => (conta.sniper.erro = String(erro.message || erro).slice(0, 200)));
  }, 15_000);

  // Memória: avisa (no máximo a cada 30 min) quando o PC passa de AVISO_RAM_PC % em uso, dizendo quanto é do launcher.
  let avisoRamEm = 0;
  setInterval(() => {
    const s = usoDoSistema();
    if (!s || s.pcPct < AVISO_RAM_PC || Date.now() - avisoRamEm < 30 * 60_000) return;
    avisoRamEm = Date.now();
    const vir = (n) => String(n).replace('.', ',');
    avisar(null, 'Memória do PC quase cheia', `O PC está com ${s.pcPct}% da RAM em uso. O StonksHUB usa ${vir(s.ramGb)} GB (${s.ramPct}%)${s.livesGb ? `, sendo ${vir(s.livesGb)} GB das lives` : ''}. Diminua as lives por conta ou ligue o modo Economia.`, { notificar: true });
  }, 60_000);

  // Lives: uma rodada por minuto por conta (abre/troca canais, coleta baú, lê pontos, resgata).
  let livesRodando = false;
  setInterval(async () => {
    if (livesRodando) return;
    livesRodando = true;
    try {
      for (const conta of contas) await Promise.race([lives.verificar(conta), new Promise((_, r) => setTimeout(() => r(new Error('a rodada das lives demorou mais de 2 min')), 120_000))]).catch((erro) => conta.registrar(`lives: ${erro.message || erro}`));
    } finally {
      livesRodando = false;
    }
  }, 60_000);

  const servidorPainel = (painelLocal = iniciarPainel({
    config,
    pastaDados: pastaDados(),
    pastaPublica: path.join(RAIZ, 'public'),
    estadoGeral,
    executarAcao,
    salvarRegras,
    listarAreas,
    sniper,
    acaoLives,
    salvarTorre,
    push,
    extensoes,
    segredoInterno,
  }));
  try {
    const h = validarHub(config.hub);
    // O repasse do hub só começa depois que o painel subiu de verdade nesta porta.
    const painelPronto = new Promise((ok, falha) => {
      if (servidorPainel.listening) return ok();
      servidorPainel.once('listening', ok);
      servidorPainel.once('error', falha);
    });
    painelPronto.catch(() => {});
    // hub.json (token e chave) fica cifrado com a proteção do Windows para este usuário.
    const cifravel = safeStorage.isEncryptionAvailable();
    hub = new Hub({
      url: h.url,
      pastaDados: pastaDados(),
      portaPainel: config.painel.porta || 8787,
      segredoInterno,
      painelPronto,
      registrar: (m) => log.escrever('AVISO', m),
      proteger: (t) => (cifravel ? 'ss1:' + safeStorage.encryptString(t).toString('base64') : t),
      abrir: (t) => (t.startsWith('ss1:') ? safeStorage.decryptString(Buffer.from(t.slice(4), 'base64')) : t),
    });
    await hub.iniciar();
    push.origem = () => (hub && hub.dados ? hub.dados.launcherId : null);
    push.hub = () => hub;
  } catch (erro) {
    log.escrever('ERRO', `StonksHUB: ${erro.message}`);
  }
  try {
    const t = validarTunel(config.tunel);
    if (t) {
      tunel = new Tunel(t, (m) => log.escrever('AVISO', m));
      tunel.iniciar();
    }
  } catch (erro) {
    log.escrever('ERRO', erro.message);
  }
  iniciarMonitor(monitor, { contasJogando: () => contas.filter((c) => c.estado() === 'jogando').length, registrar: (m) => log.escrever('AVISO', m) });
  avisar(null, 'Launcher iniciado', contas.length === 1 ? '1 conta.' : `${contas.length} contas.`);
  // Windows e Linux (AppImage): baixa a versão nova da Release do GitHub e mostra o botão Atualizar.
  if (podeAtualizarSozinho({ empacotado: app.isPackaged, plataforma: process.platform, appImage: process.env.APPIMAGE })) {
    atualizador = iniciarAtualizador({
      autoUpdater,
      registrar: (m) => log.escrever('AVISO', m),
      aoMudar: (e) => { if (janela && !janela.isDestroyed()) janela.webContents.send('atualizacao', e); },
      avisar: (v) => avisar(null, 'Atualização disponível', `A versão ${v} está pronta. Clique em "Atualizar" na barra do launcher quando quiser instalar.`, { notificar: true }),
    });
    return;
  }
  // Mac (e quem roda do código): versão nova no site só gera aviso. Nada é baixado sozinho.
  vigiarVersao({
    atual: app.getVersion(),
    plataforma: process.platform,
    buscar: (u, o) => net.fetch(u, o),
    registrar: (m) => log.escrever('AVISO', m),
    avisar: (v) => avisar(null, 'Versão nova do launcher', `A versão ${v} saiu. Baixe em stonkshub.com.br quando quiser: suas contas e ajustes continuam.`, { notificar: true }),
  });
}

if (instanciaUnica) app.whenReady().then(principal);

app.on('second-instance', () => mostrarJanela());

app.on('before-quit', () => {
  saindo = true;
  if (bloqueioSono != null) powerSaveBlocker.stop(bloqueioSono);
  if (contas.length) salvarUi();
  if (lives) lives.encerrar();
  if (tunel) tunel.encerrar();
  if (hub) hub.encerrar();
});

// Fechar a janela encerra o launcher (as contas param junto).
app.on('window-all-closed', () => app.quit());
// Mac: clicar no ícone do Dock traz a janela de volta (ela pode estar escondida rodando no fundo).
app.on('activate', () => { if (janela) mostrarJanela(); });
