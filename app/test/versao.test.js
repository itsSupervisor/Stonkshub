import test from 'node:test';
import assert from 'node:assert/strict';
import { compararVersoes, versaoNova, chaveDoSistema } from '../src/versao.js';

test('compara versões X.Y.Z', () => {
  assert.ok(compararVersoes('0.2.0', '0.1.9') > 0);
  assert.ok(compararVersoes('0.1.10', '0.1.9') > 0);
  assert.equal(compararVersoes('v1.0.0', '1.0.0'), 0);
  assert.ok(compararVersoes('0.1.0', '0.1.1') < 0);
  assert.equal(compararVersoes('1.0', '1.0.0'), null);
  assert.equal(compararVersoes('1.0.0-beta', '1.0.0'), null);
});

test('só avisa com versão mais nova publicada para o sistema certo', () => {
  const d = {
    windows: { url: 'https://github.com/x/y/releases/a.exe', versao: '0.2.0' },
    mac: { url: '', versao: '0.3.0' },
    linux: { url: 'http://inseguro/a.AppImage', versao: '0.3.0' },
  };
  assert.deepEqual(versaoNova(d, '0.1.0', 'win32'), { versao: '0.2.0' });
  assert.equal(versaoNova(d, '0.2.0', 'win32'), null);
  assert.equal(versaoNova(d, '0.1.0', 'darwin'), null); // sem endereço: não publicada
  assert.equal(versaoNova(d, '0.1.0', 'linux'), null); // só https
  assert.equal(versaoNova(null, '0.1.0', 'win32'), null);
  assert.equal(chaveDoSistema('darwin'), 'mac');
});
