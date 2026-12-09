// Lives da Twitch e da Kick: regras puras (sem Electron), para testar.
// Como o jogo funciona (lido em 08/12/2026, janela "Twitch" do jogo):
//  - assistir um CANAL OFICIAL na página do canal, logado e com o vídeo rodando, dá 10 pontos do canal a cada 5 min,
//    e o baú de bônus dá mais 50;
//  - os pontos são POR CANAL; no canal, os pontos compram bônus de 1 h (ou pacotes de 3, 5 e 10 h) de +15%:
//    XP (300 na Twitch, 200 na Kick), Capture Boost (500), Shiny Boost (1.000). As horas se somam.
export const PLATAFORMAS = ['twitch', 'kick'];
export const TIPOS_BONUS = ['shiny', 'captura', 'xp']; // também a ordem de prioridade dos resgates
// Quantas lives abrir é escolha de cada um, até o limite que ainda rende pontos. A Twitch só conta o tempo assistido
// de 2 canais ao mesmo tempo por conta (o mesmo limite que os mineradores de pontos usam): uma 3ª live só gastaria RAM.
export const MAX_CANAIS = { twitch: 2, kick: 4 };
export const MAX_CANAIS_POR_PLATAFORMA = Math.max(...Object.values(MAX_CANAIS));

export const LIVES_PADRAO = Object.freeze({
  ligado: false,
  twitch: { ligado: true, canais: 2, favoritos: [] },
  kick: { ligado: true, canais: 2, favoritos: [] },
  // Resgate automático: por tipo, liga e escolhe de quantas horas é o resgate (1, 3, 5 ou 10).
  resgate: {
    shiny: { ligado: false, horas: 1 },
    captura: { ligado: false, horas: 1 },
    xp: { ligado: false, horas: 1 },
  },
  // Com bônus de XP mandando upar e a prioridade em "upar", guarda os pontos do shiny para depois.
  guardarShinyDuranteUpar: true,
});

const canalValido = (c) => /^[a-z0-9_]{2,40}$/i.test(c);

export function validarLives(entrada = {}) {
  const r = structuredClone(LIVES_PADRAO);
  r.ligado = entrada.ligado === true;
  for (const p of PLATAFORMAS) {
    const e = entrada[p] || {};
    r[p].ligado = e.ligado !== false;
    const n = Math.floor(Number(e.canais));
    r[p].canais = Number.isFinite(n) ? Math.min(MAX_CANAIS[p], Math.max(0, n)) : 2;
    r[p].favoritos = (Array.isArray(e.favoritos) ? e.favoritos : String(e.favoritos || '').split(/[\s,;]+/))
      .map((c) => String(c).trim().toLowerCase())
      .filter(canalValido)
      .slice(0, 10);
  }
  for (const t of TIPOS_BONUS) {
    const e = (entrada.resgate && entrada.resgate[t]) || {};
    const h = Number(e.horas);
    r.resgate[t] = { ligado: e.ligado === true, horas: [1, 3, 5, 10].includes(h) ? h : 1 };
  }
  r.guardarShinyDuranteUpar = entrada.guardarShinyDuranteUpar !== false;
  return r;
}

/**
 * Quais canais assistir: só oficiais ao vivo. Primeiro os favoritos (na ordem dada), depois os que já têm mais pontos
 * (para juntar num canal só), depois os com mais espectadores. Mantém o que já está assistindo se ainda serve.
 * @param aoVivo     [{ canal, espectadores }] canais oficiais ao vivo (do estado do jogo)
 * @param pontos     { canal: pontos } o que o launcher já leu em cada canal
 * @param atuais     canais que já estão abertos
 * @param bloqueados canais que não dá para assistir (ex.: aviso de conteúdo adulto)
 */
export function escolherCanais({ aoVivo = [], pontos = {}, favoritos = [], atuais = [], bloqueados = [], n = 2 }) {
  const vivos = new Map(aoVivo.filter((a) => canalValido(a.canal) && !bloqueados.includes(a.canal.toLowerCase())).map((a) => [a.canal.toLowerCase(), a]));
  const porPontos = [...vivos.keys()].sort((a, b) => (pontos[b] || 0) - (pontos[a] || 0) || (vivos.get(b).espectadores || 0) - (vivos.get(a).espectadores || 0));
  const resultado = [];
  const por = (lista) => {
    for (const c of lista) if (resultado.length < n && vivos.has(c) && !resultado.includes(c)) resultado.push(c);
  };
  por(favoritos); // 1) favoritos ao vivo
  por(atuais.map((c) => c.toLowerCase())); // 2) os que já estão abertos e no ar (não recarrega à toa)
  por(porPontos); // 3) os que já têm mais pontos, depois os mais vistos
  return resultado;
}

/** "1.234", "1,2 mil", "12,5K", "1.2K", "3 mil" → número (aproximado quando a página abrevia). */
export function lerPontos(texto) {
  if (texto == null) return null;
  const t = String(texto).trim().toLowerCase().replace(/\s+/g, ' ');
  const m = t.match(/([\d.,]+)\s*(mil|k|mi|m)?\b/);
  if (!m) return null;
  let num = m[1];
  const mult = m[2] === 'mil' || m[2] === 'k' ? 1e3 : m[2] === 'mi' || m[2] === 'm' ? 1e6 : 1;
  if (mult > 1) num = num.replace(',', '.');
  else num = num.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.');
  const v = Number(num);
  return Number.isFinite(v) ? Math.round(v * mult) : null;
}

/**
 * O que resgatar agora num canal. Prioridade fixa: shiny, captura, XP. Se um tipo de prioridade maior está ligado e
 * ainda não deu, espera (não gasta os pontos num tipo menor). Devolve null se não é para resgatar.
 * @param recompensas [{ tipo, titulo, custo }] do estado do jogo (por plataforma)
 * @param pontos      pontos do canal agora
 * @param guardarShiny true quando o shiny deve esperar (bônus de XP mandando upar, com prioridade em "upar")
 */
export function planoResgate({ regras, recompensas = [], pacotes = [3, 5, 10], pontos, guardarShiny = false }) {
  if (pontos == null) return null;
  for (const tipo of TIPOS_BONUS) {
    const r = regras.resgate[tipo];
    if (!r || !r.ligado) continue;
    if (tipo === 'shiny' && guardarShiny) continue;
    const rec = recompensas.find((x) => x.tipo === tipo);
    if (!rec || !rec.custo) continue;
    const horas = r.horas === 1 || pacotes.includes(r.horas) ? r.horas : 1;
    const custo = rec.custo * horas;
    if (pontos >= custo) return { tipo, horas, custo, titulo: rec.titulo };
    return { tipo, horas, custo, titulo: rec.titulo, falta: custo - pontos, esperando: true };
  }
  return null;
}
