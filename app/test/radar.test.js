import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contabilizarRadar, validarCompraRadar, validarReposicaoRadar, aplicarNoRadar, precisaGravar, conflitoPokemon, escolhaVazia } from '../src/radar.js';
import { livroVazio } from '../src/rotom.js';
import { diaDasCotas } from '../src/automacao.js';

const agora = Date.UTC(2026, 11, 8, 23, 0); // 20:00 em Brasília, depois da virada das 18:00
const orc = { coinsPorDia: 100_000, gemasPorDia: 500 };

test('soma no mesmo livro as compras do Radar (Mercado e loja), sem contar duas vezes', () => {
  const s = {
    registro: [
      { em: agora - 60_000, acao: 'comprado', nome: 'Gible', preco: 200, m: 'g' },
      { em: agora - 50_000, acao: 'não comprou', nome: 'Dratini', preco: 300, m: 'g' },
      { em: agora - 40_000, acao: 'pedido', nome: 'Gible', preco: 200, m: 'g' },
      { em: agora - 3 * 3600_000, acao: 'comprado', nome: 'Velho', preco: 999, m: 'c' }, // antes da virada: outro dia
    ],
    lojaCatalogo: [{ kind: 'ball', id: 3, nome: 'Ultra Ball', preco: 120 }],
    reabastecerEstado: { compras: [{ nome: 'Ultra Ball', qtd: 50, tinha: 10, em: agora - 30_000 }] },
  };
  const { livro, novas } = contabilizarRadar(s, livroVazio(diaDasCotas(agora)));
  assert.equal(novas.length, 2);
  assert.deepEqual(livro.gasto, { coins: 6000, gemas: 200 });
  const de_novo = contabilizarRadar(s, livro);
  assert.equal(de_novo.novas.length, 0);
  assert.deepEqual(de_novo.livro.gasto, { coins: 6000, gemas: 200 });
});

test('compra de Pokémon do Radar: precisa de orçamento e de preço máximo dentro dele', () => {
  assert.throws(() => validarCompraRadar({ ligado: true, moeda: 'c', precoMax: 10 }, { coinsPorDia: 0, gemasPorDia: 9 }), /orçamento de Coins/);
  assert.throws(() => validarCompraRadar({ ligado: true, moeda: 'g' }, orc), /preço máximo/);
  assert.throws(() => validarCompraRadar({ ligado: true, moeda: 'g', precoMax: 600 }, orc), /passa do orçamento/);
  const c = validarCompraRadar({ ligado: true, moeda: 'g', precoMax: 300, vereditoMin: 'hack', especies: 'Gible, Dratini' }, orc);
  assert.equal(c.vereditoMin, 'otimo');
  assert.equal(c.gastoDia, 500);
  assert.deepEqual(c.especies, ['Gible', 'Dratini']);
  assert.equal(validarCompraRadar({ ligado: false }, { coinsPorDia: 0, gemasPorDia: 0 }).ligado, false);
});

test('reposição do Radar: só itens da loja, alvo ≥ mínimo', () => {
  const loja = [{ kind: 'ball', id: 3, nome: 'Ultra Ball', preco: 120 }];
  const r = validarReposicaoRadar({ ligado: true, regras: [{ kind: 'ball', id: '3', minimo: 100, alvo: 50 }, { kind: 'ball', id: 99, minimo: 1, alvo: 2 }] }, orc, loja);
  assert.deepEqual(r.regras, [{ kind: 'ball', id: 3, nome: 'Ultra Ball', minimo: 100, alvo: 100 }]);
  assert.throws(() => validarReposicaoRadar({ ligado: true, regras: [] }, orc, loja), /pelo menos um item/);
});

test('o Radar recebe só o que sobra do orçamento e trava quando acaba', () => {
  const escolha = { compra: validarCompraRadar({ ligado: true, moeda: 'g', precoMax: 300, gastoDia: 400 }, orc), reposicao: { ligado: true, reservaCoins: 5000, regras: [{ kind: 'ball', id: 3, nome: 'Ultra Ball', minimo: 10, alvo: 100 }] } };
  const livro = { ...livroVazio(1), gasto: { coins: 90_000, gemas: 250 } };
  const a = aplicarNoRadar({ escolha, regrasRadar: { alertas: { ligado: true } }, orcamento: orc, livro, saldoCoins: 1_000_000 });
  assert.equal(a.regras.alertas.ligado, true); // mantém o resto
  assert.equal(a.regras.compra.ligado, true);
  assert.equal(a.regras.compra.precoMax, 250);
  assert.equal(a.regras.compra.gastoDia, 250);
  assert.equal(a.regras.compraItensLigado, false);
  assert.equal(a.reabastecer.reservaCoins, 990_000); // só 10.000 Coins livres para a reposição
  // acabou: trava tudo
  const fim = aplicarNoRadar({ escolha, orcamento: orc, livro: { ...livro, gasto: { coins: 100_000, gemas: 500 } }, saldoCoins: 1_000_000 });
  assert.equal(fim.regras.compra.ligado, false);
  assert.equal(fim.reabastecer.ligado, false);
  assert.equal(aplicarNoRadar({ escolha, orcamento: orc, livro, saldoCoins: 1e6, travar: true }).regras.travado, true);
  // sem saldo conhecido, a reposição não liga
  assert.equal(aplicarNoRadar({ escolha, orcamento: orc, livro, saldoCoins: undefined }).reabastecer.ligado, false);
});

test('só regrava quando muda algo que importa; Rotom e Radar não compram Pokémon juntos', () => {
  const novo = aplicarNoRadar({ escolha: escolhaVazia(), orcamento: orc, livro: livroVazio(1), saldoCoins: 50_000 });
  assert.equal(precisaGravar({}, novo), true);
  assert.equal(precisaGravar({ regras: novo.regras, reabastecer: novo.reabastecer }, novo), false);
  assert.equal(precisaGravar({ regras: novo.regras, reabastecer: { ...novo.reabastecer, reservaCoins: novo.reabastecer.reservaCoins + 500 } }, novo), false);
  assert.equal(conflitoPokemon({ snipeAnyShiny: true }, { ligado: true }), true);
  assert.equal(conflitoPokemon({ snipeAnyShiny: true }, { ligado: false }), false);
});
