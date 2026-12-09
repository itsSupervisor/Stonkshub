// Ponte para o storage da Rotom Sniper numa conta: uma página da própria extensão (o cockpit), escondida, na sessão
// da conta. Só ela enxerga o chrome.storage.local da Rotom; o content script da Rotom aplica as mudanças no jogo.
import { WebContentsView } from 'electron';
import { CHAVES_ROTOM } from './rotom.js';

const ESPERA_MS = 10_000;

function comLimite(p, ms, msg) {
  let t;
  return Promise.race([p, new Promise((_, r) => { t = setTimeout(() => r(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
}

export class PonteRotom {
  constructor(sessao, extId, pagina = 'cockpit.html') {
    this.sessao = sessao;
    this.extId = extId;
    this.pagina = pagina;
    this.view = null;
    this.pronta = null;
  }

  get url() {
    return `chrome-extension://${this.extId}/${this.pagina}`;
  }

  async abrir() {
    if (this.view && !this.view.webContents.isDestroyed()) return this.pronta;
    this.view = new WebContentsView({ webPreferences: { session: this.sessao, sandbox: true, contextIsolation: true } });
    const wc = this.view.webContents;
    wc.setAudioMuted(true);
    // Diálogos (alert/confirm) do cockpit nunca travam a ponte.
    wc.on('will-prevent-unload', (e) => e.preventDefault());
    this.pronta = wc.loadURL(this.url);
    return this.pronta;
  }

  async rodar(codigo) {
    await comLimite(this.abrir(), ESPERA_MS, 'a página da extensão não abriu');
    return comLimite(this.view.webContents.executeJavaScript(codigo, true), ESPERA_MS, 'a extensão não respondeu');
  }

  ler(chaves = CHAVES_ROTOM) {
    if (chaves === null) return this.rodar('new Promise((r) => chrome.storage.local.get(null, r))');
    return this.rodar(`new Promise((r) => chrome.storage.local.get(${JSON.stringify(chaves)}, r))`);
  }

  gravar(patch) {
    return this.rodar(`new Promise((r) => chrome.storage.local.set(${JSON.stringify(patch)}, () => r(true)))`);
  }

  // O catálogo de itens do Mercado que a Rotom conhece (o dela + os que ela aprendeu do jogo).
  catalogo() {
    return this.rodar(`(typeof POKEIDLE_ITEMS_DB === 'undefined' ? [] : POKEIDLE_ITEMS_DB).map((i) => ({ id: i.id, name: i.name, category: i.category, categoryLabel: i.categoryLabel, icon: i.icon }))`);
  }

  fechar() {
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close();
    this.view = null;
  }
}
