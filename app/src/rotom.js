// Sniper do Mercado com a extensão Rotom Sniper (decisão do usuário de 08/12/2026, escopo 9.3.1).
// A Rotom é quem consulta o mercado e compra (pelo WebSocket do jogo). O launcher só:
//   - escreve as regras/radar/ligado no storage dela (o content script dela aplica na hora);
//   - lê o histórico dela, soma o que foi comprado no dia e DESLIGA o sniper quando o orçamento do dia acaba;
//   - avisa cada compra.
// Tudo aqui é puro (sem Electron), para testar.
import { diaDasCotas } from './automacao.js';

export const CHAVES_ROTOM = [
  'rotom_sniper_enabled', 'rotom_sniper_rules', 'rotom_sniper_config', 'rotom_sniper_logs',
  'rotom_player_gold', 'rotom_player_orbs', 'rotom_player_vip', 'rotom_reposicao_config',
];

// Moedas da Rotom: 'gold' = Coins (ouro); 'orb' = Gemas ('diamonds'/'gems' em pacotes antigos).
export const moedaDe = (m) => (String(m || 'gold').toLowerCase() === 'gold' ? 'coins' : 'gemas');

export const ORCAMENTO_PADRAO = Object.freeze({ coinsPorDia: 0, gemasPorDia: 0 });

export function validarOrcamento(entrada = {}) {
  const n = (v) => {
    const x = Math.floor(Number(v));
    return Number.isFinite(x) && x > 0 ? Math.min(x, 1e12) : 0;
  };
  return { coinsPorDia: n(entrada.coinsPorDia), gemasPorDia: n(entrada.gemasPorDia) };
}

export function livroVazio(dia) {
  return { dia, vistos: [], pendentes: {}, gasto: { coins: 0, gemas: 0 }, compras: [] };
}

/**
 * Soma no livro do dia as compras confirmadas do histórico da Rotom (que guarda só os últimos 100 registros).
 * O "CONFIRMADO" não traz preço: ele vem do "DISPARADO" do mesmo anúncio (ou, sem id, do último disparo).
 * "REPOSTO" (loja do NPC) traz o gold no texto ("~1.300 gold").
 * @returns { livro, novas: [compras novas] }
 */
export function contabilizar(logs, livroAntes, agora = Date.now()) {
  const dia = diaDasCotas(agora);
  const livro = livroAntes && livroAntes.dia === dia ? structuredClone(livroAntes) : livroVazio(dia);
  const vistos = new Set(livro.vistos);
  const novas = [];
  const ordenados = (Array.isArray(logs) ? logs : []).filter((l) => l && l.id).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  for (const l of ordenados) {
    if (vistos.has(l.id)) continue;
    vistos.add(l.id);
    if (diaDasCotas(l.timestamp || 0) !== dia) continue;
    if (l.status === 'DISPARADO' && l.offerId) {
      livro.pendentes[l.offerId] = { nome: l.targetName, preco: Number(l.price) || 0, qtd: Number(l.qty) || 1, moeda: moedaDe(l.currency), em: l.timestamp };
    } else if (l.status === 'CONFIRMADO') {
      let chave = l.offerId && livro.pendentes[l.offerId] ? String(l.offerId) : null;
      if (!chave) {
        // sem id: o disparo mais recente ainda pendente
        const ultimos = Object.entries(livro.pendentes).sort((a, b) => b[1].em - a[1].em);
        chave = ultimos.length ? ultimos[0][0] : null;
      }
      const p = chave ? livro.pendentes[chave] : null;
      if (chave) delete livro.pendentes[chave];
      const compra = p
        ? { em: l.timestamp, nome: p.nome || l.targetName, preco: p.preco, qtd: p.qtd, moeda: p.moeda, total: p.preco * p.qtd }
        : { em: l.timestamp, nome: l.targetName, preco: null, qtd: null, moeda: null, total: 0, semPreco: true };
      if (compra.moeda) livro.gasto[compra.moeda] += compra.total;
      livro.compras.unshift(compra);
      novas.push(compra);
    } else if (l.status === 'REPOSTO') {
      const m = String(l.details || '').match(/~([\d.]+)\s*gold/);
      const total = m ? Number(m[1].replace(/\./g, '')) : 0;
      const compra = { em: l.timestamp, nome: `${l.targetName} (loja do NPC)`, preco: null, qtd: null, moeda: 'coins', total };
      livro.gasto.coins += total;
      livro.gastoReposicao = (livro.gastoReposicao || 0) + total; // a lista de compras é cortada em 100; este total não
      livro.compras.unshift(compra);
      novas.push(compra);
    } else if (l.status === 'RECUSADO' && l.offerId) {
      delete livro.pendentes[l.offerId];
    }
  }
  livro.vistos = [...vistos].slice(-500);
  livro.compras = livro.compras.slice(0, 100);
  // disparos sem resposta há mais de 10 min não viram mais compra
  for (const [k, p] of Object.entries(livro.pendentes)) if (agora - (p.em || 0) > 10 * 60_000) delete livro.pendentes[k];
  return { livro, novas };
}

// Tetos (por unidade) que cada regra/radar ativo usa em cada moeda.
export function tetosAtivos(regras = [], config = {}) {
  const t = [];
  for (const r of regras) {
    if (!r || !r.active) continue;
    t.push({ nome: r.targetName, coins: Number(r.maxPriceGold) || 0, gemas: Number(r.maxPriceGems) || 0, qtd: r.infinite ? Infinity : Number(r.maxQty) || 1 });
  }
  const radar = [['snipeAnyShiny', 'Shiny', 'Shiny'], ['snipeAnyP5', 'P5', 'P5'], ['snipeByNote', 'Note', 'Nota']];
  for (const [liga, k, nome] of radar) {
    if (config[liga]) t.push({ nome: `Radar ${nome}`, coins: Number(config[`maxPrice${k}Gold`]) || 0, gemas: Number(config[`maxPrice${k}Gems`]) || 0, qtd: 1 });
  }
  return t;
}

/**
 * O sniper pode ficar ligado? Desliga quando:
 *  - gastou o orçamento do dia numa moeda;
 *  - comprou numa moeda sem orçamento (0);
 *  - alguma regra/radar ativo compra numa moeda sem orçamento.
 * @returns { ok, motivo }
 */
export function checarOrcamento(livro, orcamento, regras, config) {
  const nomes = { coins: 'Coins', gemas: 'Gemas' };
  for (const m of ['coins', 'gemas']) {
    const teto = orcamento[`${m}PorDia`];
    const gasto = livro ? livro.gasto[m] : 0;
    if (teto > 0 && gasto >= teto) return { ok: false, motivo: `o orçamento do dia em ${nomes[m]} acabou (${gasto.toLocaleString('pt-BR')} de ${teto.toLocaleString('pt-BR')})` };
    if (teto === 0 && gasto > 0) return { ok: false, motivo: `comprou em ${nomes[m]}, que está sem orçamento` };
  }
  for (const t of tetosAtivos(regras, config)) {
    if (t.coins > 0 && orcamento.coinsPorDia === 0) return { ok: false, motivo: `"${t.nome}" compra em Coins, mas o orçamento de Coins é 0` };
    if (t.gemas > 0 && orcamento.gemasPorDia === 0) return { ok: false, motivo: `"${t.nome}" compra em Gemas, mas o orçamento de Gemas é 0` };
  }
  return { ok: true, motivo: null };
}

// ---------- validação do que o painel manda ----------
const inteiro = (v, max = 1e12) => {
  const x = Math.floor(Number(v));
  return Number.isFinite(x) && x > 0 ? Math.min(x, max) : 0;
};

/** Uma regra de compra no formato da Rotom 1.5.x. `item`: { id, name, category } do catálogo. */
export function montarRegra(entrada, item, orcamento) {
  if (!item || !item.name) throw new Error('escolha um item do catálogo');
  const coins = inteiro(entrada.tetoCoins);
  const gemas = inteiro(entrada.tetoGemas);
  if (!coins && !gemas) throw new Error('defina o teto em Coins ou em Gemas (vazio = não compra)');
  const infinito = entrada.infinito === true;
  const qtd = infinito ? 1 : Math.min(20, Math.max(1, inteiro(entrada.qtd, 20) || 1));
  // Uma regra não pode, sozinha, passar do orçamento do dia.
  if (coins && !orcamento.coinsPorDia) throw new Error('o orçamento de Coins por dia é 0: aumente o orçamento ou deixe o teto em Coins vazio');
  if (gemas && !orcamento.gemasPorDia) throw new Error('o orçamento de Gemas por dia é 0: aumente o orçamento ou deixe o teto em Gemas vazio');
  if (!infinito && coins * qtd > orcamento.coinsPorDia && coins) throw new Error(`teto × quantidade (${(coins * qtd).toLocaleString('pt-BR')} Coins) passa do orçamento do dia`);
  if (!infinito && gemas * qtd > orcamento.gemasPorDia && gemas) throw new Error(`teto × quantidade (${(gemas * qtd).toLocaleString('pt-BR')} Gemas) passa do orçamento do dia`);
  return {
    id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    targetType: item.category === 'pokemon' ? 'pokemon' : 'item',
    targetId: Number(item.id) || 0,
    targetName: String(item.name).slice(0, 80),
    icon: typeof item.icon === 'string' && item.icon.startsWith('/assets/') ? item.icon : '',
    maxPriceGold: coins,
    maxPriceGems: gemas,
    maxPriceDiamonds: gemas,
    infinite: infinito,
    maxQty: qtd,
    totalBought: 0,
    active: true,
    createdAt: Date.now(),
    criadaPeloLauncher: true,
  };
}

/** O radar global (qualquer shiny, qualquer P5, nota mínima) por cima da config atual da Rotom. */
export function montarRadar(entrada, configAtual = {}, orcamento) {
  const c = { ...configAtual };
  const partes = [['shiny', 'snipeAnyShiny', 'Shiny'], ['p5', 'snipeAnyP5', 'P5'], ['nota', 'snipeByNote', 'Note']];
  for (const [k, liga, chave] of partes) {
    const e = (entrada && entrada[k]) || {};
    c[liga] = e.ligado === true;
    c[`maxPrice${chave}Gold`] = inteiro(e.tetoCoins);
    c[`maxPrice${chave}Gems`] = inteiro(e.tetoGemas);
    c[`maxPrice${chave}Diamonds`] = c[`maxPrice${chave}Gems`];
    if (c[liga] && !c[`maxPrice${chave}Gold`] && !c[`maxPrice${chave}Gems`]) throw new Error(`radar ${k}: defina um teto em Coins ou em Gemas`);
    if (c[liga] && c[`maxPrice${chave}Gold`] > orcamento.coinsPorDia) throw new Error(`radar ${k}: o teto em Coins passa do orçamento do dia`);
    if (c[liga] && c[`maxPrice${chave}Gems`] > orcamento.gemasPorDia) throw new Error(`radar ${k}: o teto em Gemas passa do orçamento do dia`);
  }
  const nota = Number(entrada && entrada.nota && entrada.nota.minima);
  c.minNote = Number.isFinite(nota) ? Math.min(10, Math.max(0, nota)) : 7;
  c.ignoreOutland = !!(entrada && entrada.ignorarOutland);
  return c;
}

// Slots: cada regra ativa e cada radar ligado ocupa 1 (5 sem VIP, 15 com VIP, como na Rotom).
export function slotsUsados(regras = [], config = {}) {
  return regras.filter((r) => r && r.active).length + ['snipeAnyShiny', 'snipeAnyP5', 'snipeByNote'].filter((k) => config[k]).length;
}
export const slotsMaximos = (vip) => (vip ? 15 : 5);

// ---------- Reposição automática (loja do NPC, feita pela Rotom quando a bola, a poção ou o revive acabam) ----------
// A Rotom compra sozinha; o launcher só escreve a config dela, conta o gasto do dia (logs REPOSTO) e desliga a
// reposição quando o teto do dia em Coins acaba.
export const ITENS_REPOSICAO = Object.freeze({
  bola: [[1, 'Poké Ball', 5], [2, 'Great Ball', 20], [3, 'Super Ball', 50], [4, 'Ultra Ball', 130]],
  pocao: [[200, 'Small Potion', 50], [201, 'Great Potion', 150], [202, 'Ultra Potion', 400], [203, 'Hyper Potion', 800], [204, 'Ultimate Potion', 1500], [207, 'Medicine', 500], [70070, 'Golden Potion', 2500]],
  revive: [[205, 'Revive', 600], [206, 'Max Revive', 2500]],
});
export const REPOSICAO_PADRAO = Object.freeze({
  enabled: false,
  reservaGold: 0,
  limiteDia: 500000,
  grupos: { bola: { ativo: true, id: 4, min: 200, alvo: 1000 }, pocao: { ativo: true, id: 203, min: 50, alvo: 300 }, revive: { ativo: true, id: 206, min: 10, alvo: 50 } },
});

export function validarReposicao(entrada = {}, base = REPOSICAO_PADRAO) {
  const inteiro = (v, padrao, max) => {
    if (v === '' || v == null) return padrao;
    const x = Math.floor(Number(v));
    return Number.isFinite(x) && x >= 0 ? Math.min(x, max) : padrao;
  };
  const grupos = {};
  for (const [g, lista] of Object.entries(ITENS_REPOSICAO)) {
    const v = (entrada.grupos || {})[g] || {};
    const b = (base.grupos || REPOSICAO_PADRAO.grupos)[g] || REPOSICAO_PADRAO.grupos[g];
    const id = Number(v.id);
    const min = inteiro(v.min, b.min, 99999);
    grupos[g] = {
      ativo: v.ativo === undefined ? b.ativo !== false : v.ativo === true,
      id: lista.some(([i]) => i === id) ? id : b.id,
      min,
      alvo: Math.max(min, inteiro(v.alvo, b.alvo, 99999)),
    };
  }
  const r = {
    enabled: entrada.enabled === true,
    reservaGold: inteiro(entrada.reservaGold, base.reservaGold || 0, 1e12),
    limiteDia: inteiro(entrada.limiteDia, base.limiteDia ?? REPOSICAO_PADRAO.limiteDia, 1e12),
    grupos,
  };
  if (r.enabled && !(r.limiteDia > 0)) throw new Error('diga quantos Coins a reposição pode gastar por dia (maior que 0)');
  if (r.enabled && !Object.values(grupos).some((g) => g.ativo && g.alvo > 0)) throw new Error('marque pelo menos um item para repor');
  return r;
}

// Quanto a reposição (loja do NPC) já gastou hoje, pelo livro do dia.
export function gastoReposicaoHoje(livro) {
  return (livro && Number(livro.gastoReposicao)) || 0;
}
