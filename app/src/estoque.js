// Estoque baixo de poções e revives (pura, testável). O mínimo vem de config.json "estoqueMinimo".
export const ESTOQUE_PADRAO = { pocoes: 100, revives: 20 };

export function minimosEstoque(cfg) {
  const n = (v, p) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : p);
  return { pocoes: n(cfg && cfg.pocoes, ESTOQUE_PADRAO.pocoes), revives: n(cfg && cfg.revives, ESTOQUE_PADRAO.revives) };
}

// Baixo quando o total cai abaixo do mínimo; só volta a "ok" com 20% de folga, para não avisar de novo a cada uso.
export function avaliarEstoque(estoque, minimos, anterior = null) {
  if (!estoque) return null;
  const tipo = (qtd, min, estavaBaixo) => {
    if (qtd == null || !min) return false;
    return estavaBaixo ? qtd < Math.ceil(min * 1.2) : qtd < min;
  };
  const pocoesBaixo = tipo(estoque.pocoes, minimos.pocoes, anterior && anterior.pocoesBaixo);
  const revivesBaixo = tipo(estoque.revives, minimos.revives, anterior && anterior.revivesBaixo);
  const partes = [];
  if (pocoesBaixo) partes.push(`${Number(estoque.pocoes).toLocaleString('pt-BR')} ${estoque.pocoes === 1 ? 'poção' : 'poções'}`);
  if (revivesBaixo) partes.push(`${Number(estoque.revives).toLocaleString('pt-BR')} ${estoque.revives === 1 ? 'revive' : 'revives'}`);
  return {
    pocoes: estoque.pocoes,
    revives: estoque.revives,
    pocoesMin: minimos.pocoes,
    revivesMin: minimos.revives,
    pocoesBaixo,
    revivesBaixo,
    baixo: pocoesBaixo || revivesBaixo,
    resumo: partes.length ? `Restam ${partes.join(' e ')}. Reponha pela loja do jogo.` : '',
    autoPocao: estoque.autoPocao,
    autoRevive: estoque.autoRevive,
  };
}

// Avisar só quando um tipo passa de ok para baixo.
export function novoEstoqueBaixo(antes, agora) {
  if (!agora) return false;
  return (agora.pocoesBaixo && !(antes && antes.pocoesBaixo)) || (agora.revivesBaixo && !(antes && antes.revivesBaixo));
}
