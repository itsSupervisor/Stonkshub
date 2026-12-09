import test from 'node:test';
import assert from 'node:assert/strict';
import { montarNotificacao, deveEnviar } from '../src/push.js';

test('aberta em outro lugar vira notificação com decisão', () => {
  const n = montarNotificacao({ conta: 'conta1', nomeConta: 'Conta 1', titulo: 'Aberta em outro lugar', mensagem: 'Escolha', estado: 'outra-sessao' });
  assert.equal(n.titulo, 'Conta 1: Aberta em outro lugar');
  assert.equal(n.url, '/app/?decisao=conta1');
  assert.deepEqual(n.acoes.map((a) => a.action), ['jogar-aqui', 'pausar']);
  assert.equal(n.acoes[0].title, 'Voltar ao launcher');
  assert.equal(n.acoes[1].title, 'Deixar onde está');
  assert.equal(n.insistente, true);
  assert.equal(n.tag, 'conta1:decisao');
});

test('aviso comum não traz botões e corta texto longo', () => {
  const n = montarNotificacao({ conta: 'conta2', titulo: 'Desconectado', mensagem: 'x'.repeat(500), estado: 'desconectado' });
  assert.equal(n.titulo, 'Desconectado');
  assert.equal(n.url, '/app/');
  assert.deepEqual(n.acoes, []);
  assert.equal(n.insistente, false);
  assert.equal(n.corpo.length, 240);
  const g = montarNotificacao({ titulo: 'Geral', mensagem: 'oi' });
  assert.equal(g.tag, 'geral:Geral');
  assert.equal(g.conta, null);
});

test('o mesmo aviso não repete em menos de 10 minutos, a não ser urgente', () => {
  const ultimos = new Map([['c:t', 1_000_000]]);
  assert.equal(deveEnviar(ultimos, 'c:t', 1_000_000 + 60_000), false);
  assert.equal(deveEnviar(ultimos, 'c:t', 1_000_000 + 10 * 60_000), true);
  assert.equal(deveEnviar(ultimos, 'outro', 1_000_000), true);
  assert.equal(deveEnviar(ultimos, 'c:t', 1_000_000, true), true);
});
