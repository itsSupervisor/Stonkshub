import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, Notification, dialog, session, safeStorage, Tray, Menu, nativeImage, powerSaveBlocker, net } from 'electron';
import { blindar, ipcSeguro } from './blindagem.js';
import { carregarConfig, criarConfigInicial } from './config.js';
import { Conta } from './conta.js';
import { calcularTelas, trocarDeLugar, MODOS } from './layout.js';
import { iniciarPainel } from './painel.js';
import { validarRegras, REGIOES } from './automacao.js';
import { validarOrcamento } from './rotom.js';
import { Lives } from './lives.js';
import { Extensoes } from './extensoes.js';
import { validarAjustes, carregarAjustes, salvarAjustes, fpsAgora, contasParaRecarregar, FPS, RECARGA_HORAS } from './ajustes.js';
import { Skins, paraTela, escreverArquivoSkin, lerImagem, CORES, ESTILOS, FONTES, ENFEITES, MAX_IMAGEM_SKIN, MAX_IMAGEM_PEQUENA, MAX_ARQUIVO_SKIN } from './skins.js';
import { validarLives } from './lives-regras.js';
import { validarTorre, nomeDoAlvo } from './torre.js';
import { Push, montarNotificacao } from './push.js';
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
let telasAtuais = [];
const ACOES_PERMITIDAS = new Set(['recarregar', 'jogar-aqui', 'pausar', 'retomar', 'limpar-cache']);

// Não deixar o Chromium "congelar" as contas quando a janela está minimizada ou atrás de outra.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

// Só para desenvolvimento: LAUNCHER_DEPURAR=1 abre a depuração do Chromium em 127.0.0.1:9229
// (permite ler o texto das páginas para ajustar o leitor). Nunca ligar em produção.
if (process.env.LAUNCHER_DEPURAR === '1' && !app.isPackaged) app.commandLine.appendSwitch('remote-debugging-port', '9229');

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
let ui = { modo: 'grid', ordem: [], foco: null, zoom: {}, skin: 'padrao' };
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
}

// Filtros da automação upar × farmar, por conta (o que o usuário escolhe no painel).
const arquivoAutomacao = () => path.join(pastaDados(), 'automacao.json');

function carregarRegras() {
  let salvas = {};
  try {
    salvas = JSON.parse(fs.readFileSync(arquivoAutomacao(), 'utf8'));
  } catch {
    /* primeira vez */
  }
  for (const conta of contas) {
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

function carregarTorre() {
  let salvas = {};
  try {
    salvas = JSON.parse(fs.readFileSync(arquivoTorre(), 'utf8'));
  } catch {
    /* primeira vez */
  }
  for (const conta of contas) conta.definirTorre(salvas[conta.id] || {});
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

function carregarLives() {
  let salvas = {};
  try {
    salvas = JSON.parse(fs.readFileSync(arquivoLives(), 'utf8'));
  } catch {
    /* primeira vez */
  }
  for (const conta of contas) conta.lives = validarLives(salvas[conta.id] || {});
}

async function acaoLives(id, acao, dados) {
  if (!ACOES_LIVES.has(acao)) throw new Error('ação de lives não permitida');
  const conta = acharConta(id);
  if (acao === 'salvar') {
    conta.lives = validarLives(dados);
    fs.writeFileSync(arquivoLives(), JSON.stringify(Object.fromEntries(contas.map((c) => [c.id, c.lives])), null, 2));
    avisar(conta, 'Lives salvas', conta.lives.ligado ? 'Ligadas.' : 'Desligadas.');
    lives.verificar(conta).catch(() => {});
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
const ACOES_SNIPER = new Set(['orcamento', 'ligar', 'desligar', 'adicionar', 'remover', 'alternar', 'radar', 'radar-compra', 'radar-reposicao']);

function carregarOrcamentos() {
  let salvos = {};
  try {
    salvos = JSON.parse(fs.readFileSync(arquivoSniper(), 'utf8'));
  } catch {
    /* primeira vez */
  }
  for (const conta of contas) conta.definirOrcamento(salvos[conta.id] || {});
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

function aplicarLayout() {
  if (!janela || janela.isDestroyed()) return;
  const { width, height } = janela.getContentBounds();
  const m = Math.max(8, telaSkin.moldura || 0); // a moldura da skin: espaço em volta e entre os cartões das contas
  telasAtuais = calcularTelas({
    ids: ui.ordem,
    modo: ui.modo,
    foco: ui.foco,
    area: { x: m / 2, y: ALTURA_BARRA + m / 2, w: width - m, h: height - ALTURA_BARRA - m },
    espaco: m,
  });
  for (const tela of telasAtuais) {
    const conta = contas.find((c) => c.id === tela.id);
    if (conta) {
      conta.setBounds(tela.jogo);
      conta.setCantos(Math.max(0, (telaSkin.cantos || 0) - 2));
    }
  }
  // A barra desenha os cartões (cabeçalho e leituras) nos mesmos lugares.
  janela.webContents.send('layout', { telas: telasAtuais, cantos: telaSkin.cantos || 0 });
}

// CPU e memória do launcher inteiro (todas as contas juntas), para a barra do topo.
function usoDoSistema() {
  try {
    const m = app.getAppMetrics();
    const cpu = m.reduce((s, p) => s + (p.cpu ? p.cpu.percentCPUUsage : 0), 0) / Math.max(1, os.cpus().length);
    const ramKb = m.reduce((s, p) => s + (p.memory ? p.memory.workingSetSize : 0), 0);
    return { cpu: Math.round(cpu), ramGb: Math.round((ramKb / 1024 / 1024) * 10) / 10 };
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
  if (janelaSkins && !janelaSkins.isDestroyed()) janelaSkins.webContents.send('skin', t);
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

// Janela "Skins": escolher, criar, importar e exportar skins.
let janelaSkins = null;
function abrirJanelaSkins() {
  if (janelaSkins) return janelaSkins.focus();
  janelaSkins = new BrowserWindow({
    width: 980,
    height: 760,
    parent: janela || undefined,
    title: 'StonksHUB · Skins',
    backgroundColor: (telaSkin.cores && telaSkin.cores.fundo) || '#0c0b0a',
    webPreferences: { preload: path.join(RAIZ, 'src', 'ui', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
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
    ui: { modo: ui.modo, ordem: ui.ordem, foco: ui.foco },
    contas: ui.ordem.map((id) => {
      const c = acharConta(id);
      return { ...c.resumo(), lives: lives ? { regras: c.lives, ...lives.resumo(id) } : null };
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
  registrarIpcSkins();
  registrarIpcAjustes();
}

async function abrirContas() {
  await extensoes.garantir(ui.ordem.flatMap((id) => acharConta(id).jogo.extensoes || []));
  // Uma de cada vez, para não pesar na máquina nem no servidor do jogo.
  for (const id of ui.ordem) {
    const conta = acharConta(id);
    const pastas = (conta.jogo.extensoes || []).map((nome) => extensoes.pastaDe(nome));
    await conta.iniciar(janela, ui.zoom[id] || 1, pastas);
    aplicarLayout();
    await new Promise((r) => setTimeout(r, 5_000));
  }
}

// Janela "Celular": vincula este PC ao StonksHUB e mostra o QR para levar a chave ao celular.
let janelaCelular = null;
function abrirJanelaCelular() {
  if (janelaCelular) return janelaCelular.focus();
  janelaCelular = new BrowserWindow({
    width: 480,
    height: 720,
    parent: janela || undefined,
    title: 'StonksHUB · Celular',
    backgroundColor: '#0c0b0a',
    webPreferences: { preload: path.join(RAIZ, 'src', 'ui', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  janelaCelular.removeMenu();
  janelaCelular.loadFile(path.join(RAIZ, 'src', 'ui', 'celular.html'));
  janelaCelular.on('closed', () => (janelaCelular = null));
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
  janelaAjustes = new BrowserWindow({
    width: 900,
    height: 640,
    parent: janela || undefined,
    title: 'StonksHUB · Ajustes',
    backgroundColor: (telaSkin.cores && telaSkin.cores.fundo) || '#0c0b0a',
    webPreferences: { preload: path.join(RAIZ, 'src', 'ui', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  janelaAjustes.removeMenu();
  janelaAjustes.loadFile(path.join(RAIZ, 'src', 'ui', 'ajustes.html'));
  janelaAjustes.on('closed', () => (janelaAjustes = null));
}

function registrarIpcAjustes() {
  const ler = () => ({ ajustes, fps: FPS, recarga: RECARGA_HORAS });
  tratar('ajustes:abrir', () => abrirJanelaAjustes());
  tratar('ajustes:ler', () => ler());
  tratar('ajustes:salvar', (_e, novos) => {
    ajustes = salvarAjustes(pastaDados(), { ...ajustes, ...(novos && typeof novos === 'object' ? novos : {}) });
    aplicarAjustes();
    return ler();
  });
}

function criarJanela() {
  janela = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 900,
    minHeight: 600,
    show: !process.argv.includes('--oculto'),
    title: 'Launcher PokeIdle',
    backgroundColor: '#0c0b0a',
    webPreferences: {
      preload: path.join(RAIZ, 'src', 'ui', 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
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
    const pastaConfig = app.isPackaged ? app.getPath('userData') : RAIZ;
    if (app.isPackaged) criarConfigInicial(pastaConfig, path.join(RAIZ, 'config.example.json'), () => crypto.randomBytes(18).toString('base64url'));
    config = carregarConfig(pastaConfig);
  } catch (erro) {
    dialog.showErrorBox('Launcher PokeIdle', String(erro.message || erro));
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

  contas = config.contas.map((def) => new Conta(def, config.jogos.find((j) => j.id === def.jogo), config, pastaDados(), avisar));
  skins = new Skins(pastaDados());
  carregarUi();
  carregarRegras();
  carregarOrcamentos();
  carregarLives();
  carregarTorre();
  lives = new Lives({ pastaDados: pastaDados(), avisar, listarContas: () => contas });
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
  }, 15_000);
  await abrirContas();
  atualizarSono();
  atualizarFps();

  const intervalo = Math.max(15, config.verificarACadaSegundos || 30) * 1000;
  setInterval(() => {
    contas.forEach((conta, i) => setTimeout(() => conta.verificar(), i * 2_000));
  }, intervalo);

  // Orçamento do sniper/radar: conferido a cada 15 s mesmo com a conta pausada, carregando ou sem automação.
  setInterval(() => {
    for (const conta of contas) conta.verificarSniper().catch((erro) => (conta.sniper.erro = String(erro.message || erro).slice(0, 200)));
  }, 15_000);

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

  const servidorPainel = iniciarPainel({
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
  });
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
  avisar(null, 'Launcher iniciado', contas.length === 1 ? '1 conta aberta.' : `${contas.length} contas abertas.`);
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
