// Celular → hub → launcher real (classe Hub + painel Express) → celular, contra o hub local (npm run dev).
// Confere a cifra com número único: pedido normal passa, pedido repetido e caminho malicioso não.
// Uso: node test/fluxo-real.mjs <arquivo-de-log-do-wrangler>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { iniciarPainel } from '../../app/src/painel.js';
import { Hub, novoSegredoInterno } from '../../app/src/hub.js';

const HUB = 'http://127.0.0.1:8790';
const LOG = process.argv[2];
vm.runInThisContext(fs.readFileSync(new URL('../../app/public/cripto.js', import.meta.url), 'utf8'));
const C = globalThis.StonksCripto;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

let cookie = '';
async function cel(caminho, corpo) {
  const r = await fetch(HUB + caminho, {
    method: corpo === undefined ? 'GET' : 'POST',
    headers: { 'X-Painel': '1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  return { status: r.status, j: await r.json().catch(() => ({})) };
}
async function codigoDoLog(email) {
  const marca = 'código de ' + email + ': ';
  for (let i = 0; i < 50; i++) {
    await espera(200);
    const t = fs.readFileSync(LOG, 'utf8');
    const k = t.lastIndexOf(marca);
    if (k >= 0) return t.slice(k + marca.length, k + marca.length + 6);
  }
  throw new Error('código não apareceu no log');
}

// launcher de teste
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxo-real-'));
const segredoInterno = novoSegredoInterno();
let acoes = 0;
const servidor = iniciarPainel({
  config: { painel: { host: '127.0.0.1', porta: 8798, senha: novoSegredoInterno() } },
  pastaDados: pasta,
  pastaPublica: path.resolve('../app/public'),
  estadoGeral: () => ({ agora: new Date().toISOString(), contas: [], atividade: [] }),
  executarAcao: async () => ({ ok: true, n: ++acoes }),
  salvarRegras: () => ({}), listarAreas: async () => [], sniper: {}, acaoLives: async () => ({}),
  push: { chavePublica: null, resumo: () => ({}), inscrever() {}, sair() {}, enviar: async () => 0 },
  segredoInterno,
});
const painelPronto = new Promise((ok) => servidor.once('listening', ok));
const hub = new Hub({ url: HUB, pastaDados: pasta, portaPainel: 8798, segredoInterno, painelPronto, registrar: () => {} });

// conta + código de vínculo
const email = `real${Date.now()}@teste.dev`;
assert.equal((await cel('/h/auth/codigo', { email })).status, 200);
assert.equal((await cel('/h/auth/verificar', { email, codigo: await codigoDoLog(email) })).status, 200);
const { codigo } = (await cel('/h/pcs/codigo', {})).j;
const r = await hub.vincular(codigo, 'PC real de teste');
const v = C.lerVinculo(new URL(r.link).hash);
assert.ok(v, 'link do QR válido');
const chave = await C.importarChave(v.bytes);
for (let i = 0; i < 30 && hub.estado !== 'conectado'; i++) await espera(200);
assert.equal(hub.estado, 'conectado');

async function pedir(obj, msgPronta) {
  const msg = msgPronta || (await C.cifrar(chave, C.ctxPedido(v.launcherId), obj));
  const x = await cel(`/h/r/${v.launcherId}`, { msg });
  if (x.status !== 200) return { hub: x.status, msg };
  return { resp: await C.decifrar(chave, C.ctxResposta(v.launcherId), x.j.msg), msg };
}

const n1 = C.novoNonce();
const a = await pedir({ metodo: 'POST', caminho: '/api/contas/c1/pausar', corpo: {}, n: n1, t: Date.now() });
assert.equal(a.resp.status, 200);
assert.equal(a.resp.n, n1);
assert.equal(acoes, 1);
console.log('ok: pedido cifrado chegou no painel do PC e a resposta voltou com o mesmo número');

const b = await pedir(null, a.msg); // o hub (ou alguém no meio) repete a mesma mensagem
assert.equal(b.resp.status, 409);
assert.equal(acoes, 1, 'ação repetida não roda de novo');
console.log('ok: mensagem repetida é recusada pelo PC');

const velho = await pedir({ metodo: 'GET', caminho: '/api/estado', n: C.novoNonce(), t: Date.now() - 60 * 60_000 });
assert.equal(velho.resp.status, 409);
console.log('ok: pedido com hora velha é recusado');

const fora = await pedir({ metodo: 'POST', caminho: '/api/%2e%2e/api/login', corpo: { senha: 'x' }, n: C.novoNonce(), t: Date.now() });
assert.equal(fora.resp.status, 403);
console.log('ok: caminho com pontos codificados não chega no login');

// resposta do PC usada como pedido não abre (direção no dado autenticado)
const respostaComoPedido = await C.cifrar(chave, C.ctxResposta(v.launcherId), { metodo: 'GET', caminho: '/api/estado', n: C.novoNonce(), t: Date.now() });
const c = await cel(`/h/r/${v.launcherId}`, { msg: respostaComoPedido });
assert.equal(c.status, 504, 'o PC ignora o que não abre com a direção certa');
console.log('ok: mensagem na direção errada é ignorada');

hub.encerrar();
servidor.close();
console.log('TUDO OK');
process.exit(0);
