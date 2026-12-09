import test from 'node:test';
import assert from 'node:assert/strict';
import { cabecalhoVapid, deB64u, endpointPermitido, inscricaoValida, opcoesEnvio, paraB64u } from '../src/push.js';

async function parVapid() {
  const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publica = paraB64u(await crypto.subtle.exportKey('raw', par.publicKey));
  const { d } = await crypto.subtle.exportKey('jwk', par.privateKey);
  return { publica, privada: d, chaveVerificar: par.publicKey };
}

test('VAPID: JWT ES256 para a origem do serviço, assinatura confere com a chave pública', async () => {
  const { publica, privada, chaveVerificar } = await parVapid();
  const h = await cabecalhoVapid(publica, privada, 'https://fcm.googleapis.com');
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h);
  assert.ok(m);
  assert.equal(m[2], publica);
  const [cab, carga, sig] = m[1].split('.');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(deB64u(cab))), { typ: 'JWT', alg: 'ES256' });
  const c = JSON.parse(new TextDecoder().decode(deB64u(carga)));
  assert.equal(c.aud, 'https://fcm.googleapis.com');
  assert.ok(c.exp > Date.now() / 1000 + 11 * 3600 && c.exp <= Date.now() / 1000 + 12 * 3600 + 5);
  assert.match(c.sub, /^https:\/\//);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, chaveVerificar, deB64u(sig), new TextEncoder().encode(`${cab}.${carga}`));
  assert.ok(ok);
});

test('inscrição: só serviços de push conhecidos e chaves no formato certo', () => {
  const chaves = { p256dh: 'B' + 'a'.repeat(86), auth: 'b'.repeat(22) };
  assert.ok(inscricaoValida({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: chaves }));
  assert.ok(inscricaoValida({ endpoint: 'https://web.push.apple.com/QWx', keys: chaves }));
  assert.ok(!inscricaoValida({ endpoint: 'https://evil.example.com/x', keys: chaves }));
  assert.ok(!inscricaoValida({ endpoint: 'https://fcm.googleapis.com:8443/x', keys: chaves }));
  assert.ok(!inscricaoValida({ endpoint: 'http://fcm.googleapis.com/x', keys: chaves }));
  assert.ok(!inscricaoValida({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'curta', auth: chaves.auth } }));
  assert.ok(!inscricaoValida({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: chaves.p256dh, auth: 'a b' + 'c'.repeat(20) } }));
  assert.ok(!endpointPermitido('https://user:pw@fcm.googleapis.com/x'));
});

test('opções do envio: TTL limitado, urgência e tópico limpos', () => {
  assert.deepEqual(opcoesEnvio({ ttl: 99999999, urgencia: 'high', topico: 'conta1_shiny' }), { ttl: 86400, urgencia: 'high', topico: 'conta1_shiny' });
  assert.deepEqual(opcoesEnvio({ ttl: -5, urgencia: 'xx', topico: 'tem espaço' }), { ttl: 0, urgencia: 'normal', topico: null });
  assert.equal(opcoesEnvio({}).ttl, 6 * 3600);
});
