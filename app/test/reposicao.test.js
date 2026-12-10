import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarReposicao, gastoReposicaoHoje, contabilizar, REPOSICAO_PADRAO } from '../src/rotom.js';

test('reposição: vazio vira o padrão, desligada', () => {
  const r = validarReposicao({});
  assert.equal(r.enabled, false);
  assert.equal(r.limiteDia, REPOSICAO_PADRAO.limiteDia);
  assert.deepEqual(r.grupos.revive, { ativo: true, id: 206, min: 10, alvo: 50 });
});

test('reposição: item de outro grupo ou inválido volta ao padrão; alvo nunca abaixo do mínimo', () => {
  const r = validarReposicao({ grupos: { pocao: { id: 206, min: 80, alvo: 20 }, bola: { id: 2, min: '-5', alvo: 'abc' } } });
  assert.equal(r.grupos.pocao.id, 203);
  assert.equal(r.grupos.pocao.alvo, 80);
  assert.equal(r.grupos.bola.id, 2);
  assert.equal(r.grupos.bola.min, 200);
  assert.equal(r.grupos.bola.alvo, 1000);
});

test('reposição: ligar exige teto do dia e um item marcado', () => {
  assert.throws(() => validarReposicao({ enabled: true, limiteDia: 0 }), /por dia/);
  const nada = { bola: { ativo: false }, pocao: { ativo: false }, revive: { ativo: false } };
  assert.throws(() => validarReposicao({ enabled: true, limiteDia: 1000, grupos: nada }), /pelo menos um/);
  assert.equal(validarReposicao({ enabled: true, limiteDia: '1000' }).enabled, true);
  assert.equal(validarReposicao({ enabled: 'true', limiteDia: 1000 }).enabled, false); // só o booleano liga
});

test('reposição: gasto do dia sai dos logs REPOSTO e não some com o corte da lista', () => {
  const agora = Date.now();
  const logs = Array.from({ length: 120 }, (_, i) => ({ id: `r${i}`, timestamp: agora - 1000 + i, targetName: 'Max Revive', status: 'REPOSTO', details: 'Loja NPC: +1 · ~2.500 gold' }));
  const { livro } = contabilizar(logs, null, agora);
  assert.equal(livro.compras.length, 100);
  assert.equal(gastoReposicaoHoje(livro), 300000);
  assert.equal(gastoReposicaoHoje(null), 0);
});
