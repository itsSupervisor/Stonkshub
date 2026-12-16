// Ajustes do launcher (janela Ajustes): rodar no fundo, não dormir, iniciar com o sistema, FPS, economia e recarga.
// Puro (sem Electron), para testar. Fica em dados/ajustes.json.
import fs from 'node:fs';
import path from 'node:path';

export const FPS = [15, 30, 60, 0]; // 0 = sem limite
export const RECARGA_HORAS = [0, 1, 2, 4, 6, 12]; // 0 = nunca
export const VOLTAR_MINUTOS = [0, 2, 5, 10, 30]; // conta aberta em outro lugar: clica "Jogar aqui" depois de N min (0 = nunca)
export const FPS_ECONOMIA = 2; // quadros por segundo com o launcher fora da tela
export const ECONOMIA_APOS_MS = 2 * 60_000;
export const MODOS_JOGO = ['normal', 'economia', 'ultra']; // '' = o launcher não mexe no modo do jogo
export const TOQUE_RECENTE_MS = 10 * 60_000; // conta mexida há pouco não é recarregada

export const PADRAO = {
  rodarNoFundo: true, // fechar a janela só esconde (ícone perto do relógio)
  naoDormir: true, // com conta aberta, o PC não entra em repouso
  iniciarComSistema: false,
  iniciarMinimizado: false,
  fps: 0,
  economia: false,
  recarregarHoras: 0,
  modoJogo: '',
  voltarSozinhoMin: 5,
};

export function validarAjustes(bruto = {}, base = PADRAO) {
  const b = bruto && typeof bruto === 'object' ? bruto : {};
  const bool = (k) => (typeof b[k] === 'boolean' ? b[k] : base[k]);
  return {
    rodarNoFundo: bool('rodarNoFundo'),
    naoDormir: bool('naoDormir'),
    iniciarComSistema: bool('iniciarComSistema'),
    iniciarMinimizado: bool('iniciarMinimizado'),
    fps: FPS.includes(Number(b.fps)) ? Number(b.fps) : base.fps,
    economia: bool('economia'),
    modoJogo: MODOS_JOGO.includes(b.modoJogo) ? b.modoJogo : base.modoJogo,
    recarregarHoras: RECARGA_HORAS.includes(Number(b.recarregarHoras)) ? Number(b.recarregarHoras) : base.recarregarHoras,
    voltarSozinhoMin: VOLTAR_MINUTOS.includes(Number(b.voltarSozinhoMin)) ? Number(b.voltarSozinhoMin) : base.voltarSozinhoMin,
  };
}

// Lê do disco; na primeira vez herda o "iniciarComOSistema" do config.json.
export function carregarAjustes(pastaDados, config = {}) {
  try {
    return validarAjustes(JSON.parse(fs.readFileSync(path.join(pastaDados, 'ajustes.json'), 'utf8')));
  } catch {
    return validarAjustes({ iniciarComSistema: config.iniciarComOSistema === true });
  }
}
export function salvarAjustes(pastaDados, ajustes) {
  const a = validarAjustes(ajustes);
  fs.mkdirSync(pastaDados, { recursive: true });
  fs.writeFileSync(path.join(pastaDados, 'ajustes.json'), JSON.stringify(a, null, 2));
  return a;
}

// Quantos quadros por segundo o jogo deve desenhar agora (0 = sem limite).
export function fpsAgora(ajustes, foraDaTelaDesde, agora = Date.now()) {
  if (ajustes.economia && foraDaTelaDesde && agora - foraDaTelaDesde >= ECONOMIA_APOS_MS) return FPS_ECONOMIA;
  return ajustes.fps;
}

// Quais contas recarregar nesta rodada: só as que estão jogando, que não estão em foco nem foram mexidas há pouco.
export function contasParaRecarregar(contas, { modo, foco, agora = Date.now() }) {
  return contas
    .filter((c) => c.estado === 'jogando')
    .filter((c) => !(modo === 'foco' && c.id === foco))
    .filter((c) => !(c.ultimoToque && agora - c.ultimoToque < TOQUE_RECENTE_MS))
    .map((c) => c.id);
}

// Conta que inchou: recarrega a página quando passa do limite de RAM (no máximo uma vez a cada 30 min por conta).
// Só conta jogando, fora da torre, que não está em foco e em que ninguém mexeu há pouco.
export const LIMITE_RAM_CONTA_MB = 1200;
export const RECARGA_RAM_MIN_MS = 30 * 60_000;
export function contasPesadas(contas, { modo, foco, agora = Date.now(), limiteMb = LIMITE_RAM_CONTA_MB } = {}) {
  return contas
    .filter((c) => c.estado === 'jogando' && !c.naTorre && c.mb > limiteMb)
    .filter((c) => !(modo === 'foco' && c.id === foco))
    .filter((c) => !(c.ultimoToque && agora - c.ultimoToque < TOQUE_RECENTE_MS))
    .filter((c) => !(c.recarregadaPorRamEm && agora - c.recarregadaPorRamEm < RECARGA_RAM_MIN_MS))
    .map((c) => c.id);
}

// Rastreadores de anúncio e estatística que o site do jogo carrega: não fazem parte do jogo, só gastam rede e CPU.
// O login (Google, Discord) e o captcha da Cloudflare passam.
const RASTREADOR = /(^|\.)(google-analytics\.com|googletagmanager\.com|doubleclick\.net|googlesyndication\.com|hotjar\.com|clarity\.ms|segment\.io|tiktok\.com|analytics\.tiktok\.com)$/i;
export function bloquearRastreador(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (RASTREADOR.test(u.hostname)) return true;
  // Pixel do Facebook: só o script de eventos e o /tr. O login com Facebook (se existir) continua.
  if (/(^|\.)facebook\.com$/i.test(u.hostname) && /^\/tr\/?$/.test(u.pathname)) return true;
  if (/^connect\.facebook\.net$/i.test(u.hostname) && /\/fbevents\.js$|\/signals\//.test(u.pathname)) return true;
  return false;
}

// Limita os quadros do jogo trocando o requestAnimationFrame da página (só desenha menos: o jogo e o servidor
// continuam iguais). Roda de novo para mudar o alvo; 0 devolve o ritmo normal.
export function scriptLimitarFps(alvo) {
  const n = Number.isFinite(Number(alvo)) ? Math.max(0, Math.min(240, Math.round(Number(alvo)))) : 0;
  return `(() => {
  const g = window;
  if (g.__stonksFps) { g.__stonksFps.alvo = ${n}; return true; }
  const raf = g.requestAnimationFrame.bind(g);
  const st = (g.__stonksFps = { alvo: ${n}, ultimo: 0, fila: new Map(), id: 0, pendente: 0 });
  const rodar = (t) => {
    st.pendente = 0;
    if (st.alvo > 0 && t - st.ultimo < 1000 / st.alvo - 2) { st.pendente = raf(rodar); return; }
    st.ultimo = t;
    const lote = [...st.fila.values()];
    st.fila.clear();
    for (const cb of lote) { try { cb(t); } catch (e) { setTimeout(() => { throw e; }); } }
  };
  g.requestAnimationFrame = (cb) => { const id = ++st.id; st.fila.set(id, cb); if (!st.pendente) st.pendente = raf(rodar); return id; };
  g.cancelAnimationFrame = (id) => { st.fila.delete(id); };
  return true;
})()`;
}
