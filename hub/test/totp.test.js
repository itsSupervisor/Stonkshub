import test from 'node:test';
import assert from 'node:assert/strict';
import { base32, deBase32, codigoTotp, conferirTotp, novoSegredo, linkOtpauth } from '../src/totp.js';

// Vetores do RFC 6238 (SHA-1, segredo "12345678901234567890"), últimos 6 dígitos.
const SEGREDO = base32(new TextEncoder().encode('12345678901234567890'));

test('base32 vai e volta', () => {
  assert.equal(SEGREDO, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(new TextDecoder().decode(deBase32(SEGREDO)), '12345678901234567890');
  assert.equal(novoSegredo().length, 32);
});

test('códigos do RFC 6238', async () => {
  assert.equal(await codigoTotp(SEGREDO, 59_000), '287082');
  assert.equal(await codigoTotp(SEGREDO, 1111111109_000), '081804');
  assert.equal(await codigoTotp(SEGREDO, 1234567890_000), '005924');
  assert.equal(await codigoTotp(SEGREDO, 20000000000_000), '353130');
});

test('aceita 30 s de folga e recusa repetir o mesmo código', async () => {
  const t = 1234567890_000;
  const passo = await conferirTotp(SEGREDO, '005924', t + 25_000);
  assert.ok(passo);
  assert.equal(await conferirTotp(SEGREDO, '005924', t + 25_000, passo), null);
  assert.equal(await conferirTotp(SEGREDO, '000000', t), null);
  assert.equal(await conferirTotp(SEGREDO, '12', t), null);
  assert.match(linkOtpauth('ABC', 'a@b.com'), /^otpauth:\/\/totp\/StonksHUB:a%40b\.com\?secret=ABC/);
});
