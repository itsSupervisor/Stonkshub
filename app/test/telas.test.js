import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularTelas, CABECALHO, LEITURAS_BAIXO, LEITURAS_FAIXA } from '../src/layout.js';

const area = { x: 8, y: 124, w: 1584, h: 828 };
const dentro = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

test('grid: leituras ao lado, o jogo fica dentro do cartão e abaixo do cabeçalho', () => {
  const t = calcularTelas({ ids: ['a', 'b', 'c', 'd'], modo: 'grid', foco: null, area, espaco: 16 });
  assert.equal(t.length, 4);
  for (const x of t) {
    assert.equal(x.leituras, 'lado');
    assert.ok(dentro(x.jogo, x.celula));
    assert.equal(x.jogo.y, x.celula.y + CABECALHO);
    assert.equal(x.jogo.width, x.celula.width - 2 - x.tamanho);
  }
  assert.ok(t[1].celula.x - (t[0].celula.x + t[0].celula.width) >= 16);
});

test('colunas: leituras embaixo; foco: faixa só na principal', () => {
  const c = calcularTelas({ ids: ['a', 'b', 'c', 'd'], modo: 'colunas', foco: null, area });
  for (const x of c) {
    assert.equal(x.leituras, 'baixo');
    assert.equal(x.jogo.height, x.celula.height - CABECALHO - 1 - LEITURAS_BAIXO);
  }
  const f = calcularTelas({ ids: ['a', 'b', 'c'], modo: 'foco', foco: 'b', area });
  assert.equal(f.find((x) => x.id === 'b').leituras, 'faixa');
  assert.equal(f.find((x) => x.id === 'b').tamanho, LEITURAS_FAIXA);
  assert.equal(f.find((x) => x.id === 'a').leituras, null);
});

test('janela pequena: nada fica com tamanho negativo', () => {
  const t = calcularTelas({ ids: ['a', 'b', 'c', 'd'], modo: 'grid', foco: null, area: { x: 0, y: 0, w: 300, h: 120 } });
  for (const x of t) assert.ok(x.jogo.width >= 0 && x.jogo.height >= 0);
});
