// Lives da Twitch e da Kick por conta do jogo (escopo 9.4). Cada conta do jogo tem a sua Twitch e a sua Kick, cada uma
// numa sessão separada (persist:twitch-<conta>, persist:kick-<conta>), com o login feito à mão pelo usuário, uma vez.
// Tudo fica numa janela "Lives" (pode minimizar: o vídeo continua). O som é cortado pelo launcher.
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, WebContentsView, session } from 'electron';
import { fileURLToPath } from 'node:url';
import { SCRIPTS } from './lives-paginas.js';
import { PLATAFORMAS, escolherCanais, lerPontos, planoResgate, validarLives } from './lives-regras.js';
import { PREFERENCIAS, definirLogin, memoriaDe, precisaRecarregar, prepararPagina, prepararSessao } from './lives-leve.js';

const ESPERA_MS = 15_000;
const RESGATE_CONFIRMA_MS = 3 * 60_000; // o jogo mostra o bônus "em segundos"; depois disso, avisa que não veio
const NOME = { twitch: 'Twitch', kick: 'Kick' };
const PAGINA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ui', 'lives.html');

function comLimite(p, ms, msg) {
  let t;
  return Promise.race([p, new Promise((_, r) => { t = setTimeout(() => r(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
}

export class Lives {
  constructor({ pastaDados, avisar, listarContas = () => [], opcoesJanela = (o) => o, aoCriarJanela = () => {} }) {
    this.opcoesJanela = opcoesJanela;
    this.aoCriarJanela = aoCriarJanela;
    this.rects = {}; // onde cada live fica na página da janela (a página mede e manda)
    this.pastaDados = pastaDados;
    this.avisar = avisar;
    this.listarContas = listarContas;
    this.janela = null;
    this.slots = new Map(); // `${conta}:${plataforma}:${i}` → { conta, plataforma, i, view, canal, estado }
    this.memoria = new Map(); // conta → { pontos: { twitch: {canal: n}, kick: {} }, bloqueados: {twitch: [], kick: []}, pendente: {...}, avisos: Set }
  }

  // ---------- janela ----------
  // Página própria (ui/lives.html), na skin do launcher: por conta, Twitch e Kick com o login e um lugar por live.
  // A página mede onde fica cada lugar e manda para cá; cada live (uma view) é posta em cima do seu lugar.
  abrirJanela(mostrar = false) {
    if (!this.janela || this.janela.isDestroyed()) {
      this.janela = new BrowserWindow(this.opcoesJanela({ width: 1320, height: 820, minWidth: 760, minHeight: 480, title: 'StonksHUB · Lives', show: mostrar }));
      this.janela.removeMenu();
      this.janela.loadFile(PAGINA).catch(() => {});
      this.janela.webContents.on('did-finish-load', () => this.atualizarBarra());
      this.aoCriarJanela(this.janela);
      // Fechar só esconde: as lives continuam rodando (desligue na própria janela ou no painel para parar).
      this.janela.on('close', (e) => {
        if (!this.encerrando) {
          e.preventDefault();
          this.janela.hide();
        }
      });
    }
    if (mostrar) {
      this.atualizarBarra();
      this.janela.show();
      this.janela.focus();
    }
    return this.janela;
  }

  // Estado para a página da janela (só dados: nomes, situação do login e os lugares de cada live).
  estadoJanela() {
    // Só contas do PokeIdle (as lives dão os drops do jogo).
    return this.listarContas().filter((c) => !c.jogo || c.jogo.automacao).map((c) => {
      const m = this.mem(c.id);
      const r = c.lives || validarLives({});
      return {
        id: c.id,
        nome: c.nome,
        ligado: r.ligado,
        plataformas: PLATAFORMAS.map((p) => {
          const entrando = !!(m.loginAte && m.loginAte[p] > Date.now());
          const abertos = [...this.slots.values()].filter((s) => s.conta === c.id && s.plataforma === p);
          const n = Math.max(r[p].ligado ? r[p].canais : 0, ...abertos.map((s) => s.i + 1), entrando ? 1 : 0);
          const logado = m.logado ? m.logado[p] : undefined;
          return {
            p,
            nome: NOME[p],
            ligado: r[p].ligado,
            canais: r[p].canais,
            entrando,
            conectada: logado === true ? true : logado === false ? false : null,
            vinculada: (m.vinculadas || {})[p] || null,
            slots: Array.from({ length: n }, (_, i) => {
              const s = this.slots.get(`${c.id}:${p}:${i}`);
              return { i, chave: `${c.id}:${p}:${i}`, canal: s ? s.canal : null, aberto: !!s };
            }),
          };
        }),
      };
    });
  }

  // (nome antigo) Manda o estado para a página da janela.
  atualizarBarra() {
    if (!this.janela || this.janela.isDestroyed()) return;
    this.janela.webContents.send('lives:estado', this.estadoJanela());
  }

  definirRects(rects) {
    this.rects = rects && typeof rects === 'object' ? rects : {};
    this.layout();
  }

  layout() {
    if (!this.janela || this.janela.isDestroyed()) return;
    for (const s of this.slots.values()) {
      const r = this.rects[s.chave];
      const ok = r && [r.x, r.y, r.w, r.h].every((v) => Number.isFinite(v)) && r.w > 20 && r.h > 20;
      if (ok) s.view.setBounds({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) });
      s.view.setVisible(!!ok);
    }
  }

  // Conta removida do launcher: fecha as lives dela.
  fecharDaConta(contaId) {
    for (const s of [...this.slots.values()]) if (s.conta === contaId) this.fecharSlot(s.chave);
    this.memoria.delete(contaId);
    this.atualizarBarra();
  }

  // ---------- memória por conta (pontos lidos por canal etc.), persistida ----------
  mem(contaId) {
    if (!this.memoria.has(contaId)) {
      let salvo = {};
      try {
        salvo = JSON.parse(fs.readFileSync(path.join(this.pastaDados, `${contaId}-lives.json`), 'utf8'));
      } catch {
        /* primeira vez */
      }
      this.memoria.set(contaId, {
        pontos: { twitch: {}, kick: {}, ...(salvo.pontos || {}) },
        bloqueados: { twitch: [], kick: [], ...(salvo.bloqueados || {}) },
        pendente: { twitch: null, kick: null },
        avisos: new Set(),
        ultimoResgate: salvo.ultimoResgate || null,
      });
    }
    return this.memoria.get(contaId);
  }

  salvarMem(contaId) {
    const m = this.mem(contaId);
    fs.writeFile(path.join(this.pastaDados, `${contaId}-lives.json`), JSON.stringify({ pontos: m.pontos, bloqueados: m.bloqueados, ultimoResgate: m.ultimoResgate }), () => {});
  }

  avisarUmaVez(conta, chave, titulo, msg) {
    const m = this.mem(conta.id);
    if (m.avisos.has(chave)) return;
    m.avisos.add(chave);
    this.avisar(conta, titulo, msg, { notificar: true });
  }

  // ---------- slots (uma view por canal assistido) ----------
  abrirSlot(conta, plataforma, i) {
    const chave = `${conta.id}:${plataforma}:${i}`;
    if (this.slots.has(chave)) return this.slots.get(chave);
    const janela = this.abrirJanela(false);
    const ses = session.fromPartition(`persist:${plataforma}-${conta.id}`);
    prepararSessao(ses); // lives leves: sem imagens, fontes e anúncios (ver lives-leve.js)
    const view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, ...PREFERENCIAS } });
    view.webContents.setAudioMuted(true);
    prepararPagina(view.webContents, plataforma);
    view.webContents.setWindowOpenHandler(({ url }) => (/^https:\/\//.test(url) && BrowserWindow.getAllWindows().length < 12 ? { action: 'allow' } : { action: 'deny' }));
    janela.contentView.addChildView(view);
    const slot = { chave, conta: conta.id, plataforma, i, view, canal: null, estado: null, preparado: false, pronto: false, recarregadaEm: Date.now(), mb: 0 };
    // Página pronta = o documento principal carregou (páginas de live nunca param de baixar coisas).
    view.webContents.on('dom-ready', () => { slot.pronto = true; });
    view.webContents.on('did-start-navigation', (e, _url, mesmoDoc, principal) => {
      const principalNav = e && 'isMainFrame' in e ? e.isMainFrame : principal;
      const mesmo = e && 'isSameDocument' in e ? e.isSameDocument : mesmoDoc;
      if (principalNav && !mesmo) {
        slot.pronto = false;
        slot.qualidadeTentada = false;
      }
    });
    this.slots.set(chave, slot);
    this.layout();
    this.atualizarBarra();
    return slot;
  }

  fecharSlot(chave) {
    const s = this.slots.get(chave);
    if (!s) return;
    if (this.janela && !this.janela.isDestroyed()) this.janela.contentView.removeChildView(s.view);
    if (!s.view.webContents.isDestroyed()) s.view.webContents.close();
    this.slots.delete(chave);
    this.layout();
    this.atualizarBarra();
  }

  // Não espera o carregamento (a promessa do loadURL pode não voltar em páginas de live): a rodada seguinte lê.
  irPara(slot, url) {
    slot.estado = null;
    slot.pronto = false;
    slot.view.webContents.loadURL(url).catch(() => {});
  }

  async rodar(slot, codigo) {
    return comLimite(slot.view.webContents.executeJavaScript(codigo, true), ESPERA_MS, 'a página não respondeu');
  }

  // Abre a página de login da Twitch/Kick da conta, na janela Lives, para o usuário entrar.
  // Por 15 min (ou até "Já entrei" no painel) o launcher não mexe nas páginas dessa plataforma.
  async entrar(conta, plataforma) {
    const mem = this.mem(conta.id);
    mem.loginAte = { ...(mem.loginAte || {}), [plataforma]: Date.now() + 15 * 60_000 };
    definirLogin(session.fromPartition(`persist:${plataforma}-${conta.id}`), true); // a página aparece inteira para entrar
    const slot = this.abrirSlot(conta, plataforma, 0);
    slot.canal = null;
    slot.preparado = false;
    this.irPara(slot, SCRIPTS[plataforma].login);
    this.abrirJanela(true);
    this.atualizarBarra();
  }

  // Confere na própria página se o login deu certo, antes de voltar às lives.
  async jaEntrei(conta, plataforma) {
    const mem = this.mem(conta.id);
    if (mem.loginAte) mem.loginAte[plataforma] = 0;
    definirLogin(session.fromPartition(`persist:${plataforma}-${conta.id}`), false);
    mem.avisos.delete(`entrar-${plataforma}`);
    const slot = this.slots.get(`${conta.id}:${plataforma}:0`);
    if (slot && slot.pronto) {
      const e = await this.rodar(slot, SCRIPTS[plataforma].ler()).catch(() => null);
      if (e) mem.logado = { ...(mem.logado || {}), [plataforma]: !e.precisaEntrar };
    }
    this.atualizarBarra();
    return mem.logado && mem.logado[plataforma];
  }

  // ---------- uma rodada por conta ----------
  async verificar(conta) {
    const regras = conta.lives || validarLives({});
    const mem = this.mem(conta.id);
    const info = conta.bonusJogo && conta.bonusJogo.ok ? conta.bonusJogo.lives : null;
    for (const p of PLATAFORMAS) {
      // Qual conta da Twitch/Kick está vinculada no jogo (só para mostrar no painel).
      if (info && info[p]) mem.vinculadas = { ...(mem.vinculadas || {}), [p]: info[p].vinculado ? info[p].login || 'vinculada' : 'não vinculada' };
      // Enquanto o usuário faz login na janela Lives (mesmo com as lives desligadas), não mexe nas páginas desta plataforma.
      const entrando = !!(mem.loginAte && mem.loginAte[p] > Date.now());
      definirLogin(session.fromPartition(`persist:${p}-${conta.id}`), entrando);
      if (entrando) continue;
      const n = regras.ligado && regras[p].ligado ? regras[p].canais : 0;
      // fecha slots a mais
      for (const s of [...this.slots.values()]) if (s.conta === conta.id && s.plataforma === p && s.i >= n) this.fecharSlot(s.chave);
      if (!n || !info || !info[p]) continue;
      const li = info[p];
      if (!li.vinculado) {
        this.avisarUmaVez(conta, `nao-vinculada-${p}`, `${NOME[p]} não vinculada`, `A conta do jogo não tem ${NOME[p]} vinculada; vincule no jogo para os pontos valerem.`);
        continue;
      }
      const slotsP = Array.from({ length: n }, (_, i) => this.abrirSlot(conta, p, i));
      const atuais = slotsP.map((s) => s.canal).filter(Boolean);
      const canais = escolherCanais({ aoVivo: li.aoVivo, pontos: mem.pontos[p], favoritos: regras[p].favoritos, atuais, bloqueados: mem.bloqueados[p], n });
      const livres = canais.filter((c) => !atuais.includes(c));
      const recemAbertos = new Set();
      for (const slot of slotsP) {
        if (slot.canal && canais.includes(slot.canal)) continue;
        slot.canal = livres.shift() || null;
        if (slot.canal) {
          recemAbertos.add(slot);
          this.irPara(slot, SCRIPTS[p].url(slot.canal));
        }
      }
      for (const slot of slotsP) {
        if (!slot.canal || recemAbertos.has(slot)) continue; // a página nova é lida na próxima rodada
        await this.cuidarDoSlot(conta, slot, regras, li, mem).catch((erro) => {
          slot.estado = { ...(slot.estado || {}), erro: String(erro.message || erro).slice(0, 160) };
        });
      }
      this.conferirResgate(conta, p, li, mem);
    }
    this.cuidarDaMemoria(conta, mem);
  }

  // Mede cada live desta conta e recarrega a que inchou (o vazamento de memória das páginas de live cresce com as horas).
  // Os pontos ficam guardados na Twitch/Kick; a recarga só não acontece no meio de um resgate ou de um login.
  cuidarDaMemoria(conta, mem) {
    let metricas;
    try {
      metricas = app.getAppMetrics();
    } catch {
      return;
    }
    for (const s of this.slots.values()) {
      if (s.conta !== conta.id || s.view.webContents.isDestroyed()) continue;
      s.mb = memoriaDe(s.view.webContents, metricas);
      const ocupada = !!(mem.pendente[s.plataforma] || (mem.loginAte && mem.loginAte[s.plataforma] > Date.now()) || !s.canal);
      if (!precisaRecarregar({ plataforma: s.plataforma, mb: s.mb, recarregadaEm: s.recarregadaEm, ocupada })) continue;
      conta.registrar(`${NOME[s.plataforma]}: ${s.canal} chegou a ${s.mb} MB; recarreguei a live para liberar memória`);
      s.recarregadaEm = Date.now();
      s.pronto = false;
      s.view.webContents.reload();
    }
  }

  // Memória das lives (MB), para o painel.
  memoria() {
    const r = { total: 0, porConta: {} };
    for (const s of this.slots.values()) {
      r.total += s.mb || 0;
      r.porConta[s.conta] = (r.porConta[s.conta] || 0) + (s.mb || 0);
    }
    return r;
  }

  async cuidarDoSlot(conta, slot, regras, li, mem) {
    const p = slot.plataforma;
    const wc = slot.view.webContents;
    if (!slot.pronto) return;
    if (!slot.preparado) {
      slot.preparado = true;
      if (await this.rodar(slot, SCRIPTS[p].preparar())) this.irPara(slot, SCRIPTS[p].url(slot.canal));
      return;
    }
    const e = await this.rodar(slot, SCRIPTS[p].ler());
    e.pontos = lerPontos(e.pontosTxt);
    slot.estado = { ...e, lidoEm: Date.now() };
    const antes = mem.logado && mem.logado[p];
    mem.logado = { ...(mem.logado || {}), [p]: !e.precisaEntrar };
    if (antes !== mem.logado[p]) this.atualizarBarra();
    if (e.precisaEntrar) {
      this.avisarUmaVez(conta, `entrar-${p}`, `Entre na ${NOME[p]}`, `A ${NOME[p]} desta conta precisa de login. Painel → Lives → "Entrar na ${NOME[p]}".`);
      return;
    }
    if (e.adulto) {
      // Não aceita o aviso de conteúdo no lugar do usuário: troca de canal.
      mem.bloqueados[p] = [...new Set([...mem.bloqueados[p], slot.canal])].slice(-20);
      slot.canal = null;
      this.salvarMem(conta.id);
      return;
    }
    if (e.offline) {
      slot.canal = null;
      return;
    }
    // Kick em qualidade mínima (a Twitch já abre em 160p pelo preparar).
    if (SCRIPTS[p].qualidade && e.altura > 160 && !slot.qualidadeTentada) {
      slot.qualidadeTentada = true;
      await this.rodar(slot, SCRIPTS[p].qualidade()).catch(() => false);
    }
    if (e.bau && (await this.rodar(slot, SCRIPTS[p].bau()))) conta.registrar(`${NOME[p]}: baú coletado em ${slot.canal}`);
    if (e.pontos != null) {
      mem.pontos[p][slot.canal] = e.pontos;
      this.salvarMem(conta.id);
    }
    // Resgate: um por vez por plataforma, e só depois que o anterior apareceu (ou venceu) no jogo.
    if (mem.pendente[p] || e.pontos == null) return;
    const guardarShiny = regras.guardarShinyDuranteUpar && conta.regras.prioridadeBonus === 'upar' && conta.decisao && conta.decisao.alvo === 'upar';
    const plano = planoResgate({ regras, recompensas: li.recompensas, pacotes: li.pacotes, pontos: e.pontos, guardarShiny });
    slot.estado.plano = plano;
    if (!plano || plano.esperando) return;
    const r = await comLimite(wc.executeJavaScript(SCRIPTS[p].resgatar(plano.titulo, plano.horas, plano.custo), true), 30_000, 'o resgate demorou demais');
    if (r && r.ok) {
      mem.pendente[p] = { ...plano, canal: slot.canal, em: Date.now(), antes: li.bonusAte[plano.tipo] || 0 };
      conta.registrar(`${NOME[p]}: pedi o resgate de ${plano.horas} h de ${plano.tipo} em ${slot.canal} (${plano.custo} pontos)`);
    } else {
      this.avisarUmaVez(conta, `falha-resgate-${p}-${plano.tipo}`, `Não consegui resgatar na ${NOME[p]}`, `${(r && r.motivo) || 'sem resposta'}${r && r.vistos ? ` · vi: ${r.vistos.join(' | ')}` : ''}`);
    }
  }

  // O resgate só conta quando o jogo mostra o bônus (o fim do bônus avança).
  conferirResgate(conta, p, li, mem) {
    const pend = mem.pendente[p];
    if (!pend) return;
    const agora = li.bonusAte[pend.tipo] || 0;
    if (agora > pend.antes) {
      mem.pendente[p] = null;
      mem.ultimoResgate = { ...pend, confirmadoEm: Date.now(), plataforma: p };
      this.salvarMem(conta.id);
      this.avisar(conta, `Resgatou ${pend.horas} h de ${pend.tipo}`, `${NOME[p]} · ${pend.canal}: +${li.pct}% de ${pend.tipo} por mais ${pend.horas} h.`, { notificar: true });
    } else if (Date.now() - pend.em > RESGATE_CONFIRMA_MS) {
      mem.pendente[p] = null;
      this.avisar(conta, `O resgate na ${NOME[p]} não apareceu no jogo`, `Pedi ${pend.horas} h de ${pend.tipo} em ${pend.canal}, mas o jogo não mostrou o bônus em 3 min. Confira na live.`, { notificar: true });
    }
  }

  resumo(contaId) {
    const mem = this.mem(contaId);
    return {
      slots: [...this.slots.values()].filter((s) => s.conta === contaId).map((s) => ({ plataforma: s.plataforma, canal: s.canal, estado: s.estado })),
      pontos: mem.pontos,
      pendente: mem.pendente,
      ultimoResgate: mem.ultimoResgate,
      bloqueados: mem.bloqueados,
      logado: mem.logado || {},
      vinculadas: mem.vinculadas || {},
      entrandoEm: Object.entries(mem.loginAte || {}).filter(([, ate]) => ate > Date.now()).map(([p]) => p),
    };
  }

  encerrar() {
    this.encerrando = true;
    for (const k of [...this.slots.keys()]) this.fecharSlot(k);
    if (this.janela && !this.janela.isDestroyed()) this.janela.destroy();
  }
}
