import { REGRAS_VENDA_PADRAO, validarVenda } from './venda.js';

// Automação upar × farmar × ouro: decide o OBJETIVO da conta agora e escolhe a melhor hunt para ele
// com o ranking da extensão /hunt. Tudo aqui é puro (sem Electron), para testar.
//
// Objetivos:
//   upar → hunt com mais XP/h (do treinador ou do pokémon, conforme o filtro)
//   farm → a Outland liberada de maior número (mais drops raros) e, nela, a área com mais abates/h
//   ouro → hunt com mais ouro/h
//   shiny → hunt com mais shiny/h (fora da Outland, onde não rola shiny)

export const OBJETIVOS = ['upar', 'farm', 'ouro', 'shiny'];

export const REGRAS_PADRAO = Object.freeze({
  ativa: false,
  modo: 'avisar', // 'avisar' (só sugere) | 'trocar' (troca a hunt sozinho)
  uparXpDo: 'treinador', // 'treinador' | 'pokemon': qual XP/h escolhe a hunt de upar

  // Bônus: qualquer um dos dois que passar do mínimo manda upar (0 = não usa esse critério).
  bonusEventoMinimo: 100, // % do evento temporário ("EVENTO! +500% XP")
  bonusTotalMinimo: 0, // % do bônus total de XP (VIP, Guild, evento, boosts — o que a /hunt soma)
  minutosMinimosDeEvento: 15, // não vai upar por evento se faltar menos que isso

  // Cotas por dia (o dia vira às 18:00 de Brasília, como o dia sazonal do jogo). 0 = sem cota.
  horasUpar: 0,
  horasFarm: 0,
  horasOuro: 0,
  horasShiny: 0,
  padrao: 'farm', // o que fazer quando não há bônus nem cota pendente
  bonusAlemDaCota: 'bonus', // 'bonus': com bônus, upa mesmo com a cota de upar cumprida · 'cota': a cota manda
  estrategiaUpar: 'guardar', // sem bônus: 'guardar' (espera bônus; upa no fim do dia o que faltar) | 'primeiro' | 'intercalar'

  // Shiny: com bônus de shiny ativo (Shiny Boost da loja, Twitch, Kick) a partir de X%, vai caçar shiny. 0 = não usa.
  shinyComBonusMinimo: 15,
  minutosMinimosDeBonusShiny: 10, // não vai caçar shiny se o bônus acaba em menos que isso
  prioridadeBonus: 'shiny', // bônus de shiny e bônus de XP ao mesmo tempo: 'shiny' ou 'upar' ganha

  // Farmar Outland: "o tempo todo" ganha de tudo (bônus, cotas e Boost dos Atrasados). Outland 0 = a mais alta que o
  // nível abre; um número fixo vale até ele (se o nível ainda não abre, usa a mais alta liberada).
  farmSempre: false,
  outlandFixa: 0,

  // O plano da conta (a escolha principal do painel):
  //   'farm'    → farmar Outland o tempo todo
  //   'uparAte' → upar até o pararDeUparNoNivel e, nele, ir na hora para a Outland
  //   'upar'    → upar sempre
  //   'auto'    → bônus, cotas por dia e padrão (o modo completo)
  // Sem plano salvo (filtros antigos): farmSempre → 'farm', senão 'auto'.
  plano: 'auto',

  pararDeUparNoNivel: null, // chegou nesse nível → não upa mais
  intervaloMinimoMinutos: 10, // no máximo uma troca de hunt a cada N minutos

  // Boost dos Atrasados (o "bônus de novato" da loja: XP ×500 até o nv 3000, ×10 até o alvo). Com ele ligado, a conta
  // upa sempre e troca de hunt com mais frequência: o nível sobe rápido e a melhor hunt muda junto.
  uparNoAtrasados: true,
  intervaloAtrasadosMinutos: 3,

  // Prey (Mochila → Prey): roletada grátis e escolha todo dia; as pagas só com teto do dia em Coins.
  preyLigado: false,
  preyPagas: false,
  preyTetoDia: 0,
  preyMetaEstrelas: 4,
  // Para que serve o Prey: 'xp' escolhe a opção que mais dá XP; 'shiny' a que mais dá shiny por hora (Spawn e
  // Capture Boost contam, e a espécie fácil de capturar, como a 1ª evolução de nível baixo, sai na frente).
  preyObjetivo: 'xp',

  // Venda dos drops no Mercado (pela Rotom). Começa desligada; ver venda.js.
  ...REGRAS_VENDA_PADRAO,
});

// Outlands: número → nível mínimo do treinador (lido do mapa do jogo em 08/12/2026, v1.528.12).
export const OUTLANDS = [
  [1, 0], [2, 0], [3, 0], [4, 1000], [5, 1250], [6, 1500], [7, 1800], [8, 2000], [9, 2250], [10, 2500],
  [11, 3000], [12, 3250], [13, 3500], [14, 4000], [15, 5000], [16, 6000], [17, 7000], [18, 8000], [19, 10000], [20, 11000],
  [21, 12000], [22, 14000], [23, 15000], [24, 17000], [25, 19000], [26, 21000], [27, 24000], [28, 28000], [29, 32000], [30, 36000],
  [31, 38000], [32, 40000], [33, 41000], [34, 43000], [35, 45000], [36, 48000], [37, 52000], [38, 58000], [39, 60000], [40, 65000],
];

export function melhorOutland(nivel) {
  let melhor = 1;
  for (const [n, min] of OUTLANDS) if ((nivel ?? 0) >= min) melhor = n;
  return melhor;
}

// A Outland do farm: a escolhida no painel, se o nível já abre; senão (ou com 0) a mais alta liberada.
export function outlandDoFarm(nivel, fixa) {
  const melhor = melhorOutland(nivel);
  return fixa > 0 ? Math.min(fixa, melhor) : melhor;
}

export const REGIOES = ['kanto', 'outland', 'johto', 'orre', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea'];

// ---------- o "dia" das cotas: vira às 18:00 de Brasília (21:00 UTC; o Brasil não tem horário de verão desde 2019) ----------
const DIA_MS = 24 * 3600 * 1000;
const VIRADA_UTC_MS = 21 * 3600 * 1000;
export const diaDasCotas = (agora) => Math.floor((agora - VIRADA_UTC_MS) / DIA_MS);
export const minutosAteVirada = (agora) => ((diaDasCotas(agora) + 1) * DIA_MS + VIRADA_UTC_MS - agora) / 60_000;
export const minutosDesdeVirada = (agora) => (agora - (diaDasCotas(agora) * DIA_MS + VIRADA_UTC_MS)) / 60_000;

// ---------- validação dos filtros que chegam do painel ----------
export function validarRegras(entrada = {}) {
  const r = { ...REGRAS_PADRAO };
  const num = (v, min, max, padrao) => {
    const n = Number(v);
    return v === '' || v == null || !Number.isFinite(n) ? padrao : Math.min(max, Math.max(min, n));
  };
  const umDe = (v, opcoes, padrao) => (opcoes.includes(v) ? v : padrao);
  r.ativa = entrada.ativa === true;
  r.modo = umDe(entrada.modo, ['avisar', 'trocar'], 'avisar');
  r.uparXpDo = umDe(entrada.uparXpDo, ['treinador', 'pokemon'], 'treinador');
  r.bonusEventoMinimo = num(entrada.bonusEventoMinimo, 0, 100_000, REGRAS_PADRAO.bonusEventoMinimo);
  r.bonusTotalMinimo = num(entrada.bonusTotalMinimo, 0, 100_000, REGRAS_PADRAO.bonusTotalMinimo);
  r.minutosMinimosDeEvento = num(entrada.minutosMinimosDeEvento, 0, 24 * 60, REGRAS_PADRAO.minutosMinimosDeEvento);
  r.horasUpar = num(entrada.horasUpar, 0, 24, 0);
  r.horasFarm = num(entrada.horasFarm, 0, 24, 0);
  r.horasOuro = num(entrada.horasOuro, 0, 24, 0);
  r.horasShiny = num(entrada.horasShiny, 0, 24, 0);
  if (r.horasUpar + r.horasFarm + r.horasOuro + r.horasShiny > 24) throw new Error('As cotas somam mais de 24 horas por dia.');
  r.padrao = umDe(entrada.padrao, OBJETIVOS, 'farm');
  r.bonusAlemDaCota = umDe(entrada.bonusAlemDaCota, ['bonus', 'cota'], 'bonus');
  r.estrategiaUpar = umDe(entrada.estrategiaUpar, ['guardar', 'primeiro', 'intercalar'], 'guardar');
  r.shinyComBonusMinimo = num(entrada.shinyComBonusMinimo, 0, 100_000, REGRAS_PADRAO.shinyComBonusMinimo);
  r.minutosMinimosDeBonusShiny = num(entrada.minutosMinimosDeBonusShiny, 0, 24 * 60, REGRAS_PADRAO.minutosMinimosDeBonusShiny);
  r.prioridadeBonus = umDe(entrada.prioridadeBonus, ['shiny', 'upar'], 'shiny');
  r.pararDeUparNoNivel = num(entrada.pararDeUparNoNivel, 1, 10_000_000, null);
  r.intervaloMinimoMinutos = num(entrada.intervaloMinimoMinutos, 2, 24 * 60, REGRAS_PADRAO.intervaloMinimoMinutos);
  r.uparNoAtrasados = entrada.uparNoAtrasados !== false;
  r.intervaloAtrasadosMinutos = num(entrada.intervaloAtrasadosMinutos, 2, 60, REGRAS_PADRAO.intervaloAtrasadosMinutos);
  r.preyLigado = entrada.preyLigado === true;
  r.preyTetoDia = Math.floor(num(entrada.preyTetoDia, 0, 1e15, 0) || 0);
  r.preyPagas = entrada.preyPagas === true && r.preyTetoDia > 0;
  r.preyMetaEstrelas = Math.floor(num(entrada.preyMetaEstrelas, 1, 5, REGRAS_PADRAO.preyMetaEstrelas));
  r.preyObjetivo = umDe(entrada.preyObjetivo, ['xp', 'shiny'], 'xp');
  r.farmSempre = entrada.farmSempre === true;
  r.outlandFixa = Math.floor(num(entrada.outlandFixa, 0, OUTLANDS.length, 0));
  // Filtros antigos (sem plano): "parar no nível N + sem cotas + padrão farmar" é o mesmo que "upar até N".
  const semCotas = r.horasUpar + r.horasFarm + r.horasOuro + r.horasShiny === 0;
  const planoAntigo = r.farmSempre ? 'farm' : r.pararDeUparNoNivel && semCotas && r.padrao === 'farm' ? 'uparAte' : 'auto';
  r.plano = umDe(entrada.plano, ['farm', 'uparAte', 'upar', 'auto'], planoAntigo);
  if (r.plano === 'uparAte' && !r.pararDeUparNoNivel) throw new Error('Diga até qual nível upar.');
  r.farmSempre = r.plano === 'farm';
  Object.assign(r, validarVenda(entrada));
  return r;
}

const pct = (mult) => (mult && mult > 1 ? Math.round((mult - 1) * 100) : 0);
const horas = (min) => `${(min / 60).toFixed(1).replace('.', ',')} h`;

/**
 * O objetivo da conta agora.
 * @param leitura  o que o leitor viu na tela (estado, treinador.nivel, evento)
 * @param regras   os filtros validados
 * @param ctx      { agora, uso: { upar, farm, ouro, shiny } em minutos no dia de hoje, bonusXp: { treinador, pokemon } da /hunt,
 *                  bonusShiny: { mult, restaMin } (Shiny Boost da loja × Twitch × Kick) }
 * @returns {{ alvo: 'upar'|'farm'|'ouro'|null, motivo: string }}
 */
export function decidir(leitura, regras, ctx = {}) {
  if (!regras || !regras.ativa) return { alvo: null, motivo: 'automação desligada' };
  if (!leitura || leitura.estado !== 'jogando') return { alvo: null, motivo: 'a conta não está jogando' };

  const agora = ctx.agora ?? Date.now();
  const uso = { upar: 0, farm: 0, ouro: 0, shiny: 0, ...(ctx.uso || {}) };
  const nivel = leitura.treinador && leitura.treinador.nivel;
  const restante = (obj) => Math.max(0, (regras[`horas${obj[0].toUpperCase()}${obj.slice(1)}`] || 0) * 60 - uso[obj]);
  const podeUpar = !(regras.pararDeUparNoNivel && nivel != null && nivel >= regras.pararDeUparNoNivel);

  const at = ctx.atrasados;
  const comBoost = regras.uparNoAtrasados !== false && at && at.ativo;
  const upando = (motivo) => (comBoost
    ? { alvo: 'upar', atrasados: true, motivo: `${motivo} (Boost dos Atrasados: XP ×${at.mult})` }
    : { alvo: 'upar', motivo });

  // 0) Planos simples: previsíveis, sem bônus nem cotas no meio.
  const plano = regras.farmSempre ? 'farm' : regras.plano || 'auto';
  if (plano === 'farm') return { alvo: 'farm', motivo: 'farmar Outland o tempo todo' };
  if (plano === 'upar') return upando('upar sempre');
  if (plano === 'uparAte') {
    if (podeUpar) return upando(`upar até o nv ${regras.pararDeUparNoNivel}`);
    // chegou no nível: vai na hora para a Outland, sem esperar o intervalo entre trocas
    return { alvo: 'farm', imediato: true, motivo: `chegou no nv ${regras.pararDeUparNoNivel}: farmar Outland` };
  }

  // 0b) Boost dos Atrasados: enquanto durar, upar ganha de tudo (é para isso que ele foi comprado).
  if (regras.uparNoAtrasados && at && at.ativo && podeUpar) {
    return { alvo: 'upar', atrasados: true, motivo: `Boost dos Atrasados: XP ×${at.mult} até o nv ${at.alvo}` };
  }

  // 1) Bônus de XP
  const ev = leitura.evento;
  const faltaEvento = ev && ev.restaSegundos != null ? ev.restaSegundos / 60 : Infinity;
  const porEvento = ev && regras.bonusEventoMinimo > 0 && ev.bonusXp >= regras.bonusEventoMinimo && faltaEvento >= regras.minutosMinimosDeEvento;
  const total = ctx.bonusXp ? pct(regras.uparXpDo === 'pokemon' ? ctx.bonusXp.pokemon : ctx.bonusXp.treinador) : 0;
  const porTotal = regras.bonusTotalMinimo > 0 && total >= regras.bonusTotalMinimo;
  let uparPorBonus = null;
  if ((porEvento || porTotal) && podeUpar) {
    const motivoBonus = porEvento ? `evento de +${ev.bonusXp}% XP` : `bônus total de +${total}% XP`;
    // com a cota de upar cumprida e "a cota manda", o bônus de XP não conta
    if (regras.horasUpar === 0 || restante('upar') > 0 || regras.bonusAlemDaCota === 'bonus') uparPorBonus = motivoBonus;
  }

  // 1b) Bônus de shiny (Shiny Boost da loja, Twitch, Kick)
  const bs = ctx.bonusShiny;
  const pctShiny = bs ? pct(bs.mult) : 0;
  const porShiny = regras.shinyComBonusMinimo > 0 && pctShiny >= regras.shinyComBonusMinimo && (bs.restaMin ?? 0) >= regras.minutosMinimosDeBonusShiny;
  if (porShiny && (!uparPorBonus || regras.prioridadeBonus === 'shiny')) {
    return { alvo: 'shiny', motivo: `bônus de shiny de +${pctShiny}% por mais ${horas(bs.restaMin)}${uparPorBonus ? ` (ganhou do ${uparPorBonus})` : ''}` };
  }
  if (uparPorBonus) return { alvo: 'upar', motivo: uparPorBonus + (porShiny ? ` (ganhou do bônus de shiny de +${pctShiny}%)` : '') };

  // 2) Cota de upar, sem bônus (ou com bônus barrado pela cota)
  if (podeUpar && restante('upar') > 0) {
    const r = restante('upar');
    if (regras.estrategiaUpar === 'primeiro') return { alvo: 'upar', motivo: `faltam ${horas(r)} da cota de upar (upar primeiro)` };
    if (regras.estrategiaUpar === 'guardar' && minutosAteVirada(agora) <= r) {
      return { alvo: 'upar', motivo: `o dia vira em ${horas(minutosAteVirada(agora))} e ainda faltam ${horas(r)} de upar` };
    }
    if (regras.estrategiaUpar === 'intercalar') {
      // Mantém a proporção do dia: se upou menos do que a fatia dele até agora, vai upar.
      const passado = Math.max(1, minutosDesdeVirada(agora));
      if (uso.upar / passado < regras.horasUpar / 24) return { alvo: 'upar', motivo: `intercalando: faltam ${horas(r)} da cota de upar` };
    }
  }

  // 3) Cotas de farm, ouro e shiny: vai para a que tem mais tempo faltando
  const pendentes = ['farm', 'ouro', 'shiny'].filter((o) => restante(o) > 0).sort((a, b) => restante(b) - restante(a));
  if (pendentes.length) return { alvo: pendentes[0], motivo: `faltam ${horas(restante(pendentes[0]))} da cota de ${pendentes[0]}` };

  // 4) O padrão
  const padrao = regras.padrao === 'upar' && !podeUpar ? 'farm' : regras.padrao;
  const semBonus = ev ? `evento de +${ev.bonusXp}% XP abaixo do mínimo` : 'sem bônus de XP';
  return { alvo: padrao, motivo: `${semBonus}; cotas do dia em dia → padrão (${padrao})` };
}

/**
 * Escolhe a hunt para o objetivo, a partir do ranking da /hunt.
 * @param ranking { melhores: { xpTreinador, xpPokemon, ouro, outland } } (linhas: { slug, nome, regiao, ... })
 * @returns { regiao, slug, outland?, nome } ou null
 */
export function escolherHunt(objetivo, ranking, nivel, regras) {
  if (!ranking || !ranking.melhores) return null;
  const m = ranking.melhores;
  let linha = null;
  if (objetivo === 'upar') linha = regras.uparXpDo === 'pokemon' ? m.xpPokemon : m.xpTreinador;
  else if (objetivo === 'ouro') linha = m.ouro;
  else if (objetivo === 'farm') linha = m.outland;
  else if (objetivo === 'shiny') linha = m.shiny;
  if (!linha || !REGIOES.includes(linha.regiao) || !/^[a-z0-9_]{1,60}$/.test(linha.slug || '')) return null;
  const alvo = { regiao: linha.regiao, slug: linha.slug, nome: linha.nome };
  if (objetivo === 'farm' || linha.regiao === 'outland') alvo.outland = outlandDoFarm(nivel, (regras && regras.outlandFixa) || 0);
  return alvo;
}

// A hunt lida na tela ("Ancient Pupitar · Outland 3", "Numel") é a hunt-alvo?
export function estaNaHunt(leitura, alvo) {
  if (!leitura || !leitura.hunt || !alvo) return false;
  const nome = leitura.hunt.nome.toLowerCase().replace(/\s+/g, '_');
  const bateNome = alvo.slug === nome || alvo.slug.startsWith(nome + '_');
  const bateOutland = alvo.regiao !== 'outland' || leitura.hunt.outland === alvo.outland;
  return bateNome && bateOutland;
}

// Em que objetivo a conta está, pela hunt na tela (para contar as horas do dia).
export function objetivoDaHunt(leitura, hunts) {
  if (!leitura || !leitura.hunt) return null;
  for (const obj of OBJETIVOS) if (hunts && hunts[obj] && estaNaHunt(leitura, hunts[obj])) return obj;
  if (leitura.hunt.outland) return 'farm';
  return null;
}

export function podeTrocar({ ultimaTrocaEm, agora, regras }) {
  if (ultimaTrocaEm == null) return true;
  return agora - ultimaTrocaEm >= regras.intervaloMinimoMinutos * 60_000;
}
