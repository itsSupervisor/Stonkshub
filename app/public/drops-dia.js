// Histórico de drops por dia (Início). O launcher guarda, por conta, o que caiu em cada dia de Brasília
// (c.dropsPorDia = [{ dia: 'AAAA-MM-DD', drops: { 'Boss Token': 12, 'Shiny visto': 1 } }]) e zera a Sessão do
// jogo à meia-noite. Aqui soma as contas e mostra dia por dia, com o detalhe de cada conta.

function diaBrasiliaPainel(ms) {
  return new Date(ms - 3 * 3600000).toISOString().slice(0, 10);
}

function somarDropsPorDia(contas) {
  const porDia = new Map();
  for (const c of contas || []) {
    for (const d of c.dropsPorDia || []) {
      if (!d || !d.dia) continue;
      if (!porDia.has(d.dia)) porDia.set(d.dia, { dia: d.dia, total: {}, porConta: [] });
      const alvo = porDia.get(d.dia);
      const drops = {};
      for (const [nome, qtd] of Object.entries(d.drops || {})) {
        const n = Number(qtd) || 0;
        if (n <= 0) continue;
        drops[nome] = n;
        alvo.total[nome] = (alvo.total[nome] || 0) + n;
      }
      alvo.porConta.push({ id: c.id, nome: c.nome, drops });
    }
  }
  return [...porDia.values()].sort((a, b) => (a.dia < b.dia ? 1 : -1));
}

function rotuloDia(dia, agora) {
  const hoje = diaBrasiliaPainel(agora);
  const ontem = diaBrasiliaPainel(agora - 86400000);
  const [a, m, d] = dia.split('-');
  const semana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(Date.UTC(+a, +m - 1, +d)).getUTCDay()];
  const data = `${d}/${m}`;
  if (dia === hoje) return `Hoje · ${data}`;
  if (dia === ontem) return `Ontem · ${data}`;
  return `${semana}, ${data}`;
}

// Ordem fixa: shiny primeiro, depois do maior para o menor.
function ordenarDrops(drops) {
  const peso = (n) => (/^Shiny capturado$/.test(n) ? 0 : /^Shiny visto$/.test(n) ? 1 : 2);
  return Object.entries(drops).sort((x, y) => peso(x[0]) - peso(y[0]) || y[1] - x[1]);
}

function chipsDrops(drops) {
  const lista = ordenarDrops(drops);
  if (!lista.length) return '<span class="drop vazio">Nenhum drop raro</span>';
  const ico = (nome) => {
    if (typeof imgDrop !== 'function') return '';
    if (/^Shiny/.test(nome)) return typeof IMG_SHINY !== 'undefined' ? imgDrop(IMG_SHINY) : '';
    return typeof imagemDoDrop === 'function' ? imgDrop(imagemDoDrop(nome)) : '';
  };
  return lista.map(([n, q]) => `<span class="drop${/^Shiny/.test(n) ? ' shiny' : ''}">${ico(n)}${esc(n)} ×${fmt(q)}</span>`).join('');
}

// Dias abertos pelo usuário (o quadro é redesenhado a cada atualização e não pode fechar o que ele abriu).
const diasAbertosDrops = new Set();
let diasDropsMexeu = false;
if (typeof document !== 'undefined') {
  document.addEventListener(
    'toggle',
    (e) => {
      const el = e.target;
      if (!el || !el.classList || !el.classList.contains('dd-dia') || !el.dataset.dia) return;
      diasDropsMexeu = true;
      if (el.open) diasAbertosDrops.add(el.dataset.dia);
      else diasAbertosDrops.delete(el.dataset.dia);
    },
    true,
  );
}

function quadroDropsDia(contas, agora = Date.now()) {
  const dias = somarDropsPorDia(contas);
  const aberto = (dia, i) => (diasDropsMexeu ? diasAbertosDrops.has(dia) : i === 0);
  if (!dias.length) return '<div class="card drops-dia"><h3>Histórico de drops</h3><p class="muted">Ainda sem histórico. O launcher começa a anotar na próxima leitura das contas.</p></div>';
  const blocos = dias
    .map((d, i) => {
      const contasHtml = d.porConta
        .map((c) => `<div class="dd-conta"><b>${esc(c.nome)}</b><div class="achados">${chipsDrops(c.drops)}</div></div>`)
        .join('');
      return `<details class="dd-dia" data-dia="${esc(d.dia)}"${aberto(d.dia, i) ? ' open' : ''}>
        <summary><span class="dd-data">${esc(rotuloDia(d.dia, agora))}</span><span class="achados">${chipsDrops(d.total)}</span></summary>
        <div class="dd-contas">${contasHtml}</div>
      </details>`;
    })
    .join('');
  return `<div class="card drops-dia"><h3>Histórico de drops</h3><p class="muted">O que caiu em cada dia, somando todas as contas. Toque no dia para ver conta por conta. Todo dia às 00:00 o launcher zera a Sessão do jogo sozinho.</p>${blocos}</div>`;
}
