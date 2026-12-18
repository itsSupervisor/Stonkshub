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
    const canais = escolha(String(r[p].canais), [...new Set([...(p === 'twitch' ? [0, 1, 2] : [0, 1, 2, 3, 4]), Number(r[p].canais) || 0])].sort((x, y) => x - y).map((n) => [String(n), n === 0 ? 'nenhum' : n === 1 ? '1 canal' : `${n} canais`]));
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
          const situacao = !s.canal ? 'sem canal ao vivo' : e.precisaEntrar ? 'precisa entrar' : e.erro ? 'erro: ' + e.erro : !e.lidoEm ? 'abrindo' : e.tocando ? 'assistindo' : s.semVideo && e.offline ? 'saiu do ar' : s.semVideo && e.live ? 'contando (sem vídeo)' : 'parado';
          const plano = e.plano ? (e.plano.esperando ? ` · ${NOME_TIPO[e.plano.tipo]} ${e.plano.horas} h: faltam ${fmt(e.plano.falta)}` : ` · resgatando ${NOME_TIPO[e.plano.tipo]}`) : '';
          return `<li><b>${NOME_PLAT[s.plataforma]}</b> ${esc(s.canal || '—')} · ${esc(situacao)}${e.pontos != null ? ' · <b>' + fmt(e.pontos) + '</b> pts' : ''}${esc(plano)}</li>`;
        }).join('')
      : '<li>Nenhuma live aberta.</li>';
    const ult = l.ultimoResgate ? `Último resgate: ${fmt(l.ultimoResgate.horas)} h de ${NOME_TIPO[l.ultimoResgate.tipo]} (${NOME_PLAT[l.ultimoResgate.plataforma]} · ${esc(l.ultimoResgate.canal)}, ${new Date(l.ultimoResgate.confirmadoEm).toLocaleString('pt-BR')})` : 'Nenhum resgate ainda.';
    const entrando = (l.entrandoEm || []).length ? ` · aguardando login: ${l.entrandoEm.map((p) => NOME_PLAT[p]).join(', ')}` : '';
    const soma = somarPontosLives([c2]);
    const totalConta = `<div class="linha">Pontos desta conta: <b>${fmt(soma.total)}</b> (Twitch ${fmt(soma.porPlat.twitch)} · Kick ${fmt(soma.porPlat.kick)})</div>`;
    vivo.innerHTML = `${totalConta}<ul class="historico">${slots}</ul><div class="linha">${ult}${entrando}</div><div class="linha">Bônus agora: ${typeof bonusTxt === 'function' ? bonusTxt(b) : ''}</div>`;
  };
  return { caixa, vivo: atualizarVivo };
}

// Pontos de todas as lives: total geral, por plataforma, por conta e live por live.
// Usa os pontos guardados de cada canal (mem.pontos) e marca as lives abertas agora.
function somarPontosLives(contas) {
  const linhas = new Map();
  const porConta = {};
  const porPlat = { twitch: 0, kick: 0 };
  let total = 0;
  for (const c of contas) {
    const l = c.lives || {};
    porConta[c.id] = 0;
    const abertas = new Set((l.slots || []).filter((s) => s.canal).map((s) => `${s.plataforma}:${String(s.canal).toLowerCase()}`));
    for (const p of ['twitch', 'kick']) {
      for (const [canal, v] of Object.entries((l.pontos || {})[p] || {})) {
        const pts = Number(v) || 0;
        const chave = `${p}:${canal.toLowerCase()}`;
        if (!pts && !abertas.has(chave)) continue;
        if (!linhas.has(chave)) linhas.set(chave, { plataforma: p, canal, porConta: {}, total: 0, aberta: false });
        const linha = linhas.get(chave);
        linha.porConta[c.id] = pts;
        linha.total += pts;
        if (abertas.has(chave)) linha.aberta = true;
        porConta[c.id] += pts;
        porPlat[p] += pts;
        total += pts;
      }
    }
  }
  return { total, porPlat, porConta, linhas: [...linhas.values()].sort((a, b) => b.total - a.total || a.canal.localeCompare(b.canal)) };
}

function quadroPontosLives(contas) {
  const s = somarPontosLives(contas);
  const cab = contas.map((c) => `<th>${esc(c.nome)}</th>`).join('');
  const corpo = s.linhas.length
    ? s.linhas
        .map((l) => `<tr><td><span class="plat plat-${l.plataforma}">${NOME_PLAT[l.plataforma]}</span> ${esc(l.canal)}${l.aberta ? ' <span class="ao-vivo" title="assistindo agora">●</span>' : ''}</td>${contas.map((c) => `<td>${l.porConta[c.id] ? fmt(l.porConta[c.id]) : '—'}</td>`).join('')}<td><b>${fmt(l.total)}</b></td></tr>`)
        .join('')
    : `<tr><td colspan="${contas.length + 2}">Ainda sem pontos lidos.</td></tr>`;
  const pe = `<tr><td><b>Total</b></td>${contas.map((c) => `<td><b>${fmt(s.porConta[c.id])}</b></td>`).join('')}<td><b>${fmt(s.total)}</b></td></tr>`;
  return `<div class="form-auto pontos-lives">
    <div class="topo"><h2>Pontos das lives</h2><span class="total-geral">${fmt(s.total)} pts</span></div>
    <p class="nota">Twitch: <b>${fmt(s.porPlat.twitch)}</b> · Kick: <b>${fmt(s.porPlat.kick)}</b> · ${s.linhas.length} lives com pontos · ● = assistindo agora. Os pontos são de cada canal: o resgate usa os pontos do canal onde é feito.</p>
    <div class="rolar"><table class="tabela-pontos"><thead><tr><th>Live</th>${cab}<th>Total</th></tr></thead><tbody>${corpo}</tbody><tfoot>${pe}</tfoot></table></div>
  </div>`;
}

function atualizarLives(contas) {
  const lugar = document.getElementById('lives');
  if (!lugar) return;
  const com = contas.filter((c) => c.lives);
  document.getElementById('secao-lives').hidden = com.length === 0;
  const total = document.getElementById('lives-total');
  if (total) total.innerHTML = com.length ? quadroPontosLives(com) : '';
  for (const c of com) {
    if (!livesMontadas.has(c.id)) {
      const m = cartaoLives(c);
      livesMontadas.set(c.id, m);
      lugar.append(m.caixa);
    }
    livesMontadas.get(c.id).vivo(c);
  }
}
