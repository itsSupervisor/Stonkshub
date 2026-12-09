import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

vm.runInThisContext(fs.readFileSync(new URL('../public/cripto.js', import.meta.url), 'utf8'));
const C = globalThis.StonksCripto;

test('cifra e decifra; outro PC ou outra chave não abre; mensagem mexida falha', async () => {
  const bytes = C.gerarChave();
  const k = await C.importarChave(bytes);
  const msg = await C.cifrar(k, 'pc0123456789abcdef', { caminho: '/api/estado', n: 1 });
  assert.deepEqual(await C.decifrar(k, 'pc0123456789abcdef', msg), { caminho: '/api/estado', n: 1 });
  await assert.rejects(C.decifrar(k, 'pc-outro99', msg));
  await assert.rejects(C.decifrar(await C.importarChave(C.gerarChave()), 'pc0123456789abcdef', msg));
  const mexida = msg.slice(0, -3) + (msg.at(-3) === 'A' ? 'B' : 'A') + msg.slice(-2);
  await assert.rejects(C.decifrar(k, 'pc0123456789abcdef', mexida));
  assert.throws(() => C.importarChave(new Uint8Array(16)));
});

test('link de vínculo leva o id e a chave só depois do #', () => {
  const bytes = C.gerarChave();
  const link = C.linkVinculo('https://stonkshub.com.br/', 'pc0123456789abcdef', bytes);
  assert.match(link, /^https:\/\/stonkshub\.com\.br\/app\/#vincular=pc0123456789abcdef\.[A-Za-z0-9_-]{43}$/);
  const v = C.lerVinculo(new URL(link).hash);
  assert.equal(v.launcherId, 'pc0123456789abcdef');
  assert.deepEqual([...v.bytes], [...bytes]);
  assert.equal(C.lerVinculo('#outra=1'), null);
});
