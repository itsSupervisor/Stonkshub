// Regras puras do hub (testáveis no Node): e-mail, códigos, limites e nome do aparelho.
export const MIN = 60_000;
export const DIA = 24 * 60 * MIN;
export const DURACAO_SESSAO = 30 * DIA; // renova a cada uso: aparelho usado não sai sozinho
export const VALIDADE_CODIGO = 10 * MIN;
export const TENTATIVAS_CODIGO = 5;
export const MAX_PCS = 5;
export const MAX_SESSOES = 20;

export function normalizarEmail(e) {
  const s = String(e || '').trim().toLowerCase();
  return /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/.test(s) ? s : null;
}

const SEM_CONFUSAO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function codigoNumerico() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(n).padStart(6, '0');
}
export function codigoVinculo() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  const s = [...b].map((x) => SEM_CONFUSAO[x % SEM_CONFUSAO.length]).join('');
  return s.slice(0, 4) + '-' + s.slice(4);
}
export const limparCodigoVinculo = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function codigosRecuperacao(n = 8) {
  return Array.from({ length: n }, () => codigoVinculo().toLowerCase());
}

export const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const tokenAleatorio = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
export async function sha256(texto) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(texto))));
}
export async function hmac(segredo, texto) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(segredo)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(String(texto))));
}

// Janela fixa: no máximo `max` vezes a cada `janelaMs`.
export function passaLimite(registro, agora, max, janelaMs) {
  if (!registro || agora - registro.janela >= janelaMs) return { ok: true, novo: { n: 1, janela: agora } };
  if (registro.n >= max) return { ok: false, esperaMs: registro.janela + janelaMs - agora };
  return { ok: true, novo: { n: registro.n + 1, janela: registro.janela } };
}

export function nomeAparelho(ua = '') {
  const so = /iphone/i.test(ua) ? 'iPhone' : /ipad/i.test(ua) ? 'iPad' : /android/i.test(ua) ? 'Android' : /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'Mac' : /linux/i.test(ua) ? 'Linux' : 'Aparelho';
  const nav = /edg\//i.test(ua) ? 'Edge' : /opr\/|opera/i.test(ua) ? 'Opera' : /firefox/i.test(ua) ? 'Firefox' : /crios|chrome/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : 'navegador';
  return `${nav} no ${so}`;
}

export const idValido = (id) => /^pc[a-f0-9]{16}$/.test(String(id || ''));
