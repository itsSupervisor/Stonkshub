// Teste de ponta a ponta contra o hub local (npm run dev). Uso: node test/ponta-a-ponta.mjs <arquivo-de-log-do-wrangler>
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { codigoTotp } from '../src/totp.js';

const HUB = 'http://127.0.0.1:8790';
const LOG = process.argv[2];
vm.runInThisContext(fs.readFileSync(new URL('../../app/public/cripto.js', import.meta.url), 'utf8'));
const C = globalThis.StonksCripto;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function cliente() {
  let cookie = '';
  return async (caminho, corpo, metodo) => {
    const r = await fetch(HUB + caminho, {
      method: metodo || (corpo === undefined ? 'GET' : 'POST'),
      headers: { 'X-Painel': '1', 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/140', ...(cookie ? { Cookie: cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: r.status, j: await r.json().catch(() => ({})) };
  };
}
async function codigoDoLog(email) {
  const marca = 'código de ' + email + ': ';
  for (let i = 0; i < 50; i++) {
    await espera(200);
    const texto = fs.readFileSync(LOG, 'utf8');
    const i = texto.lastIndexOf(marca);
    if (i >= 0) return texto.slice(i + marca.length, i + marca.length + 6);
  }
  throw new Error('código não apareceu no log');
}

const email = `e2e${Date.now()}@exemplo.com`;
const cel = cliente();

// e-mail → código; errado conta tentativa; certo cria a conta e a sessão
assert.equal((await cel('/h/auth/codigo', { email })).status, 200);
assert.equal((await cel('/h/auth/codigo', { email })).status, 429, 'segundo pedido em menos de 1 min é barrado');
const cod = await codigoDoLog(email);
assert.equal((await cel('/h/auth/verificar', { email, codigo: cod === '000000' ? '111111' : '000000' })).status, 401);
assert.equal((await cel('/h/eu')).status, 401);
const v = await cel('/h/auth/verificar', { email, codigo: cod });
assert.equal(v.status, 200, JSON.stringify(v.j));
assert.equal((await cel('/h/auth/verificar', { email, codigo: cod })).status, 401, 'código não vale duas vezes');
let eu = (await cel('/h/eu')).j;
assert.equal(eu.email, email);
assert.equal(eu.aparelhos[0].nome, 'Chrome no Android');
assert.equal(eu.doisFatores, false);
console.log('ok: login por código no e-mail');

// liga o 2 fatores
const ini = (await cel('/h/2fa/iniciar', {})).j;
assert.match(ini.qr, /^<svg/);
assert.equal((await cel('/h/2fa/ativar', { codigo: '000000' })).status, 400);
const at = (await cel('/h/2fa/ativar', { codigo: await codigoTotp(ini.segredo) })).j;
assert.equal(at.recuperacao.length, 8);
eu = (await cel('/h/eu')).j;
assert.equal(eu.doisFatores, true);
console.log('ok: 2 fatores ligado, 8 códigos de recuperação');

// outro aparelho: e-mail + código + 2º fator
const pc2 = cliente();
await espera(61_000); // limite de 1 código por minuto
assert.equal((await pc2('/h/auth/codigo', { email })).status, 200);
const v2 = (await pc2('/h/auth/verificar', { email, codigo: await codigoDoLog(email) })).j;
assert.equal(v2.precisa2fa, true);
assert.equal((await pc2('/h/eu')).status, 401, 'sem o 2º fator não entra');
assert.equal((await pc2('/h/auth/2fa', { desafio: v2.desafio, codigo: '123456' })).status, 401);
assert.equal((await pc2('/h/auth/2fa', { desafio: v2.desafio, codigo: at.recuperacao[0] })).status, 200);
assert.equal((await pc2('/h/eu')).j.recuperacaoRestantes, 7);
// o mesmo código de recuperação não vale de novo, nem para desligar o 2FA
assert.equal((await pc2('/h/2fa/desligar', { codigo: at.recuperacao[0] })).status, 400);
// novos códigos pedem o código do app
assert.equal((await pc2('/h/2fa/recuperacao', { codigo: at.recuperacao[1] })).status, 400);
console.log('ok: 2º aparelho entrou com código de recuperação (que não vale de novo)');

// vincula um PC (launcher) e conecta o WebSocket
const { codigo: cv } = (await cel('/h/pcs/codigo', {})).j;
assert.match(cv, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
const reg = await fetch(HUB + '/h/pcs/registrar', { method: 'POST', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: cv.toLowerCase(), nome: 'PC do escritório' }) }).then((r) => r.json());
assert.match(reg.launcherId, /^pc[a-f0-9]{16}$/);
const reg2 = await fetch(HUB + '/h/pcs/registrar', { method: 'POST', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: cv }) });
assert.equal(reg2.status, 401, 'código de vínculo só vale uma vez');

const bytes = C.gerarChave();
const chave = await C.importarChave(bytes);
const ws = new WebSocket(HUB.replace('http', 'ws') + '/h/pcs/ws', ['stonks', reg.token]);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = async (ev) => {
  const { id, msg } = JSON.parse(ev.data);
  const pedido = await C.decifrar(chave, C.ctxPedido(reg.launcherId), msg);
  ws.send(JSON.stringify({ id, msg: await C.cifrar(chave, C.ctxResposta(reg.launcherId), { status: 200, corpo: { eco: pedido.caminho }, n: pedido.n }) }));
};
eu = (await cel('/h/eu')).j;
assert.equal(eu.pcs[0].online, true);

const n = C.novoNonce();
const pedido = await C.cifrar(chave, C.ctxPedido(reg.launcherId), { caminho: '/api/estado', metodo: 'GET', n, t: Date.now() });
const r = (await cel(`/h/r/${reg.launcherId}`, { msg: pedido })).j;
assert.deepEqual(await C.decifrar(chave, C.ctxResposta(reg.launcherId), r.msg), { status: 200, corpo: { eco: '/api/estado' }, n });
// uma resposta não passa por pedido (direção no dado autenticado)
await assert.rejects(C.decifrar(chave, C.ctxPedido(reg.launcherId), r.msg));
console.log('ok: celular → hub → PC → hub → celular, cifrado de ponta a ponta');

// outra conta não fala com este PC
const intruso = cliente();
await intruso('/h/auth/codigo', { email: 'intruso' + email });
await intruso('/h/auth/verificar', { email: 'intruso' + email, codigo: await codigoDoLog('intruso' + email) });
assert.equal((await intruso(`/h/r/${reg.launcherId}`, { msg: pedido })).status, 404);
console.log('ok: outra conta não alcança o PC');

// tira um aparelho e remove o PC
const outro = (await cel('/h/eu')).j.aparelhos.find((a) => !a.este);
await cel(`/h/aparelhos/${outro.id}/sair`, {});
assert.equal((await pc2('/h/eu')).status, 401);
await cel(`/h/pcs/${reg.launcherId}/remover`, {});
await espera(300);
assert.equal(ws.readyState, WebSocket.CLOSED);
const depois = await cel(`/h/r/${reg.launcherId}`, { msg: pedido });
assert.equal(depois.status, 404);
assert.equal(depois.j.pcRemovido, true);
// PC removido que tenta voltar recebe 4001 (o launcher se desvincula sozinho)
const volta = new WebSocket(HUB.replace('http', 'ws') + '/h/pcs/ws', ['stonks', reg.token]);
const codigoFechou = await new Promise((res) => { volta.onclose = (ev) => res(ev.code); volta.onerror = () => {}; });
assert.equal(codigoFechou, 4001);
console.log('ok: aparelho desconectado e PC removido (e avisado com 4001)');
await cel('/h/auth/sair', {});
assert.equal((await cel('/h/eu')).status, 401);
console.log('TUDO OK');
