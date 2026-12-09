import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createECDH, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { Push } from '../src/push.js';

const ece = createRequire(import.meta.url)('http_ece');

function aparelho(endpoint) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return { ecdh, auth, destino: { endpoint, p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
}

function novoPush() {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'push-hub-'));
  const registros = [];
  return { push: new Push({ pastaDados: pasta, contato: 'https://stonkshub.com.br', registrar: (m) => registros.push(m) }), registros };
}

test('pelo hub: cifra o aviso para cada aparelho da conta; o hub só recebe o conteúdo fechado', async () => {
  const { push } = novoPush();
  const a = aparelho('https://fcm.googleapis.com/fcm/send/aaa');
  const b = aparelho('https://web.push.apple.com/bbb');
  const mandados = [];
  const hub = { dados: { launcherId: 'pc0123456789abcdef' }, destinosPush: async () => [a.destino, b.destino, { endpoint: 'https://evil.example.com/x', p256dh: a.destino.p256dh, auth: a.destino.auth }], enviarPush: async (d) => (mandados.push(d), { enviados: d.itens.length }) };
  push.hub = () => hub;
  push.origem = () => 'pc0123456789abcdef';
  const n = await push.enviar({ titulo: 'Conta 2: Shiny novo ✦', corpo: 'Nv 3.508', tag: 'c2:Shiny novo', url: '/app/', conta: 'c2', acoes: [], insistente: false });
  assert.equal(n, 2);
  assert.equal(mandados.length, 1);
  const [envio] = mandados;
  assert.deepEqual(envio.itens.map((i) => i.endpoint), [a.destino.endpoint, b.destino.endpoint], 'endereço fora dos serviços de push não recebe');
  assert.equal(envio.ttl, 6 * 3600);
  assert.equal(envio.urgencia, 'normal');
  for (const [i, ap] of [[0, a], [1, b]]) {
    const corpo = Buffer.from(envio.itens[i].corpo, 'base64url');
    assert.ok(!corpo.toString('utf8').includes('Shiny'), 'o hub não vê o texto');
    const aberto = JSON.parse(ece.decrypt(corpo, { version: 'aes128gcm', privateKey: ap.ecdh, authSecret: ap.auth }).toString('utf8'));
    assert.equal(aberto.titulo, 'Conta 2: Shiny novo ✦');
    assert.equal(aberto.pc, 'pc0123456789abcdef', 'o aviso diz de qual PC veio (os botões agem nele)');
  }
});

test('pelo hub: sem PC vinculado não tenta; falha do hub não derruba o envio', async () => {
  const { push, registros } = novoPush();
  push.hub = () => ({ dados: null });
  assert.equal(await push.enviar({ titulo: 't', corpo: 'c', tag: 'a', acoes: [] }), 0);
  push.hub = () => ({ dados: { launcherId: 'x' }, destinosPush: async () => { throw new Error('sem internet'); } });
  assert.equal(await push.enviar({ titulo: 't', corpo: 'c', tag: 'b', acoes: [] }), 0);
  assert.ok(registros.some((r) => r.includes('sem internet')));
});

test('pelo hub: o mesmo aviso repetido em menos de 10 min não sai de novo', async () => {
  const { push } = novoPush();
  const a = aparelho('https://fcm.googleapis.com/fcm/send/ccc');
  let vezes = 0;
  push.hub = () => ({ dados: { launcherId: 'x' }, destinosPush: async () => [a.destino], enviarPush: async (d) => (vezes++, { enviados: d.itens.length }) });
  const aviso = { titulo: 'Conta caiu', corpo: 'c', tag: 'c1:Conta caiu', acoes: [] };
  assert.equal(await push.enviar(aviso), 1);
  assert.equal(await push.enviar(aviso), 0);
  assert.equal(vezes, 1);
});
