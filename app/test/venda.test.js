import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarVenda, decidirVenda, itemDoAnuncio, scriptLerVenda, scriptAnunciar, REGRAS_VENDA_PADRAO } from '../src/venda.js';
import { validarRegras } from '../src/automacao.js';

const BOSS = 70000;
const CHAVE = 70011;
const regras = (itens, extra = {}) => validarVenda({ vendaLigada: true, vendaItens: itens, ...extra });
const oferta = (id, preco, extra = {}) => ({ id, preco, qtd: 10, moeda: 'orb', estado: 'aberto', ...extra });

test('venda começa desligada, cada item também', () => {
  assert.equal(REGRAS_VENDA_PADRAO.vendaLigada, false);
  const r = validarRegras({});
  assert.equal(r.vendaLigada, false);
  assert.deepEqual(r.vendaItens, {});
  assert.equal(decidirVenda({ inventario: { [BOSS]: 50 } }, r).tipo, 'nada');
});

test('validação: sem preço mínimo o item não vende; números dentro dos limites; item desconhecido sai', () => {
  const r = validarVenda({ vendaLigada: true, vendaItens: { [BOSS]: { ativo: true, minimo: '' }, [CHAVE]: { ativo: true, minimo: '150', guardar: '-2', lote: '5' }, 123: { ativo: true, minimo: 1 } }, vendaMaxAnuncios: 99, vendaACadaMinutos: 1 });
  assert.equal(r.vendaItens[BOSS].ativo, false);
  assert.deepEqual(r.vendaItens[CHAVE], { ativo: true, guardar: 0, minimo: 150, lote: 5 });
  assert.equal(r.vendaItens[123], undefined);
  assert.equal(r.vendaMaxAnuncios, 15);
  assert.equal(r.vendaACadaMinutos, 5);
  assert.equal(validarVenda({ vendaLigada: 'sim' }).vendaLigada, false);
});

test('anuncia o que passa do guardar, 1 Gema abaixo do mais barato dos outros', () => {
  const r = regras({ [BOSS]: { ativo: true, minimo: 5, guardar: 10 } });
  const p = decidirVenda({ inventario: { [BOSS]: 30 }, meus: [], ofertas: { [BOSS]: [oferta(1, 9), oferta(2, 8), oferta(3, 7, { moeda: 'gold' })] } }, r);
  assert.equal(p.tipo, 'anunciar');
  assert.deepEqual([p.itemId, p.qtd, p.preco, p.menorDosOutros], [BOSS, 20, 7, 8]);
});

test('nunca abaixo do mínimo; sem anúncio para comparar não chuta preço', () => {
  const r = regras({ [BOSS]: { ativo: true, minimo: 8 } });
  const barato = decidirVenda({ inventario: { [BOSS]: 30 }, meus: [], ofertas: { [BOSS]: [oferta(1, 8)] } }, r);
  assert.equal(barato.tipo, 'nada');
  assert.match(barato.motivo, /abaixo do seu mínimo/);
  const vazio = decidirVenda({ inventario: { [BOSS]: 30 }, meus: [], ofertas: { [BOSS]: [] } }, r);
  assert.equal(vazio.tipo, 'nada');
  assert.match(vazio.motivo, /ninguém vendendo/);
  assert.equal(decidirVenda({ inventario: { [BOSS]: 30 }, meus: [], ofertas: { [BOSS]: null } }, r).tipo, 'nada');
});

test('lote, item já à venda, limite de anúncios e o próprio anúncio fora da comparação', () => {
  const r = regras({ [BOSS]: { ativo: true, minimo: 5, lote: 4 }, [CHAVE]: { ativo: true, minimo: 100 } }, { vendaMaxAnuncios: 2 });
  const lido = { inventario: { [BOSS]: 30, [CHAVE]: 3 }, meus: [], ofertas: { [BOSS]: [oferta(1, 9)], [CHAVE]: [oferta(5, 180)] } };
  assert.equal(decidirVenda(lido, r).qtd, 4);
  // Boss Token já à venda → passa para a Chave; o meu anúncio (id 9, mais barato) não conta como "dos outros"
  const meus = [{ id: 9, itemId: BOSS, preco: 6, estado: 'aberto' }];
  const p = decidirVenda({ ...lido, meus, ofertas: { ...lido.ofertas, [CHAVE]: [oferta(5, 180), oferta(9, 6)] } }, r);
  assert.deepEqual([p.itemId, p.preco], [CHAVE, 179]);
  // Limite de anúncios abertos
  const cheio = decidirVenda({ ...lido, meus: [{ id: 1, itemId: 1 }, { id: 2, itemId: 2 }] }, r);
  assert.equal(cheio.tipo, 'nada');
  assert.match(cheio.motivo, /limite é 2/);
});

test('itemDoAnuncio aceita os formatos do jogo', () => {
  assert.equal(itemDoAnuncio({ itemId: 70000 }), 70000);
  assert.equal(itemDoAnuncio({ item: { id: '70011' } }), 70011);
  assert.equal(itemDoAnuncio({ ficha: { itemId: 70013 } }), 70013);
  assert.equal(itemDoAnuncio({ pokemonId: 5 }), null);
});

test('os scripts da página só levam números', () => {
  assert.match(scriptLerVenda(['70000', 70011]), /\(\[70000,70011\]\)$/);
  const s = scriptAnunciar({ itemId: '70000', qtd: 3.7, preco: '8', nome: '"><b>' });
  assert.match(s, /\(\{"itemId":70000,"qtd":3,"preco":8\}\)$/);
  assert.doesNotMatch(s, /<b>/);
  new Function(s); // é JavaScript válido
});
