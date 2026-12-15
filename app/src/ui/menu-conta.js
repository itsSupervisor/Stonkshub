// Menu da conta: abre ao clicar na pílula da conta (ou com o botão direito no cabeçalho do cartão).
// Cabeçalho com a conta; depois cada parte com um resumo à direita e o atalho para onde ela fica
// (tela do jogo, painel de Automação/Mercado/Torre/Extensões, Lives, Rotom Sniper); por último as ações.
// Usa el, $, estadoDe, inicial, fmt, curto, PEDEM e acao de shell.js.
(() => {
  const L = window.launcher;
  const NOME_ALVO = { upar: 'Upando', farm: 'Farmando', ouro: 'Ouro', shiny: 'Caçando shiny' };
  let aberto = null; // { id, ancora }

  const hora = (seg) => {
    const fim = new Date(Date.now() + seg * 1000);
    return fim.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  };

  function resumoAutomacao(c) {
    const l = c.leitura || {};
    const a = c.automacao || {};
    const partes = [];
    if (l.evento && l.evento.bonusXp) partes.push(`Evento de XP${l.evento.restaSegundos != null ? ` até ${hora(l.evento.restaSegundos)}` : ''}`);
    if (a.regras && a.regras.ativa) partes.push(NOME_ALVO[a.objetivoAtual] || 'Ligada');
    else if (!partes.length) partes.push('Desligada');
    return partes.join(' · ');
  }

  function resumoObjetivos(c) {
    const l = c.leitura || {};
    const p = [];
    if (l.votoLiberado) p.push('voto liberado');
    if (l.premioDoPasse) p.push('prêmio do passe');
    return p.length ? p.join(' · ') : 'nada pendente';
  }

  function resumoMercado(c) {
    if (!c.sniper && !c.radar) return 'sem extensão';
    const s = c.sniper;
    if (!s) return 'só o Radar';
    const e = s.estado;
    if (!e) return 'lendo a Rotom…';
    if (!e.ligado) return s.desligouPor ? `desligado (${s.desligouPor})` : 'sniper desligado';
    const gasto = s.gastoHoje ? s.gastoHoje.coins || 0 : 0;
    const teto = s.orcamento ? s.orcamento.coinsPorDia : null;
    return `ligado · ${curto(gasto)}${teto ? ` de ${curto(teto)}` : ''} Coins hoje`;
  }

  function resumoReposicao(c) {
    const r = c.sniper && c.sniper.estado && c.sniper.estado.reposicao;
    if (!r) return '—';
    if (r.porRadar) return 'pelo Radar';
    if (!r.ligada) return r.desligouPor ? 'desligada (teto do dia)' : 'desligada';
    return `ligada · ${curto(r.gastoHoje)} de ${curto(r.config.limiteDia)} hoje`;
  }

  function resumoTorre(c) {
    const t = c.torre || {};
    if (t.naTorre) return 'subindo agora';
    if (!t.regras || !t.regras.ligada) return 'desligada';
    return t.hoje && t.hoje.feito ? 'feita hoje' : 'pendente hoje';
  }

  function linha(rotulo, resumo, onClick, extra = {}) {
    const filhos = [el('span', { textContent: rotulo }), el('small', { textContent: resumo || '' })];
    if (!onClick) return el('div', { class: `mc-item info${extra.class ? ' ' + extra.class : ''}`, title: extra.title || '' }, filhos);
    return el('button', {
      type: 'button',
      class: `mc-item${extra.class ? ' ' + extra.class : ''}`,
      title: extra.title || '',
      on: { click: async () => { await fechar(); try { await onClick(); } catch (e) { $('atividade').textContent = `Erro: ${e.message || e}`; } } },
    }, filhos);
  }

  async function fechar() {
    const m = $('menu-conta');
    if (!m || m.hidden) return;
    m.hidden = true;
    aberto = null;
    document.querySelectorAll('.pilula.menu-aberto').forEach((p) => p.classList.remove('menu-aberto'));
    await L.cobrir(false).catch(() => {});
  }

  async function abrir(id, ancora) {
    const m = $('menu-conta');
    if (aberto && aberto.id === id) return fechar();
    const estado = await L.estado();
    const i = estado.contas.findIndex((x) => x.id === id);
    const c = estado.contas[i];
    if (!c) return;
    const det = await L.detalhesConta(id).catch(() => ({}));
    const l = c.leitura || {};
    const t = l.treinador || {};
    const [tipo, rotulo] = estadoDe(c);
    const exts = det.extensoes || [];
    const lives = c.lives && c.lives.slots ? c.lives.slots.length : 0;
    const meusAvisos = (estado.atividade || []).filter((a) => a.conta === id);
    const ultimo = (c.eventos || [])[0];

    m.replaceChildren(
      el('div', { class: 'mc-topo' }, [
        el('span', { class: 'av', 'data-i': String(i % 4), textContent: inicial(c, i) }),
        el('div', {}, [
          el('b', { textContent: c.nome }),
          el('small', { textContent: [t.nivel != null ? `Nv ${fmt(t.nivel)}` : null, t.nome].filter(Boolean).join(' · ') || (c.jogo ? c.jogo.nome : '') }),
          el('em', {}, [el('i', { class: `st ${tipo}` }), ` ${rotulo}${l.hunt ? ` · ${l.hunt.nome} · ${l.hunt.nivel != null ? `nível ${fmt(l.hunt.nivel)}` : `Outland ${l.hunt.outland}`}` : ''}`]),
        ]),
      ]),
      el('div', { class: 'mc-grupo' }, [
        linha('Tela do jogo', 'abrir em foco', () => L.focar(id).then(() => window.dispatchEvent(new Event('stonks:atualizar')))),
        linha('Automação', resumoAutomacao(c), () => L.abrirPainel('automacao'), { title: 'Upar, farmar, ouro ou shiny e a troca de hunt (abre o painel)' }),
        linha('Lives', lives ? `${lives} aberta${lives > 1 ? 's' : ''}` : 'nenhuma aberta', () => L.mostrarLives(), { title: 'Janela das lives da Twitch e da Kick' }),
        linha('Objetivos', resumoObjetivos(c), () => L.focar(id).then(() => window.dispatchEvent(new Event('stonks:atualizar'))), { title: 'Voto e prêmio do passe ficam no próprio jogo' }),
        linha('Mercado: Sniper e Radar', resumoMercado(c), () => L.abrirPainel('mercado'), { title: 'Orçamento do dia, radar de Shiny/P5/Nota e compras de hoje (abre o painel)' }),
        exts.includes('rotom') ? linha('Reposição automática', resumoReposicao(c), () => L.abrirPainel('mercado'), { title: 'Comprar bola, poção e revive na loja do NPC quando acabarem (abre o painel, em Mercado)' }) : null,
        exts.includes('rotom') ? linha('Rotom Sniper', 'abrir o cockpit', () => L.abrirExtensao(id, 'rotom'), { title: 'O cockpit da Rotom Sniper desta conta: regras de compra, radar e reposição' }) : null,
        exts.includes('radar') ? linha('Radar de Mercado', 'abrir o menu', () => L.abrirExtensao(id, 'radar'), { title: 'O menu do Radar de Mercado desta conta' }) : null,
        linha('Torre', resumoTorre(c), () => L.abrirPainel('torre'), { title: 'Subir a Torre Eterna sozinha (abre o painel)' }),
        linha('Avisos', meusAvisos.length ? `${meusAvisos.length} recentes` : 'nenhum', () => window.abrirAvisos && window.abrirAvisos()),
        linha('Extensões', exts.length ? `${exts.length} ativa${exts.length > 1 ? 's' : ''}` : 'nenhuma', () => L.abrirPainel('extensoes'), { title: 'Baixar ou atualizar a /hunt, a Rotom Sniper e o Radar (abre o painel)' }),
        linha('Desempenho', det.cpu != null ? `CPU ${det.cpu}% · ${det.ramMb >= 1024 ? `${(det.ramMb / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB` : `${fmt(det.ramMb)} MB`}` : '—', null, { title: 'Só a página do jogo desta conta' }),
        linha('Atividade', ultimo ? String(ultimo).split(' · ').slice(1).join(' · ').slice(0, 42) : '—', () => window.abrirAvisos && window.abrirAvisos(), { class: 'ativ' }),
      ].filter(Boolean)),
      el('div', { class: 'mc-grupo' }, [
        linha('Recarregar a página', '', () => acao(id, 'recarregar')),
        linha('Limpar cache', '', () => confirm(`Limpar o cache de ${c.nome}? O login continua salvo.`) && acao(id, 'limpar-cache')),
        linha('Trocar nome', '', () => window.menuDaConta && window.menuDaConta(c)),
      ]),
      el('div', { class: 'mc-grupo' }, [
        c.pausada
          ? linha('Voltar a vigiar esta conta', '', () => acao(id, 'retomar'))
          : linha('Pausar a vigia desta conta', '', () => acao(id, 'pausar'), { class: 'perigo', title: 'O launcher para de recarregar e de mexer nesta conta até você retomar' }),
      ]),
    );

    const r = ancora.getBoundingClientRect();
    m.style.left = `${Math.max(12, Math.min(r.left, window.innerWidth - 316))}px`;
    m.style.top = `${r.bottom + 6}px`;
    document.querySelectorAll('.pilula.menu-aberto').forEach((p) => p.classList.remove('menu-aberto'));
    if (ancora.classList.contains('pilula')) ancora.classList.add('menu-aberto');
    await L.cobrir(true).catch(() => {});
    m.hidden = false;
    aberto = { id, ancora };
    const primeiro = m.querySelector('button.mc-item');
    if (primeiro) primeiro.focus({ preventScroll: true });
  }

  window.abrirMenuConta = abrir;
  window.fecharMenuConta = fechar;
  document.addEventListener('mousedown', (ev) => {
    const m = $('menu-conta');
    if (!m || m.hidden || m.contains(ev.target)) return;
    if (aberto && aberto.ancora.contains(ev.target)) return; // o clique na própria pílula fecha pelo abrir()
    fechar();
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') fechar(); });
})();
