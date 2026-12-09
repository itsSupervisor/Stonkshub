import test from 'node:test';
import assert from 'node:assert/strict';
import { podeAtualizarSozinho, esperaAteAHora } from '../src/atualizador.js';

test('atualiza sozinho só no instalado do Windows e no AppImage do Linux', () => {
  assert.equal(podeAtualizarSozinho({ empacotado: true, plataforma: 'win32' }), true);
  assert.equal(podeAtualizarSozinho({ empacotado: true, plataforma: 'linux', appImage: '/home/a/S.AppImage' }), true);
  assert.equal(podeAtualizarSozinho({ empacotado: true, plataforma: 'linux' }), false);
  assert.equal(podeAtualizarSozinho({ empacotado: true, plataforma: 'darwin' }), false);
  assert.equal(podeAtualizarSozinho({ empacotado: false, plataforma: 'win32' }), false);
});

test('instala na próxima 5h', () => {
  const H = 3600000;
  assert.equal(esperaAteAHora(new Date(2026, 11, 9, 3, 0, 0)), 2 * H);
  assert.equal(esperaAteAHora(new Date(2026, 11, 9, 5, 0, 0)), 24 * H);
  assert.equal(esperaAteAHora(new Date(2026, 11, 9, 23, 30, 0)), 5.5 * H);
});
