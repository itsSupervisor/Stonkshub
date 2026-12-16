import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contasPesadas, bloquearRastreador, LIMITE_RAM_CONTA_MB } from '../src/ajustes.js';
import { ehRuido } from '../src/operacao.js';

const agora = 10_000_000_000;
const conta = (id, mb, extra = {}) => ({ id, estado: 'jogando', naTorre: false, mb, ...extra });

test('contasPesadas: só recarrega conta jogando acima do limite', () => {
  const r = contasPesadas([conta('a', 500), conta('b', LIMITE_RAM_CONTA_MB + 1), conta('c', 2000, { estado: 'login' })], { agora });
  assert.deepEqual(r, ['b']);
});

test('contasPesadas: pula Torre, foco, toque recente e recarga recente', () => {
  const r = contasPesadas(
    [
      conta('torre', 2000, { naTorre: true }),
      conta('foco', 2000),
      conta('mexida', 2000, { ultimoToque: agora - 60_000 }),
      conta('recente', 2000, { recarregadaPorRamEm: agora - 5 * 60_000 }),
      conta('antiga', 2000, { recarregadaPorRamEm: agora - 60 * 60_000 }),
    ],
    { modo: 'foco', foco: 'foco', agora },
  );
  assert.deepEqual(r, ['antiga']);
});

test('bloquearRastreador: corta pixel e analytics, deixa o jogo e o captcha', () => {
  assert.equal(bloquearRastreador('https://www.facebook.com/tr/?id=1&ev=PageView'), true);
  assert.equal(bloquearRastreador('https://connect.facebook.net/en_US/fbevents.js'), true);
  assert.equal(bloquearRastreador('https://www.google-analytics.com/g/collect'), true);
  assert.equal(bloquearRastreador('https://www.googletagmanager.com/gtag/js?id=x'), true);
  assert.equal(bloquearRastreador('https://pokeidle.io/app.js'), false);
  assert.equal(bloquearRastreador('https://challenges.cloudflare.com/turnstile/v0/api.js'), false);
  assert.equal(bloquearRastreador('https://www.facebook.com/pokeidle'), false);
  assert.equal(bloquearRastreador('não é url'), false);
});

test('ehRuido: só o erro do pixel do Facebook', () => {
  assert.equal(ehRuido('electron: Failed to load URL: https://www.facebook.com/tr/?id=1 with error: ERR_BLOCKED_BY_CSP'), true);
  assert.equal(ehRuido('[conta1] modo do jogo: ultra'), false);
});
