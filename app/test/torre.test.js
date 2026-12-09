import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarTorre, estadoDoDia, deveSubirTorre, resultadoDaTorre, custoDaTorre, nomeDoAlvo, TENTATIVAS_POR_DIA } from '../src/torre.js';
import { scriptSubirTorre } from '../src/acoes-jogo.js';

// 18:00 de Brasília = 21:00 UTC
const virada = Date.UTC(2026, 11, 9, 21, 0, 0);
const min = 60_000;

test('validarTorre: padrão desligado, só alvos do jogo e minutos inteiros', () => {
  assert.deepEqual(validarTorre({}), { ligada: false, alvo: 10, minutosDepois: 5 });
  assert.deepEqual(validarTorre({ ligada: true, alvo: 100, minutosDepois: 30 }), { ligada: true, alvo: 100, minutosDepois: 30 });
  assert.equal(validarTorre({ alvo: 70 }).alvo, 10);
  assert.equal(validarTorre({ alvo: '20' }).alvo, 20);
  assert.equal(validarTorre({ ligada: 'sim' }).ligada, false);
  assert.equal(validarTorre({ minutosDepois: -1 }).minutosDepois, 5);
  assert.equal(validarTorre({ minutosDepois: 2.5 }).minutosDepois, 5);
  assert.equal(validarTorre(null).ligada, false);
});

test('custo: 1 token a cada 10 andares, 10 para a torre inteira', () => {
  assert.equal(custoDaTorre(10), 1);
  assert.equal(custoDaTorre(60), 6);
  assert.equal(custoDaTorre(100), 10);
  assert.equal(custoDaTorre(70), null);
  assert.equal(nomeDoAlvo(100), 'a torre inteira');
  assert.equal(nomeDoAlvo(20), 'o andar 20');
});

test('deveSubirTorre: só depois da virada + minutos, uma vez por dia, nunca perto da próxima virada', () => {
  const regras = validarTorre({ ligada: true, alvo: 10, minutosDepois: 15 });
  const base = { regras, jogando: true };
  const est = (agora, extra = {}) => ({ ...estadoDoDia(null, agora), ...extra });
  assert.equal(deveSubirTorre({ ...base, estado: est(virada + 10 * min), agora: virada + 10 * min }), false, 'cedo demais');
  assert.equal(deveSubirTorre({ ...base, estado: est(virada + 16 * min), agora: virada + 16 * min }), true);
  assert.equal(deveSubirTorre({ ...base, regras: { ...regras, ligada: false }, estado: est(virada + 16 * min), agora: virada + 16 * min }), false);
  assert.equal(deveSubirTorre({ ...base, jogando: false, estado: est(virada + 16 * min), agora: virada + 16 * min }), false);
  assert.equal(deveSubirTorre({ ...base, ocupadaComOutraCoisa: true, estado: est(virada + 16 * min), agora: virada + 16 * min }), false);
  assert.equal(deveSubirTorre({ ...base, estado: est(virada + 16 * min, { feito: true }), agora: virada + 16 * min }), false, 'já feito hoje');
  assert.equal(deveSubirTorre({ ...base, estado: est(virada + 16 * min, { tentativas: TENTATIVAS_POR_DIA }), agora: virada + 16 * min }), false);
  const t = virada + 60 * min;
  assert.equal(deveSubirTorre({ ...base, estado: est(t, { tentativas: 1, ultimaEm: t - 5 * min }), agora: t }), false, 'espera entre tentativas');
  assert.equal(deveSubirTorre({ ...base, estado: est(t, { tentativas: 1, ultimaEm: t - 11 * min }), agora: t }), true);
  const quase = virada + 24 * 60 * min - 20 * min; // 17:40 do dia seguinte
  assert.equal(deveSubirTorre({ ...base, estado: est(quase), agora: quase }), false, 'perto da virada');
});

test('estadoDoDia: o feito de ontem não vale hoje', () => {
  const ontem = estadoDoDia({ dia: 0, feito: true }, virada - 60 * min);
  ontem.feito = true;
  const hoje = estadoDoDia(ontem, virada + 60 * min);
  assert.equal(hoje.feito, false);
  assert.equal(hoje.tentativas, 0);
  assert.equal(estadoDoDia({ ...hoje, feito: true }, virada + 120 * min).feito, true);
});

test('resultadoDaTorre: o que cada resposta do jogo significa', () => {
  assert.deepEqual(resultadoDaTorre({ ok: true }), { feito: true, motivo: 'subindo', aviso: null });
  assert.equal(resultadoDaTorre({ ok: false, motivo: 'usada' }).feito, true);
  assert.equal(resultadoDaTorre({ ok: false, motivo: 'curso' }).motivo, 'subindo');
  const t = resultadoDaTorre({ ok: false, motivo: 'tokens' });
  assert.equal(t.feito, true);
  assert.match(t.aviso[0], /Boss Tokens/);
  assert.equal(resultadoDaTorre({ ok: false, motivo: 'fechada' }).feito, false);
  assert.deepEqual(resultadoDaTorre(null), { feito: false, motivo: 'sem resposta', aviso: null });
});

test('scriptSubirTorre: só monta para andares do jogo', () => {
  assert.match(scriptSubirTorre(20), /\(20\)$/);
  assert.throws(() => scriptSubirTorre(70), /andar inválido/);
  assert.throws(() => scriptSubirTorre('10; alert(1)'), /andar inválido/);
});
