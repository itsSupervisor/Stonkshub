import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decidir, validarRegras, podeTrocar, estaNaHunt, escolherHunt, objetivoDaHunt, melhorOutland,
  diaDasCotas, minutosAteVirada, REGRAS_PADRAO,
} from '../src/automacao.js';

// 08/12/2026: 18:00 de Brasília = 21:00 UTC.
const brt = (dia, hora, min = 0) => Date.UTC(2026, 11, dia, hora + 3, min);

test('estaNaHunt confere nome e número da Outland', () => {
  const pupitar3 = { estado: 'jogando', hunt: { nome: 'Ancient Pupitar', nivel: 150, outland: 3 } };
  assert.equal(estaNaHunt(pupitar3, { regiao: 'outland', outland: 3, slug: 'ancient_pupitar' }), true);
  assert.equal(estaNaHunt(pupitar3, { regiao: 'outland', outland: 13, slug: 'ancient_pupitar' }), false);
  assert.equal(estaNaHunt(pupitar3, { regiao: 'outland', outland: 3, slug: 'ancient_dragonite' }), false);
  assert.equal(estaNaHunt({ hunt: { nome: 'Numel', nivel: 500, outland: null } }, { regiao: 'hoenn', slug: 'numel_hoenn' }), true);
});

test('o dia das cotas vira às 18:00 de Brasília', () => {
  assert.equal(diaDasCotas(brt(8, 17, 59)), diaDasCotas(brt(7, 18, 0)));
  assert.notEqual(diaDasCotas(brt(8, 18, 0)), diaDasCotas(brt(8, 17, 59)));
  assert.equal(Math.round(minutosAteVirada(brt(8, 16, 0))), 120);
  assert.equal(Math.round(minutosAteVirada(brt(8, 19, 0))), 23 * 60);
});

test('melhor Outland pelo nível do treinador', () => {
  assert.equal(melhorOutland(910), 3);
  assert.equal(melhorOutland(1000), 4);
  assert.equal(melhorOutland(3600), 13);
  assert.equal(melhorOutland(70000), 40);
});

const regras = (extra = {}) => validarRegras({ ativa: true, modo: 'trocar', ...extra });
const leitura = (nivel, evento = null, estado = 'jogando') => ({ estado, treinador: { nivel }, evento });
const evento = (bonusXp, restaSegundos = 3600 * 24) => ({ bonusXp, bonusFarm: 0, restaSegundos });
const ctx = (extra = {}) => ({ agora: brt(8, 12), uso: {}, ...extra });

test('bônus de evento acima do mínimo → upar; sem bônus → o padrão', () => {
  assert.equal(decidir(leitura(4000, evento(500)), regras(), ctx()).alvo, 'upar');
  assert.equal(decidir(leitura(4000), regras(), ctx()).alvo, 'farm');
  assert.equal(decidir(leitura(4000, evento(50)), regras({ bonusEventoMinimo: 100 }), ctx()).alvo, 'farm');
  assert.equal(decidir(leitura(4000), regras({ padrao: 'ouro' }), ctx()).alvo, 'ouro');
});

test('bônus total da /hunt também manda upar', () => {
  const r = regras({ bonusEventoMinimo: 0, bonusTotalMinimo: 300 });
  assert.equal(decidir(leitura(4000), r, ctx({ bonusXp: { treinador: 4.5, pokemon: 1 } })).alvo, 'upar'); // +350%
  assert.equal(decidir(leitura(4000), r, ctx({ bonusXp: { treinador: 3.5, pokemon: 1 } })).alvo, 'farm'); // +250%
  // usa o XP do pokémon quando o filtro manda
  const rp = regras({ bonusEventoMinimo: 0, bonusTotalMinimo: 300, uparXpDo: 'pokemon' });
  assert.equal(decidir(leitura(4000), rp, ctx({ bonusXp: { treinador: 9, pokemon: 2 } })).alvo, 'farm');
});

test('não vai upar se o evento está acabando', () => {
  assert.equal(decidir(leitura(4000, evento(500, 10 * 60)), regras({ minutosMinimosDeEvento: 15 }), ctx()).alvo, 'farm');
});

test('parar de upar no nível alvo', () => {
  assert.equal(decidir(leitura(3600, evento(500)), regras({ pararDeUparNoNivel: 3500 }), ctx()).alvo, 'farm');
  assert.equal(decidir(leitura(3400, evento(500)), regras({ pararDeUparNoNivel: 3500 }), ctx()).alvo, 'upar');
  assert.equal(decidir(leitura(3600), regras({ pararDeUparNoNivel: 3500, padrao: 'upar' }), ctx()).alvo, 'farm');
});

test('cota de upar cumprida: "bônus manda" upa mesmo assim, "cota manda" não', () => {
  const usou = ctx({ uso: { upar: 120 } });
  assert.equal(decidir(leitura(4000, evento(500)), regras({ horasUpar: 2, bonusAlemDaCota: 'bonus' }), usou).alvo, 'upar');
  assert.equal(decidir(leitura(4000, evento(500)), regras({ horasUpar: 2, bonusAlemDaCota: 'cota' }), usou).alvo, 'farm');
});

test('estratégia de upar sem bônus', () => {
  // guardar: espera o bônus; só upa quando o que falta da cota encosta na virada do dia
  const guardar = regras({ horasUpar: 3, estrategiaUpar: 'guardar' });
  assert.equal(decidir(leitura(4000), guardar, ctx({ agora: brt(8, 12) })).alvo, 'farm');
  assert.equal(decidir(leitura(4000), guardar, ctx({ agora: brt(8, 15, 30) })).alvo, 'upar');
  assert.equal(decidir(leitura(4000), guardar, ctx({ agora: brt(8, 16, 30), uso: { upar: 120 } })).alvo, 'farm'); // falta 1 h, vira em 1,5 h
  // primeiro: upa logo até cumprir
  const primeiro = regras({ horasUpar: 3, estrategiaUpar: 'primeiro' });
  assert.equal(decidir(leitura(4000), primeiro, ctx()).alvo, 'upar');
  assert.equal(decidir(leitura(4000), primeiro, ctx({ uso: { upar: 180 } })).alvo, 'farm');
  // intercalar: mantém a proporção (6 h de 24 = 1/4 do tempo)
  const inter = regras({ horasUpar: 6, estrategiaUpar: 'intercalar' });
  const seisHorasDepois = brt(9, 0); // 6 h depois da virada das 18:00
  assert.equal(decidir(leitura(4000), inter, ctx({ agora: seisHorasDepois, uso: { upar: 60 } })).alvo, 'upar');
  assert.equal(decidir(leitura(4000), inter, ctx({ agora: seisHorasDepois, uso: { upar: 120 } })).alvo, 'farm');
});

test('cotas de farm e de ouro: vai para a que falta mais', () => {
  const r = regras({ horasFarm: 4, horasOuro: 2, padrao: 'upar' });
  assert.equal(decidir(leitura(4000), r, ctx()).alvo, 'farm');
  assert.equal(decidir(leitura(4000), r, ctx({ uso: { farm: 200 } })).alvo, 'ouro');
  assert.equal(decidir(leitura(4000), r, ctx({ uso: { farm: 240, ouro: 120 } })).alvo, 'upar');
});

test('não mexe com automação desligada ou conta fora do jogo', () => {
  assert.equal(decidir(leitura(4000, evento(500)), { ...REGRAS_PADRAO }, ctx()).alvo, null);
  assert.equal(decidir(leitura(4000, evento(500), 'outra-sessao'), regras(), ctx()).alvo, null);
});

const ranking = {
  melhores: {
    xpTreinador: { slug: 'numel_hoenn', nome: 'Numel', regiao: 'hoenn' },
    xpPokemon: { slug: 'ancient_larvitar', nome: 'Ancient Larvitar', regiao: 'outland' },
    ouro: { slug: 'meowth_kanto', nome: 'Meowth', regiao: 'kanto' },
    outland: { slug: 'ancient_pupitar', nome: 'Ancient Pupitar', regiao: 'outland' },
  },
};

test('escolherHunt usa o ranking da /hunt', () => {
  const r = regras();
  assert.deepEqual(escolherHunt('upar', ranking, 4000, r), { regiao: 'hoenn', slug: 'numel_hoenn', nome: 'Numel' });
  assert.deepEqual(escolherHunt('farm', ranking, 3600, r), { regiao: 'outland', slug: 'ancient_pupitar', nome: 'Ancient Pupitar', outland: 13 });
  assert.equal(escolherHunt('ouro', ranking, 4000, r).slug, 'meowth_kanto');
  assert.equal(escolherHunt('upar', ranking, 3600, regras({ uparXpDo: 'pokemon' })).outland, 13);
  assert.equal(escolherHunt('upar', null, 4000, r), null);
  // slug estranho vindo da página não passa
  assert.equal(escolherHunt('ouro', { melhores: { ouro: { slug: 'x"><b>', regiao: 'kanto' } } }, 1, r), null);
});

test('objetivoDaHunt diz em que objetivo a conta está', () => {
  const hunts = { upar: { regiao: 'hoenn', slug: 'numel_hoenn' } };
  assert.equal(objetivoDaHunt({ hunt: { nome: 'Numel', outland: null } }, hunts), 'upar');
  assert.equal(objetivoDaHunt({ hunt: { nome: 'Ancient Pupitar', outland: 3 } }, hunts), 'farm');
  assert.equal(objetivoDaHunt({ hunt: { nome: 'Pidgey', outland: null } }, hunts), null);
});

test('intervalo mínimo entre trocas', () => {
  const r = regras({ intervaloMinimoMinutos: 10 });
  assert.equal(podeTrocar({ ultimaTrocaEm: null, agora: 0, regras: r }), true);
  assert.equal(podeTrocar({ ultimaTrocaEm: 0, agora: 9 * 60_000, regras: r }), false);
  assert.equal(podeTrocar({ ultimaTrocaEm: 0, agora: 10 * 60_000, regras: r }), true);
});

test('validação dos filtros recusa valores estranhos', () => {
  assert.throws(() => validarRegras({ horasUpar: 12, horasFarm: 12, horasOuro: 1 }), /mais de 24 horas/);
  const r = validarRegras({ ativa: 'sim', modo: 'qualquer', intervaloMinimoMinutos: 0, extra: 1, padrao: 'dormir', horasUpar: -3, estrategiaUpar: 'x' });
  assert.equal(r.ativa, false);
  assert.equal(r.modo, 'avisar');
  assert.equal(r.intervaloMinimoMinutos, 2);
  assert.equal(r.padrao, 'farm');
  assert.equal(r.horasUpar, 0);
  assert.equal(r.estrategiaUpar, 'guardar');
  assert.equal('extra' in r, false);
});

test('bônus de shiny manda caçar shiny; quem ganha do evento de XP é o filtro', () => {
  const tw = { mult: 1.15, restaMin: 50 };
  assert.equal(decidir(leitura(4000), regras(), ctx({ bonusShiny: tw })).alvo, 'shiny');
  assert.equal(decidir(leitura(4000), regras({ shinyComBonusMinimo: 20 }), ctx({ bonusShiny: tw })).alvo, 'farm');
  assert.equal(decidir(leitura(4000), regras({ shinyComBonusMinimo: 0 }), ctx({ bonusShiny: tw })).alvo, 'farm');
  // acabando: não vai
  assert.equal(decidir(leitura(4000), regras(), ctx({ bonusShiny: { mult: 1.15, restaMin: 5 } })).alvo, 'farm');
  // com evento de XP ao mesmo tempo
  const d1 = decidir(leitura(4000, evento(500)), regras({ prioridadeBonus: 'shiny' }), ctx({ bonusShiny: tw }));
  assert.equal(d1.alvo, 'shiny');
  assert.match(d1.motivo, /ganhou do evento/);
  assert.equal(decidir(leitura(4000, evento(500)), regras({ prioridadeBonus: 'upar' }), ctx({ bonusShiny: tw })).alvo, 'upar');
  // loja ×2 + Twitch + Kick se multiplicam: +164%
  assert.match(decidir(leitura(4000), regras(), ctx({ bonusShiny: { mult: 2 * 1.15 * 1.15, restaMin: 60 } })).motivo, /\+165%|\+164%/);
});

test('cota e padrão de shiny', () => {
  assert.equal(decidir(leitura(4000), regras({ horasShiny: 2, horasFarm: 1 }), ctx()).alvo, 'shiny');
  assert.equal(decidir(leitura(4000), regras({ padrao: 'shiny' }), ctx()).alvo, 'shiny');
  assert.throws(() => validarRegras({ horasUpar: 10, horasFarm: 10, horasShiny: 5 }), /mais de 24 horas/);
  const r = { melhores: { shiny: { slug: 'abra', nome: 'Abra', regiao: 'kanto' } } };
  assert.deepEqual(escolherHunt('shiny', r, 4000, regras()), { regiao: 'kanto', slug: 'abra', nome: 'Abra' });
});

test('Boost dos Atrasados: upa sempre enquanto durar, com o intervalo dele', () => {
  const regras = validarRegras({ ativa: true, modo: 'trocar', padrao: 'farm' });
  assert.equal(regras.uparNoAtrasados, true);
  assert.equal(regras.intervaloAtrasadosMinutos, 3);
  const leitura = { estado: 'jogando', treinador: { nivel: 40 } };
  const ativo = { ativo: true, alvo: 2400, nivel: 40, mult: 500 };
  const d = decidir(leitura, regras, { agora: brt(9, 12), atrasados: ativo });
  assert.equal(d.alvo, 'upar');
  assert.equal(d.atrasados, true);
  assert.match(d.motivo, /×500 até o nv 2400/);
  // Ganha até do bônus de shiny
  const comShiny = decidir(leitura, regras, { agora: brt(9, 12), atrasados: ativo, bonusShiny: { mult: 3, restaMin: 60 } });
  assert.equal(comShiny.alvo, 'upar');
  // Desligado na regra, terminado ou com "parar de upar no nível": segue o resto das regras
  assert.equal(decidir(leitura, validarRegras({ ativa: true, padrao: 'farm', uparNoAtrasados: false }), { agora: brt(9, 12), atrasados: ativo }).alvo, 'farm');
  assert.equal(decidir(leitura, regras, { agora: brt(9, 12), atrasados: { ativo: false, alvo: 30, nivel: 40 } }).alvo, 'farm');
  assert.equal(decidir(leitura, validarRegras({ ativa: true, padrao: 'farm', pararDeUparNoNivel: 30 }), { agora: brt(9, 12), atrasados: ativo }).alvo, 'farm');
  // Intervalo: mínimo 2, máximo 60
  assert.equal(validarRegras({ intervaloAtrasadosMinutos: 1 }).intervaloAtrasadosMinutos, 2);
  assert.equal(validarRegras({ intervaloAtrasadosMinutos: 500 }).intervaloAtrasadosMinutos, 60);
  const regrasTroca = { ...regras, intervaloMinimoMinutos: regras.intervaloAtrasadosMinutos };
  assert.equal(podeTrocar({ ultimaTrocaEm: 0, agora: 3 * 60_000, regras: regrasTroca }), true);
  assert.equal(podeTrocar({ ultimaTrocaEm: 0, agora: 2 * 60_000, regras: regrasTroca }), false);
});

test('Farmar Outland o tempo todo: ganha do Boost dos Atrasados, de bônus e de cotas', () => {
  const r = validarRegras({ ativa: true, modo: 'trocar', farmSempre: true, horasUpar: 10 });
  assert.equal(r.farmSempre, true);
  const atrasados = { ativo: true, alvo: 4292, nivel: 3600, mult: 10 };
  const d = decidir(leitura(3600, evento(500)), r, ctx({ atrasados, bonusShiny: { mult: 3, restaMin: 60 } }));
  assert.equal(d.alvo, 'farm');
  assert.match(d.motivo, /tempo todo/);
  // Desligado (o padrão): o Boost dos Atrasados volta a mandar upar
  assert.equal(validarRegras({}).farmSempre, false);
  assert.equal(decidir(leitura(3600), regras(), ctx({ atrasados })).alvo, 'upar');
  // Automação desligada continua sem mexer
  assert.equal(decidir(leitura(3600), validarRegras({ farmSempre: true }), ctx()).alvo, null);
});

test('Outland escolhida: vale até a mais alta que o nível abre', () => {
  assert.equal(validarRegras({}).outlandFixa, 0);
  assert.equal(validarRegras({ outlandFixa: '7' }).outlandFixa, 7);
  assert.equal(validarRegras({ outlandFixa: 99 }).outlandFixa, 40);
  assert.equal(validarRegras({ outlandFixa: -3 }).outlandFixa, 0);
  assert.equal(escolherHunt('farm', ranking, 3600, regras({ outlandFixa: 5 })).outland, 5);
  assert.equal(escolherHunt('farm', ranking, 3600, regras({ outlandFixa: 20 })).outland, 13); // a 20 ainda está fechada
  assert.equal(escolherHunt('farm', ranking, 3600, regras({ outlandFixa: 0 })).outland, 13);
});

test('Plano "upar até o nível": upa até N e, no N, vai na hora para a Outland', () => {
  const r = validarRegras({ ativa: true, modo: 'trocar', plano: 'uparAte', pararDeUparNoNivel: 4000, shinyComBonusMinimo: 15 });
  assert.equal(r.plano, 'uparAte');
  assert.equal(r.farmSempre, false);
  const atrasados = { ativo: true, alvo: 4292, nivel: 3999, mult: 10 };
  const shiny = { mult: 1.3, restaMin: 120 };
  // antes do nível: upa (com o boost, marca atrasados para trocar mais rápido)
  assert.equal(decidir(leitura(3999), r, ctx()).alvo, 'upar');
  assert.equal(decidir(leitura(3999), r, ctx({ atrasados })).atrasados, true);
  // no nível: farm imediato, mesmo com bônus de shiny, evento de XP ou boost
  for (const nivel of [4000, 4001]) {
    const d = decidir(leitura(nivel, evento(500)), r, ctx({ atrasados, bonusShiny: shiny }));
    assert.equal(d.alvo, 'farm');
    assert.equal(d.imediato, true);
  }
  assert.equal(escolherHunt('farm', ranking, 4000, r).outland, 14);
  // sem o nível, não salva
  assert.throws(() => validarRegras({ plano: 'uparAte' }), /nível/);
});

test('Planos simples: farm e upar sempre; sem plano salvo, os filtros antigos continuam valendo', () => {
  assert.equal(decidir(leitura(3600, evento(500)), validarRegras({ ativa: true, plano: 'farm' }), ctx()).alvo, 'farm');
  assert.equal(validarRegras({ plano: 'farm' }).farmSempre, true);
  assert.equal(decidir(leitura(3600), validarRegras({ ativa: true, plano: 'upar', padrao: 'farm' }), ctx({ bonusShiny: { mult: 2, restaMin: 60 } })).alvo, 'upar');
  // filtros antigos: farmSempre vira o plano farm; sem ele, o modo completo
  assert.equal(validarRegras({ farmSempre: true }).plano, 'farm');
  assert.equal(validarRegras({}).plano, 'auto');
  assert.equal(validarRegras({ plano: 'xyz' }).plano, 'auto');
  assert.equal(validarRegras({ pararDeUparNoNivel: 4000, padrao: 'farm' }).plano, 'uparAte');
  assert.equal(validarRegras({ pararDeUparNoNivel: 4000, padrao: 'farm', horasUpar: 5 }).plano, 'auto');
  assert.equal(decidir(leitura(3600), validarRegras({ ativa: true, plano: 'auto', padrao: 'ouro' }), ctx()).alvo, 'ouro');
});
