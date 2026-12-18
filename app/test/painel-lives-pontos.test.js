import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Carrega public/lives.js num contexto com os ajudantes do painel.
function carregar() {
  const ctx = {
    fmt: (n) => (n == null ? '—' : Number(n).toLocaleString('pt-BR')),
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    Map,
    Set,
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../public/lives.js', import.meta.url), 'utf8') + '\nthis.somarPontosLives = somarPontosLives; this.quadroPontosLives = quadroPontosLives;', ctx);
  return ctx;
}

const contas = [
  { id: 'conta1', nome: 'Supervisor', lives: { pontos: { twitch: { kennzy: 9000, rodil: 3000 }, kick: { axt: 2000, vazio: 0 } }, slots: [{ plataforma: 'kick', canal: 'denissnider' }, { plataforma: 'twitch', canal: 'kennzy' }] } },
  { id: 'conta2', nome: 'Cara<TI>', lives: { pontos: { twitch: { Kennzy: 100 }, kick: { axt: 300, denissnider: 50 } }, slots: [] } },
];

test('soma total, por plataforma, por conta e live por live', () => {
  const { somarPontosLives } = carregar();
  const s = somarPontosLives(contas);
  assert.equal(s.total, 14450);
  assert.equal(s.porPlat.twitch, 12100);
  assert.equal(s.porPlat.kick, 2350);
  assert.equal(s.porConta.conta1, 14000);
  assert.equal(s.porConta.conta2, 450);
  const kennzy = s.linhas.find((l) => l.plataforma === 'twitch' && l.canal.toLowerCase() === 'kennzy');
  assert.equal(kennzy.total, 9100);
  assert.equal(kennzy.aberta, true);
  assert.equal(s.linhas[0].canal, 'kennzy');
  assert.ok(!s.linhas.some((l) => l.canal === 'vazio'), 'canal sem pontos e fechado não aparece');
  assert.ok(s.linhas.some((l) => l.canal === 'denissnider'), 'live aberta aparece mesmo com poucos pontos');
});

test('quadro escapa nomes e mostra o total', () => {
  const { quadroPontosLives } = carregar();
  const html = quadroPontosLives(contas);
  assert.ok(html.includes('Cara&lt;TI&gt;'));
  assert.ok(!html.includes('Cara<TI>'));
  assert.ok(html.includes((14450).toLocaleString('pt-BR')));
});
