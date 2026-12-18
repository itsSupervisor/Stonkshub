// Service worker do StonksHUB: deixa o painel instalável (PWA), guarda a "casca" para abrir rápido e recebe as
// notificações (Web Push). Os dados (/api) nunca são guardados: sempre vêm do servidor.
importScripts('/cripto.js');
const VERSAO = 'stonkshub-v19';
const CASCA = ['/app/', '/tokens.css', '/painel.css', '/painel.js', '/radar.js', '/sniper.js', '/lives.js', '/drops-dia.js', '/torre.js', '/app.js', '/cripto.js', '/transporte.js', '/conta.js', '/vitrine.js', '/apoio.js', '/extensoes.js', '/manifest.webmanifest', '/icones/logo-simples.svg', '/icones/icone-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(CASCA)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Rede primeiro (o painel muda junto com o launcher); a cópia guardada só serve quando a rede falha.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/h/')) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok && CASCA.includes(url.pathname)) {
          const copia = r.clone();
          caches.open(VERSAO).then((c) => c.put(url.pathname, copia)); // sem ?query: uma entrada por arquivo
        }
        return r;
      })
      .catch(() => caches.match(url.pathname).then((r) => r || caches.match('/app/'))),
  );
});

self.addEventListener('push', (e) => {
  let n = {};
  try {
    n = e.data ? e.data.json() : {};
  } catch {
    n = { titulo: 'StonksHUB', corpo: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(n.titulo || 'StonksHUB', {
      body: n.corpo || '',
      tag: n.tag || undefined,
      renotify: !!n.insistente,
      requireInteraction: !!n.insistente,
      icon: '/icones/icone-192.png',
      badge: '/icones/favicon-32.png',
      data: { url: mesmaOrigem(n.url), conta: n.conta || null, pc: typeof n.pc === 'string' ? n.pc : null },
      actions: Array.isArray(n.acoes) ? n.acoes.slice(0, 2) : [],
    }),
  );
});

// Notificação só abre páginas do próprio app (nada de link para fora).
function mesmaOrigem(u) {
  try {
    const x = new URL(u || '/app/', self.location.origin);
    if (x.origin === self.location.origin && !x.pathname.startsWith('/app/')) return '/app/' + x.search; // avisos antigos apontavam para a raiz
    return x.origin === self.location.origin ? x.pathname + x.search : '/app/';
  } catch {
    return '/app/';
  }
}

// No hub, a ação vai cifrada para o PC que mandou o aviso (mesma chave do app, no IndexedDB).
function lerIdb(loja, chave) {
  return new Promise((res) => {
    const r = indexedDB.open('stonkshub', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('pcs', { keyPath: 'launcherId' });
      r.result.createObjectStore('config');
    };
    r.onerror = () => res(undefined);
    r.onsuccess = () => {
      const tx = r.result.transaction(loja, 'readonly');
      const p = chave === undefined ? tx.objectStore(loja).getAll() : tx.objectStore(loja).get(chave);
      p.onsuccess = () => res(p.result);
      p.onerror = () => res(undefined);
    };
  });
}
const HOSTS_HUB = /^(stonkshub.com.br|www.stonkshub.com.br|[a-z0-9-]+.[a-z0-9-]+.workers.dev)$/i;
async function postarAcao(caminho, pcDoAviso) {
  const cabecalhos = { 'X-Painel': '1', 'Content-Type': 'application/json' };
  const hub = HOSTS_HUB.test(self.location.hostname) || (await fetch('/h/modo', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))).hub;
  if (!hub) {
    const r = await fetch(caminho, { method: 'POST', credentials: 'same-origin', headers: cabecalhos, body: '{}' });
    if (!r.ok) throw new Error(String(r.status));
    return;
  }
  const pcs = (await lerIdb('pcs')) || [];
  // O aviso diz de qual PC veio; sem isso (aviso antigo), só age se este aparelho tiver um PC só.
  const pc = pcDoAviso ? pcs.find((p) => p.launcherId === pcDoAviso) : pcs.length === 1 ? pcs[0] : null;
  if (!pc) throw new Error('sem PC');
  const C = self.StonksCripto;
  const n = C.novoNonce();
  const msg = await C.cifrar(pc.chave, C.ctxPedido(pc.launcherId), { metodo: 'POST', caminho, corpo: {}, aparelho: 'notificação', n, t: Date.now() });
  const r = await fetch(`/h/r/${pc.launcherId}`, { method: 'POST', credentials: 'same-origin', headers: cabecalhos, body: JSON.stringify({ msg }) });
  if (!r.ok) throw new Error(String(r.status));
  const resp = await C.decifrar(pc.chave, C.ctxResposta(pc.launcherId), (await r.json()).msg);
  if (resp.n !== n || resp.status < 200 || resp.status >= 300) throw new Error(String(resp.status));
}

// Botões da notificação (Android): "Voltar ao launcher" / "Deixar onde está". Sem botão: abre o app.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { url, conta, pc } = e.notification.data || {};
  const abrir = async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const j of janelas) {
      if (new URL(j.url).origin === self.location.origin) {
        await j.navigate(url || '/app/').catch(() => {});
        return j.focus();
      }
    }
    return self.clients.openWindow(url || '/app/');
  };
  if ((e.action === 'jogar-aqui' || e.action === 'pausar') && conta) {
    e.waitUntil(
      postarAcao(`/api/contas/${encodeURIComponent(conta)}/${e.action}`, pc)
        .then(() => {
          return self.registration.showNotification('StonksHUB', {
            body: e.action === 'jogar-aqui' ? 'Pronto: a conta voltou a jogar no launcher.' : 'Pronto: o launcher deixou a conta onde está.',
            tag: `${conta}:resposta`,
            icon: '/icones/icone-192.png',
          });
        })
        // Sem sessão (ou sem rede): abre o app na tela de decisão.
        .catch(() => abrir()),
    );
    return;
  }
  e.waitUntil(abrir());
});
