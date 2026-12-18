import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { somarLeitura, marcarReset, diaBrasilia, diasParaPainel, livroVazio, scriptResetSessao } from '../src/dropsDia.js';

const T = (iso) => Date.parse(iso);
const ler = (drops, shiny) => ({ estado: 'jogando', drops, shiny });

test('dia de Brasília vira às 03:00 UTC', () => {
  assert.equal(diaBrasilia(T('2026-12-18T02:59:00Z')), '2026-12-17');
  assert.equal(diaBrasilia(T('2026-12-18T03:00:00Z')), '2026-12-18');
});

test('soma só o que subiu e não conta de novo', () => {
  let { livro, virouDia } = somarLeitura(livroVazio(), ler({ 'Boss Token': 3 }, { vistos: 1, capturados: 0 }), T('2026-12-17T15:00:00Z'));
  assert.equal(virouDia, false, 'livro novo não zera a sessão no meio do dia');
  ({ livro } = somarLeitura(livro, ler({ 'Boss Token': 5 }, { vistos: 1, capturados: 1 }), T('2026-12-17T16:00:00Z')));
  ({ livro } = somarLeitura(livro, ler({ 'Boss Token': 5 }, { vistos: 1, capturados: 1 }), T('2026-12-17T16:01:00Z')));
  assert.deepEqual(livro.dias['2026-12-17'].drops, { 'Boss Token': 5, 'Shiny visto': 1, 'Shiny capturado': 1 });
});

test('item que some da tela não vira reset falso', () => {
  let { livro } = somarLeitura(livroVazio(), ler({ 'Boss Token': 10 }), T('2026-12-17T15:00:00Z'));
  ({ livro } = somarLeitura(livro, ler({}), T('2026-12-17T15:01:00Z')));
  ({ livro } = somarLeitura(livro, ler({ 'Boss Token': 11 }), T('2026-12-17T15:02:00Z')));
  assert.equal(livro.dias['2026-12-17'].drops['Boss Token'], 11);
});

test('reset na mão (contador desce) soma o valor novo', () => {
  let { livro } = somarLeitura(livroVazio(), ler({ 'Boss Token': 10 }), T('2026-12-17T15:00:00Z'));
  ({ livro } = somarLeitura(livro, ler({ 'Boss Token': 2 }), T('2026-12-17T15:05:00Z')));
  assert.equal(livro.dias['2026-12-17'].drops['Boss Token'], 12);
});

test('meia-noite: o resto vai para o dia que acabou, pede reset e o dia novo começa do zero', () => {
  let { livro } = somarLeitura(livroVazio(), ler({ 'Boss Token': 4 }), T('2026-12-18T02:50:00Z'));
  let r = somarLeitura(livro, ler({ 'Boss Token': 6 }), T('2026-12-18T03:00:30Z'));
  livro = r.livro;
  assert.equal(r.virouDia, true);
  assert.equal(livro.dias['2026-12-17'].drops['Boss Token'], 6);
  marcarReset(livro, true, T('2026-12-18T03:00:31Z'));
  r = somarLeitura(livro, ler({ 'Boss Token': 1 }), T('2026-12-18T04:00:00Z'));
  assert.equal(r.virouDia, false, 'não zera de novo no mesmo dia');
  assert.equal(r.livro.dias['2026-12-18'].drops['Boss Token'], 1);
  assert.equal(r.livro.dias['2026-12-17'].drops['Boss Token'], 6);
});

test('reset que falha tenta de novo até 3 vezes', () => {
  let { livro } = somarLeitura(livroVazio(), ler({}), T('2026-12-18T02:50:00Z'));
  let r = somarLeitura(livro, ler({}), T('2026-12-18T03:01:00Z'));
  let tentativas = 0;
  while (r.virouDia && tentativas < 10) {
    tentativas++;
    marcarReset(r.livro, false, T('2026-12-18T03:02:00Z'));
    r = somarLeitura(r.livro, ler({}), T('2026-12-18T03:03:00Z'));
  }
  assert.equal(tentativas, 3);
});

test('fora do jogo não soma nada', () => {
  const { livro } = somarLeitura(livroVazio(), { estado: 'outra-sessao', drops: { 'Boss Token': 9 } }, T('2026-12-17T15:00:00Z'));
  assert.deepEqual(livro.dias, {});
});

test('painel recebe do mais novo para o mais velho', () => {
  const livro = { ...livroVazio(), dias: { '2026-12-16': { drops: { a: 1 } }, '2026-12-17': { drops: { a: 2 } } } };
  assert.deepEqual(diasParaPainel(livro).map((d) => d.dia), ['2026-12-17', '2026-12-16']);
});

test('script do reset é JavaScript válido', () => {
  assert.doesNotThrow(() => new vm.Script(scriptResetSessao()));
});

function carregarPainel() {
  const ctx = {
    fmt: (n) => (n == null ? '—' : Number(n).toLocaleString('pt-BR')),
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    Map,
    Set,
    Date,
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../public/drops-dia.js', import.meta.url), 'utf8') + '\nthis.somarDropsPorDia = somarDropsPorDia; this.quadroDropsDia = quadroDropsDia;', ctx);
  return ctx;
}

test('painel soma as contas por dia e escapa os nomes', () => {
  const { somarDropsPorDia, quadroDropsDia } = carregarPainel();
  const contas = [
    { id: 'c1', nome: 'Super<visor>', dropsPorDia: [{ dia: '2026-12-17', drops: { 'Boss Token': 5 } }, { dia: '2026-12-16', drops: { 'Boss Token': 2 } }] },
    { id: 'c2', nome: 'CaraTI', dropsPorDia: [{ dia: '2026-12-17', drops: { 'Boss Token': 3, 'Shiny visto': 1 } }] },
  ];
  const dias = somarDropsPorDia(contas);
  assert.equal(dias[0].dia, '2026-12-17');
  assert.equal(dias[0].total['Boss Token'], 8);
  assert.equal(dias[0].total['Shiny visto'], 1);
  assert.equal(dias[1].total['Boss Token'], 2);
  const html = quadroDropsDia(contas, Date.parse('2026-12-17T15:00:00Z'));
  assert.ok(html.includes('Hoje · 17/12'));
  assert.ok(html.includes('Ontem · 16/12'));
  assert.ok(html.includes('Super&lt;visor&gt;'));
  assert.ok(!html.includes('Super<visor>'));
});
