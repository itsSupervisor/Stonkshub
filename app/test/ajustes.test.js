import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { validarAjustes, carregarAjustes, salvarAjustes, fpsAgora, contasParaRecarregar, scriptLimitarFps, PADRAO, FPS_ECONOMIA, ECONOMIA_APOS_MS, TOQUE_RECENTE_MS } from '../src/ajustes.js';

test('ajustes: só valores da lista; o resto fica no padrão', () => {
  assert.deepEqual(validarAjustes({}), PADRAO);
  const a = validarAjustes({ rodarNoFundo: 'sim', naoDormir: false, fps: 45, recarregarHoras: 2, economia: true, extra: 1 });
  assert.equal(a.rodarNoFundo, true);
  assert.equal(a.naoDormir, false);
  assert.equal(a.fps, 0);
  assert.equal(a.recarregarHoras, 2);
  assert.equal(a.economia, true);
  assert.ok(!('extra' in a));
  assert.equal(validarAjustes({ fps: '30' }).fps, 30);
});

test('ajustes: primeira vez herda o iniciarComOSistema do config; depois lê o arquivo', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ajustes-'));
  assert.equal(carregarAjustes(pasta, { iniciarComOSistema: true }).iniciarComSistema, true);
  salvarAjustes(pasta, { iniciarComSistema: false, fps: 15 });
  const a = carregarAjustes(pasta, { iniciarComOSistema: true });
  assert.equal(a.iniciarComSistema, false);
  assert.equal(a.fps, 15);
  fs.rmSync(pasta, { recursive: true, force: true });
});

test('economia: só depois de 2 min fora da tela, e só se ligada', () => {
  const agora = 10_000_000;
  const a = validarAjustes({ fps: 30, economia: true });
  assert.equal(fpsAgora(a, null, agora), 30);
  assert.equal(fpsAgora(a, agora - ECONOMIA_APOS_MS + 1000, agora), 30);
  assert.equal(fpsAgora(a, agora - ECONOMIA_APOS_MS, agora), FPS_ECONOMIA);
  assert.equal(fpsAgora({ ...a, economia: false }, agora - 3_600_000, agora), 30);
});

test('recarga automática: só jogando, pula a conta em foco e a mexida há pouco', () => {
  const agora = 50_000_000;
  const contas = [
    { id: 'a', estado: 'jogando' },
    { id: 'b', estado: 'jogando', ultimoToque: agora - 60_000 },
    { id: 'c', estado: 'jogando', ultimoToque: agora - TOQUE_RECENTE_MS - 1 },
    { id: 'd', estado: 'login' },
    { id: 'e', estado: 'outra-sessao' },
  ];
  assert.deepEqual(contasParaRecarregar(contas, { modo: 'grid', foco: 'a', agora }), ['a', 'c']);
  assert.deepEqual(contasParaRecarregar(contas, { modo: 'foco', foco: 'a', agora }), ['c']);
});

test('limite de FPS: a página desenha no máximo o alvo e volta ao normal com 0', () => {
  // Página falsa: requestAnimationFrame dispara a cada 1000/120 ms (monitor de 120 Hz).
  let t = 0;
  const filas = [];
  const janela = { requestAnimationFrame: (cb) => filas.push(cb), cancelAnimationFrame: () => {}, setTimeout };
  janela.window = janela;
  const ctx = vm.createContext(janela);
  const quadros = (ms) => {
    let n = 0;
    const loop = () => { n += 1; janela.requestAnimationFrame(loop); };
    janela.requestAnimationFrame(loop);
    for (const fim = t + ms; t < fim; t += 1000 / 120) {
      const lote = filas.splice(0);
      for (const cb of lote) cb(t);
    }
    return n;
  };
  vm.runInContext(scriptLimitarFps(30), ctx);
  const com30 = quadros(1000);
  assert.ok(com30 >= 28 && com30 <= 31, `30 fps deu ${com30}`);
  vm.runInContext(scriptLimitarFps(0), ctx); // rodar de novo só troca o alvo
  const livre = quadros(1000);
  assert.ok(livre >= 115, `sem limite deu ${livre}`);
  assert.match(scriptLimitarFps('<script>'), /alvo: 0/);
});

test('ajustes: voltar sozinho só com os minutos da lista (padrão 5)', () => {
  assert.equal(validarAjustes({}).voltarSozinhoMin, 5);
  assert.equal(validarAjustes({ voltarSozinhoMin: 10 }).voltarSozinhoMin, 10);
  assert.equal(validarAjustes({ voltarSozinhoMin: 0 }).voltarSozinhoMin, 0);
  assert.equal(validarAjustes({ voltarSozinhoMin: 7 }).voltarSozinhoMin, 5);
});
