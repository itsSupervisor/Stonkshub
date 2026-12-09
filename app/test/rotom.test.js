import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contabilizar, checarOrcamento, montarRegra, montarRadar, slotsUsados, validarOrcamento, moedaDe } from '../src/rotom.js';

const brt = (dia, hora, min = 0) => Date.UTC(2026, 11, dia, hora + 3, min);
const log = (id, status, em, extra = {}) => ({ id, status, timestamp: em, targetName: 'Key Fragment', ...extra });

test('moedas da Rotom', () => {
  assert.equal(moedaDe('gold'), 'coins');
  assert.equal(moedaDe('orb'), 'gemas');
  assert.equal(moedaDe('diamonds'), 'gemas');
});

test('compra confirmada pega o preço do disparo do mesmo anúncio', () => {
  const agora = brt(8, 20);
  const logs = [
    log('c1', 'CONFIRMADO', agora - 1000, { offerId: 77 }),
    log('d1', 'DISPARADO', agora - 5000, { offerId: 77, price: 150, qty: 2, currency: 'orb' }),
    log('d2', 'DISPARADO', agora - 4000, { offerId: 78, price: 90, qty: 1, currency: 'orb' }),
  ];
  const { livro, novas } = contabilizar(logs, null, agora);
  assert.equal(novas.length, 1);
  assert.equal(livro.gasto.gemas, 300);
  assert.equal(livro.gasto.coins, 0);
  assert.ok(livro.pendentes[78]);
  // rodar de novo com os mesmos logs não conta duas vezes
  const segunda = contabilizar(logs, livro, agora + 1000);
  assert.equal(segunda.novas.length, 0);
  assert.equal(segunda.livro.gasto.gemas, 300);
});

test('confirmado sem id usa o último disparo; recusado tira o pendente', () => {
  const agora = brt(8, 20);
  const logs = [
    log('d1', 'DISPARADO', agora - 9000, { offerId: 1, price: 1000, qty: 1, currency: 'gold' }),
    log('r1', 'RECUSADO', agora - 8000, { offerId: 1 }),
    log('d2', 'DISPARADO', agora - 3000, { offerId: 2, price: 500, qty: 3, currency: 'gold' }),
    log('c2', 'CONFIRMADO', agora - 1000, { targetName: '3x Key Fragment' }),
  ];
  const { livro } = contabilizar(logs, null, agora);
  assert.equal(livro.gasto.coins, 1500);
  assert.deepEqual(livro.pendentes, {});
});

test('reposição da loja do NPC conta em Coins', () => {
  const agora = brt(8, 20);
  const { livro } = contabilizar([log('r', 'REPOSTO', agora, { targetName: 'Ultra Ball', details: 'Loja NPC: +10 (tinha 3, abaixo de 5) · ~1.300 gold' })], null, agora);
  assert.equal(livro.gasto.coins, 1300);
});

test('o livro zera quando o dia vira às 18:00 de Brasília; compras de ontem não contam', () => {
  const ontem = brt(8, 17);
  const hoje = brt(8, 19);
  const logs = [
    log('d', 'DISPARADO', ontem - 1000, { offerId: 5, price: 100, qty: 1, currency: 'orb' }),
    log('c', 'CONFIRMADO', ontem, { offerId: 5 }),
  ];
  const a = contabilizar(logs, null, ontem + 1000);
  assert.equal(a.livro.gasto.gemas, 100);
  const b = contabilizar(logs, a.livro, hoje);
  assert.equal(b.livro.gasto.gemas, 0);
  assert.equal(b.novas.length, 0);
});

test('orçamento: desliga ao estourar, ao comprar sem orçamento e com regra numa moeda sem orçamento', () => {
  const orc = validarOrcamento({ coinsPorDia: 0, gemasPorDia: 1000 });
  const livro = (coins, gemas) => ({ gasto: { coins, gemas } });
  assert.equal(checarOrcamento(livro(0, 999), orc, [], {}).ok, true);
  assert.match(checarOrcamento(livro(0, 1000), orc, [], {}).motivo, /Gemas acabou/);
  assert.match(checarOrcamento(livro(10, 0), orc, [], {}).motivo, /sem orçamento/);
  const regraCoins = [{ active: true, targetName: 'Key Fragment', maxPriceGold: 5000, maxPriceGems: 0 }];
  assert.match(checarOrcamento(livro(0, 0), orc, regraCoins, {}).motivo, /Coins, mas o orçamento de Coins é 0/);
  assert.equal(checarOrcamento(livro(0, 0), orc, [{ ...regraCoins[0], active: false }], {}).ok, true);
  assert.match(checarOrcamento(livro(0, 0), orc, [], { snipeAnyShiny: true, maxPriceShinyGold: 100 }).motivo, /Radar Shiny/);
});

test('regra nova: teto, quantidade e orçamento', () => {
  const orc = { coinsPorDia: 0, gemasPorDia: 1000 };
  const item = { id: 51, name: 'Key Fragment', category: 'rare_loot', icon: '/assets/x.png' };
  const r = montarRegra({ tetoGemas: 180, qtd: 5 }, item, orc);
  assert.equal(r.maxPriceGems, 180);
  assert.equal(r.maxPriceDiamonds, 180);
  assert.equal(r.maxPriceGold, 0);
  assert.equal(r.maxQty, 5);
  assert.equal(r.targetType, 'item');
  assert.equal(r.active, true);
  assert.throws(() => montarRegra({ tetoGemas: 180, qtd: 6 }, item, orc), /passa do orçamento/);
  assert.throws(() => montarRegra({ tetoCoins: 10 }, item, orc), /Coins por dia é 0/);
  assert.throws(() => montarRegra({}, item, orc), /defina o teto/);
  assert.throws(() => montarRegra({ tetoGemas: 1 }, null, orc), /catálogo/);
  assert.equal(montarRegra({ tetoGemas: 1, qtd: 99 }, item, { coinsPorDia: 0, gemasPorDia: 1e6 }).maxQty, 20);
  assert.equal(montarRegra({ tetoGemas: 1 }, { ...item, icon: 'javascript:x' }, orc).icon, '');
});

test('radar e slots', () => {
  const orc = { coinsPorDia: 100000, gemasPorDia: 500 };
  const c = montarRadar({ shiny: { ligado: true, tetoGemas: 400 }, nota: { ligado: false, minima: 12 }, ignorarOutland: true }, { maxActiveSlots: 5 }, orc);
  assert.equal(c.snipeAnyShiny, true);
  assert.equal(c.maxPriceShinyGems, 400);
  assert.equal(c.snipeAnyP5, false);
  assert.equal(c.minNote, 10);
  assert.equal(c.ignoreOutland, true);
  assert.equal(c.maxActiveSlots, 5);
  assert.throws(() => montarRadar({ p5: { ligado: true } }, {}, orc), /defina um teto/);
  assert.throws(() => montarRadar({ p5: { ligado: true, tetoGemas: 600 } }, {}, orc), /passa do orçamento/);
  assert.equal(slotsUsados([{ active: true }, { active: false }], c), 2);
});
