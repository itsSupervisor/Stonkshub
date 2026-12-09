import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

// Liga este PC ao StonksHUB (hub central). O jogador entra no app com o e-mail dele, gera um código de vínculo,
// digita aqui e escaneia o QR que o launcher mostra. O hub só repassa mensagens cifradas: a chave fica neste PC
// e nos aparelhos do jogador, nunca no hub. O código é aberto: nada aqui depende de segredo além da chave e do token.
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
vm.runInThisContext(fs.readFileSync(path.join(RAIZ, 'public', 'cripto.js'), 'utf8'));
const C = globalThis.StonksCripto;

export const HUB_PADRAO = 'https://stonkshub.com.br';
const MAX_RESPOSTA = 140_000;
export const JANELA_PEDIDO_MS = 10 * 60_000; // relógio do celular pode estar um pouco fora
const TOKEN = /^[a-f0-9]{64}$/;

// O que os aparelhos podem pedir ao launcher pelo hub: só a API do painel, nunca login/logout por senha.
// O caminho é normalizado antes da checagem (%2e%2e, barras invertidas etc. não escapam de /api).
export function pedidoPermitido(p) {
  if (!p || typeof p !== 'object') return false;
  if (p.metodo !== 'GET' && p.metodo !== 'POST') return false;
  const c = String(p.caminho || '');
  if (!/^\/api\/[A-Za-z0-9/_\-.%?=&]*$/.test(c) || c.length > 300) return false;
  let u;
  try {
    u = new URL(c, 'http://127.0.0.1');
  } catch {
    return false;
  }
  const bruto = c.split('?')[0];
  // Se a normalização mudou o caminho (pontos, %2e, %2f...), recusa.
  if (u.pathname !== bruto || /%2e|%2f|%5c/i.test(bruto) || bruto.includes('..') || bruto.includes('//')) return false;
  return u.pathname.startsWith('/api/') && !/^\/api\/(login|logout)(\/|$)/.test(u.pathname);
}

// Anti-repetição: hora dentro da janela e número único nunca visto.
export class Repetidos {
  constructor(janelaMs = JANELA_PEDIDO_MS) {
    this.janela = janelaMs;
    this.vistos = new Map();
  }
  aceitar(n, t, agora = Date.now()) {
    if (typeof n !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(n)) return false;
    if (typeof t !== 'number' || Math.abs(agora - t) > this.janela) return false;
    for (const [k, ate] of this.vistos) if (ate < agora) this.vistos.delete(k);
    if (this.vistos.has(n)) return false;
    this.vistos.set(n, agora + 2 * this.janela);
    return true;
  }
}

export function validarHub(h) {
  if (h === undefined || h === null) return { url: HUB_PADRAO };
  const url = String(h.url || HUB_PADRAO).replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(url)) throw new Error('config.hub.url: use https:// (ou http://127.0.0.1 só para testes)');
  return { url };
}

export class Hub {
  // proteger/abrir: cifram o arquivo local com a proteção do sistema (safeStorage do Electron). Sem elas, texto puro.
  constructor({ url, pastaDados, portaPainel, segredoInterno, registrar, painelPronto, proteger, abrir }) {
    this.url = url;
    this.arquivo = path.join(pastaDados, 'hub.json');
    this.portaPainel = portaPainel;
    this.segredoInterno = segredoInterno;
    this.registrar = registrar || (() => {});
    this.painelPronto = painelPronto || Promise.resolve();
    this.proteger = proteger || ((t) => t);
    this.abrir = abrir || ((t) => t);
    this.repetidos = new Repetidos();
    this.estado = 'desvinculado';
    this.dados = null;
    this.chave = null;
    this.ws = null;
    this.espera = 5_000;
    this.encerrado = false;
    try {
      const bruto = fs.readFileSync(this.arquivo, 'utf8');
      const d = JSON.parse(this.abrir(bruto));
      if (C.ID_PC.test(d.launcherId) && TOKEN.test(d.token) && /^[A-Za-z0-9_-]{43}$/.test(d.chave)) {
        this.dados = d;
        // Arquivo antigo em texto puro: grava de novo já protegido.
        if (proteger && bruto.trimStart().startsWith('{')) this.salvar();
      }
    } catch {
      /* ainda não vinculado (ou arquivo de outra máquina, que não abre) */
    }
  }

  resumo() {
    return {
      hub: this.url,
      estado: this.estado,
      vinculado: !!this.dados,
      launcherId: this.dados ? this.dados.launcherId : null,
      link: this.dados ? C.linkVinculo(this.url, this.dados.launcherId, C.deB64url(this.dados.chave)) : null,
    };
  }

  async iniciar() {
    if (!this.dados) return;
    this.chave = await C.importarChave(C.deB64url(this.dados.chave));
    this.conectar();
  }

  salvar() {
    fs.writeFileSync(this.arquivo, this.proteger(JSON.stringify(this.dados)), { mode: 0o600 });
  }

  // Código digitado pelo jogador (gerado no app, vale 10 min e uma vez).
  async vincular(codigo, nome) {
    const limpo = String(codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (limpo.length !== 8) throw new Error('O código tem 8 letras e números, como ABCD-EFGH.');
    const r = await fetch(`${this.url}/h/pcs/registrar`, {
      method: 'POST',
      headers: { 'X-Painel': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo: limpo, nome: String(nome || 'PC').slice(0, 60) }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(String(j.erro || `o hub respondeu ${r.status}`).slice(0, 200));
    // Não confia no formato do que o hub manda: id e token entram no link e no WebSocket.
    if (!C.ID_PC.test(j.launcherId) || !TOKEN.test(j.token)) throw new Error('resposta do hub em formato inesperado');
    this.desligar();
    this.dados = { launcherId: j.launcherId, token: j.token, chave: C.paraB64url(C.gerarChave()), criado: Date.now() };
    this.salvar();
    this.registrar(`PC vinculado ao StonksHUB (${j.launcherId})`);
    await this.iniciar();
    return this.resumo();
  }

  // ---------- entrar direto pelo launcher (primeira abertura): e-mail → código → vincula este PC ----------
  // A sessão aberta aqui só serve para gerar o código de vínculo; logo depois o launcher sai dela.
  async postarHub(caminho, corpo, cookie) {
    const r = await fetch(`${this.url}${caminho}`, {
      method: 'POST',
      headers: { 'X-Painel': '1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(corpo || {}),
      signal: AbortSignal.timeout(20_000),
    });
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(String(dados.erro || `o StonksHUB respondeu ${r.status}`).slice(0, 200));
    const brutos = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie') || ''];
    const sessao = brutos.map((s) => String(s).split(';')[0].trim()).find((s) => /^hub=[A-Za-z0-9_-]{16,}$/.test(s));
    return { dados, cookie: sessao || null };
  }

  async pedirCodigo(email) {
    const e = String(email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 200) throw new Error('Digite um e-mail válido.');
    await this.postarHub('/h/auth/codigo', { email: e });
    return true;
  }

  async entrarComCodigo(email, codigo, nomePc) {
    const { dados, cookie } = await this.postarHub('/h/auth/verificar', { email: String(email || '').trim(), codigo: String(codigo || '').replace(/\D/g, '') });
    if (dados.precisa2fa) return { precisa2fa: true, desafio: String(dados.desafio || '') };
    return this.vincularComSessao(cookie, nomePc);
  }

  async segundoFator(desafio, codigo, nomePc) {
    const { cookie } = await this.postarHub('/h/auth/2fa', { desafio: String(desafio || ''), codigo: String(codigo || '').trim() });
    return this.vincularComSessao(cookie, nomePc);
  }

  async vincularComSessao(cookie, nomePc) {
    if (!cookie) throw new Error('O StonksHUB não abriu a sessão. Tente de novo.');
    try {
      const { dados } = await this.postarHub('/h/pcs/codigo', {}, cookie);
      return await this.vincular(dados.codigo, nomePc);
    } finally {
      await this.postarHub('/h/auth/sair', {}, cookie).catch(() => {});
    }
  }

  // Esquece o vínculo neste PC (no app, o jogador também pode remover o PC da conta).
  // ---------- notificações do celular pelo hub ----------
  // O hub guarda as inscrições dos aparelhos da conta; o PC pega a lista, cifra o aviso para cada aparelho e manda.
  async pedidoPush(caminho, corpo) {
    if (!this.dados) throw new Error('PC não vinculado');
    const r = await fetch(`${this.url}${caminho}`, {
      method: corpo === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${this.dados.token}`, 'X-Painel': '1', 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(15_000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(String(j.erro || `o hub respondeu ${r.status}`).slice(0, 200));
    return j;
  }

  // Lista guardada por 1 min (cada aviso não precisa perguntar de novo).
  async destinosPush() {
    const agora = Date.now();
    if (this._destinos && agora - this._destinos.em < 60_000) return this._destinos.lista;
    const j = await this.pedidoPush('/h/push/destinos');
    const lista = Array.isArray(j.destinos) ? j.destinos : [];
    this._destinos = { em: agora, lista };
    return lista;
  }

  async enviarPush(dados) {
    const j = await this.pedidoPush('/h/push/enviar', dados);
    if (j.mortos) this._destinos = null;
    return j;
  }

  desvincular() {
    this.desligar();
    this.dados = null;
    this.chave = null;
    try {
      fs.unlinkSync(this.arquivo);
    } catch {}
    this.estado = 'desvinculado';
    this.registrar('PC desvinculado do StonksHUB');
    return this.resumo();
  }

  desligar() {
    clearTimeout(this.timerReconexao);
    clearInterval(this.timerPing);
    if (this.ws) {
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {}
    }
    this.ws = null;
  }

  encerrar() {
    this.encerrado = true;
    this.desligar();
  }

  agendarReconexao() {
    this.estado = 'sem conexão';
    clearTimeout(this.timerReconexao);
    this.timerReconexao = setTimeout(() => this.conectar(), this.espera);
    this.espera = Math.min(this.espera * 2, 5 * 60_000);
  }

  conectar() {
    if (this.encerrado || !this.dados) return;
    this.estado = 'conectando';
    let ws;
    try {
      ws = new WebSocket(this.url.replace(/^http/, 'ws') + '/h/pcs/ws', ['stonks', this.dados.token]);
    } catch (e) {
      this.registrar(`hub: ${e.message || e}`);
      return this.agendarReconexao();
    }
    this.ws = ws;
    ws.onopen = () => {
      this.estado = 'conectado';
      this.espera = 5_000;
      this.registrar('conectado ao StonksHUB');
      this.timerPing = setInterval(() => ws.readyState === 1 && ws.send('{"t":"ping"}'), 30_000);
    };
    ws.onmessage = (ev) => this.atender(ev.data).catch((e) => this.registrar(`hub: ${e.message || e}`));
    ws.onerror = () => {};
    ws.onclose = (ev) => {
      clearInterval(this.timerPing);
      if (ev.code === 4001) {
        // O jogador removeu este PC da conta pelo app.
        this.registrar('o StonksHUB removeu este PC da conta');
        this.desvincular();
        return;
      }
      this.agendarReconexao();
    };
  }

  async atender(texto) {
    if (String(texto).length > 160_000) return;
    const m = JSON.parse(String(texto));
    if (!m || typeof m.id !== 'string' || typeof m.msg !== 'string') return;
    const id = this.dados.launcherId;
    let p;
    try {
      p = await C.decifrar(this.chave, C.ctxPedido(id), m.msg);
    } catch {
      return; // não abre com a nossa chave: ignora (não responde nada a quem não tem a chave)
    }
    let resposta;
    if (!this.repetidos.aceitar(p.n, p.t)) resposta = { status: 409, corpo: { erro: 'Pedido repetido ou com a hora errada. Confira o relógio do aparelho.' } };
    else resposta = await this.executar(p).catch(() => ({ status: 502, corpo: { erro: 'O painel do PC não respondeu.' } }));
    resposta.n = p.n;
    let msg = await C.cifrar(this.chave, C.ctxResposta(id), resposta);
    if (msg.length > MAX_RESPOSTA) msg = await C.cifrar(this.chave, C.ctxResposta(id), { status: 413, corpo: { erro: 'resposta grande demais' }, n: p.n });
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ id: m.id, msg }));
  }

  // Passa o pedido para o painel local, como se fosse uma sessão aberta. Só depois que o painel subiu
  // (senão outro programa na porta receberia o pedido e o segredo interno).
  async executar(p) {
    if (!pedidoPermitido(p)) return { status: 403, corpo: { erro: 'pedido não permitido' } };
    await this.painelPronto;
    const r = await fetch(`http://127.0.0.1:${this.portaPainel}${p.caminho}`, {
      method: p.metodo,
      headers: { 'X-Painel': '1', 'X-Interno': this.segredoInterno, 'Content-Type': 'application/json', 'User-Agent': String(p.aparelho || 'StonksHUB').slice(0, 200) },
      body: p.metodo === 'POST' ? JSON.stringify(p.corpo || {}) : undefined,
      redirect: 'error',
    });
    return { status: r.status, corpo: await r.json().catch(() => ({})) };
  }
}

export const novoSegredoInterno = () => crypto.randomBytes(32).toString('hex');
