// Lives da Twitch e da Kick por conta do jogo (escopo 9.4). Cada conta do jogo tem a sua Twitch e a sua Kick, cada uma
// numa sessão separada (persist:twitch-<conta>, persist:kick-<conta>), com o login feito à mão pelo usuário, uma vez.
// Tudo fica numa janela "Lives" (pode minimizar: o vídeo continua). O som é cortado pelo launcher.
import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, WebContentsView, session } from 'electron';
import { calcularLayout } from './layout.js';
import { SCRIPTS } from './lives-paginas.js';
import { PLATAFORMAS, escolherCanais, lerPontos, planoResgate, validarLives, AVISO_RAM_LIVES } from './lives-regras.js';

const ESPERA_MS = 15_000;
const RESGATE_CONFIRMA_MS = 3 * 60_000; // o jogo mostra o bônus "em segundos"; depois disso, avisa que não veio
const NOME = { twitch: 'Twitch', kick: 'Kick' };
const BARRA = 'https://barra-lives.invalid/';

function comLimite(p, ms, msg) {
  let t;
  return Promise.race([p, new Promise((_, r) => { t = setTimeout(() => r(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
}

export class Lives {
  constructor({ pastaDados, avisar, listarContas = () => [] }) {
    this.pastaDados = pastaDados;
    this.avisar = avisar;
    this.listarContas = listarContas;
    this.janela = null;
    this.slots = new Map(); // `${conta}:${plataforma}:${i}` → { conta, plataforma, i, view, canal, estado }
    this.memoria = new Map(); // conta → { pontos: { twitch: {canal: n}, kick: {} }, bloqueados: {twitch: [], kick: []}, pendente: {...}, avisos: Set }
    this.avisouRam = false;
  }

  // ---------- janela ----------
  abrirJanela(mostrar = false) {
    if (!this.janela || this.janela.isDestroyed()) {
      this.janela = new BrowserWindow({ width: 1280, height: 760, title: 'Lives — Twitch e Kick', backgroundColor: '#15111c', show: mostrar });
      this.janela.removeMenu();
      this.atualizarBarra();
      // Os botões da barra são links para um endereço que não existe: o launcher intercepta e age, sem abrir nada.
      this.janela.webContents.on('will-navigate', (e, url) => {
        if (!url.startsWith(BARRA)) return;
        e.preventDefault();
        const q = new URL(url).searchParams;
        const conta = this.listarContas().find((c) => c.id === q.get('conta'));
        const p = q.get('p');
        if (!conta || !PLATAFORMAS.includes(p)) return;
        const feito = q.get('acao') === 'entrar' ? this.entrar(conta, p) : this.jaEntrei(conta, p).then(() => this.verificar(conta));
        Promise.resolve(feito).catch(() => {}).finally(() => this.atualizarBarra());
      });
      // Fechar só esconde: as lives continuam rodando (desligue no painel para parar).
      this.janela.on('close', (e) => {
        if (!this.encerrando) {
          e.preventDefault();
          this.janela.hide();
        }
      });
      this.janela.on('resize', () => this.layout());
    }
    if (mostrar) {
      this.atualizarBarra();
      this.janela.show();
      this.janela.focus();
    }
    return this.janela;
  }

  // Barra no topo da janela Lives: por conta, "Entrar na Twitch/Kick" e "Já entrei", com a situação de cada uma.
  atualizarBarra() {
    if (!this.janela || this.janela.isDestroyed()) return;
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const nome = { twitch: 'Twitch', kick: 'Kick' };
    const linhas = this.listarContas().map((c) => {
      const m = this.mem(c.id);
      const plats = PLATAFORMAS.map((p) => {
        const entrando = m.loginAte && m.loginAte[p] > Date.now();
        const sit = entrando ? 'entre na página abaixo e clique em Já entrei' : m.logado && m.logado[p] ? 'conectada ✓' : m.logado && m.logado[p] === false ? 'não conectada' : 'não conferida';
        const link = (acao, txt) => `<a href="${BARRA}?conta=${encodeURIComponent(c.id)}&p=${p}&acao=${acao}">${txt}</a>`;
        return `<span class="p"><b>${nome[p]}</b> <i>${esc(sit)}</i> ${link('entrar', 'Entrar na ' + nome[p])}${entrando ? link('ja', 'Já entrei') : ''}</span>`;
      }).join('');
      return `<div><b class="c">${esc(c.nome)}</b>${plats}</div>`;
    }).join('');
    const css = 'body{margin:0;background:#15111c;color:#ccc;font:13px sans-serif}div{display:flex;gap:14px;align-items:center;padding:6px 10px;height:32px;box-sizing:border-box;border-bottom:1px solid #2a2333;overflow:hidden;white-space:nowrap}.c{color:#fff}.p{display:inline-flex;gap:6px;align-items:center}i{color:#998fa8;font-style:normal}a{background:#7c4dff;color:#fff;text-decoration:none;padding:3px 8px;border-radius:5px}';
    const html = `<!doctype html><meta charset="utf-8"><style>${css}</style>${linhas || '<div>Nenhuma conta aberta.</div>'}`;
    this.janela.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {});
  }

  alturaBarra() {
    return 32 * Math.max(1, this.listarContas().length);
  }

  layout() {
    if (!this.janela || this.janela.isDestroyed()) return;
    const { width, height: alturaTotal } = this.janela.getContentBounds();
    const topo = this.alturaBarra();
    const height = Math.max(100, alturaTotal - topo);
    const ids = [...this.slots.keys()];
    for (const c of calcularLayout({ ids, modo: 'grid', area: { x: 0, y: 0, w: width, h: height } })) {
      const s = this.slots.get(c.id);
      if (s) s.view.setBounds({ x: c.x, y: c.y + topo, width: c.width, height: c.height });
    }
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
    const view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    view.webContents.setAudioMuted(true);
    view.webContents.setWindowOpenHandler(({ url }) => (/^https:\/\//.test(url) && BrowserWindow.getAllWindows().length < 12 ? { action: 'allow' } : { action: 'deny' }));
    janela.contentView.addChildView(view);
    const slot = { chave, conta: conta.id, plataforma, i, view, canal: null, estado: null, preparado: false, pronto: false };
    // Página pronta = o documento principal carregou (páginas de live nunca param de baixar coisas).
    view.webContents.on('dom-ready', () => { slot.pronto = true; });
    view.webContents.on('did-start-navigation', (e, _url, mesmoDoc, principal) => {
      const principalNav = e && 'isMainFrame' in e ? e.isMainFrame : principal;
      const mesmo = e && 'isSameDocument' in e ? e.isSameDocument : mesmoDoc;
      if (principalNav && !mesmo) slot.pronto = false;
    });
    this.slots.set(chave, slot);
    this.layout();
    return slot;
  }

  fecharSlot(chave) {
    const s = this.slots.get(chave);
    if (!s) return;
    if (this.janela && !this.janela.isDestroyed()) this.janela.contentView.removeChildView(s.view);
    if (!s.view.webContents.isDestroyed()) s.view.webContents.close();
    this.slots.delete(chave);
    this.layout();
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
      if (mem.loginAte && mem.loginAte[p] > Date.now()) continue;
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
    const total = this.slots.size;
    if (total > AVISO_RAM_LIVES && !this.avisouRam) {
      this.avisouRam = true;
      this.avisar(null, 'Muitas lives abertas', `${total} lives abertas: cada uma consome cerca de 150 a 300 MB de RAM. Confira a memória do PC.`, { notificar: true });
    }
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
