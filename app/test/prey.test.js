import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decidirPrey, livroDoDia } from '../src/prey.js';
import { validarRegras } from '../src/automacao.js';

const custos = { pokemon: 1e6, bonus: 1e6, estrelas: 1e6 };
const op = (pokeId, valor, extra = {}) => ({ pokeId, nome: `P${pokeId}`, liberada: true, valor, ganhoNaHunt: 0.2, passa: false, ...extra });
const cartela = (extra = {}) => ({ i: 0, bloqueada: false, lista: [1, 2, 3], pk: null, bonus: 'dano', est: 4, custos, analise: { opcoes: [op(1, 100), op(2, 300), op(3, 900, { liberada: false })] }, ...extra });
const regras = (extra = {}) => validarRegras({ preyLigado: true, ...extra });

test('Prey desligado não faz nada', () => {
  assert.equal(decidirPrey({ cartelas: [cartela({ bonus: null })] }, validarRegras({}), null).tipo, 'nada');
});

test('Prey: roletada grátis primeiro, a cartela 2 bloqueada fica de fora', () => {
  const p = decidirPrey({ cartelas: [cartela({ bonus: null }), cartela({ i: 1, bloqueada: true, bonus: null })] }, regras(), null);
  assert.deepEqual([p.tipo, p.cartela], ['gratis', 0]);
  const so2 = decidirPrey({ cartelas: [cartela({ pk: 2 }), cartela({ i: 1, bloqueada: true, bonus: null })] }, regras(), null);
  assert.equal(so2.tipo, 'nada');
});

test('Prey: escolhe a opção liberada que rende mais', () => {
  const p = decidirPrey({ cartelas: [cartela()] }, regras(), null);
  assert.deepEqual([p.tipo, p.pk], ['escolher', 2]);
});

test('Prey: sem pagas, escolhe mesmo com poucas estrelas', () => {
  const p = decidirPrey({ gold: 1e9, cartelas: [cartela({ est: 1 })] }, regras(), null);
  assert.deepEqual([p.tipo, p.pk], ['escolher', 2]);
});

test('Prey: pagas roletam as estrelas antes de escolher, dentro do teto', () => {
  const r = regras({ preyPagas: true, preyTetoDia: 3e6, preyMetaEstrelas: 4 });
  const p = decidirPrey({ gold: 1e9, cartelas: [cartela({ est: 2 })] }, r, livroDoDia(null, 'd'));
  assert.deepEqual([p.tipo, p.cat, p.custo], ['roletar', 'estrelas', 1e6]);
  const cheio = decidirPrey({ gold: 1e9, cartelas: [cartela({ est: 2, custos: { ...custos, estrelas: 4e6 } })] }, r, { dia: 'd', gasto: 0 });
  assert.deepEqual([cheio.tipo, cheio.pk], ['escolher', 2]);
  const gastou = decidirPrey({ gold: 1e9, cartelas: [cartela({ est: 2 })] }, r, { dia: 'd', gasto: 2.5e6 });
  assert.equal(gastou.tipo, 'escolher');
});

test('Prey: sem Coins não roleta', () => {
  const r = regras({ preyPagas: true, preyTetoDia: 10e6 });
  const p = decidirPrey({ gold: 10, cartelas: [cartela({ est: 1 })] }, r, null);
  assert.equal(p.tipo, 'escolher');
});

test('Prey: bônus que não mexe no XP é roletado; lista sem hunt liberada também', () => {
  const r = regras({ preyPagas: true, preyTetoDia: 10e6 });
  const semXp = cartela({ bonus: 'captura', analise: { opcoes: [op(1, 100, { ganhoNaHunt: 0 }), op(2, 300, { ganhoNaHunt: 0 })] } });
  assert.equal(decidirPrey({ gold: 1e9, cartelas: [semXp] }, r, null).cat, 'bonus');
  const travada = cartela({ analise: { opcoes: [op(1, 0, { liberada: false })] } });
  assert.equal(decidirPrey({ gold: 1e9, cartelas: [travada] }, r, null).cat, 'pokemon');
  assert.equal(decidirPrey({ gold: 1e9, cartelas: [travada] }, regras(), null).tipo, 'nada');
});

test('Prey: já escolhida, só roleta o que melhora a opção escolhida', () => {
  const r = regras({ preyPagas: true, preyTetoDia: 10e6, preyMetaEstrelas: 3 });
  assert.equal(decidirPrey({ gold: 1e9, cartelas: [cartela({ pk: 1, est: 3 })] }, r, null).tipo, 'nada');
  assert.equal(decidirPrey({ gold: 1e9, cartelas: [cartela({ pk: 1, est: 2 })] }, r, null).cat, 'estrelas');
});

test('Prey: as regras salvas não deixam paga sem teto', () => {
  assert.equal(validarRegras({ preyPagas: true }).preyPagas, false);
  assert.equal(validarRegras({ preyPagas: true, preyTetoDia: 5e6 }).preyPagas, true);
  assert.equal(validarRegras({ preyMetaEstrelas: 9 }).preyMetaEstrelas, 5);
  assert.deepEqual(livroDoDia({ dia: 'a', gasto: 5 }, 'b'), { dia: 'b', gasto: 0, roletadas: 0 });
});

test('Prey para shiny: a regra vale só xp ou shiny, e a leitura pede a conta de shiny/h', async () => {
  assert.equal(validarRegras({}).preyObjetivo, 'xp');
  assert.equal(validarRegras({ preyObjetivo: 'shiny' }).preyObjetivo, 'shiny');
  assert.equal(validarRegras({ preyObjetivo: 'ouro' }).preyObjetivo, 'xp');
  const { scriptLerPrey } = await import('../src/acoes-jogo.js');
  assert.ok(scriptLerPrey(true, 'shiny').endsWith('(true, "shiny")'));
  assert.ok(scriptLerPrey(true).endsWith('(true, "xp")'));
  assert.ok(scriptLerPrey(true, 'qualquer').endsWith('(true, "xp")'));
  // A escolha é a mesma (a opção que mais rende na métrica lida); o motivo diz que é para shiny.
  const p = decidirPrey({ cartelas: [cartela()] }, regras({ preyObjetivo: 'shiny' }), null);
  assert.deepEqual([p.tipo, p.pk], ['escolher', 2]);
  assert.match(p.motivo, /mais shiny/);
});
