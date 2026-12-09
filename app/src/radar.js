// Radar de Mercado (extensão dos jogadores, radar-pokeidle.github.io) junto com a Rotom Sniper, na mesma conta.
// Cada uma faz o que faz melhor, para as duas não disputarem o mesmo anúncio nem gastarem em dobro:
//   - Pokémon do Mercado: RADAR (compra por veredito: ele sabe o valor de mercado de cada anúncio).
//     O "radar" da Rotom (shiny/P5/nota com teto fixo) fica desligado enquanto a compra do Radar está ligada.
//   - Itens do Mercado: ROTOM (regras por item, os 3 disparos na hora em que o anúncio libera).
//     A compra de itens do Radar (só de apoiador) fica sempre desligada.
//   - Reposição de bolas/poções na loja do NPC: RADAR (mínimo → alvo, com reserva de Coins). A da Rotom fica desligada.
//   - Orçamento do dia: UM só para as duas. O launcher soma as compras das duas e trava as duas quando acaba.
// O launcher escreve no storage do Radar (regras, reabastecer) e lê o histórico dele. Tudo aqui é puro, para testar.
import { diaDasCotas } from './automacao.js';

export const CHAVES_RADAR = ['regras', 'registro', 'gastos', 'reabastecer', 'reabastecerEstado', 'lojaCatalogo', 'nivel', 'pausaAte', 'emVoo', 'versao'];

// Moedas do Radar: 'c' = Coins, 'g' = Gemas.
export const moedaRadar = (m) => (m === 'c' ? 'coins' : 'gemas');
const VEREDITOS = ['excepcional', 'otimo', 'bom'];

const inteiro = (v, max = 1e12) => {
  const x = Math.floor(Number(v));
  return Number.isFinite(x) && x > 0 ? Math.min(x, max) : 0;
};

/**
 * Soma no livro do dia (o mesmo da Rotom) as compras do Radar: as do Mercado (registro, acao "comprado") e as da
 * reposição na loja (reabastecerEstado.compras, preço da lojaCatalogo). `livro` já vem do dia certo (contabilizar da Rotom).
 */
export function contabilizarRadar(s, livroAntes) {
  const livro = structuredClone(livroAntes);
  const vistos = new Set(livro.vistos);
  const novas = [];
  const somar = (chave, compra) => {
    if (vistos.has(chave)) return;
    vistos.add(chave);
    if (diaDasCotas(compra.em || 0) !== livro.dia) return;
    livro.gasto[compra.moeda] += compra.total;
    livro.compras.unshift(compra);
    novas.push(compra);
  };
  const registro = (Array.isArray(s.registro) ? s.registro : []).filter((l) => l && l.acao === 'comprado').sort((a, b) => a.em - b.em);
  for (const l of registro) {
    const total = Number(l.preco) || 0;
    somar(`radar:${l.em}|${l.nome}|${total}`, { em: l.em, nome: `${l.nome} (Radar)`, preco: total, qtd: 1, moeda: moedaRadar(l.m), total, origem: 'radar' });
  }
  const loja = Array.isArray(s.lojaCatalogo) ? s.lojaCatalogo : [];
  const reposicoes = ((s.reabastecerEstado && s.reabastecerEstado.compras) || []).filter((c) => c && c.qtd > 0).sort((a, b) => a.em - b.em);
  for (const c of reposicoes) {
    const item = loja.find((x) => x.nome === c.nome);
    const total = item && item.preco > 0 ? item.preco * c.qtd : 0;
    somar(`radar-loja:${c.em}|${c.nome}|${c.qtd}`, { em: c.em, nome: `${c.qtd}× ${c.nome} (loja, Radar)`, preco: item ? item.preco : null, qtd: c.qtd, moeda: 'coins', total, origem: 'radar', semPreco: !item });
  }
  livro.vistos = [...vistos].slice(-800);
  livro.compras = livro.compras.slice(0, 100);
  return { livro, novas };
}

/** O que o painel manda para a compra de Pokémon do Radar, validado. */
export function validarCompraRadar(entrada = {}, orcamento) {
  const moeda = entrada.moeda === 'c' ? 'c' : 'g';
  const c = {
    ligado: entrada.ligado === true,
    moeda,
    vereditoMin: VEREDITOS.includes(entrada.vereditoMin) ? entrada.vereditoMin : 'otimo',
    precoMax: inteiro(entrada.precoMax),
    gastoDia: inteiro(entrada.gastoDia),
    comprasDia: Math.min(50, inteiro(entrada.comprasDia, 50) || 1),
    especies: (Array.isArray(entrada.especies) ? entrada.especies : String(entrada.especies || '').split(/[,;\n]+/))
      .map((e) => String(e).trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 50),
  };
  if (!c.ligado) return c;
  const nome = moeda === 'c' ? 'Coins' : 'Gemas';
  const doDia = orcamento[`${moedaRadar(moeda)}PorDia`];
  if (!doDia) throw new Error(`o orçamento de ${nome} por dia é 0: aumente o orçamento antes de ligar a compra do Radar`);
  if (!c.precoMax) throw new Error('defina o preço máximo por Pokémon');
  if (!c.gastoDia) c.gastoDia = doDia;
  if (c.precoMax > doDia) throw new Error(`o preço máximo passa do orçamento do dia (${doDia.toLocaleString('pt-BR')} ${nome})`);
  return c;
}

/** Reposição de bolas/poções/revives na loja do NPC (em Coins), no formato do Radar. */
export function validarReposicaoRadar(entrada = {}, orcamento, lojaCatalogo = []) {
  const loja = Array.isArray(lojaCatalogo) ? lojaCatalogo : [];
  const regras = (Array.isArray(entrada.regras) ? entrada.regras : [])
    .map((r) => {
      const item = loja.find((x) => x.kind === r.kind && String(x.id) === String(r.id));
      if (!item) return null;
      const minimo = inteiro(r.minimo, 1e6);
      const alvo = Math.max(minimo, inteiro(r.alvo, 1e6));
      return alvo > 0 ? { kind: item.kind, id: item.id, nome: item.nome, minimo, alvo } : null;
    })
    .filter(Boolean)
    .slice(0, 20);
  const r = { ligado: entrada.ligado === true, reservaCoins: inteiro(entrada.reservaCoins), regras };
  if (r.ligado && !orcamento.coinsPorDia) throw new Error('o orçamento de Coins por dia é 0: aumente o orçamento antes de ligar a reposição');
  if (r.ligado && !regras.length) throw new Error('escolha pelo menos um item para repor');
  return r;
}

/**
 * O que gravar no Radar agora, a partir do que o usuário escolheu e do que sobra do orçamento do dia.
 *  - compra de Pokémon: gastoDia = o menor entre o do usuário e o que sobra (o Radar mesmo respeita);
 *  - reposição: reserva de Coins = saldo − o que sobra (assim a reposição nunca passa do orçamento);
 *  - acabou o orçamento (ou o launcher desligou o sniper): trava tudo no Radar.
 * @param escolha { compra, reposicao } salvos pelo launcher
 * @param regrasRadar  as regras atuais no storage do Radar (para manter alertas e o resto)
 * @param saldoCoins   Coins da conta agora (da Rotom ou do Radar)
 */
export function aplicarNoRadar({ escolha, regrasRadar = {}, orcamento, livro, saldoCoins, travar = false }) {
  const resta = {
    coins: Math.max(0, orcamento.coinsPorDia - ((livro && livro.gasto.coins) || 0)),
    gemas: Math.max(0, orcamento.gemasPorDia - ((livro && livro.gasto.gemas) || 0)),
  };
  const c = escolha.compra || { ligado: false };
  const restaCompra = resta[moedaRadar(c.moeda || 'g')];
  const compraLigada = !travar && c.ligado && restaCompra > 0;
  const regras = {
    ...regrasRadar,
    compra: {
      ...(regrasRadar.compra || {}),
      ligado: !!compraLigada,
      moeda: c.moeda || 'g',
      vereditoMin: c.vereditoMin || 'otimo',
      precoMax: Math.min(c.precoMax || 0, restaCompra),
      gastoDia: Math.min(c.gastoDia || 0, restaCompra),
      comprasDia: c.comprasDia || 1,
      especies: c.especies || [],
    },
    compraItensLigado: false, // itens: quem compra é a Rotom
    travado: !!travar,
  };
  const p = escolha.reposicao || { ligado: false, reservaCoins: 0, regras: [] };
  const saldo = Number(saldoCoins);
  const reposicaoLigada = !travar && p.ligado && resta.coins > 0 && Number.isFinite(saldo);
  const reabastecer = {
    ligado: !!reposicaoLigada,
    reservaCoins: Number.isFinite(saldo) ? Math.max(p.reservaCoins || 0, Math.ceil(saldo - resta.coins)) : Number.MAX_SAFE_INTEGER,
    regras: p.regras || [],
  };
  return { regras, reabastecer, resta };
}

/** Diferença relevante entre o que está no Radar e o que deveria estar (para só gravar quando muda). */
export function precisaGravar(atual = {}, novo) {
  const a = atual.regras || {};
  const r = atual.reabastecer || {};
  const ca = a.compra || {};
  const cn = novo.regras.compra;
  if (!!a.travado !== novo.regras.travado || !!a.compraItensLigado !== false) return true;
  for (const k of ['ligado', 'moeda', 'vereditoMin', 'precoMax', 'gastoDia', 'comprasDia']) if (ca[k] !== cn[k]) return true;
  if (JSON.stringify(ca.especies || []) !== JSON.stringify(cn.especies)) return true;
  if (!!r.ligado !== novo.reabastecer.ligado || JSON.stringify(r.regras || []) !== JSON.stringify(novo.reabastecer.regras)) return true;
  // a reserva muda a cada abate (o saldo muda): só regrava se a diferença for grande ou se aumentar a proteção
  const dif = (novo.reabastecer.reservaCoins || 0) - (r.reservaCoins || 0);
  return dif > 0 || dif < -1000;
}

/** O radar da Rotom (shiny/P5/nota) e a compra de Pokémon do Radar não ligam juntos. */
export function conflitoPokemon(configRotom = {}, compraRadar = {}) {
  const rotom = !!(configRotom.snipeAnyShiny || configRotom.snipeAnyP5 || configRotom.snipeByNote);
  return rotom && !!compraRadar.ligado;
}

export function escolhaVazia() {
  return { compra: { ligado: false, moeda: 'g', vereditoMin: 'otimo', precoMax: 0, gastoDia: 0, comprasDia: 3, especies: [] }, reposicao: { ligado: false, reservaCoins: 0, regras: [] } };
}
