import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vigiaShiny, lerShinys, textoShiny } from '../src/shiny.js';

// Imita o barramento da /hunt: guarda o último estado e entrega na hora a quem assina depois.
function falsaHunt() {
  const ouvintes = [];
  let ultimo = null;
  return {
    on(tipo, fn) {
      if (tipo !== 'estado') return;
      ouvintes.push(fn);
      if (ultimo) fn(ultimo);
    },
    emitir(eu) {
      ultimo = eu;
      for (const fn of ouvintes) fn(eu);
    },
  };
}

test('vigia de shiny: o que a conta já tinha não avisa; shiny novo avisa uma vez; comum novo não avisa', () => {
  const P = falsaHunt();
  globalThis.window = { __pokeidleHunt: P };
  P.emitir({ pokemons: [{ id: 1, nome: 'Numel', shiny: true }, { id: 2, nome: 'Slugma' }] });
  assert.deepEqual(vigiaShiny(), { ok: true, novos: [] });

  P.emitir({ pokemons: [{ id: 1, shiny: true }, { id: 2 }, { id: 3, nome: 'Magcargo', shiny: true, level: 120, potencia: 3, quality: 0.9124, ivs: { hp: 20, atk: 30 } }, { id: 4, nome: 'Torkoal' }] });
  const r = vigiaShiny();
  assert.equal(r.novos.length, 1);
  assert.deepEqual(r.novos[0], { id: '3', nome: 'Magcargo', level: 120, potencia: 3, qualidade: 0.9124, iv: 50 });

  // de novo o quadro inteiro (reconexão): nada novo
  P.emitir({ pokemons: [{ id: 1, shiny: true }, { id: 2 }, { id: 3, shiny: true }, { id: 4 }] });
  assert.deepEqual(vigiaShiny().novos, []);
  delete globalThis.window;
});

test('vigia de shiny: sem a /hunt não quebra', () => {
  globalThis.window = {};
  assert.deepEqual(vigiaShiny(), { ok: false, novos: [] });
  delete globalThis.window;
});

test('lerShinys limpa o que vem da página; textoShiny monta os stats', () => {
  const [pk] = lerShinys({ novos: [{ nome: '<img src=x>Magcargo\n', level: '120', potencia: 3, qualidade: 0.91245, iv: 142 }] });
  assert.equal(pk.nome, 'img src=xMagcargo');
  assert.equal(textoShiny(pk), 'Nv 120 · IV 142 · P3 · Q 0,912');
  assert.deepEqual(lerShinys({ novos: 'x' }), []);
  assert.equal(lerShinys({ novos: Array(9).fill({}) }).length, 5);
  assert.equal(textoShiny(lerShinys({ novos: [{}] })[0]), 'Shiny novo na conta.');
});
