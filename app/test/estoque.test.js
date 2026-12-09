import test from 'node:test';
import assert from 'node:assert/strict';
import { minimosEstoque, avaliarEstoque, novoEstoqueBaixo } from '../src/estoque.js';

test('mínimos do config, com padrão', () => {
  assert.deepEqual(minimosEstoque(undefined), { pocoes: 100, revives: 20 });
  assert.deepEqual(minimosEstoque({ pocoes: 50, revives: 'x' }), { pocoes: 50, revives: 20 });
  assert.deepEqual(minimosEstoque({ pocoes: 0, revives: 0 }), { pocoes: 0, revives: 0 });
});

test('estoque baixo com folga para não avisar de novo', () => {
  const min = { pocoes: 100, revives: 20 };
  const a = avaliarEstoque({ pocoes: 464, revives: 654 }, min);
  assert.equal(a.baixo, false);
  const b = avaliarEstoque({ pocoes: 38, revives: 654 }, min, a);
  assert.equal(b.pocoesBaixo, true);
  assert.match(b.resumo, /38 poções/);
  assert.equal(novoEstoqueBaixo(a, b), true);
  // repôs um pouco, mas ainda dentro da folga (menos de 120): continua baixo, não avisa de novo
  const c = avaliarEstoque({ pocoes: 110, revives: 654 }, min, b);
  assert.equal(c.pocoesBaixo, true);
  assert.equal(novoEstoqueBaixo(b, c), false);
  const d = avaliarEstoque({ pocoes: 130, revives: 654 }, min, c);
  assert.equal(d.baixo, false);
  // mínimo 0 desliga o aviso; sem leitura, nada
  assert.equal(avaliarEstoque({ pocoes: 0, revives: 0 }, { pocoes: 0, revives: 0 }).baixo, false);
  assert.equal(avaliarEstoque(null, min), null);
  assert.equal(avaliarEstoque({ pocoes: null, revives: 3 }, min).resumo, 'Restam 3 revives. Reponha pela loja do jogo.');
});
