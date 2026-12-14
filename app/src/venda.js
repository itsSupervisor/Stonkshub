// Venda automática dos drops raros no Mercado da Comunidade, em Gemas, pela Rotom Sniper.
// Pedido do dono (14/12/2026).
//
// Como funciona (uma rodada a cada N minutos, um anúncio por rodada):
//   1. lê o inventário (estado do jogo que a /hunt remonta: eu.items = { itemId: quantidade }),
//      os anúncios da conta (Rotom: FETCH_MY_LISTINGS) e os anúncios em Gemas de cada item ligado (FETCH_ITEM_OFFERS);
//   2. decide (puro, testado aqui): vende o que passa do "guardar", pelo menor preço dos outros menos o desconto,
//      nunca abaixo do mínimo por unidade, sem passar do limite de anúncios e sem anunciar de novo um item que já está
//      à venda;
//   3. manda o anúncio pela Rotom (CREATE_MARKET_LISTING → market.criar) e confere em "meus anúncios".
// Tudo começa desligado, cada item também. Sem anúncio dos outros para comparar, não vende (não chuta preço).

// Drops raros com id conhecido (items_db da Rotom, categoria rare_loot). Os nomes são os do jogo em português.
export const ITENS_VENDA = Object.freeze([
  { id: 70000, nome: 'Boss Token' },
  { id: 70011, nome: 'Fragmento de Chave' },
  { id: 70013, nome: 'Fragmento de Bicicleta' },
  { id: 70012, nome: 'Fragmento de Shiny Stone' },
]);
const IDS = new Set(ITENS_VENDA.map((i) => i.id));
export const nomeDoItem = (id) => (ITENS_VENDA.find((i) => i.id === Number(id)) || {}).nome || `item ${id}`;

export const REGRAS_VENDA_PADRAO = Object.freeze({
  vendaLigada: false,
  vendaItens: Object.freeze({}), // { [itemId]: { ativo, guardar, minimo (Gemas por unidade), lote (0 = tudo) } }
  vendaDesconto: 1, // Gemas abaixo do anúncio mais barato dos outros
  vendaMaxAnuncios: 3, // anúncios abertos da conta, no máximo (o jogo dá 5, ou 15 com VIP)
  vendaACadaMinutos: 10,
});

export function validarVenda(entrada = {}) {
  const num = (v, min, max, padrao) => {
    const n = Number(v);
    return v === '' || v == null || !Number.isFinite(n) ? padrao : Math.min(max, Math.max(min, n));
  };
  const itens = {};
  const vindos = entrada.vendaItens && typeof entrada.vendaItens === 'object' ? entrada.vendaItens : {};
  for (const { id } of ITENS_VENDA) {
    const v = vindos[id] || vindos[String(id)];
    if (!v || typeof v !== 'object') continue;
    const minimo = Math.floor(num(v.minimo, 0, 1e9, 0));
    itens[id] = {
      ativo: v.ativo === true && minimo > 0, // sem preço mínimo, o item não vende
      guardar: Math.floor(num(v.guardar, 0, 1e9, 0)),
      minimo,
      lote: Math.floor(num(v.lote, 0, 1e6, 0)),
    };
  }
  return {
    vendaLigada: entrada.vendaLigada === true,
    vendaItens: itens,
    vendaDesconto: Math.floor(num(entrada.vendaDesconto, 0, 1e6, REGRAS_VENDA_PADRAO.vendaDesconto)),
    vendaMaxAnuncios: Math.floor(num(entrada.vendaMaxAnuncios, 1, 15, REGRAS_VENDA_PADRAO.vendaMaxAnuncios)),
    vendaACadaMinutos: Math.floor(num(entrada.vendaACadaMinutos, 5, 24 * 60, REGRAS_VENDA_PADRAO.vendaACadaMinutos)),
  };
}

// O id do item de um anúncio (o jogo manda em formatos diferentes conforme a tela).
export function itemDoAnuncio(l) {
  if (!l || typeof l !== 'object') return null;
  const v = l.itemId ?? l.item_id ?? (l.item && (l.item.id ?? l.item.itemId)) ?? (l.ficha && (l.ficha.itemId ?? l.ficha.id));
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}
const aberto = (l) => !l.estado || l.estado === 'aberto';
const ehGemas = (m) => ['orb', 'orbs', 'gemas', 'gema', 'diamante', 'diamantes'].includes(String(m || 'orb').toLowerCase());

/**
 * O próximo passo da venda.
 * @param lido   { inventario: { itemId: qtd }, meus: [anúncios da conta], ofertas: { itemId: [anúncios em Gemas] | null } }
 * @param regras as regras validadas
 * @returns { tipo: 'nada', motivo } | { tipo: 'anunciar', itemId, nome, qtd, preco, menorDosOutros, motivo }
 */
export function decidirVenda(lido, regras) {
  if (!regras || !regras.vendaLigada) return { tipo: 'nada', motivo: 'venda desligada' };
  const ligados = ITENS_VENDA.filter((i) => regras.vendaItens && regras.vendaItens[i.id] && regras.vendaItens[i.id].ativo);
  if (!ligados.length) return { tipo: 'nada', motivo: 'nenhum item marcado para vender' };
  if (!lido || !lido.inventario) return { tipo: 'nada', motivo: 'inventário ainda não lido' };

  const meus = (Array.isArray(lido.meus) ? lido.meus : []).filter(aberto);
  if (meus.length >= regras.vendaMaxAnuncios) return { tipo: 'nada', motivo: `já tem ${meus.length} anúncio(s) aberto(s), o limite é ${regras.vendaMaxAnuncios}` };
  const meusIds = new Set(meus.map((l) => String(l.id)));
  const itensAVenda = new Set(meus.map(itemDoAnuncio).filter(Boolean));

  const motivos = [];
  for (const item of ligados) {
    const r = regras.vendaItens[item.id];
    const tem = Math.floor(Number(lido.inventario[item.id] ?? lido.inventario[String(item.id)]) || 0);
    if (itensAVenda.has(item.id)) { motivos.push(`${item.nome}: já está à venda`); continue; }
    let qtd = tem - r.guardar;
    if (r.lote > 0) qtd = Math.min(qtd, r.lote);
    if (qtd <= 0) { motivos.push(`${item.nome}: tem ${tem}, guarda ${r.guardar}`); continue; }
    const ofertas = lido.ofertas && lido.ofertas[item.id];
    if (!Array.isArray(ofertas)) { motivos.push(`${item.nome}: o Mercado não respondeu`); continue; }
    const precos = ofertas
      .filter((l) => l && aberto(l) && !meusIds.has(String(l.id)) && ehGemas(l.moeda))
      .map((l) => Number(l.preco))
      .filter((p) => Number.isFinite(p) && p > 0);
    if (!precos.length) { motivos.push(`${item.nome}: ninguém vendendo em Gemas para comparar`); continue; }
    const menor = Math.min(...precos);
    const preco = Math.floor(menor - regras.vendaDesconto);
    if (preco < r.minimo) { motivos.push(`${item.nome}: o mais barato está ${menor} Gemas, abaixo do seu mínimo de ${r.minimo}`); continue; }
    return {
      tipo: 'anunciar', itemId: item.id, nome: item.nome, qtd, preco, menorDosOutros: menor,
      motivo: `${qtd}× ${item.nome} a ${preco} Gemas cada (o mais barato estava ${menor})`,
    };
  }
  return { tipo: 'nada', motivo: motivos.join(' · ') || 'nada para vender' };
}

// ---------- scripts que rodam na página do jogo (mundo MAIN, onde a Rotom escuta as mensagens) ----------

// Lê o inventário, os anúncios da conta e os anúncios em Gemas dos itens pedidos. Só lê.
export async function lerVenda(ids) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const esperar = (tipo, filtro, ms) => new Promise((res) => {
    const fim = setTimeout(() => { window.removeEventListener('message', ouvir); res(null); }, ms);
    function ouvir(ev) {
      const d = ev.data;
      if (ev.source !== window || !d || d.source !== 'ROTOM_SNIPER' || d.type !== tipo) return;
      if (filtro && !filtro(d)) return;
      clearTimeout(fim);
      window.removeEventListener('message', ouvir);
      res(d);
    }
    window.addEventListener('message', ouvir);
  });
  const pedir = (msg) => window.postMessage({ source: 'ROTOM_POPUP', ...msg }, '*');

  const P = window.__pokeidleHunt;
  const eu = P && P.calculo && P.calculo.eu && P.calculo.eu();
  if (!eu) return { ok: false, motivo: 'a /hunt ainda não leu o estado do jogo' };
  if (!eu.items || typeof eu.items !== 'object') return { ok: false, motivo: 'o estado do jogo não trouxe o inventário' };
  const inventario = {};
  for (const id of ids) inventario[id] = Number(eu.items[id] ?? eu.items[String(id)]) || 0;

  const vemMeus = esperar('MY_LISTINGS_UPDATE', null, 8000);
  pedir({ type: 'FETCH_MY_LISTINGS' });
  const meus = await vemMeus;
  if (!meus) return { ok: false, motivo: 'a Rotom não respondeu os seus anúncios (ela está ligada nesta conta?)' };

  const ofertas = {};
  for (const id of ids) {
    if (!(inventario[id] > 0)) continue; // sem o item, nem pergunta o preço
    await espera(1500); // o servidor pede calma ("Devagar")
    const vem = esperar('ITEM_OFFERS_UPDATE', (d) => Number(d.itemId) === id && String(d.moeda) === 'orb', 8000);
    pedir({ type: 'FETCH_ITEM_OFFERS', itemId: id, moeda: 'orb' });
    const r = await vem;
    ofertas[id] = r ? r.linhas || r.offers || [] : null;
  }
  return { ok: true, inventario, meus: Array.isArray(meus.listings) ? meus.listings : [], ofertas };
}

// Cria um anúncio em Gemas e confere em "meus anúncios" (a Rotom pede a lista 0,6 s depois de criar).
export async function anunciar(passo) {
  const esperar = (tipo, ms) => new Promise((res) => {
    const fim = setTimeout(() => { window.removeEventListener('message', ouvir); res(null); }, ms);
    function ouvir(ev) {
      const d = ev.data;
      if (ev.source !== window || !d || d.source !== 'ROTOM_SNIPER' || d.type !== tipo) return;
      clearTimeout(fim);
      window.removeEventListener('message', ouvir);
      res(d);
    }
    window.addEventListener('message', ouvir);
  });
  const vem = esperar('MY_LISTINGS_UPDATE', 10000);
  window.postMessage({ source: 'ROTOM_POPUP', type: 'CREATE_MARKET_LISTING', tipo: 'item', itemId: passo.itemId, qtd: passo.qtd, preco: passo.preco, moeda: 'orb' }, '*');
  const meus = await vem;
  if (!meus) return { ok: false, motivo: 'o Mercado não confirmou o anúncio' };
  const lista = Array.isArray(meus.listings) ? meus.listings : [];
  const achou = lista.some((l) => {
    const v = l && (l.itemId ?? l.item_id ?? (l.item && (l.item.id ?? l.item.itemId)) ?? (l.ficha && (l.ficha.itemId ?? l.ficha.id)));
    return Number(v) === passo.itemId && (!l.estado || l.estado === 'aberto');
  });
  return achou ? { ok: true, motivo: 'anúncio aberto' } : { ok: false, motivo: 'o anúncio não apareceu em "meus anúncios" (o jogo recusou?)' };
}

export const scriptLerVenda = (ids) => `(${lerVenda.toString()})(${JSON.stringify(ids.map(Number))})`;
export const scriptAnunciar = (passo) =>
  `(${anunciar.toString()})(${JSON.stringify({ itemId: Number(passo.itemId), qtd: Math.floor(Number(passo.qtd)), preco: Math.floor(Number(passo.preco)) })})`;
