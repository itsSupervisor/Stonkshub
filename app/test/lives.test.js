import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarLives, escolherCanais, lerPontos, planoResgate } from '../src/lives-regras.js';

const aoVivo = [
  { canal: 'Rodil', espectadores: 1851 },
  { canal: 'kennzy', espectadores: 1873 },
  { canal: 'matta', espectadores: 439 },
  { canal: 'patopapao', espectadores: 374 },
];

test('escolhe favoritos ao vivo, mantém os abertos e depois os com mais pontos', () => {
  assert.deepEqual(escolherCanais({ aoVivo, n: 2 }), ['kennzy', 'rodil']);
  assert.deepEqual(escolherCanais({ aoVivo, favoritos: ['matta', 'brtt'], n: 2 }), ['matta', 'kennzy']);
  assert.deepEqual(escolherCanais({ aoVivo, atuais: ['patopapao'], n: 2 }), ['patopapao', 'kennzy']);
  assert.deepEqual(escolherCanais({ aoVivo, pontos: { matta: 800 }, n: 2 }), ['matta', 'kennzy']);
  // o aberto que saiu do ar é trocado
  assert.deepEqual(escolherCanais({ aoVivo, atuais: ['brtt', 'matta'], n: 2 }), ['matta', 'kennzy']);
  assert.deepEqual(escolherCanais({ aoVivo, bloqueados: ['kennzy'], n: 1 }), ['rodil']);
  assert.deepEqual(escolherCanais({ aoVivo: [{ canal: 'x"><', espectadores: 9 }], n: 2 }), []);
});

test('lê os pontos como a Twitch e a Kick mostram', () => {
  assert.equal(lerPontos('1.234'), 1234);
  assert.equal(lerPontos('1,2 mil'), 1200);
  assert.equal(lerPontos('12,5K'), 12500);
  assert.equal(lerPontos('1.2K'), 1200);
  assert.equal(lerPontos('980'), 980);
  assert.equal(lerPontos('1,234'), 1234);
  assert.equal(lerPontos(''), null);
});

const regras = (resgate, extra = {}) => validarLives({ ligado: true, resgate, ...extra });
const recompensas = [
  { tipo: 'xp', titulo: 'Bônus +15% XP PokeIdle', custo: 300 },
  { tipo: 'captura', titulo: 'Bônus de +15% Capture Boost', custo: 500 },
  { tipo: 'shiny', titulo: 'Bônus de +15% Shiny Boost', custo: 1000 },
];

test('resgate: shiny primeiro, espera juntar as horas escolhidas, não gasta em tipo menor enquanto espera', () => {
  const r = regras({ shiny: { ligado: true, horas: 3 }, xp: { ligado: true, horas: 1 } });
  assert.deepEqual(planoResgate({ regras: r, recompensas, pontos: 3200 }), { tipo: 'shiny', horas: 3, custo: 3000, titulo: 'Bônus de +15% Shiny Boost' });
  const espera = planoResgate({ regras: r, recompensas, pontos: 2000 });
  assert.equal(espera.esperando, true);
  assert.equal(espera.falta, 1000);
  // shiny guardado (upar ganhou): passa para o XP
  assert.equal(planoResgate({ regras: r, recompensas, pontos: 400, guardarShiny: true }).tipo, 'xp');
  // nada ligado
  assert.equal(planoResgate({ regras: regras({}), recompensas, pontos: 99999 }), null);
  assert.equal(planoResgate({ regras: r, recompensas, pontos: null }), null);
});

test('validação das lives', () => {
  const r = validarLives({ ligado: true, twitch: { canais: 99, favoritos: 'Rodil, matta x"><' }, resgate: { shiny: { ligado: true, horas: 7 } } });
  assert.equal(r.twitch.canais, 2); // a Twitch só conta 2 canais assistidos ao mesmo tempo
  assert.deepEqual(r.twitch.favoritos, ['rodil', 'matta']);
  assert.equal(r.resgate.shiny.horas, 1);
  assert.equal(r.resgate.xp.ligado, false);
  assert.equal(validarLives({}).ligado, false);
});
