import test from 'node:test';
import assert from 'node:assert/strict';
import { limparLinha, validarMonitor, validarTunel, arquivoAutostartLinux, desktopAutostartLinux } from '../src/operacao.js';
import path from 'node:path';

test('log nunca grava a senha do painel nem o cookie de sessão', () => {
  const t = limparLinha('login com SenhaSecreta123 e cookie sessao=0123456789abcdef0123', ['SenhaSecreta123']);
  assert.equal(t.includes('SenhaSecreta123'), false);
  assert.equal(t.includes('0123456789abcdef'), false);
  assert.match(t, /\*\*\*/);
  // segredos curtos demais são ignorados (não estragam o texto)
  assert.equal(limparLinha('abc def', ['abc']), 'abc def');
});

test('monitor externo: só https, minutos entre 1 e 60', () => {
  assert.equal(validarMonitor(null), null);
  assert.equal(validarMonitor({}), null);
  assert.deepEqual(validarMonitor({ url: 'https://hc-ping.com/abc-123/' }), { url: 'https://hc-ping.com/abc-123', minutos: 5 });
  assert.equal(validarMonitor({ url: 'https://hc-ping.com/x', minutos: 500 }).minutos, 60);
  assert.equal(validarMonitor({ url: 'https://hc-ping.com/x', minutos: 0 }).minutos, 5);
  assert.throws(() => validarMonitor({ url: 'http://hc-ping.com/x' }), /https/);
});

test('túnel: sem nome fica desligado; nome só com letras, números e hífen', () => {
  assert.equal(validarTunel(null), null);
  assert.equal(validarTunel({ nome: '' }), null);
  const t = validarTunel({ nome: 'stonkshub' }, { LOCALAPPDATA: 'C:/L', USERPROFILE: 'C:/U' });
  assert.equal(t.nome, 'stonkshub');
  assert.ok(t.exe.split(String.fromCharCode(92)).join('/').endsWith('C:/L/cloudflared/cloudflared.exe'));
  assert.ok(t.configuracao.split(String.fromCharCode(92)).join('/').endsWith('C:/U/.cloudflared/config.yml'));
  assert.throws(() => validarTunel({ nome: 'x; rm -rf' }), /hífen/);
});

test('Linux: início automático por ~/.config/autostart, com Exec seguro', () => {
  const barra = (s) => s.split(path.sep).join('/');
  assert.equal(barra(arquivoAutostartLinux({ HOME: '/home/ana' })), '/home/ana/.config/autostart/stonkshub.desktop');
  assert.equal(barra(arquivoAutostartLinux({ HOME: '/home/ana', XDG_CONFIG_HOME: '/x' })), '/x/autostart/stonkshub.desktop');
  const d = desktopAutostartLinux({ exe: '/home/ana/Apps/StonksHUB 0.1.0.AppImage', args: ['--oculto'] });
  assert.ok(d.startsWith('[Desktop Entry]\n'));
  assert.ok(d.includes('\nExec="/home/ana/Apps/StonksHUB 0.1.0.AppImage" --oculto\n'));
  // aspas, crase e $ no caminho são escapados: não viram comando
  const mau = desktopAutostartLinux({ exe: '/tmp/a"b`c$d' });
  assert.ok(mau.includes('\nExec="/tmp/a\\"b\\`c\\$d"\n'), mau);
});
