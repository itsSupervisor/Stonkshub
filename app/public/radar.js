// Painel: Radar de Mercado (extensão dos jogadores) dentro do cartão do sniper. Usa os ajudantes de painel.js e
// acaoSniper de sniper.js. Divisão com a Rotom: Pokémon do Mercado = Radar; itens = Rotom; reposição na loja = Radar.
const NOME_VEREDITO = { excepcional: 'EXCEPCIONAL', otimo: 'ÓTIMO ou melhor', bom: 'BOM ou melhor' };

function blocoRadarMercado(c, status) {
  const esc0 = c.radar.escolha;
  const cp = esc0.compra;
  const ligarCompra = criar('input', { type: 'checkbox', checked: !!cp.ligado });
  const moeda = escolha(cp.moeda || 'g', [['g', 'Gemas'], ['c', 'Coins']]);
  const veredito = escolha(cp.vereditoMin || 'otimo', Object.entries(NOME_VEREDITO));
  const precoMax = numeroInput(cp.precoMax || '', { min: 0, placeholder: 'por Pokémon' });
  const gastoDia = numeroInput(cp.gastoDia || '', { min: 0, placeholder: 'vazio = o orçamento' });
  const comprasDia = numeroInput(cp.comprasDia || 3, { min: 1, max: 50 });
  const especies = criar('input', { type: 'text', value: (cp.especies || []).join(', '), placeholder: 'vazio = qualquer espécie' });
  const salvarCompra = criar('button', { type: 'button', textContent: 'Salvar compra de Pokémon' });
  salvarCompra.addEventListener('click', () =>
    acaoSniper(c.id, 'radar-compra', { ligado: ligarCompra.checked, moeda: moeda.value, vereditoMin: veredito.value, precoMax: precoMax.value, gastoDia: gastoDia.value, comprasDia: comprasDia.value, especies: especies.value }, status));

  // Reposição: os itens vêm da loja que o Radar leu do jogo (aparece depois de abrir a loja uma vez).
  const rp = esc0.reposicao;
  const ligarRep = criar('input', { type: 'checkbox', checked: !!rp.ligado });
  const reserva = numeroInput(rp.reservaCoins || '', { min: 0, placeholder: 'Coins que nunca gasta' });
  const listaRep = criar('div', { className: 'regras' });
  let lojaVista = '';
  const desenharLoja = (loja) => {
    const chave = loja.map((i) => `${i.kind}:${i.id}`).join(',');
    if (chave === lojaVista) return;
    lojaVista = chave;
    const atuais = Object.fromEntries((rp.regras || []).map((r) => [`${r.kind}:${r.id}`, r]));
    listaRep.innerHTML = '';
    if (!loja.length) {
      listaRep.append(criar('div', { className: 'linha', textContent: 'Abra a loja do jogo uma vez para o Radar conhecer os itens.' }));
      return;
    }
    for (const i of loja) {
      const r = atuais[`${i.kind}:${i.id}`] || {};
      const min = numeroInput(r.minimo || '', { min: 0, placeholder: 'mínimo' });
      const alvo = numeroInput(r.alvo || '', { min: 0, placeholder: 'repõe até' });
      min.dataset.kind = alvo.dataset.kind = i.kind;
      min.dataset.id = alvo.dataset.id = i.id;
      min.dataset.campo = 'minimo';
      alvo.dataset.campo = 'alvo';
      listaRep.append(criar('div', { className: 'regra' }, [criar('span', { textContent: `${i.nome} · ${fmt(i.preco)} Coins` }), min, alvo]));
    }
  };
  const salvarRep = criar('button', { type: 'button', textContent: 'Salvar reposição' });
  salvarRep.addEventListener('click', () => {
    const regras = {};
    for (const inp of listaRep.querySelectorAll('input[data-campo]')) {
      const k = `${inp.dataset.kind}:${inp.dataset.id}`;
      regras[k] = regras[k] || { kind: inp.dataset.kind, id: inp.dataset.id };
      regras[k][inp.dataset.campo] = inp.value;
    }
    acaoSniper(c.id, 'radar-reposicao', { ligado: ligarRep.checked, reservaCoins: reserva.value, regras: Object.values(regras).filter((r) => Number(r.alvo) > 0) }, status);
  });

  const linha = criar('div', { className: 'linha' });
  const historico = criar('ul', { className: 'historico' });
  const caixa = criar('details', { open: true }, [
    criar('summary', { textContent: 'Radar de Mercado (compra de Pokémon e reposição)' }),
    criar('p', { className: 'nota', textContent: 'Para as duas extensões não disputarem os mesmos anúncios: Pokémon do Mercado = Radar (compra pelo veredito, ele sabe o valor de mercado); itens do Mercado = Rotom (regras acima); bolas e poções na loja = Radar. O orçamento do dia é um só para as duas: o Radar só recebe o que sobra e para quando acaba.' }),
    linha,
    criar('fieldset', {}, [
      criar('legend', {}, [criar('label', { className: 'check' }, [ligarCompra, 'Comprar Pokémon pelo veredito do Radar'])]),
      criar('div', { className: 'duas' }, [campo('Veredito mínimo', veredito), campo('Moeda', moeda), campo('Preço máximo por Pokémon', precoMax), campo('Gasto máximo por dia', gastoDia, 'Nunca passa do que sobra do orçamento.'), campo('Compras por dia', comprasDia), campo('Só estas espécies', especies)]),
      criar('p', { className: 'nota', textContent: 'Desligue o radar da Rotom (shiny/P5/nota) antes: só um dos dois compra Pokémon.' }),
      criar('div', { className: 'botoes' }, [salvarCompra]),
    ]),
    criar('fieldset', {}, [
      criar('legend', {}, [criar('label', { className: 'check' }, [ligarRep, 'Repor bolas, poções e revives na loja (Coins)'])]),
      campo('Reserva de Coins', reserva, 'O Radar nunca gasta abaixo disso. O launcher aumenta a reserva para a reposição não passar do orçamento do dia.'),
      criar('div', { className: 'linha', textContent: 'Item · mínimo (abaixo disso compra) · repõe até' }),
      listaRep,
      criar('div', { className: 'botoes' }, [salvarRep]),
    ]),
    criar('details', {}, [criar('summary', { textContent: 'Histórico do Radar' }), historico]),
  ]);

  const vivo = (c2) => {
    const r = c2.radar;
    const e = r && r.estado;
    if (!e) {
      linha.textContent = (r && r.erro) || 'lendo o Radar…';
      return;
    }
    const nv = e.nivel || {};
    const ritmo = (x, rot) => (x ? `${rot} nv ${fmt(x.level)}${x.xpH > 0 ? ' · ' + fmt(Math.round(x.xpH)) + ' XP/h' : ''}` : '');
    const pausa = e.pausaAte > Date.now() ? ` · <b>pausado</b> até ${new Date(e.pausaAte).toLocaleTimeString('pt-BR')} (3 recusas)` : '';
    linha.innerHTML = `Compra de Pokémon <b>${e.compra.ligado ? 'ligada' : 'desligada'}</b>${e.compra.ligado ? ` (${NOME_VEREDITO[e.compra.vereditoMin] || ''}, até ${fmt(e.compra.precoMax)} ${e.compra.moeda === 'c' ? 'Coins' : 'Gemas'})` : ''} · reposição <b>${e.reposicao.ligado ? 'ligada' : 'desligada'}</b> · sobra hoje ${fmt(e.resta.coins)} Coins, ${fmt(e.resta.gemas)} Gemas${pausa}${e.versaoNova ? ` · <b>Radar ${esc(e.versaoNova)} disponível</b> (atualize no Chrome e copie de novo)` : ''}<br>${esc([ritmo(nv.tr, 'Treinador'), nv.pk ? ritmo(nv.pk, nv.pk.nome || 'Pokémon') : ''].filter(Boolean).join(' · '))}`;
    desenharLoja(e.loja || []);
    historico.innerHTML = (e.registro || []).length
      ? e.registro.map((l) => `<li><small>${new Date(l.em).toLocaleString('pt-BR')}</small> <b>${esc(l.acao)}</b> ${esc(l.nome || '')}${l.preco != null ? ' · ' + fmt(l.preco) + ' ' + (l.m === 'c' ? 'Coins' : 'Gemas') : ''}${l.info ? ' · ' + esc(l.info) : ''}</li>`).join('')
      : '<li>Nada ainda.</li>';
  };
  return { caixa, vivo };
}
