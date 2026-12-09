// Lives mais leves: o que a página da Twitch/Kick carrega e mostra sem precisar, para assistir gastando menos RAM.
// Nada aqui mexe no que conta como assistir: o vídeo continua tocando (em qualidade mínima, sem som) e os
// pedidos de telemetria da própria plataforma (que contam o tempo assistido) passam. O botão de pontos e o baú ficam.
//
// - Imagens e fontes não são baixadas (emotes, avatares, miniaturas, anúncios). O <img alt> continua na página,
//   então o resgate ainda acha a recompensa pelo nome.
// - O chat continua aberto (o botão de pontos fica nele), mas as mensagens ficam escondidas.
// - Barra lateral de canais e o "sobre" abaixo do vídeo ficam escondidos.
// - Corretor ortográfico desligado e domínios de anúncio bloqueados.
// - Durante o login (15 min, ou até "Já entrei"), tudo passa: a página aparece inteira para a pessoa entrar.

export const PREFERENCIAS = { spellcheck: false, enableWebSQL: false };

// Anúncio e rastreio de terceiros. Os da Twitch/Kick (spade, countess, gql, api) passam: contam o tempo assistido.
const ANUNCIO = /(^|\.)(amazon-adsystem\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|imasdk\.googleapis\.com|scorecardresearch\.com|branch\.io|adnxs\.com|adsrvr\.org|criteo\.com|taboola\.com|outbrain\.com|pubmatic\.com|rubiconproject\.com|casalemedia\.com|moatads\.com|google-analytics\.com|googletagmanager\.com|hotjar\.com|clarity\.ms|facebook\.net|tiktok\.com|segment\.io|sentry\.io)$/i;

export function bloquear({ url, resourceType }, entrando) {
  if (entrando) return false;
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  if (ANUNCIO.test(host)) return true;
  return resourceType === 'image' || resourceType === 'font';
}

const CSS = {
  twitch: `
    .chat-scrollable-area__message-container, .chat-line__message, .chat-paused-footer,
    #side-nav, .side-nav, [data-a-target="side-nav-bar"],
    .channel-root__info, .channel-info-content, .channel-panels, .about-section,
    [data-a-target="video-ad-label"], .stream-display-ad__wrapper,
    .offline-recommendations-overlay .tw-tower { display: none !important; }
    * { animation: none !important; transition: none !important; }`,
  kick: `
    #chatroom-messages, [data-testid="chatroom-messages"], #chat-messages, .chat-entry,
    #sidebar-wrapper, [data-testid="sidebar"], aside nav,
    #channel-content, [data-testid="channel-about"], [data-testid="channel-videos"] { display: none !important; }
    * { animation: none !important; transition: none !important; }`,
};

// Marca da sessão em login: enquanto true, nada é bloqueado nem escondido.
const emLogin = new WeakMap();
export const definirLogin = (ses, sim) => emLogin.set(ses, !!sim);

export function prepararSessao(ses) {
  if (ses.__stonksLeve) return;
  ses.__stonksLeve = true;
  try {
    ses.setSpellCheckerEnabled(false);
  } catch {}
  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (det, responder) => responder({ cancel: bloquear(det, emLogin.get(ses)) }));
}

export function prepararPagina(wc, plataforma) {
  let chave = null;
  wc.on('dom-ready', async () => {
    if (emLogin.get(wc.session)) return;
    try {
      if (chave) await wc.removeInsertedCSS(chave).catch(() => {});
      chave = await wc.insertCSS(CSS[plataforma] || '', { cssOrigin: 'user' });
    } catch {}
  });
}

// Recarregar a live que inchou: acima do limite e no máximo uma vez a cada 30 min por live.
export const LIMITE_MB = { twitch: 500, kick: 400 };
export const RECARGA_MIN_MS = 30 * 60_000;
export function precisaRecarregar({ plataforma, mb, recarregadaEm = 0, agora = Date.now(), ocupada = false }) {
  if (ocupada || !mb) return false;
  if (agora - recarregadaEm < RECARGA_MIN_MS) return false;
  return mb > (LIMITE_MB[plataforma] || 500);
}

// Soma a RAM de um webContents (processo principal + iframes de outros sites) a partir de app.getAppMetrics().
export function memoriaDe(wc, metricas) {
  const pids = new Set();
  try {
    pids.add(wc.getOSProcessId());
    for (const f of wc.mainFrame.framesInSubtree) pids.add(f.osProcessId);
  } catch {}
  let kb = 0;
  for (const m of metricas) if (pids.has(m.pid)) kb += m.memory.privateBytes || m.memory.workingSetSize || 0;
  return Math.round(kb / 1024);
}
