// Travas do Electron que valem para todas as janelas e sessões do launcher.
// - Páginas do jogo, das lives e popups: só navegam para http(s); protocolos do Windows (ms-..., search-ms: etc.) ficam bloqueados.
// - Janelas do próprio launcher (file://): não saem da pasta da interface (um link arrastado não vira página com acesso ao launcher).
// - Permissões (câmera, microfone, localização, abrir programas externos...): negadas, menos o mínimo que páginas comuns usam.
// - IPC: só responde às páginas da interface do launcher.
import { pathToFileURL } from 'node:url';

export const PERMISSOES_LIBERADAS = new Set([
  'clipboard-sanitized-write',
  'fullscreen',
  'pointerLock',
  'keyboardLock',
  'mediaKeySystem',
  'notifications',
  'storage-access',
  'top-level-storage-access',
  'persistent-storage',
]);

const ESQUEMAS_WEB = /^(https?:|about:blank|chrome-extension:)/i;

export function navegacaoPermitida(origem, destino, pastaUi) {
  if (String(origem || '').startsWith('file:')) return String(destino || '').startsWith(pastaUi);
  return ESQUEMAS_WEB.test(String(destino || ''));
}

export function blindar({ app, session, BrowserWindow, pastaUi }) {
  const prefixoUi = pathToFileURL(pastaUi).href.replace(/\/?$/, '/');

  const travarSessao = (ses) => {
    ses.setPermissionRequestHandler((_wc, permissao, responder) => responder(PERMISSOES_LIBERADAS.has(permissao)));
    ses.setPermissionCheckHandler((_wc, permissao) => PERMISSOES_LIBERADAS.has(permissao));
    if (ses.setDevicePermissionHandler) ses.setDevicePermissionHandler(() => false);
  };
  app.on('session-created', travarSessao);
  app.whenReady().then(() => travarSessao(session.defaultSession));

  app.on('web-contents-created', (_e, wc) => {
    const barrar = (ev, url) => {
      if (!navegacaoPermitida(wc.getURL(), url, prefixoUi)) {
        ev.preventDefault();
        console.log(`navegação bloqueada: ${String(url).slice(0, 120)}`);
      }
    };
    wc.on('will-navigate', (ev, url) => barrar(ev, typeof url === 'string' ? url : ev.url));
    wc.on('will-redirect', (ev, url) => barrar(ev, typeof url === 'string' ? url : ev.url));
    wc.on('will-attach-webview', (ev) => ev.preventDefault());
    // Padrão: interface do launcher não abre janelas; páginas web só https (as contas trocam por regras próprias).
    wc.setWindowOpenHandler(({ url }) =>
      !wc.getURL().startsWith('file:') && /^https:\/\//.test(url) && BrowserWindow.getAllWindows().length < 20 ? { action: 'allow' } : { action: 'deny' }
    );
  });

  return prefixoUi;
}

// ipcMain.handle que só atende páginas da interface (file://.../src/ui/).
export function ipcSeguro(ipcMain, prefixoUi) {
  return (canal, fn) =>
    ipcMain.handle(canal, (e, ...args) => {
      const url = (e.senderFrame && e.senderFrame.url) || '';
      if (!url.startsWith(prefixoUi)) throw new Error('origem não permitida');
      return fn(e, ...args);
    });
}
