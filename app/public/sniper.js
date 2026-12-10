// Painel: Sniper do Mercado (Rotom Sniper). Usa os ajudantes de painel.js (api, criar, opcao, campo, numeroInput, esc, fmt).
const sniperMontados = new Map(); // contaId → { vivo(c) }
const STATUS_LOG = {
  CONFIRMADO: 'comprou', DISPARADO: 'tentou', AGENDADO: 'agendou', 'NO SORTEIO': 'no sorteio', RECUSADO: 'recusado',
  BLOQUEADO: 'bloqueado (teto)', SALDO_INSUFICIENTE: 'sem saldo', SLOTS_LOTADOS: 'slots lotados', REPOSTO: 'repôs na loja',
};
const moedaTxt = (m) => (m === 'gold' || m === 'coins' ? 'Coins' : 'Gemas');

async function acaoSniper(contaId, acao, corpo, status) {
  status.textContent = '…';
  try {
    const r = await api(`/api/contas/${encodeURIComponent(contaId)}/sniper/${acao}`, { method: 'POST', body: JSON.stringify(corpo || {}) });
    status.textContent = r.resultado || 'ok';
    atualizar();
    return true;
  } catch (e) {
    if (e.message !== 'não autenticado') status.textContent = 'Erro: ' + e.message;
    return false;
  }
}

// Reposição automática: quando a bola, a poção ou o revive ficam abaixo do mínimo, a Rotom compra na loja do NPC
// até completar. O launcher desliga quando o gasto do dia chega ao teto.
const ITENS_REPOSICAO = {
  bola: ['Pokébolas', [[1, 'Poké Ball', 5], [2, 'Great Ball', 20], [3, 'Super Ball', 50], [4, 'Ultra Ball', 130]]],
  pocao: ['Poções', [[200, 'Small Potion', 50], [201, 'Great Potion', 150], [202, 'Ultra Potion', 400], [203, 'Hyper Potion', 800], [204, 'Ultimate Potion', 1500], [207, 'Medicine', 500], [70070, 'Golden Potion', 2500]]],
  revive: ['Revives', [[205, 'Revive', 600], [206, 'Max Revive', 2500]]],
};
function blocoReposicao(contaId, status) {
  const ligar = criar('input', { type: 'checkbox' });
  const limite = numeroInput('', { min: 1, placeholder: 'ex.: 500000' });
  const reserva = numeroInput('', { min: 0, placeholder: '0' });
  const linha = criar('div', { className: 'linha' });
  const grupos = {};
  const caixasGrupo = Object.entries(ITENS_REPOSICAO).map(([g, [rotulo, itens]]) => {
    const ativo = criar('input', { type: 'checkbox' });
    const item = criar('select', {}, itens.map(([id, nome, preco]) => opcao(String(id), `${nome} · ${fmt(preco)} Coins`)));
    const min = numeroInput('', { min: 0 });
    const alvo = numeroInput('', { min: 0 });
    grupos[g] = { ativo, item, min, alvo };
    return criar('fieldset', {}, [
      criar('legend', {}, [criar('label', { className: 'check' }, [ativo, rotulo])]),
      campo('Item', item),
      criar('div', { className: 'duas' }, [campo('Comprar quando ficar abaixo de', min), campo('Completar até', alvo)]),
    ]);
  });
  const salvar = criar('button', { type: 'button', className: 'principal', textContent: 'Salvar reposição' });
  salvar.addEventListener('click', () => {
    const corpo = { enabled: ligar.checked, limiteDia: limite.value, reservaGold: reserva.value, grupos: {} };
    for (const [g, x] of Object.entries(grupos)) corpo.grupos[g] = { ativo: x.ativo.checked, id: Number(x.item.value), min: x.min.value, alvo: x.alvo.value };
    acaoSniper(contaId, 'reposicao', corpo, status);
  });
  const caixa = criar('details', { className: 'reposicao' }, [
    criar('summary', { textContent: 'Reposição automática: comprar bola, poção e revive quando acabar' }),
    linha,
    criar('label', { className: 'check' }, [ligar, 'Ligar a reposição automática']),
    criar('div', { className: 'duas' }, [
      campo('Teto por dia (Coins)', limite, 'O launcher desliga a reposição quando o gasto do dia chega aqui.'),
      campo('Nunca deixar o ouro abaixo de', reserva, 'Reserva de Coins que a reposição não toca.'),
    ]),
    ...caixasGrupo,
    criar('p', { className: 'nota', textContent: 'Quem compra é a Rotom Sniper, na loja do NPC do jogo, pelo preço da loja. Cada compra aparece no histórico e conta no gasto do dia.' }),
    criar('div', { className: 'botoes' }, [salvar]),
  ]);
  let preenchido = false;
  const vivo = (r) => {
    if (!r) {
      linha.textContent = 'lendo a Rotom…';
      return;
    }
    linha.innerHTML = r.porRadar
      ? 'A reposição do <b>Radar de Mercado</b> está ligada: só uma pode repor.'
      : `<b>${r.ligada ? 'Ligada' : 'Desligada'}</b>${r.desligouPor && !r.ligada ? ' (' + esc(r.desligouPor) + ')' : ''} · gastou hoje <b>${fmt(r.gastoHoje)}</b> de ${fmt(r.config.limiteDia)} Coins`;
    if (preenchido) return; // não apaga o que a pessoa está digitando
    preenchido = true;
    ligar.checked = r.ligada;
    limite.value = r.config.limiteDia || '';
    reserva.value = r.config.reservaGold || '';
    for (const [g, x] of Object.entries(grupos)) {
      const v = r.config.grupos[g];
      x.ativo.checked = v.ativo;
      x.item.value = String(v.id);
      x.min.value = v.min;
      x.alvo.value = v.alvo;
    }
  };
  return { caixa, vivo };
}

function blocoRadar(contaId, cfg, status) {
  const parte = (rotulo, ligado, coins, gemas, extra = []) => {
    const chk = criar('input', { type: 'checkbox', checked: !!ligado });
    const c = numeroInput(coins || '', { min: 0, placeholder: 'não compra' });
    const g = numeroInput(gemas || '', { min: 0, placeholder: 'não compra' });
    const caixa = criar('fieldset', {}, [
      criar('legend', {}, [criar('label', { className: 'check' }, [chk, rotulo])]),
      criar('div', { className: 'duas' }, [campo('Teto em Coins', c), campo('Teto em Gemas', g)]),
      ...extra,
    ]);
    return { caixa, valor: () => ({ ligado: chk.checked, tetoCoins: c.value, tetoGemas: g.value }) };
  };
  const shiny = parte('Qualquer shiny', cfg.snipeAnyShiny, cfg.maxPriceShinyGold, cfg.maxPriceShinyGems);
  const p5 = parte('Qualquer P5 (potência 5)', cfg.snipeAnyP5, cfg.maxPriceP5Gold, cfg.maxPriceP5Gems);
  const minima = numeroInput(cfg.minNote ?? 7, { min: 0, max: 10, step: 0.1 });
  const nota = parte('Por nota', cfg.snipeByNote, cfg.maxPriceNoteGold, cfg.maxPriceNoteGems, [campo('Nota mínima (0 a 10)', minima)]);
  const outland = criar('input', { type: 'checkbox', checked: !!cfg.ignoreOutland });
  const salvar = criar('button', { type: 'button', textContent: 'Salvar radar' });
  salvar.addEventListener('click', () =>
    acaoSniper(contaId, 'radar', { shiny: shiny.valor(), p5: p5.valor(), nota: { ...nota.valor(), minima: minima.value }, ignorarOutland: outland.checked }, status));
  return criar('details', {}, [
    criar('summary', { textContent: 'Radar de pokémon (cada filtro ligado usa 1 slot)' }),
    criar('p', { className: 'nota', textContent: 'Pokémon que cai em mais de um filtro usa o menor teto. Teto vazio não compra naquela moeda.' }),
    shiny.caixa, p5.caixa, nota.caixa,
    criar('label', { className: 'check' }, [outland, 'Ignorar variantes Outland']),
    criar('div', { className: 'botoes' }, [salvar]),
  ]);
}

function blocoNovaRegra(contaId, status) {
  const item = criar('select', {}, [opcao('', '— carregue os itens —')]);
  const carregar = criar('button', { type: 'button', textContent: 'Carregar itens' });
  carregar.addEventListener('click', async () => {
    carregar.disabled = true;
    try {
      const r = await api(`/api/contas/${encodeURIComponent(contaId)}/sniper/catalogo`);
      const grupos = new Map();
      for (const i of r.itens) {
        const g = i.categoryLabel || 'Outros';
        if (!grupos.has(g)) grupos.set(g, []);
        grupos.get(g).push(i);
      }
      item.replaceChildren(opcao('', '— escolha o item —'), ...[...grupos].map(([g, itens]) =>
        criar('optgroup', { label: g }, itens.sort((a, b) => a.name.localeCompare(b.name)).map((i) => opcao(String(i.id), i.name)))));
      status.textContent = `${r.itens.length} itens no catálogo da Rotom`;
    } catch (e) {
      status.textContent = 'Erro: ' + e.message;
    } finally {
      carregar.disabled = false;
    }
  });
  const coins = numeroInput('', { min: 0, placeholder: 'vazio: não compra' });
  const gemas = numeroInput('', { min: 0, placeholder: 'vazio: não compra' });
  const qtd = numeroInput(1, { min: 1, max: 20 });
  const infinito = criar('input', { type: 'checkbox' });
  const criarBtn = criar('button', { type: 'button', className: 'principal', textContent: 'Criar regra de compra' });
  criarBtn.addEventListener('click', async () => {
    const ok = await acaoSniper(contaId, 'adicionar', { itemId: item.value, tetoCoins: coins.value, tetoGemas: gemas.value, qtd: qtd.value, infinito: infinito.checked }, status);
    if (ok) { coins.value = ''; gemas.value = ''; qtd.value = 1; infinito.checked = false; }
  });
  return criar('fieldset', {}, [
    criar('legend', { textContent: 'Nova regra de compra (item)' }),
    criar('div', { className: 'botoes' }, [carregar]),
    campo('Item', item),
    criar('div', { className: 'tres' }, [campo('Teto em Coins (por un.)', coins), campo('Teto em Gemas (por un.)', gemas), campo('Quantidade máx. (até 20)', qtd)]),
    criar('label', { className: 'check' }, [infinito, 'Sem limite de quantidade (o orçamento do dia ainda vale)']),
    criar('div', { className: 'botoes' }, [criarBtn]),
  ]);
}

function cartaoSniper(c) {
  const sn = c.sniper;
  const status = criar('span', { className: 'status' });
  const estadoLinha = criar('div', { className: 'linha' });
  const regras = criar('div', { className: 'regras' });
  const historico = criar('ul', { className: 'historico' });
  const ligar = criar('button', { type: 'button', className: 'principal' });
  ligar.addEventListener('click', () => acaoSniper(c.id, ligar.dataset.ligado === '1' ? 'desligar' : 'ligar', {}, status));

  const coinsDia = numeroInput(sn.orcamento.coinsPorDia || '', { min: 0, placeholder: '0 = não gasta Coins' });
  const gemasDia = numeroInput(sn.orcamento.gemasPorDia || '', { min: 0, placeholder: '0 = não gasta Gemas' });
  const salvarOrc = criar('button', { type: 'button', textContent: 'Salvar orçamento' });
  salvarOrc.addEventListener('click', () => acaoSniper(c.id, 'orcamento', { coinsPorDia: coinsDia.value, gemasPorDia: gemasDia.value }, status));

  const reposicao = blocoReposicao(c.id, status);
  const radarLugar = criar('div');
  let radarFeito = false;
  const radarMercado = c.radar && typeof blocoRadarMercado === 'function' ? blocoRadarMercado(c, status) : null;

  regras.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-regra]');
    if (!b) return;
    if (b.dataset.op === 'remover' && !confirm('Remover esta regra de compra?')) return;
    acaoSniper(c.id, b.dataset.op, { id: b.dataset.regra }, status);
  });

  const caixa = criar('div', { className: 'form-auto' }, [
    criar('div', { className: 'topo' }, [criar('h2', { textContent: c.nome }), ligar]),
    estadoLinha,
    criar('p', { className: 'nota', textContent: 'Quem consulta o mercado e compra é a Rotom Sniper (direto no servidor do jogo, logo depois da retenção de 2 min). O launcher controla as regras, avisa cada compra e desliga o sniper quando o orçamento do dia acaba. Uma ordem pode passar do que resta do orçamento.' }),
    criar('fieldset', {}, [
      criar('legend', { textContent: 'Orçamento por dia (vira às 18:00 de Brasília)' }),
      criar('div', { className: 'duas' }, [campo('Coins por dia', coinsDia), campo('Gemas por dia', gemasDia)]),
      criar('div', { className: 'botoes' }, [salvarOrc]),
    ]),
    reposicao.caixa,
    blocoNovaRegra(c.id, status),
    criar('fieldset', {}, [criar('legend', { textContent: 'Regras de compra' }), regras]),
    radarLugar,
    ...(radarMercado ? [radarMercado.caixa] : []),
    criar('details', {}, [criar('summary', { textContent: 'Histórico da Rotom' }), historico]),
    criar('div', { className: 'botoes' }, [status]),
  ]);

  const vivo = (c2) => {
    if (radarMercado) radarMercado.vivo(c2);
    const s = c2.sniper;
    const e = s.estado;
    reposicao.vivo(e && e.reposicao);
    const ligado = !!(e && e.ligado);
    ligar.dataset.ligado = ligado ? '1' : '0';
    ligar.textContent = ligado ? 'Desligar sniper' : 'Ligar sniper';
    const g = s.gastoHoje;
    const o = s.orcamento;
    estadoLinha.innerHTML = e
      ? `<b>${ligado ? 'Ligado' : 'Desligado'}</b>${s.desligouPor && !ligado ? ' (' + esc(s.desligouPor) + ')' : ''} · hoje: <b>${fmt(g.coins)}</b> de ${fmt(o.coinsPorDia)} Coins · <b>${fmt(g.gemas)}</b> de ${fmt(o.gemasPorDia)} Gemas · slots ${fmt(e.slots.usados)}/${fmt(e.slots.maximo)}${e.vip ? ' (VIP)' : ''} · saldo ${fmt(e.saldo.coins)} Coins, ${fmt(e.saldo.gemas)} Gemas`
      : esc(s.erro || 'lendo a Rotom…');
    if (!e) return;
    regras.innerHTML = e.regras.length
      ? e.regras.map((r) => `<div class="regra${r.active ? '' : ' pausada'}"><span><b>${esc(r.targetName)}</b> · ${r.maxPriceGold ? fmt(r.maxPriceGold) + ' Coins' : ''}${r.maxPriceGold && r.maxPriceGems ? ' / ' : ''}${r.maxPriceGems ? fmt(r.maxPriceGems) + ' Gemas' : ''} por un. · ${r.infinite ? '∞' : 'até ' + fmt(r.maxQty)} · comprou ${fmt(r.totalBought || 0)}${r.active ? '' : ' · pausada'}</span>
          <button type="button" data-regra="${esc(r.id)}" data-op="alternar">${r.active ? 'Pausar' : 'Ativar'}</button>
          <button type="button" data-regra="${esc(r.id)}" data-op="remover">Remover</button></div>`).join('')
      : '<div class="linha">Nenhuma regra.</div>';
    historico.innerHTML = e.logs.length
      ? e.logs.map((l) => `<li><small>${new Date(l.em).toLocaleString('pt-BR')}</small> <b>${esc(STATUS_LOG[l.status] || l.status)}</b> ${esc(l.item)}${l.preco != null ? ' · ' + fmt(l.preco) + ' ' + moedaTxt(l.moeda) : ''}</li>`).join('')
      : '<li>Nada ainda.</li>';
    if (!radarFeito) {
      radarFeito = true;
      radarLugar.append(blocoRadar(c.id, e.config || {}, status));
    }
  };
  return { caixa, vivo };
}

function atualizarSniper(contas) {
  const lugar = document.getElementById('sniper');
  if (!lugar) return;
  const com = contas.filter((c) => c.sniper);
  document.getElementById('secao-sniper').hidden = com.length === 0;
  for (const c of com) {
    if (!sniperMontados.has(c.id)) {
      const m = cartaoSniper(c);
      sniperMontados.set(c.id, m);
      lugar.append(m.caixa);
    }
    sniperMontados.get(c.id).vivo(c);
  }
}
