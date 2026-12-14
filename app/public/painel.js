// StonksHUB · painel no navegador e no app do celular: só dados e ações, nunca a tela do jogo.
const ROTULOS = {
  jogando: 'Jogando',
  'outra-sessao': 'Aberta em outro lugar',
  desconectado: 'Desconectado',
  login: 'Precisa entrar',
  termos: 'Aceitar os Termos',
  pausada: 'Vigia pausada',
  parada: 'Parada',
  fechado: 'Navegador fechado',
  desconhecido: 'Carregando',
};
// Marca de cada estado (forma + cor), como no design system.
const MARCA = { jogando: 'ok', 'outra-sessao': 'ask', login: 'ask', termos: 'ask', desconectado: 'err', parada: 'stop', pausada: 'off', fechado: 'off', desconhecido: 'off' };
const ESPERA_VOCE = new Set(['outra-sessao', 'login', 'termos']);
const DICAS = {
  login: 'Entre na conta pelo PC do launcher. O launcher nunca digita a senha; o login fica salvo.',
  termos: 'O jogo pede que você aceite os novos Termos. Faça isso pelo PC do launcher; ele nunca aceita por você.',
  'outra-sessao': 'A conta foi aberta em outro aparelho. Escolha o que fazer.',
  pausada: 'O launcher não está vigiando esta conta.',
};

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('pt-BR'));
const compacto = (n) => {
  if (n == null) return '—';
  const v = Number(n);
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: a >= 1e10 ? 0 : 2 }) + ' bi';
  if (a >= 1e6) return (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: a >= 1e7 ? 0 : 2 }) + ' mi';
  if (a >= 1e4) return (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil';
  return v.toLocaleString('pt-BR');
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (id) => document.getElementById(id);
const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
let timer = null;
let ultimoEstado = null;

let telaAtual = null;
function mostrar(tela) {
  const mudou = tela !== telaAtual;
  telaAtual = tela;
  const hub = window.Stonks && Stonks.modo() === 'hub';
  $('tela-login').hidden = !(tela === 'login' && !hub);
  $('tela-entrar').hidden = !(tela === 'login' && hub);
  $('tela-vincular').hidden = tela !== 'vincular';
  $('tela-painel').hidden = tela !== 'painel';
  if (mudou) document.dispatchEvent(new CustomEvent('stonks:tela', { detail: tela }));
}

async function api(caminho, opcoes = {}) {
  // Local: direto no launcher. Hub: cifrado até o PC escolhido (transporte.js).
  const { status, corpo: j } = await Stonks.chamar(caminho, opcoes);
  if (status === 401 && caminho !== '/api/login') {
    pararAtualizacao();
    mostrar('login');
    throw new Error('não autenticado');
  }
  if (j && j.semPc) {
    if (j.removido) await Stonks.esquecerPc(j.removido).catch(() => {});
    pararAtualizacao();
    mostrar('vincular');
    throw new Error('não autenticado');
  }
  if (status < 200 || status >= 300) {
    const e = new Error((j && j.erro) || `erro ${status}`);
    e.doHub = !!(j && j.doHub);
    throw e;
  }
  return j;
}

function duracao(seg) {
  const h = Math.floor(seg / 3600);
  const m = Math.floor((seg % 3600) / 60);
  const s = Math.floor(seg % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const estadoHtml = (estado) => `<span class="stt ${ESPERA_VOCE.has(estado) ? 'ask' : ''}"><i class="st ${MARCA[estado] || 'off'}"></i>${esc(ROTULOS[estado] || estado)}</span>`;
const inicial = (nome) => esc(String(nome || '?').trim().charAt(0) || '?');
// "Nv 910 · 41,27%": o XP do treinador no nível, que o jogo esconde no modo Ultra.
const pctXp = (p) => `${Number(p).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
const nivelDe = (c) => {
  const t = c.leitura && c.leitura.treinador;
  if (!t || (!t.nivel && !t.progresso)) return '';
  const partes = [t.nivel ? `Nv ${fmt(t.nivel)}` : '', t.progresso ? pctXp(t.progresso.pct) : ''].filter(Boolean).join(' · ');
  const dica = t.progresso && t.progresso.falta != null ? ` title="Faltam ${esc(fmt(t.progresso.falta))} xp para o próximo nível"` : '';
  return ` <span class="muted"${dica}>${partes}</span>`;
};
const huntDe = (c) => {
  const l = c.leitura || {};
  return l.hunt ? `${l.hunt.nome} · nível ${fmt(l.hunt.nivel)}` : l.cacando ? 'caçando' : '—';
};

// ---------- Início ----------
function renderInicio(j) {
  const contas = j.contas;
  const valor = contas.reduce((s, c) => s + (c.valorDropsEmGemas || 0), 0);
  const ouroH = contas.reduce((s, c) => s + ((c.leitura && c.leitura.ouro && c.leitura.ouro.porHora) || 0), 0);
  $('hero-drops').textContent = `≈ ${fmt(valor)} Gemas`;
  const ouroTotal = contas.reduce((s, c) => s + ((c.leitura && c.leitura.treinador && c.leitura.treinador.ouro) || 0), 0);
  const onde = contas.length > 1 ? `nas ${contas.length} contas` : 'na conta';
  // O ritmo vem do painel Sessão do jogo; sem ele, mostra o ouro guardado.
  $('hero-ritmo').textContent = ouroH ? `${compacto(ouroH)} de ouro por hora ${onde}` : `${compacto(ouroTotal)} de ouro ${onde}`;
  const ev = contas.map((c) => c.leitura && c.leitura.evento).find(Boolean);
  $('evento').innerHTML = ev
    ? `<div class="event"><span><span class="rotulo">EVENTO</span> &nbsp;<b>${esc(ev.descricao)}</b></span><b class="tempo" data-fim="${Date.now() + (ev.restaSegundos || 0) * 1000}">${duracao(ev.restaSegundos || 0)}</b></div>`
    : '';
  const pedem = contas.filter((c) => ESPERA_VOCE.has(c.estado) || (c.estoque && c.estoque.baixo));
  $('decisoes').innerHTML = pedem
    .map((c) => {
      if (c.estado === 'outra-sessao')
        return `<div class="card ask"><h3>${esc(c.nome)} precisa de você</h3><p class="muted">Aberta em outro lugar. O servidor parou de jogar esta conta.</p><a class="btn pri" href="#decisao/${encodeURIComponent(c.id)}">Decidir agora</a></div>`;
      if (ESPERA_VOCE.has(c.estado)) return `<div class="card ask"><h3>${esc(c.nome)}: ${esc(ROTULOS[c.estado])}</h3><p class="muted">${esc(DICAS[c.estado])}</p></div>`;
      return `<div class="card"><h3>${esc(c.nome)}: estoque baixo</h3><p class="muted">${esc(c.estoque.resumo || '')}</p></div>`;
    })
    .join('');
  $('lista-contas').innerHTML = contas
    .map(
      (c) => `<a class="mini" href="#contas/${encodeURIComponent(c.id)}"><span class="av">${inicial(c.nome)}</span><span class="grow"><b>${esc(c.nome)}</b>${nivelDe(c)}<small>${esc(huntDe(c))}</small></span>${c.estoque && c.estoque.baixo && c.estado === 'jogando' ? '<span class="stt"><i class="st warn"></i>Estoque baixo</span>' : estadoHtml(c.estado)}</a>`,
    )
    .join('');
  $('avisos-curtos').innerHTML = linhasAvisos(j.atividade.slice(0, 5)) || '<p class="muted">Nenhum aviso ainda.</p>';
}

function linhasAvisos(lista) {
  return lista
    .map((a) => {
      const decidir = a.estado === 'outra-sessao' && a.conta && ultimoEstado && ultimoEstado.contas.some((c) => c.id === a.conta && c.estado === 'outra-sessao');
      const corpo = `<span class="hora">${hora(a.em)}</span><span class="grow">${decidir ? `<span class="stt ask"><i class="st ask"></i>${esc(a.titulo)}</span>` : esc(a.titulo)}<small>${a.nomeConta ? esc(a.nomeConta) + ' · ' : ''}${esc(a.mensagem)}${decidir ? ' · toque para decidir' : ''}</small></span>`;
      return decidir ? `<a class="row" style="text-decoration:none" href="#decisao/${encodeURIComponent(a.conta)}">${corpo}</a>` : `<div class="row">${corpo}</div>`;
    })
    .join('');
}

// ---------- Contas ----------
function cartao(c) {
  const l = c.leitura || {};
  const rd = (rot, v) => `<div class="rd"><small>${rot}</small><span>${v}</span></div>`;
  const porHora = (v) => (v && v.porHora != null ? compacto(v.porHora) : '—');
  const drops = Object.entries(l.drops || {});
  const botoes = [];
  if (c.estado === 'outra-sessao') {
    botoes.push(`<button class="principal" data-acao="jogar-aqui" data-id="${esc(c.id)}">Voltar ao launcher</button>`);
    botoes.push(`<button data-acao="pausar" data-id="${esc(c.id)}">Deixar onde está</button>`);
  }
  if (c.pausada) botoes.push(`<button class="principal" data-acao="retomar" data-id="${esc(c.id)}">Voltar a vigiar</button>`);
  botoes.push(`<button data-acao="recarregar" data-id="${esc(c.id)}">Recarregar a página</button>`);
  const est = c.estoque;
  const barra = (rot, n, max, baixo, extra) =>
    n == null ? '' : `<div class="row"><div class="grow">${rot}<small>${fmt(n)}${extra ? ' · ' + esc(extra) : ''}</small>${max ? `<div class="bar ${baixo ? 'warn' : ''}"><i style="width:${Math.max(2, Math.min(100, (n / max) * 100))}%"></i></div>` : ''}</div>${baixo ? '<span class="stt"><i class="st warn"></i>baixo</span>' : ''}</div>`;
  return `
    <section class="card conta" id="conta-${esc(c.id)}">
      <div class="topo"><span class="av xl">${inicial(c.nome)}</span><div class="nome"><b>${esc(c.nome)}</b>${nivelDe(c)}<br>${estadoHtml(c.estado)}</div></div>
      ${DICAS[c.estado] ? `<div class="aviso ${ESPERA_VOCE.has(c.estado) ? 'ask' : ''}">${esc(DICAS[c.estado])}</div>` : ''}
      <div class="leituras">
        ${rd('XP por hora', porHora(l.xpTreinador))}
        ${rd('Ouro por hora', porHora(l.ouro))}
        ${rd('Abates por hora', porHora(l.abates))}
        ${rd('Sessão', esc(l.sessao || '—'))}
        ${rd('Drops ≈', fmt(c.valorDropsEmGemas) + ' Gemas')}
        ${rd('Gemas', fmt(l.treinador && l.treinador.gemas))}
      </div>
      <div class="linha">Hunt: <b>${esc(huntDe(c))}</b></div>
      ${l.votoLiberado || l.premioDoPasse ? `<div class="aviso">${[l.votoLiberado ? 'Voto no IdleHub liberado (o captcha é com você)' : '', l.premioDoPasse ? 'Prêmio do passe para resgatar' : ''].filter(Boolean).join(' · ')}</div>` : ''}
      <div class="drops">${drops.length ? drops.map(([n, q]) => `<span class="drop">${esc(n)} ×${fmt(q)}</span>`).join('') : '<span class="linha" style="margin:0">Nenhum drop raro na sessão</span>'}</div>
      ${est ? `<h2>Estoque</h2>${barra('Poções', est.pocoes, est.pocoesMin ? est.pocoesMin * 5 : null, est.pocoesBaixo, (est.autoPocao === false ? 'Usar Poções desligado no jogo · ' : '') + (est.pocoesMin ? 'avisa abaixo de ' + fmt(est.pocoesMin) : 'aviso desligado'))}${barra('Revives', est.revives, est.revivesMin ? est.revivesMin * 5 : null, est.revivesBaixo, (est.autoRevive === false ? 'Usar Revive desligado no jogo · ' : '') + (est.revivesMin ? 'avisa abaixo de ' + fmt(est.revivesMin) : 'aviso desligado'))}` : ''}
      <details class="mais-info"><summary>Automação e detalhes</summary>${linhaAutomacao(c)}<div class="linha">Reinícios: <b>${fmt(c.reinicios)}</b> · lido às ${l.lidoEm ? new Date(l.lidoEm).toLocaleTimeString('pt-BR') : '—'}</div></details>
      ${c.ultimoErro ? `<div class="erro" style="margin-top:8px">${esc(c.ultimoErro)}</div>` : ''}
      <div class="botoes">${botoes.join('')}</div>
    </section>`;
}

// ---------- Decisão ----------
function renderDecisao(j, id) {
  const c = j.contas.find((x) => x.id === id);
  if (!c) return ($('decisao').innerHTML = '<p class="muted">Conta não encontrada.</p>');
  if (c.estado !== 'outra-sessao') {
    $('decisao').innerHTML = `<div class="topo" style="display:flex;gap:12px;align-items:center;margin-top:12px"><span class="av xl">${inicial(c.nome)}</span><div><b>${esc(c.nome)}</b>${nivelDe(c)}<br>${estadoHtml(c.estado)}</div></div><p class="muted" style="margin-top:18px">Nada para decidir agora.</p>`;
    return;
  }
  const hunt = huntDe(c);
  $('decisao').innerHTML = `
    <div style="display:flex;gap:12px;align-items:center;margin-top:12px"><span class="av xl">${inicial(c.nome)}</span><div><b>${esc(c.nome)}</b>${nivelDe(c)}<br>${estadoHtml(c.estado)}</div></div>
    <h2>${esc(c.nome)} foi aberta em outro aparelho</h2>
    <p class="muted" style="margin:0">O jogo só deixa a conta aberta em um lugar por vez. O servidor parou de jogar e está esperando você.</p>
    <div class="card" style="margin-top:20px"><b>Voltar ao launcher</b><p class="muted" style="margin:4px 0 0;font-size:13px">O launcher clica em "Jogar aqui" e volta a caçar${hunt !== '—' ? ' (' + esc(hunt) + ')' : ''}. O outro aparelho é desconectado.</p></div>
    <div class="card"><b>Deixar onde está</b><p class="muted" style="margin:4px 0 0;font-size:13px">O launcher para de vigiar esta conta até você pedir para ela voltar.</p></div>
    <div class="decisao-botoes"><button class="principal" data-acao="jogar-aqui" data-id="${esc(c.id)}">Voltar ao launcher</button><button data-acao="pausar" data-id="${esc(c.id)}">Deixar onde está</button></div>`;
}

const NOME_OBJ = { upar: 'upar', farm: 'farmar', ouro: 'fazer ouro', shiny: 'caçar shiny' };
const horas = (min) => { const m = Math.round(min || 0); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const nomeHunt = (h) => (h ? `${h.nome || h.slug}${h.outland ? ' · Outland ' + h.outland : ''}` : '—');

function bonusTxt(b) {
  if (!b) return 'lendo…';
  const parte = (rot, x) => (x && x.mult > 1 ? `${rot} <b>+${Math.round((x.mult - 1) * 100)}%</b> (${x.fontes.map((f) => esc(f.nome)).join(' × ')}, mais ${horas(x.restaMin)})` : '');
  return [parte('shiny', b.shiny), parte('captura', b.captura), parte('XP das lives', b.xpLives)].filter(Boolean).join(' · ') || 'nenhum de shiny, captura ou live';
}

function linhaAutomacao(c) {
  const a = c.automacao;
  if (!a || !a.regras || !a.regras.ativa) return '<div class="linha">Automação: <b>desligada</b></div>';
  const d = a.decisao;
  const r = a.regras;
  const alvo = d && d.alvo ? NOME_OBJ[d.alvo] : 'não mexer';
  const cota = (obj, h) => `${NOME_OBJ[obj]} ${horas(a.uso[obj])}${h ? ' de ' + horas(h * 60) : ''}`;
  const m = a.ranking && a.ranking.melhores;
  const bonus = a.ranking && a.ranking.bonusXp ? ` · bônus de XP do treinador ×${Number(a.ranking.bonusXp.treinador).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}` : '';
  return `<div class="linha">Automação (${r.modo === 'trocar' ? 'troca sozinha' : 'só avisa'}): <b>${alvo}</b>${d && d.hunt ? ' em <b>' + esc(nomeHunt(d.hunt)) + '</b>' : ''}${d ? ' · ' + esc(d.motivo) : ''}</div>
    <div class="linha">Hoje (desde as 18:00): ${cota('upar', r.horasUpar)} · ${cota('farm', r.horasFarm)} · ${cota('ouro', r.horasOuro)} · ${cota('shiny', r.horasShiny)}</div>
    <div class="linha">Bônus agora: ${bonusTxt(a.bonus)}</div>
    <div class="linha">/hunt${a.ranking && a.ranking.pokemon ? ' (' + esc(a.ranking.pokemon.nome) + ')' : ''}: ${m
      ? `upar <b>${esc(nomeHunt(r.uparXpDo === 'pokemon' ? m.xpPokemon : m.xpTreinador))}</b> · farm <b>${esc(nomeHunt(m.outland))}</b> · ouro <b>${esc(nomeHunt(m.ouro))}</b> · shiny <b>${esc(nomeHunt(m.shiny))}</b>${bonus}`
      : esc(a.rankingErro || 'aguardando o ranking')}</div>${r.vendaLigada ? `
    <div class="linha">Venda de drops: ${esc(a.venda ? a.venda.motivo : 'ainda não olhou o Mercado')}</div>` : ''}`;
}

// ---------- Painel de filtros (montado uma vez por conta, para não apagar o que está sendo editado) ----------
const formulariosMontados = new Set();

function criar(tag, props = {}, filhos = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'dataset') Object.assign(e.dataset, v);
    else e[k] = v;
  }
  for (const f of filhos) e.append(f);
  return e;
}
const opcao = (valor, texto, selecionada) => criar('option', { value: valor, textContent: texto, selected: !!selecionada });
const campo = (rotulo, entrada, dica) => criar('label', {}, dica ? [rotulo, entrada, criar('small', { textContent: dica })] : [rotulo, entrada]);
const numeroInput = (valor, props = {}) => criar('input', { type: 'number', inputMode: 'decimal', value: valor ?? '', ...props });
const escolha = (atual, opcoes) => criar('select', {}, opcoes.map(([v, t]) => opcao(v, t, atual === v)));

// Ícones das seções dos filtros: as imagens do próprio jogo, carregadas do pokeidle.io (não copiadas para cá). Sem
// rede ou se o jogo mudar o arquivo, fica o desenho em traço. "Horas" não tem ícone no jogo: fica o relógio.
const IMAGENS_FILTRO = {
  upar: 'https://pokeidle.io/img/loja/xp-treinador.png',
  shiny: 'https://pokeidle.io/img/loja/shiny.png',
  atrasados: 'https://pokeidle.io/img/menu-diamante.png',
  prey: 'https://pokeidle.io/img/itens/style-card.png',
  limites: 'https://pokeidle.io/img/itens/guild-escudo.png',
  venda: 'https://pokeidle.io/img/itens/fragmento-chave.png',
};
const ICONES_FILTRO = {
  upar: '<path d="M4 18l6-6 4 4 6-8"/><path d="M15 8h5v5"/>',
  shiny: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
  horas: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  atrasados: '<path d="M14 4c3.5 0 6 2.5 6 6-2 2.2-5 4.5-8 6l-4-4c1.5-3 3.8-6 6-8z"/><circle cx="14.5" cy="9.5" r="1.6"/><path d="M8 12l-3 .5L4 15l4-.5M12 16l-.5 3L9 20l.5-4"/>',
  prey: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".9" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  limites: '<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z"/><path d="M8.5 12h7"/>',
  farm: '<path d="M3 20l5-9 4 6 3-4 6 7z"/><circle cx="16.5" cy="6.5" r="2"/>',
  venda: '<path d="M4 7h16l-1.5 12h-13z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
};

// Outlands: número → nível mínimo (o mesmo de src/automacao.js, lido do mapa do jogo em 08/12/2026).
const OUTLANDS_NIVEL = [0, 0, 0, 1000, 1250, 1500, 1800, 2000, 2250, 2500, 3000, 3250, 3500, 4000, 5000, 6000, 7000, 8000, 10000, 11000,
  12000, 14000, 15000, 17000, 19000, 21000, 24000, 28000, 32000, 36000, 38000, 40000, 41000, 43000, 45000, 48000, 52000, 58000, 60000, 65000];
// Drops que a venda conhece (os mesmos de src/venda.js).
const ITENS_VENDA = [[70000, 'Boss Token'], [70011, 'Fragmento de Chave'], [70013, 'Fragmento de Bicicleta'], [70012, 'Fragmento de Shiny Stone']];
function legenda(texto, icone) {
  const ico = criar('span', { className: `ico-filtro ico-${icone}` });
  const desenho = () => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES_FILTRO[icone]}</svg>`;
  if (IMAGENS_FILTRO[icone]) {
    const img = criar('img', { src: IMAGENS_FILTRO[icone], alt: '', width: 24, height: 24, loading: 'lazy', referrerPolicy: 'no-referrer' });
    img.addEventListener('error', () => { ico.classList.remove('com-imagem'); ico.innerHTML = desenho(); }, { once: true });
    ico.classList.add('com-imagem');
    ico.append(img);
  } else {
    ico.innerHTML = desenho();
  }
  return criar('legend', {}, [ico, criar('span', { textContent: texto })]);
}

function formularioAutomacao(c) {
  const r = (c.automacao && c.automacao.regras) || {};
  const ativa = criar('input', { type: 'checkbox', checked: r.ativa });
  const modo = escolha(r.modo, [['avisar', 'Só avisar'], ['trocar', 'Trocar a hunt sozinho']]);
  const uparXpDo = escolha(r.uparXpDo, [['treinador', 'XP do treinador'], ['pokemon', 'XP do pokémon em campo']]);

  const bonusEvento = numeroInput(r.bonusEventoMinimo, { min: 0, step: 10 });
  const bonusTotal = numeroInput(r.bonusTotalMinimo, { min: 0, step: 10 });
  const minutos = numeroInput(r.minutosMinimosDeEvento, { min: 0 });

  const hUpar = numeroInput(r.horasUpar, { min: 0, max: 24, step: 0.5 });
  const hFarm = numeroInput(r.horasFarm, { min: 0, max: 24, step: 0.5 });
  const hOuro = numeroInput(r.horasOuro, { min: 0, max: 24, step: 0.5 });
  const hShiny = numeroInput(r.horasShiny, { min: 0, max: 24, step: 0.5 });
  const shinyMin = numeroInput(r.shinyComBonusMinimo, { min: 0, step: 5 });
  const shinyMinutos = numeroInput(r.minutosMinimosDeBonusShiny, { min: 0 });
  const prioridade = escolha(r.prioridadeBonus, [['shiny', 'Caçar shiny'], ['upar', 'Upar']]);
  const padrao = escolha(r.padrao, [['farm', 'Farmar (Outland)'], ['ouro', 'Fazer ouro'], ['shiny', 'Caçar shiny'], ['upar', 'Upar']]);
  const alemDaCota = escolha(r.bonusAlemDaCota, [
    ['bonus', 'O bônus tem prioridade: upa mesmo com a cota cumprida'],
    ['cota', 'A cota tem prioridade: depois de cumprida, não upa mais hoje'],
  ]);
  const estrategia = escolha(r.estrategiaUpar, [
    ['guardar', 'Guardar para o bônus (upa no fim do dia o que faltar)'],
    ['primeiro', 'Upar primeiro, logo que o dia vira'],
    ['intercalar', 'Intercalar ao longo do dia'],
  ]);

  const pararNivel = numeroInput(r.pararDeUparNoNivel, { min: 1, placeholder: 'sem limite' });
  const intervalo = numeroInput(r.intervaloMinimoMinutos, { min: 2 });
  const uparAtrasados = criar('input', { type: 'checkbox', checked: r.uparNoAtrasados !== false });
  const intervaloAtrasados = numeroInput(r.intervaloAtrasadosMinutos ?? 3, { min: 2, max: 60 });
  const at = c.automacao && c.automacao.bonus && c.automacao.bonus.atrasados;
  const estadoAtrasados = at && at.ativo
    ? `Ligado nesta conta: XP ×${at.mult} até o nv ${Number(at.alvo).toLocaleString('pt-BR')} (agora no nv ${Number(at.nivel).toLocaleString('pt-BR')}).`
    : at && at.alvo ? `Terminou: a conta já passou do nv ${Number(at.alvo).toLocaleString('pt-BR')}.` : 'Não está ligado nesta conta agora.';
  const preyLigado = criar('input', { type: 'checkbox', checked: r.preyLigado === true });
  const preyPagas = criar('input', { type: 'checkbox', checked: r.preyPagas === true });
  const preyTeto = numeroInput(r.preyTetoDia ? r.preyTetoDia / 1e6 : '', { min: 0, step: 'any', placeholder: '0 = não paga' });
  const preyMeta = escolha(String(r.preyMetaEstrelas || 4), [['1', '1 estrela'], ['2', '2 estrelas'], ['3', '3 estrelas'], ['4', '4 estrelas'], ['5', '5 estrelas']]);
  const pr = c.automacao && c.automacao.prey;
  const fmtCoins = (v) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : Number(v || 0).toLocaleString('pt-BR'));
  const estrelasTxt = (n) => (n ? '★'.repeat(n) : '');
  const estadoPrey = !pr ? 'Ainda não leu o Prey desta conta.'
    : `Agora: ${pr.motivo}.${(pr.cartelas || []).map((x, i) => (x.bonus ? ` Cartela ${i + 1}: ${x.nome || (x.pk != null ? 'escolhida' : 'sem escolha')}, ${({ dano: 'Dano', defesa: 'Defensivo', captura: 'Capture Boost', spawn: 'Spawn' })[x.bonus] || x.bonus} ${estrelasTxt(x.est)}.` : '')).join('')} Gasto hoje: ${fmtCoins(pr.gastoHoje || 0)} Coins em ${pr.roletadasHoje || 0} roletada(s).`;
  const farmSempre = criar('input', { type: 'checkbox', checked: r.farmSempre === true });
  const nivelConta = c.leitura && c.leitura.treinador && c.leitura.treinador.nivel;
  const outlandFixa = escolha(String(r.outlandFixa || 0), [
    ['0', 'A mais alta que o nível abre'],
    ...OUTLANDS_NIVEL.map((min, i) => [String(i + 1), `Outland ${i + 1}${min ? ` (nv ${min.toLocaleString('pt-BR')}+)` : ''}${nivelConta != null && nivelConta < min ? ' · ainda fechada' : ''}`]),
  ]);

  const vendaLigada = criar('input', { type: 'checkbox', checked: r.vendaLigada === true });
  const vendaDesconto = numeroInput(r.vendaDesconto ?? 1, { min: 0, step: 1 });
  const vendaMax = numeroInput(r.vendaMaxAnuncios ?? 3, { min: 1, max: 15 });
  const vendaACada = numeroInput(r.vendaACadaMinutos ?? 10, { min: 5 });
  const vi = r.vendaItens || {};
  const camposVenda = ITENS_VENDA.map(([id, nome]) => {
    const v = vi[id] || {};
    return {
      id,
      ativo: criar('input', { type: 'checkbox', checked: v.ativo === true }),
      guardar: numeroInput(v.guardar ?? 0, { min: 0 }),
      minimo: numeroInput(v.minimo || '', { min: 1, placeholder: 'obrigatório' }),
      lote: numeroInput(v.lote ?? 0, { min: 0 }),
      nome,
    };
  });
  const vd = c.automacao && c.automacao.venda;
  const estadoVenda = !vd ? 'Ainda não olhou o Mercado nesta conta.'
    : `Agora: ${vd.motivo}.${vd.anunciosAbertos != null ? ` Anúncios abertos: ${vd.anunciosAbertos}.` : ''}${vd.ultimaVenda ? ` Último anúncio: ${vd.ultimaVenda.qtd}× ${vd.ultimaVenda.nome} a ${vd.ultimaVenda.preco} Gemas.` : ''}`;

  const status = criar('span', { className: 'status' });
  const salvar = criar('button', { type: 'submit', className: 'principal', textContent: 'Salvar filtros' });

  const form = criar('form', { className: 'form-auto' }, [
    criar('div', { className: 'topo' }, [criar('h2', { textContent: c.nome }), criar('label', { className: 'check' }, [ativa, 'Ligada'])]),
    criar('p', { className: 'nota', textContent: 'A hunt é escolhida sozinha pela extensão /hunt: upar = mais XP/h, farm = a Outland escolhida abaixo (ou a mais alta que o nível abre), ouro = mais ouro/h, shiny = mais shiny/h (fora da Outland).' }),
    criar('div', { className: 'duas' }, [campo('Quando decidir', modo), campo('Upar olhando o', uparXpDo)]),
    criar('fieldset', {}, [
      legenda('Farmar Outland', 'farm'),
      criar('p', { className: 'nota', textContent: 'Ligado, a conta vai para a Outland e fica lá: ganha de bônus de XP, cotas e do Boost dos Atrasados. Desligado, ela farma quando os outros filtros mandam (cota "Farmar" ou "Com as cotas cumpridas").' }),
      criar('div', { className: 'duas' }, [
        criar('label', { className: 'check' }, [farmSempre, 'Farmar Outland o tempo todo']),
        campo('Qual Outland', outlandFixa, 'Se o nível ainda não abre a escolhida, vai na mais alta liberada.'),
      ]),
    ]),
    criar('fieldset', {}, [
      legenda('Upar quando tiver bônus', 'upar'),
      criar('div', { className: 'duas' }, [
        campo('Evento de XP a partir de (%)', bonusEvento, 'ex.: 100 = "EVENTO! +100% XP". 0 desliga.'),
        campo('Bônus total de XP a partir de (%)', bonusTotal, 'VIP + Guild + evento + boosts, como a /hunt soma. 0 desliga.'),
        campo('Não ir upar se o evento acaba em menos de (min)', minutos),
        campo('Com bônus e a cota de upar cumprida', alemDaCota),
      ]),
    ]),
    criar('fieldset', {}, [
      legenda('Caçar shiny quando tiver bônus de shiny', 'shiny'),
      criar('div', { className: 'duas' }, [
        campo('Bônus de shiny a partir de (%)', shinyMin, 'Shiny Boost da loja (+100%), Twitch e Kick (+15% cada), multiplicados. 0 desliga.'),
        campo('Não ir se o bônus acaba em menos de (min)', shinyMinutos),
        campo('Bônus de shiny e de XP juntos: ganha', prioridade),
      ]),
    ]),
    criar('fieldset', {}, [
      legenda('Horas por dia (o dia vira às 18:00 de Brasília)', 'horas'),
      criar('div', { className: 'quatro' }, [campo('Upar (h)', hUpar, '0 = sem cota'), campo('Farmar (h)', hFarm), campo('Ouro (h)', hOuro), campo('Shiny (h)', hShiny)]),
      criar('div', { className: 'duas' }, [
        campo('Sem bônus, a cota de upar', estrategia),
        campo('Com as cotas cumpridas, fazer', padrao),
      ]),
    ]),
    criar('fieldset', {}, [
      legenda('Boost dos Atrasados (bônus de novato da loja)', 'atrasados'),
      criar('p', { className: 'nota', textContent: 'Com o boost ligado, a conta upa sempre e troca para a hunt de mais XP/h com mais frequência: o nível sobe rápido e a melhor hunt muda junto. Precisa da automação Ligada e de "Trocar a hunt sozinho". ' + estadoAtrasados }),
      criar('div', { className: 'duas' }, [
        criar('label', { className: 'check' }, [uparAtrasados, 'Upar o tempo todo enquanto o boost durar']),
        campo('Durante o boost, uma troca a cada (min)', intervaloAtrasados, 'mínimo 2'),
      ]),
    ]),
    criar('fieldset', {}, [
      legenda('Prey (Mochila → Prey)', 'prey'),
      criar('p', { className: 'nota', textContent: 'Todo dia, quando o Prey renova (18:00), faz a roletada grátis de cada cartela liberada e escolhe o pokémon que dá mais XP/h com o bônus que saiu, pela conta da /hunt. A hunt do Prey entra no ranking da automação. A cartela 2 nunca é comprada. ' + estadoPrey }),
      criar('label', { className: 'check' }, [preyLigado, 'Roletar e escolher o Prey sozinho']),
      criar('div', { className: 'duas' }, [
        criar('label', { className: 'check' }, [preyPagas, 'Roletadas pagas (Coins), dentro do teto']),
        campo('Teto por dia, todas as cartelas (milhões de Coins)', preyTeto, 'ex.: 15 = 15 mi. A 1ª roletada de cada parte custa 1 mi, e dobra a cada vez.'),
        campo('Roletar as estrelas até', preyMeta, 'também roleta o bônus quando ele não dá XP (Capture Boost)'),
      ]),
    ]),
    criar('fieldset', {}, [
      legenda('Vender drops no Mercado (Gemas)', 'venda'),
      criar('p', { className: 'nota', textContent: 'Anuncia sozinho os drops que passarem do "guardar", 1 Gema (ou o desconto) abaixo do mais barato dos outros, nunca abaixo do seu mínimo. Um anúncio por vez, só um por item. Precisa da Rotom Sniper ligada na conta. O jogo cobra 15% de taxa na venda em Gemas. ' + estadoVenda }),
      criar('label', { className: 'check' }, [vendaLigada, 'Vender drops sozinho']),
      ...camposVenda.map((f) => criar('div', { className: 'item-venda' }, [
        criar('label', { className: 'check' }, [f.ativo, f.nome]),
        campo('Guardar', f.guardar),
        campo('Mínimo (Gemas/un)', f.minimo),
        campo('Lote (0 = tudo)', f.lote),
      ])),
      criar('div', { className: 'tres' }, [
        campo('Desconto (Gemas)', vendaDesconto, 'abaixo do mais barato'),
        campo('Anúncios abertos no máximo', vendaMax, '5 sem VIP, 15 com VIP'),
        campo('Olhar o Mercado a cada (min)', vendaACada),
      ]),
    ]),
    criar('fieldset', {}, [
      legenda('Limites', 'limites'),
      criar('div', { className: 'duas' }, [campo('Parar de upar no nível', pararNivel), campo('No máximo uma troca a cada (min)', intervalo)]),
    ]),
    criar('div', { className: 'botoes' }, [salvar, status]),
  ]);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    salvar.disabled = true;
    status.textContent = '';
    try {
      const corpo = {
        ativa: ativa.checked,
        modo: modo.value,
        uparXpDo: uparXpDo.value,
        bonusEventoMinimo: bonusEvento.value,
        bonusTotalMinimo: bonusTotal.value,
        minutosMinimosDeEvento: minutos.value,
        horasUpar: hUpar.value,
        horasFarm: hFarm.value,
        horasOuro: hOuro.value,
        horasShiny: hShiny.value,
        shinyComBonusMinimo: shinyMin.value,
        minutosMinimosDeBonusShiny: shinyMinutos.value,
        prioridadeBonus: prioridade.value,
        padrao: padrao.value,
        bonusAlemDaCota: alemDaCota.value,
        estrategiaUpar: estrategia.value,
        pararDeUparNoNivel: pararNivel.value === '' ? null : pararNivel.value,
        intervaloMinimoMinutos: intervalo.value,
        uparNoAtrasados: uparAtrasados.checked,
        intervaloAtrasadosMinutos: intervaloAtrasados.value,
        preyLigado: preyLigado.checked,
        preyPagas: preyPagas.checked,
        preyTetoDia: preyTeto.value === '' ? 0 : Math.round(Number(preyTeto.value) * 1e6),
        preyMetaEstrelas: preyMeta.value,
        farmSempre: farmSempre.checked,
        outlandFixa: outlandFixa.value,
        vendaLigada: vendaLigada.checked,
        vendaDesconto: vendaDesconto.value,
        vendaMaxAnuncios: vendaMax.value,
        vendaACadaMinutos: vendaACada.value,
        vendaItens: Object.fromEntries(camposVenda.map((f) => [f.id, { ativo: f.ativo.checked, guardar: f.guardar.value, minimo: f.minimo.value, lote: f.lote.value }])),
      };
      const semMinimo = camposVenda.filter((f) => f.ativo.checked && !(Number(f.minimo.value) > 0)).map((f) => f.nome);
      if (semMinimo.length) throw new Error(`ponha o mínimo em Gemas de: ${semMinimo.join(', ')}`);
      await api(`/api/contas/${encodeURIComponent(c.id)}/automacao`, { method: 'POST', body: JSON.stringify(corpo) });
      status.textContent = 'Salvo.';
      atualizar();
    } catch (e) {
      if (e.message !== 'não autenticado') status.textContent = 'Erro: ' + e.message;
    } finally {
      salvar.disabled = false;
    }
  });
  return form;
}

function montarFormularios(contas) {
  for (const c of contas) {
    if (formulariosMontados.has(c.id) || !c.automacao) continue;
    formulariosMontados.add(c.id);
    $('automacoes').append(formularioAutomacao(c));
  }
}

// ---------- navegação (#inicio, #contas[/id], #avisos, #decisao/id, #mais[/parte]) ----------
function rota() {
  const [aba, arg] = (location.hash.replace(/^#/, '') || 'inicio').split('/');
  return { aba: ['inicio', 'contas', 'avisos', 'decisao', 'mais'].includes(aba) ? aba : 'inicio', arg: arg ? decodeURIComponent(arg) : null };
}

function aplicarRota() {
  const { aba, arg } = rota();
  for (const v of document.querySelectorAll('.vista')) v.classList.toggle('on', v.id === `v-${aba}`);
  for (const a of document.querySelectorAll('[data-aba]')) a.classList.toggle('on', a.dataset.aba === (aba === 'decisao' ? 'inicio' : aba));
  if (aba === 'mais') {
    const parte = arg || 'notificacoes';
    for (const p of document.querySelectorAll('.parte')) p.classList.toggle('on', p.id === `p-${parte}`);
    for (const a of document.querySelectorAll('[data-parte]')) a.classList.toggle('on', a.dataset.parte === parte);
  }
  if (aba === 'avisos') {
    try {
      localStorage.setItem('avisosVistos', new Date().toISOString());
    } catch {}
  }
  if (ultimoEstado) desenhar(ultimoEstado);
  if (aba === 'contas' && arg) setTimeout(() => { const e = document.getElementById(`conta-${arg}`); if (e) e.scrollIntoView({ block: 'start' }); }, 0);
  else window.scrollTo(0, 0);
}

function desenhar(j) {
  const { aba, arg } = rota();
  const jogando = j.contas.filter((c) => c.estado === 'jogando').length;
  $('sys').textContent = `${jogando} de ${j.contas.length} jogando`;
  if (aba === 'inicio') renderInicio(j);
  if (aba === 'contas') $('contas').innerHTML = j.contas.map(cartao).join('');
  if (aba === 'avisos') $('avisos').innerHTML = linhasAvisos(j.atividade.slice(0, 60)) || '<p class="muted">Nenhum aviso ainda.</p>';
  if (aba === 'decisao') renderDecisao(j, arg);
  // contador de avisos novos na aba
  let vistos = 0;
  try {
    vistos = Date.parse(localStorage.getItem('avisosVistos') || '') || 0;
  } catch {}
  const novos = aba === 'avisos' ? 0 : j.atividade.filter((a) => Date.parse(a.em) > vistos).length;
  for (const a of document.querySelectorAll('[data-aba="avisos"]')) a.innerHTML = `Avisos${novos ? `<span class="selo-num">${novos > 99 ? '99+' : novos}</span>` : ''}`;
}

// geracao: cada leitura ganha um número; resposta de leitura velha (ou de antes do Sair) é ignorada.
let geracao = 0;
async function atualizar() {
  const minha = ++geracao;
  try {
    const j = await api('/api/estado');
    if (minha !== geracao) return;
    mostrar('painel');
    ultimoEstado = j;
    desenhar(j);
    montarFormularios(j.contas);
    if (typeof atualizarSniper === 'function') atualizarSniper(j.contas);
    if (typeof atualizarLives === 'function') atualizarLives(j.contas);
    if (typeof atualizarTorre === 'function') atualizarTorre(j.contas);
  } catch (e) {
    if (minha !== geracao || e.message === 'não autenticado') return;
    // PC desligado ou sem rede: mostra o painel com o aviso em vez de uma tela em branco.
    mostrar('painel');
    $('sys').textContent = e.doHub ? e.message : e instanceof TypeError ? `erro ao desenhar o painel: ${e.message}` : 'sem conexão com o launcher';
  }
}

// contagem do evento a cada segundo, sem esperar a próxima leitura
setInterval(() => {
  for (const e of document.querySelectorAll('[data-fim]')) e.textContent = duracao(Math.max(0, (Number(e.dataset.fim) - Date.now()) / 1000));
}, 1000);

function iniciarAtualizacao() {
  pararAtualizacao();
  atualizar();
  // Pelo hub cada leitura passa pela Cloudflare: 10 s e nada com a aba escondida (cabe no plano grátis).
  timer = setInterval(() => {
    if (!document.hidden) atualizar();
  }, Stonks.modo() === 'hub' ? 10_000 : 5_000);
}
function pararAtualizacao() {
  geracao++;
  if (timer) clearInterval(timer);
  timer = null;
}

document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button[data-acao]');
  if (!b || !b.closest('#contas, #decisao')) return;
  b.disabled = true;
  try {
    await api(`/api/contas/${encodeURIComponent(b.dataset.id)}/${b.dataset.acao}`, { method: 'POST' });
    if (b.closest('#decisao')) location.hash = '#inicio';
  } catch (e) {
    if (e.message !== 'não autenticado') alert(e.message);
  }
  atualizar();
});

$('form-login').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('erro-login').textContent = '';
  try {
    await api('/api/login', { method: 'POST', body: JSON.stringify({ senha: $('senha').value }) });
    $('senha').value = '';
    iniciarAtualizacao();
  } catch (e) {
    $('erro-login').textContent = e.message;
  }
});

$('sair').addEventListener('click', async () => {
  // Primeiro as notificações (precisa da sessão para falar com o PC), depois a sessão.
  if (window.StonksPush) await window.StonksPush.sair();
  if (Stonks.modo() === 'hub') await Stonks.hub('/h/auth/sair', {}).catch(() => {});
  else await api('/api/logout', { method: 'POST' }).catch(() => {});
  pararAtualizacao();
  mostrar('login');
});

// Vindo de uma notificação: /?decisao=<conta> abre a tela de decisão.
(() => {
  const d = new URLSearchParams(location.search).get('decisao');
  if (d) history.replaceState(null, '', `/app/#decisao/${encodeURIComponent(d)}`);
})();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && timer) atualizar();
});
window.addEventListener('hashchange', async () => {
  // Link do QR aberto com o app já na tela (só o # mudou, a página não recarrega).
  if (/^#vincular=/.test(location.hash)) {
    if (await Stonks.receberVinculo().catch((e) => (alert(e.message), null))) iniciarAtualizacao();
    return;
  }
  aplicarRota();
});
(async () => {
  await Stonks.detectar();
  // iPhone: o QR abre no Safari, que não divide a chave com o app da Tela de Início. Pergunta onde usar.
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const noApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (ios && noApp) $('vincular-colar').open = true; // no app do iPhone, colar é o caminho
  if (ios && !noApp && /vincular=/.test(location.hash)) {
    const link = location.href;
    history.replaceState(null, '', location.pathname + location.search); // a chave sai da barra de endereço
    const escolha = await new Promise((resolver) => {
      $('tela-ios').hidden = false;
      $('ios-copiar').onclick = async () => {
        try {
          await navigator.clipboard.writeText(link);
          $('ios-ok').textContent = 'Copiado. Abra o app StonksHUB e cole em Vincular → Cole o link.';
        } catch {
          $('ios-ok').textContent = 'Não consegui copiar. Toque e segure o link abaixo para copiar: ' + link;
        }
      };
      $('ios-aqui').onclick = () => resolver(link);
    });
    $('tela-ios').hidden = true;
    await Stonks.receberVinculo(escolha).catch((e) => alert(e.message));
  } else {
    // Veio do QR do launcher: guarda a chave do PC neste aparelho e segue.
    await Stonks.receberVinculo().catch((e) => alert(e.message));
  }
  aplicarRota();
  iniciarAtualizacao();
})();

// A roda do mouse em cima de um campo de número com foco mudaria o valor (um orçamento viraria outro sem querer):
// tira o foco antes, e a roda volta a só rolar a página.
document.addEventListener('wheel', (ev) => {
  const a = document.activeElement;
  if (a && a.type === 'number' && (ev.target === a || a.contains(ev.target))) a.blur();
}, { passive: true, capture: true });

// Linhas que rolam para o lado (vitrine): com mouse, a roda vertical rola para o lado.
document.addEventListener('wheel', (ev) => {
  if (ev.deltaX || !ev.deltaY) return;
  const trilho = ev.target.closest && ev.target.closest('.vitrine-trilho, .sub');
  if (!trilho || trilho.scrollWidth <= trilho.clientWidth) return;
  const antes = trilho.scrollLeft;
  trilho.scrollLeft += ev.deltaY;
  if (trilho.scrollLeft !== antes) ev.preventDefault();
}, { passive: false });
