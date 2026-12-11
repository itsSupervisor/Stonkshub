import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { validarAjustes, PADRAO, MODOS_JOGO } from '../src/ajustes.js';
import { scriptModoDoJogo } from '../src/acoes-jogo.js';

test('modo do jogo: só normal, economia ou ultra; o padrão é não mexer', () => {
  assert.equal(PADRAO.modoJogo, '');
  assert.deepEqual(MODOS_JOGO, ['normal', 'economia', 'ultra']);
  assert.equal(validarAjustes({ modoJogo: 'ultra' }).modoJogo, 'ultra');
  assert.equal(validarAjustes({ modoJogo: 'turbo' }).modoJogo, '');
  assert.equal(validarAjustes({ modoJogo: 'turbo' }, { ...PADRAO, modoJogo: 'economia' }).modoJogo, 'economia');
});

test('modo do jogo: o script é JS válido e recusa modo desconhecido', () => {
  for (const m of MODOS_JOGO) new vm.Script(scriptModoDoJogo(m));
  assert.throws(() => scriptModoDoJogo('x'));
  assert.throws(() => scriptModoDoJogo("'); alert(1); ('"));
});

test('modo do jogo: o script não abre as Configurações se o jogo já está no modo pedido', async () => {
  const ls = { 'cfg-economia': '0', 'cfg-ultra': '1' };
  let cliques = 0;
  const ctx = {
    localStorage: { getItem: (k) => ls[k] ?? null },
    document: { getElementById: () => ({ click: () => cliques++ }) },
    setTimeout,
  };
  const r = await vm.runInNewContext(scriptModoDoJogo('ultra'), ctx);
  assert.deepEqual({ ...r }, { ok: true, mudou: false, modo: 'ultra' });
  assert.equal(cliques, 0);
});

test('modo do jogo: diz quando o jogo guardou o Ultra mas não abriu a tela do Ultra', async () => {
  const ls = { 'cfg-economia': '0', 'cfg-ultra': '1' };
  const classes = new Set();
  const ctx = {
    localStorage: { getItem: (k) => ls[k] ?? null },
    document: { getElementById: () => ({ click: () => {} }), documentElement: { classList: { contains: (c) => classes.has(c) } } },
    setTimeout,
  };
  const fora = await vm.runInNewContext(scriptModoDoJogo('ultra'), ctx);
  assert.equal(fora.ok, true);
  assert.match(fora.foraDaTela, /não abriu a tela do Ultra/);
  classes.add('modo-ultra');
  const dentro = await vm.runInNewContext(scriptModoDoJogo('ultra'), ctx);
  assert.equal(dentro.foraDaTela, undefined);
});
