import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { podeAtualizarSozinho, iniciarAtualizador } from '../src/atualizador.js';

test('atualiza pelo launcher só no instalado do Windows e no AppImage do Linux', () => {
  assert.equal(podeAtualizarSozinho({ empacotado: true, plataforma: 'win32' }), true);
  assert.equal(podeAtualizarSozinho({ empacotado: true, plataforma: 'linux', appImage: '/home/a/S.AppImage' }), true);
  assert.equal(podeAtualizarSozinho({ empacotado: true, plataforma: 'linux' }), false);
  assert.equal(podeAtualizarSozinho({ empacotado: true, plataforma: 'darwin' }), false);
  assert.equal(podeAtualizarSozinho({ empacotado: false, plataforma: 'win32' }), false);
});

test('baixa e avisa, mas só instala com o clique', () => {
  const falso = new EventEmitter();
  let instalou = 0;
  falso.checkForUpdates = async () => {};
  falso.quitAndInstall = () => instalou++;
  const avisos = [];
  const estados = [];
  const a = iniciarAtualizador({ autoUpdater: falso, avisar: (v) => avisos.push(v), registrar: () => {}, aoMudar: (e) => estados.push(e.fase) });
  clearInterval(a.intervalo);
  assert.equal(falso.autoInstallOnAppQuit, false);
  assert.equal(a.instalar(), false); // nada baixado ainda
  falso.emit('update-available', { version: '0.1.1' });
  falso.emit('download-progress', { percent: 42.4 });
  assert.equal(a.estado().porcento, 42);
  falso.emit('update-downloaded', { version: '0.1.1' });
  falso.emit('update-downloaded', { version: '0.1.1' }); // repetido: avisa uma vez só
  assert.deepEqual(avisos, ['0.1.1']);
  assert.equal(a.estado().fase, 'pronta');
  assert.equal(instalou, 0); // não instala sozinho
  assert.equal(a.instalar(), true);
  assert.equal(instalou, 1);
});
