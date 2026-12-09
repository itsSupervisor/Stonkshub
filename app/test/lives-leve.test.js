import test from 'node:test';
import assert from 'node:assert/strict';
import { bloquear, memoriaDe, precisaRecarregar, RECARGA_MIN_MS } from '../src/lives-leve.js';
import { validarLives, MAX_CANAIS } from '../src/lives-regras.js';
import { SCRIPTS } from '../src/lives-paginas.js';

test('lives leves: corta imagem, fonte e anúncio, mas nunca o que conta o tempo assistido', () => {
  assert.equal(bloquear({ url: 'https://static-cdn.jtvnw.net/emoticons/v2/1/default/dark/1.0', resourceType: 'image' }), true);
  assert.equal(bloquear({ url: 'https://static.twitchcdn.net/assets/font.woff2', resourceType: 'font' }), true);
  assert.equal(bloquear({ url: 'https://c.amazon-adsystem.com/aax2/apstag.js', resourceType: 'script' }), true);
  for (const url of ['https://gql.twitch.tv/gql', 'https://spade.twitch.tv/track', 'https://usher.ttvnw.net/api/channel/hls/x.m3u8', 'https://video-edge-1.abc.ttvnw.net/v1/segment/x.ts', 'https://static.twitchcdn.net/assets/settings.js', 'https://kick.com/api/v2/channels/x', 'https://countess.twitch.tv/x'])
    assert.equal(bloquear({ url, resourceType: 'xhr' }), false, url);
  assert.equal(bloquear({ url: 'https://www.twitch.tv/x', resourceType: 'mainFrame' }), false);
});

test('lives leves: no login a página vem inteira (captcha, imagens)', () => {
  assert.equal(bloquear({ url: 'https://static-cdn.jtvnw.net/x.png', resourceType: 'image' }, true), false);
  assert.equal(bloquear({ url: 'https://c.amazon-adsystem.com/x.js', resourceType: 'script' }, true), false);
});

test('recarrega a live que inchou, no máximo a cada 30 min e nunca no meio de um resgate', () => {
  const agora = 10 * 3600_000;
  assert.equal(precisaRecarregar({ plataforma: 'twitch', mb: 650, recarregadaEm: 0, agora }), true);
  assert.equal(precisaRecarregar({ plataforma: 'twitch', mb: 420, recarregadaEm: 0, agora }), false);
  assert.equal(precisaRecarregar({ plataforma: 'kick', mb: 450, recarregadaEm: 0, agora }), true);
  assert.equal(precisaRecarregar({ plataforma: 'twitch', mb: 900, recarregadaEm: agora - RECARGA_MIN_MS + 1000, agora }), false);
  assert.equal(precisaRecarregar({ plataforma: 'twitch', mb: 900, recarregadaEm: 0, agora, ocupada: true }), false);
});

test('memória de uma live soma o processo dela e o dos iframes', () => {
  const wc = { getOSProcessId: () => 10, mainFrame: { framesInSubtree: [{ osProcessId: 10 }, { osProcessId: 11 }] } };
  const metricas = [{ pid: 10, memory: { privateBytes: 300 * 1024 } }, { pid: 11, memory: { privateBytes: 40 * 1024 } }, { pid: 12, memory: { privateBytes: 999 * 1024 } }];
  assert.equal(memoriaDe(wc, metricas), 340);
});

test('Twitch: no máximo 2 lives por conta (só 2 canais contam tempo assistido ao mesmo tempo)', () => {
  assert.equal(MAX_CANAIS.twitch, 2);
  assert.equal(validarLives({ twitch: { canais: 8 } }).twitch.canais, 2);
  assert.equal(validarLives({ kick: { canais: 2 } }).kick.canais, 2);
});

test('Kick: o script de qualidade é JavaScript válido e procura a menor opção', () => {
  const codigo = SCRIPTS.kick.qualidade();
  assert.doesNotThrow(() => new Function(codigo));
  assert.match(codigo, /\\d\{3,4\}p/);
});
