// Painel: lives da Twitch e da Kick por conta (assistir canais oficiais, juntar pontos, resgatar bônus).
// Usa os ajudantes de painel.js (api, criar, opcao, campo, numeroInput, escolha, esc, fmt).
const livesMontadas = new Map();
const NOME_PLAT = { twitch: 'Twitch', kick: 'Kick' };
const NOME_TIPO = { shiny: 'Shiny Boost', captura: 'Capture Boost', xp: 'XP' };

async function acaoLives(contaId, acao, corpo, status) {
  status.textContent = '…';
  try {
    const r = await api(`/api/contas/${encodeURIComponent(contaId)}/lives/${acao}`, { method: 'POST', body: JSON.stringify(corpo || {}) });
    status.textContent = r.resultado || 'ok';
    atualizar();
  } catch (e) {
    if (e.message !== 'não autenticado') status.textContent = 'Erro: ' + e.message;
  }
}

function cartaoLives(c) {
  const r = c.lives.regras;
  const status = criar('span', { className: 'status' });
  const ligado = criar('input', { type: 'checkbox', checked: r.ligado });
  const plat = {};
  const blocosPlat = ['twitch', 'kick'].map((p) => {
    const lig = criar('input', { type: 'checkbox', checked: r[p].ligado });
    const canais = escolha(String(r[p].canais), (p === 'twitch' ? [0, 1, 2] : [0, 1, 2, 3, 4]).map((n) => [String(n), n === 0 ? 'nenhum' : n === 1 ? '1 canal' : `${n} canais`]));
    const fav = criar('input', { type: 'text', value: r[p].favoritos.join(', '), placeholder: 'ex.: rodil, kennzy (vazio = automático)' });
    plat[p] = { lig, canais, fav };
    return criar('fieldset', {}, [
      criar('legend', {}, [criar('label', { className: 'check' }, [lig, NOME_PLAT[p]])]),
      criar('div', { className: 'duas' }, [campo('Assistir', canais), campo('Canais favoritos (oficiais)', fav, 'Os pontos são por canal: fixar canais acumula pontos mais rápido.')]),
    ]);
  });
  const situacaoLogin = {};
  const conectar = criar('fieldset', {}, [
    criar('legend', { textContent: '1º passo: conectar a Twitch e a Kick desta conta (uma vez só)' }),
    criar('p', { className: 'nota', textContent: 'Clique em "Entrar": a página de login abre na janela "Lives", no computador do launcher. Entre com a Twitch/Kick vinculada a esta conta do jogo e clique em "Já entrei". O launcher não vê nem guarda a senha.' }),
    ...['twitch', 'kick'].map((p) => {
      const entrar = criar('button', { type: 'button', className: 'principal', textContent: `Entrar na ${NOME_PLAT[p]}` });
      entrar.addEventListener('click', () => acaoLives(c.id, `entrar-${p}`, {}, status));
      const ja = criar('button', { type: 'button', textContent: 'Já entrei' });
      ja.addEventListener('click', () => acaoLives(c.id, `ja-entrei-${p}`, {}, status));
      situacaoLogin[p] = criar('span', { className: 'status' });
      return criar('div', { className: 'botoes' }, [criar('b', { textContent: NOME_PLAT[p] }), situacaoLogin[p], entrar, ja]);
    }),
  ]);
  const resg = {};
  const linhasResgate = ['shiny', 'captura', 'xp'].map((t) => {
    const lig = criar('input', { type: 'checkbox', checked: r.resgate[t].ligado });
    const horas = escolha(String(r.resgate[t].horas), [['1', '1 h'], ['3', 'pacote 3 h'], ['5', 'pacote 5 h'], ['10', 'pacote 10 h']]);
    resg[t] = { lig, horas };
    return criar('div', { className: 'duas' }, [criar('label', { className: 'check' }, [lig, `Resgatar ${NOME_TIPO[t]}`]), campo('De quantas horas', horas)]);
  });
  const guardar = criar('input', { type: 'checkbox', checked: r.guardarShinyDuranteUpar });
  const salvar = criar('button', { type: 'button', className: 'principal', textContent: 'Salvar lives' });
  salvar.addEventListener('click', () =>
    acaoLives(c.id, 'salvar', {
      ligado: ligado.checked,
      twitch: { ligado: plat.twitch.lig.checked, canais: plat.twitch.canais.value, favoritos: plat.twitch.fav.value },
      kick: { ligado: plat.kick.lig.checked, canais: plat.kick.canais.value, favoritos: plat.kick.fav.value },
      resgate: Object.fromEntries(Object.entries(resg).map(([t, x]) => [t, { ligado: x.lig.checked, horas: x.horas.value }])),
      guardarShinyDuranteUpar: guardar.checked,
    }, status));
  const mostrar = criar('button', { type: 'button', textContent: 'Mostrar a janela Lives no PC' });
  mostrar.addEventListener('click', () => acaoLives(c.id, 'mostrar', {}, status));
  const vivo = criar('div');

  const caixa = criar('div', { className: 'form-auto' }, [
    criar('div', { className: 'topo' }, [criar('h2', { textContent: c.nome }), criar('label', { className: 'check' }, [ligado, 'Ligadas'])]),
    criar('p', { className: 'nota', textContent: 'Assiste aos canais oficiais do jogo ao vivo (160p, sem som), coleta o baú e lê os pontos de cada canal. Quando um canal tem pontos para as horas escolhidas, resgata o bônus (prioridade: Shiny, Captura, XP). Até 2 lives da Twitch (a Twitch só conta 2 canais assistidos ao mesmo tempo) e 4 da Kick por conta. Cada live usa cerca de 300 MB de RAM: o launcher não baixa imagens, emotes e anúncios, esconde as mensagens do chat e recarrega a live que passar de 500 MB.' }),
    conectar,
    vivo,
    ...blocosPlat,
    criar('fieldset', {}, [
      criar('legend', { textContent: 'Resgate automático (custo × horas; prioridade Shiny → Captura → XP)' }),
      ...linhasResgate,
      criar('label', { className: 'check' }, [guardar, 'Guardar os pontos do Shiny enquanto o bônus de XP manda upar (se "upar" ganha no filtro da automação)']),
    ]),
    criar('div', { className: 'botoes' }, [salvar, mostrar, status]),
  ]);

  const atualizarVivo = (c2) => {
    const l = c2.lives;
    for (const p of ['twitch', 'kick']) {
      const v = (l.vinculadas || {})[p];
      situacaoLogin[p].textContent = (l.entrandoEm || []).includes(p)
        ? 'esperando você entrar na janela Lives…'
        : (l.logado || {})[p] === true
          ? 'conectada ✓'
          : (l.logado || {})[p] === false
            ? 'não conectada'
            : 'ainda não conferida (ligue as lives ou clique em Entrar)';
      if (v) situacaoLogin[p].textContent += ` · no jogo: ${v}`;
    }

    const b = c2.automacao && c2.automacao.bonus;
    const slots = l.slots.length
      ? l.slots.map((s) => {
          const e = s.estado || {};
          const situacao = !s.canal ? 'sem canal ao vivo' : e.precisaEntrar ? 'precisa entrar' : e.erro ? 'erro: ' + e.erro : !e.lidoEm ? 'abrindo' : e.tocando ? 'assistindo' : 'parado';
          const plano = e.plano ? (e.plano.esperando ? ` · ${NOME_TIPO[e.plano.tipo]} ${e.plano.horas} h: faltam ${fmt(e.plano.falta)}` : ` · resgatando ${NOME_TIPO[e.plano.tipo]}`) : '';
          return `<li><b>${NOME_PLAT[s.plataforma]}</b> ${esc(s.canal || '—')} · ${esc(situacao)}${e.pontos != null ? ' · <b>' + fmt(e.pontos) + '</b> pts' : ''}${esc(plano)}</li>`;
        }).join('')
      : '<li>Nenhuma live aberta.</li>';
    const ult = l.ultimoResgate ? `Último resgate: ${fmt(l.ultimoResgate.horas)} h de ${NOME_TIPO[l.ultimoResgate.tipo]} (${NOME_PLAT[l.ultimoResgate.plataforma]} · ${esc(l.ultimoResgate.canal)}, ${new Date(l.ultimoResgate.confirmadoEm).toLocaleString('pt-BR')})` : 'Nenhum resgate ainda.';
    const entrando = (l.entrandoEm || []).length ? ` · aguardando login: ${l.entrandoEm.map((p) => NOME_PLAT[p]).join(', ')}` : '';
    vivo.innerHTML = `<ul class="historico">${slots}</ul><div class="linha">${ult}${entrando}</div><div class="linha">Bônus agora: ${typeof bonusTxt === 'function' ? bonusTxt(b) : ''}</div>`;
  };
  return { caixa, vivo: atualizarVivo };
}

function atualizarLives(contas) {
  const lugar = document.getElementById('lives');
  if (!lugar) return;
  const com = contas.filter((c) => c.lives);
  document.getElementById('secao-lives').hidden = com.length === 0;
  for (const c of com) {
    if (!livesMontadas.has(c.id)) {
      const m = cartaoLives(c);
      livesMontadas.set(c.id, m);
      lugar.append(m.caixa);
    }
    livesMontadas.get(c.id).vivo(c);
  }
}
