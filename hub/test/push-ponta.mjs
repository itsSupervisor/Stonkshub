// Teste de ponta a ponta das notificações pelo hub, contra um hub local em modo dev:
//   wrangler dev --port 8795 --var DEV:1 --var VAPID_PUBLICA:<pub> --var VAPID_PRIVADA:<d>  (log em arquivo)
// Uso: node test/push-ponta.mjs <arquivo-de-log-do-wrangler> <VAPID_PUBLICA>
// Um "serviço de push" falso em 127.0.0.1 recebe os avisos, confere a assinatura VAPID e decifra como o celular faria.
import fs from 'node:fs';
import http from 'node:http';
import { createECDH, randomBytes, webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { deB64u } from '../src/push.js';

const exigir = createRequire(new URL('../../app/package.json', import.meta.url));
const webpush = exigir('web-push');
const ece = exigir('http_ece');

const HUB = process.env.HUB || 'http://127.0.0.1:8795';
const [LOG, VAPID] = process.argv.slice(2);
const PORTA_PUSH = 8796;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function cliente(ua = 'Mozilla/5.0 (Linux; Android 14) Chrome/140') {
  let cookie = '';
  return async (caminho, corpo) => {
    const r = await fetch(HUB + caminho, {
      method: corpo === undefined ? 'GET' : 'POST',
      headers: { 'X-Painel': '1', 'Content-Type': 'application/json', 'User-Agent': ua, ...(cookie ? { Cookie: cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: r.status, j: await r.json().catch(() => ({})) };
  };
}
const doPc = (token) => async (caminho, corpo) => {
  const r = await fetch(HUB + caminho, {
    method: corpo === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'X-Painel': '1', 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  return { status: r.status, j: await r.json().catch(() => ({})) };
};

async function codigoDoLog(email) {
  const marca = 'código de ' + email + ': ';
  for (let i = 0; i < 50; i++) {
    await espera(200);
    const texto = fs.readFileSync(LOG, 'utf8');
    const k = texto.lastIndexOf(marca);
    if (k >= 0) return texto.slice(k + marca.length, k + marca.length + 6);
  }
  throw new Error('código não apareceu no log');
}

async function entrar(email) {
  const c = cliente();
  assert.equal((await c('/h/auth/codigo', { email })).status, 200);
  const v = await c('/h/auth/verificar', { email, codigo: await codigoDoLog(email) });
  assert.equal(v.status, 200, JSON.stringify(v.j));
  return c;
}

async function novoPc(cel, nome) {
  const { codigo } = (await cel('/h/pcs/codigo', {})).j;
  const r = await fetch(HUB + '/h/pcs/registrar', { method: 'POST', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo, nome }) });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  return { id: j.launcherId, pc: doPc(j.token) };
}

// "Celular": par de chaves ECDH P-256 + segredo de 16 bytes, como o navegador cria na inscrição.
function aparelho(nome) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return { ecdh, auth, inscricao: { endpoint: `http://127.0.0.1:${PORTA_PUSH}/push/${nome}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } } };
}

// Serviço de push falso: guarda o que chegou; o caminho /push/morto responde 410 (inscrição que o navegador largou).
const recebidos = [];
const servico = http.createServer((req, res) => {
  const partes = [];
  req.on('data', (d) => partes.push(d));
  req.on('end', () => {
    recebidos.push({ caminho: req.url, headers: req.headers, corpo: Buffer.concat(partes) });
    res.writeHead(req.url.endsWith('/morto') ? 410 : 201).end();
  });
});
await new Promise((r) => servico.listen(PORTA_PUSH, '127.0.0.1', r));

async function conferirVapid(h, aud) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h || '');
  assert.ok(m, 'cabeçalho VAPID');
  assert.equal(m[2], VAPID);
  const [cab, carga, sig] = m[1].split('.');
  assert.equal(JSON.parse(Buffer.from(carga, 'base64url')).aud, aud);
  const bruto = deB64u(VAPID);
  const chave = await webcrypto.subtle.importKey('raw', bruto, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, chave, deB64u(sig), new TextEncoder().encode(`${cab}.${carga}`)), 'assinatura VAPID');
}

// Como o launcher faz (push.js → enviarPeloHub): pega os destinos, cifra para cada aparelho e manda.
async function avisar(pc, aviso) {
  const { j } = await pc('/h/push/destinos');
  const itens = j.destinos.map((d) => ({ endpoint: d.endpoint, corpo: Buffer.from(webpush.encrypt(d.p256dh, d.auth, JSON.stringify(aviso), 'aes128gcm').cipherText).toString('base64url') }));
  return (await pc('/h/push/enviar', { itens, ttl: 3600, urgencia: 'high', topico: 'teste' })).j;
}

const t0 = Date.now();
const celA = await entrar(`push-a${t0}@exemplo.com`);

const chave = (await celA('/h/push/chave')).j;
assert.equal(chave.chave, VAPID);
assert.equal(chave.aparelhos, 0);

// inscrição inválida (serviço desconhecido) é recusada; a do celular entra
assert.equal((await celA('/h/push/inscrever', { inscricao: { ...aparelho('x').inscricao, endpoint: 'https://evil.example.com/push' } })).status, 400);
const fone = aparelho('fone-a');
assert.equal((await celA('/h/push/inscrever', { inscricao: fone.inscricao })).status, 200);
const morto = aparelho('morto');
assert.equal((await celA('/h/push/inscrever', { inscricao: morto.inscricao })).status, 200);
assert.equal((await celA('/h/push/chave')).j.aparelhos, 2);
console.log('ok: celular se inscreve uma vez na conta');

// dois PCs da mesma conta avisam o mesmo celular
const pc1 = await novoPc(celA, 'PC da sala');
const pc2 = await novoPc(celA, 'Notebook');
const r1 = await avisar(pc1.pc, { titulo: 'Conta 1: Shiny novo ✦', corpo: 'Nv 3.508', pc: pc1.id });
assert.equal(r1.enviados, 1, JSON.stringify(r1));
assert.equal(r1.mortos, 1, 'o 410 conta como inscrição morta');
const r2 = await avisar(pc2.pc, { titulo: 'Conta 3: Torre terminou', corpo: 'Andar 40', pc: pc2.id });
assert.equal(r2.enviados, 1, JSON.stringify(r2));
assert.equal(r2.mortos, 0, 'a inscrição morta já saiu da lista');
assert.equal((await pc1.pc('/h/push/destinos')).j.destinos.length, 1);

const doFone = recebidos.filter((x) => x.caminho === '/push/fone-a');
assert.equal(doFone.length, 2);
for (const x of doFone) {
  await conferirVapid(x.headers.authorization, `http://127.0.0.1:${PORTA_PUSH}`);
  assert.equal(x.headers['content-encoding'], 'aes128gcm');
  assert.equal(x.headers.ttl, '3600');
  assert.equal(x.headers.urgency, 'high');
}
const abertos = doFone.map((x) => JSON.parse(ece.decrypt(x.corpo, { version: 'aes128gcm', privateKey: fone.ecdh, authSecret: fone.auth }).toString('utf8')));
assert.deepEqual(abertos.map((a) => a.pc).sort(), [pc1.id, pc2.id].sort());
assert.equal(abertos.find((a) => a.pc === pc1.id).titulo, 'Conta 1: Shiny novo ✦');
console.log('ok: os 2 PCs avisam o mesmo celular, com VAPID do hub e conteúdo só o celular abre');

// o hub não aceita entregar para inscrição de outra conta, nem sem token
const celB = await entrar(`push-b${t0}@exemplo.com`);
const pcB = await novoPc(celB, 'PC de outra pessoa');
const antes = recebidos.length;
const rB = (await pcB.pc('/h/push/enviar', { itens: [{ endpoint: fone.inscricao.endpoint, corpo: Buffer.alloc(100).toString('base64url') }] })).j;
assert.equal(rB.enviados, 0);
assert.equal((await pcB.pc('/h/push/destinos')).j.destinos.length, 0);
assert.equal((await doPc('0'.repeat(64))('/h/push/destinos')).status, 401);
assert.equal((await fetch(HUB + '/h/push/destinos')).status, 401);
await espera(300);
assert.equal(recebidos.length, antes, 'nada saiu para o celular de outra conta');
console.log('ok: PC de outra conta não chega no celular');

// sair do aparelho: para de receber
assert.equal((await celA('/h/auth/sair', {})).status, 200);
assert.equal((await pc1.pc('/h/push/destinos')).j.destinos.length, 0);
console.log('ok: sair deste aparelho tira a inscrição');

servico.close();
console.log('tudo certo');
