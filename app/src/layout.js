// Calcula onde cada conta fica dentro da janela. Função pura (sem Electron) para dar para testar.
// modo: 'grid' | 'colunas' | 'foco'. Devolve [{ id, x, y, width, height }] na mesma ordem de `ids`.

export const MODOS = ['grid', 'colunas', 'foco'];

export function calcularLayout({ ids, modo, foco, area, espaco = 4 }) {
  const n = ids.length;
  if (n === 0 || area.w <= 0 || area.h <= 0) return [];
  let caixas;

  if (modo === 'colunas') {
    caixas = ids.map((id, i) => faixa(id, area.x + (i * area.w) / n, area.y, area.w / n, area.h));
  } else if (modo === 'foco') {
    const principal = ids.includes(foco) ? foco : ids[0];
    const outras = ids.filter((id) => id !== principal);
    const lateral = outras.length ? Math.round(area.w * 0.22) : 0;
    const porOutra = outras.length ? area.h / outras.length : 0;
    caixas = ids.map((id) =>
      id === principal
        ? faixa(id, area.x, area.y, area.w - lateral, area.h)
        : faixa(id, area.x + area.w - lateral, area.y + outras.indexOf(id) * porOutra, lateral, porOutra)
    );
  } else {
    const colunas = Math.ceil(Math.sqrt(n));
    const linhas = Math.ceil(n / colunas);
    const w = area.w / colunas;
    const h = area.h / linhas;
    caixas = ids.map((id, i) => faixa(id, area.x + (i % colunas) * w, area.y + Math.floor(i / colunas) * h, w, h));
  }

  const meio = espaco / 2;
  return caixas.map((c) => ({
    id: c.id,
    x: Math.round(c.x + meio),
    y: Math.round(c.y + meio),
    width: Math.max(0, Math.round(c.w - espaco)),
    height: Math.max(0, Math.round(c.h - espaco)),
  }));
}

function faixa(id, x, y, w, h) {
  return { id, x, y, w, h };
}

// Troca duas contas de lugar na ordem (arrastar e soltar).
export function trocarDeLugar(ordem, a, b) {
  const i = ordem.indexOf(a);
  const j = ordem.indexOf(b);
  if (i < 0 || j < 0 || i === j) return ordem.slice();
  const nova = ordem.slice();
  [nova[i], nova[j]] = [nova[j], nova[i]];
  return nova;
}

// Visual Ônix: cada conta é um cartão com cabeçalho (nome, estado, zoom) e leituras (sessão, XP/h, ouro/h...).
// A página do jogo ocupa só o miolo do cartão. Devolve, por conta, o cartão (celula), o retângulo do jogo e onde
// ficam as leituras: 'lado' (grid), 'baixo' (colunas ou cartão estreito), 'faixa' (conta em foco) ou null.
export const CABECALHO = 44;
export const LEITURAS_BAIXO = 132;
export const LEITURAS_FAIXA = 64;
export const larguraLeituras = (w) => (w >= 900 ? 264 : 220);

// borda: espessura da borda do cartão na skin; respiro: espaço entre a borda e a tela do jogo (moldura em volta do jogo).
// semLeituras: contas de jogos que o launcher só abre (sem leituras de XP, ouro...): o jogo ocupa o cartão todo.
export function calcularTelas({ ids, modo, foco, area, espaco = 16, borda = 1, respiro = 0, semLeituras = [] }) {
  const principal = ids.includes(foco) ? foco : ids[0];
  return calcularLayout({ ids, modo, foco, area, espaco }).map((c) => {
    const corpo = { x: c.x + borda, y: c.y + CABECALHO, width: c.width - 2 * borda, height: c.height - CABECALHO - borda };
    const jogo = { ...corpo };
    let leituras = null;
    let tamanho = 0;
    if (semLeituras.includes(c.id)) {
      /* só a tela do jogo */
    } else if (modo === 'foco') {
      if (c.id === principal && corpo.height >= 300) [leituras, tamanho] = ['faixa', LEITURAS_FAIXA];
    } else if (modo === 'colunas' || corpo.width < 560) {
      if (corpo.height >= 360) [leituras, tamanho] = ['baixo', LEITURAS_BAIXO];
    } else {
      [leituras, tamanho] = ['lado', larguraLeituras(corpo.width)];
    }
    if (leituras === 'lado') jogo.width -= tamanho;
    else if (leituras) jogo.height -= tamanho;
    jogo.x += respiro;
    jogo.y += respiro;
    jogo.width = Math.max(0, jogo.width - 2 * respiro);
    jogo.height = Math.max(0, jogo.height - 2 * respiro);
    return { id: c.id, celula: { x: c.x, y: c.y, width: c.width, height: c.height }, jogo, leituras, tamanho };
  });
}
