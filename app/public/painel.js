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
// Bolinha da conta: o sprite do Pokémon main (o ativo da equipe), lido da tela do jogo. Sem ele, a inicial.
const SPRITE_VALIDO = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const avatar = (c, tam = '') => {
  const m = c.leitura && c.leitura.main;
  const cls = `av${tam ? ' ' + tam : ''}`;
  if (m && typeof m.imagem === 'string' && SPRITE_VALIDO.test(m.imagem)) {
    return `<span class="${cls} com-main" title="${esc(m.nome || 'Main')}"><img src="${m.imagem}" alt="${esc(m.nome || 'Main')}"></span>`;
  }
  return `<span class="${cls}">${inicial(c.nome)}</span>`;
};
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
  return l.hunt ? `${l.hunt.nome} · ${l.hunt.nivel != null ? `nível ${fmt(l.hunt.nivel)}` : `Outland ${l.hunt.outland}`}` : l.cacando ? 'caçando' : '—';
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
  if (typeof quadroDropsDia === 'function') {
    const html = quadroDropsDia(contas);
    if ($('drops-dia').dataset.html !== html) {
      $('drops-dia').innerHTML = html;
      $('drops-dia').dataset.html = html;
    }
  }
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
      (c) => `<a class="mini" href="#contas/${encodeURIComponent(c.id)}">${avatar(c)}<span class="grow"><b>${esc(c.nome)}</b>${nivelDe(c)}<small>${esc(huntDe(c))}</small></span>${c.estoque && c.estoque.baixo && c.estado === 'jogando' ? '<span class="stt"><i class="st warn"></i>Estoque baixo</span>' : estadoHtml(c.estado)}</a>`,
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
      <div class="topo">${avatar(c, "xl")}<div class="nome"><b>${esc(c.nome)}</b>${nivelDe(c)}<br>${estadoHtml(c.estado)}</div></div>
      <div class="achados">
        <span class="drop shiny">${imgDrop(IMG_SHINY)}Shiny: <b>${fmt(l.shiny ? l.shiny.vistos : null)}</b> vistos · <b>${fmt(l.shiny ? l.shiny.capturados : null)}</b> capturados</span>
        ${drops.length ? drops.map(([n, q]) => `<span class="drop">${imgDrop(imagemDoDrop(n))}${esc(n)} ×${fmt(q)}</span>`).join('') : '<span class="drop vazio">Nenhum drop raro na sessão</span>'}
      </div>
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
    $('decisao').innerHTML = `<div class="topo" style="display:flex;gap:12px;align-items:center;margin-top:12px">${avatar(c, "xl")}<div><b>${esc(c.nome)}</b>${nivelDe(c)}<br>${estadoHtml(c.estado)}</div></div><p class="muted" style="margin-top:18px">Nada para decidir agora.</p>`;
    return;
  }
  const hunt = huntDe(c);
  $('decisao').innerHTML = `
    <div style="display:flex;gap:12px;align-items:center;margin-top:12px">${avatar(c, "xl")}<div><b>${esc(c.nome)}</b>${nivelDe(c)}<br>${estadoHtml(c.estado)}</div></div>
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
const rotuloOutland = (i, nivel) => {
  const min = OUTLANDS_NIVEL[i];
  return `Outland ${i + 1}${min ? ` (nv ${min.toLocaleString('pt-BR')}+)` : ''}${nivel != null && Number(nivel) < min ? ' · ainda fechada' : ''}`;
};
// Drops que a venda conhece (os mesmos de src/venda.js).
// Imagens do próprio jogo, carregadas do pokeidle.io (não copiadas para cá).
const ITENS_VENDA = [
  [70000, 'Boss Token', 'https://pokeidle.io/img/itens/boss-token.png'],
  [70011, 'Fragmento de Chave', 'https://pokeidle.io/img/itens/fragmento-chave.png'],
  [70013, 'Fragmento de Bicicleta', 'https://pokeidle.io/img/itens/fragmento-bicicleta.png'],
  [70012, 'Fragmento de Shiny Stone', 'https://pokeidle.io/img/itens/fragmento-shiny-stone.png'],
];
// Ícone do jogo para cada drop do cartão da conta (pelo nome que o leitor devolve).
const IMG_JOGO = 'https://pokeidle.io/img/';
const IMG_SHINY = IMG_JOGO + 'loja/shiny.png';
const IMAGENS_DROP = [
  [/boss token/, 'itens/boss-token.png'],
  [/chave/, 'itens/fragmento-chave.png'],
  [/bicicleta/, 'itens/fragmento-bicicleta.png'],
  [/mega.*shiny|shiny.*mega/, 'itens/fragmento-mega-shiny.png'],
  [/mega/, 'itens/fragmento-mega.png'],
  [/ovo/, 'itens/fragmento-ovo-shiny.png'],
  [/shiny stone/, 'itens/fragmento-shiny-stone.png'],
  [/osso|bone/, 'itens/rare-bone.png'],
  [/aoe/, 'itens/zmove/aoe-peca.png'],
  [/tm|z-move/, 'itens/zmove/fragmento.png'],
  [/mystic|m[íi]stico/, 'itens/mystic-ticket.png'],
  [/safari/, 'itens/safari-ticket.png'],
];
function imagemDoDrop(nome) {
  const n = String(nome || '').toLowerCase();
  const achado = IMAGENS_DROP.find(([re]) => re.test(n));
  return achado ? IMG_JOGO + achado[1] : null;
}
// Se a imagem não carregar, some e fica só o texto.
const imgDrop = (src) => (src ? `<img class="drop-ico" src="${src}" alt="" width="18" height="18" loading="lazy" referrerpolicy="no-referrer">` : '');
document.addEventListener('error', (e) => { if (e.target && e.target.classList && e.target.classList.contains('drop-ico')) e.target.remove(); }, true);
function iconeFiltro(icone) {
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
  return ico;
}

// Uma seção que abre e fecha: ícone, título e um resumo curto do estado ("ligado", "desligado").
function secao(titulo, icone, estado, filhos) {
  const st = criar('span', { className: 'secao-estado' });
  const atualizarEstado = () => { st.textContent = typeof estado === 'function' ? estado() : estado || ''; };
  atualizarEstado();
  const d = criar('details', { className: 'secao' }, [
    criar('summary', {}, [iconeFiltro(icone), criar('span', { className: 'secao-titulo', textContent: titulo }), st]),
    criar('div', { className: 'secao-corpo' }, filhos),
  ]);
  d.atualizarEstado = atualizarEstado;
  return d;
}

// Botões de escolha única (rádios com cara de botão). Devolve o grupo e uma função que lê o valor.
function segmentos(nome, atual, opcoes) {
  const radios = opcoes.map(([v]) => criar('input', { type: 'radio', name: nome, value: v, checked: atual === v }));
  const grupo = criar('div', { className: 'segmentos', role: 'radiogroup' }, opcoes.map(([, t], i) => criar('label', {}, [radios[i], criar('span', { textContent: t })])));
  return { grupo, radios, valor: () => (radios.find((x) => x.checked) || radios[0]).value };
}

const PLANOS = [
  ['uparAte', 'Upar até um nível, depois farmar Outland', 'Sobe de nível na hunt de mais XP. No nível escolhido, vai na hora para a Outland e fica lá.'],
  ['farm', 'Farmar Outland', 'Fica na Outland o tempo todo, sem ligar para bônus.'],
  ['upar', 'Só upar', 'Sempre na hunt de mais XP por hora.'],
  ['auto', 'Automático por bônus e horas', 'Decide sozinho: upa com bônus de XP, caça shiny com bônus de shiny e segue as horas por dia.'],
];

function formularioAutomacao(c) {
  const r = (c.automacao && c.automacao.regras) || {};
  const uid = String(c.id).replace(/[^a-z0-9_-]/gi, '');
  const ativa = criar('input', { type: 'checkbox', checked: r.ativa });
  const modoSeg = segmentos(`modo-${uid}`, r.modo === 'trocar' ? 'trocar' : 'avisar', [['trocar', 'Trocar sozinho'], ['avisar', 'Só me avisar']]);

  // ----- a escolha principal: o plano -----
  const planoAtual = r.plano || (r.farmSempre ? 'farm' : 'auto');
  const nivelAte = numeroInput(r.pararDeUparNoNivel ?? '', { min: 1, placeholder: 'ex.: 4000', ariaLabel: 'Até o nível' });
  const radiosPlano = PLANOS.map(([v]) => criar('input', { type: 'radio', name: `plano-${uid}`, value: v, checked: planoAtual === v }));
  const cartoesPlano = PLANOS.map(([v, titulo, desc], i) => {
    const filhos = [criar('label', { className: 'plano-rotulo' }, [radiosPlano[i], criar('span', {}, [criar('b', { textContent: titulo }), criar('small', { textContent: desc })])])];
    if (v === 'uparAte') filhos.push(criar('label', { className: 'plano-extra' }, ['Até o nível', nivelAte]));
    return criar('div', { className: 'plano' }, filhos);
  });
  nivelAte.addEventListener('focus', () => { radiosPlano[0].checked = true; sincronizar(); });
  const plano = () => (radiosPlano.find((x) => x.checked) || radiosPlano[3]).value;

  const nivelConta = c.leitura && c.leitura.treinador && c.leitura.treinador.nivel;
  const outlandFixa = escolha(String(r.outlandFixa || 0), [
    ['0', 'A mais alta que o nível abre'],
    ...OUTLANDS_NIVEL.map((min, i) => [String(i + 1), rotuloOutland(i, nivelConta)]),
  ]);
  outlandFixa.classList.add('sel-outland');
  outlandFixa.dataset.conta = String(c.id);
  const campoOutland = campo('Qual Outland', outlandFixa, 'Se o nível ainda não abre a escolhida, vai na mais alta liberada.');

  // ----- Automático: bônus e horas -----
  const uparXpDo = escolha(r.uparXpDo, [['treinador', 'XP do treinador'], ['pokemon', 'XP do pokémon em campo']]);
  const usarEvento = criar('input', { type: 'checkbox', checked: (r.bonusEventoMinimo ?? 100) > 0 });
  const bonusEvento = numeroInput((r.bonusEventoMinimo ?? 100) || 100, { min: 0, step: 1, className: 'curto', ariaLabel: 'Evento de XP mínimo (%)' });
  const bonusTotal = numeroInput(r.bonusTotalMinimo, { min: 0, step: 10, placeholder: '0 = não usa' });
  const minutos = numeroInput(r.minutosMinimosDeEvento, { min: 0 });
  const hUpar = numeroInput(r.horasUpar, { min: 0, max: 24, step: 0.5, placeholder: '0' });
  const hFarm = numeroInput(r.horasFarm, { min: 0, max: 24, step: 0.5, placeholder: '0' });
  const hOuro = numeroInput(r.horasOuro, { min: 0, max: 24, step: 0.5, placeholder: '0' });
  const hShiny = numeroInput(r.horasShiny, { min: 0, max: 24, step: 0.5, placeholder: '0' });
  const usarShiny = criar('input', { type: 'checkbox', checked: (r.shinyComBonusMinimo ?? 15) > 0 });
  const shinyMin = numeroInput((r.shinyComBonusMinimo ?? 15) || 15, { min: 0, step: 1, className: 'curto', ariaLabel: 'Bônus de shiny mínimo (%)' });
  const shinyMinutos = numeroInput(r.minutosMinimosDeBonusShiny, { min: 0 });
  const prioridadeSeg = segmentos(`prio-${uid}`, r.prioridadeBonus === 'upar' ? 'upar' : 'shiny', [['shiny', 'Caçar shiny'], ['upar', 'Upar']]);
  const padrao = escolha(r.padrao, [['farm', 'Farmar Outland'], ['ouro', 'Fazer ouro'], ['shiny', 'Caçar shiny'], ['upar', 'Upar']]);
  const alemDaCota = escolha(r.bonusAlemDaCota, [['bonus', 'Upa mesmo assim'], ['cota', 'Não upa mais hoje']]);
  const estrategia = escolha(r.estrategiaUpar, [
    ['guardar', 'Esperar bônus (o que faltar, no fim do dia)'],
    ['primeiro', 'Upar logo que o dia vira'],
    ['intercalar', 'Espalhar ao longo do dia'],
  ]);
  const pararNivel = numeroInput(r.pararDeUparNoNivel, { min: 1, placeholder: 'sem limite' });
  const intervalo = numeroInput(r.intervaloMinimoMinutos, { min: 2 });

  // ----- Boost dos Atrasados -----
  const uparAtrasados = criar('input', { type: 'checkbox', checked: r.uparNoAtrasados !== false });
  const intervaloAtrasados = numeroInput(r.intervaloAtrasadosMinutos ?? 3, { min: 2, max: 60 });
  const at = c.automacao && c.automacao.bonus && c.automacao.bonus.atrasados;
  const estadoAtrasados = at && at.ativo
    ? `Ativo nesta conta: XP ×${at.mult} até o nv ${Number(at.alvo).toLocaleString('pt-BR')}.`
    : at && at.alvo ? `Terminou: a conta já passou do nv ${Number(at.alvo).toLocaleString('pt-BR')}.` : 'Não está ativo nesta conta agora.';

  // ----- Prey -----
  const preyLigado = criar('input', { type: 'checkbox', checked: r.preyLigado === true });
  const preyPagas = criar('input', { type: 'checkbox', checked: r.preyPagas === true });
  const preyTeto = numeroInput(r.preyTetoDia ? r.preyTetoDia / 1e6 : '', { min: 0, step: 'any', placeholder: 'ex.: 15', className: 'curto', ariaLabel: 'Teto por dia em milhões de Coins' });
  const metaSeg = segmentos(`meta-${uid}`, String(r.preyMetaEstrelas || 4), [1, 2, 3, 4, 5].map((n) => [String(n), '★'.repeat(n)]));
  metaSeg.grupo.classList.add('estrelas');
  const objetivoPreySeg = segmentos(`objprey-${uid}`, r.preyObjetivo === 'shiny' ? 'shiny' : 'xp', [['xp', 'Upar'], ['shiny', 'Caçar shiny']]);
  const dicaObjetivo = criar('p', { className: 'nota' });
  const atualizarDicaObjetivo = () => { dicaObjetivo.textContent = objetivoPreySeg.valor() === 'shiny'
    ? 'Escolhe o pokémon que mais dá shiny por hora. O bônus de Spawn ajuda muito, e a 1ª evolução de nível baixo (nv 20) é mais fácil de capturar.'
    : 'Escolhe o pokémon que mais dá XP por hora com o bônus que saiu.'; };
  objetivoPreySeg.grupo.addEventListener('change', atualizarDicaObjetivo);
  atualizarDicaObjetivo();
  const pr = c.automacao && c.automacao.prey;
  const fmtCoins = (v) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : Number(v || 0).toLocaleString('pt-BR'));
  const estadoPrey = !pr ? 'Ainda não leu o Prey desta conta.'
    : `Hoje: ${pr.motivo}. Gastou ${fmtCoins(pr.gastoHoje || 0)} Coins em ${pr.roletadasHoje || 0} roletada(s).`;

  // ----- Venda -----
  const vendaLigada = criar('input', { type: 'checkbox', checked: r.vendaLigada === true });
  const vendaDesconto = numeroInput(r.vendaDesconto ?? 1, { min: 0, step: 1 });
  const vendaMax = numeroInput(r.vendaMaxAnuncios ?? 3, { min: 1, max: 15 });
  const vendaACada = numeroInput(r.vendaACadaMinutos ?? 10, { min: 5 });
  const vi = r.vendaItens || {};
  const camposVenda = ITENS_VENDA.map(([id, nome, imagem]) => {
    const v = vi[id] || {};
    return {
      id,
      ativo: criar('input', { type: 'checkbox', checked: v.ativo === true, ariaLabel: `Vender ${nome}` }),
      guardar: numeroInput(v.guardar ?? 0, { min: 0 }),
      minimo: numeroInput(v.minimo || '', { min: 1, placeholder: 'obrigatório' }),
      lote: numeroInput(v.lote ?? 0, { min: 0 }),
      nome,
      imagem,
    };
  });
  const vd = c.automacao && c.automacao.venda;
  const estadoVenda = !vd ? 'Ainda não olhou o Mercado nesta conta.'
    : `Agora: ${vd.motivo}.${vd.anunciosAbertos != null ? ` Anúncios abertos: ${vd.anunciosAbertos}.` : ''}${vd.ultimaVenda ? ` Último: ${vd.ultimaVenda.qtd}× ${vd.ultimaVenda.nome} a ${vd.ultimaVenda.preco} Gemas.` : ''}`;

  const liga = (input) => (input.checked ? 'ligado' : 'desligado');
  // "[interruptor] texto [número] fim": uma frase que se lê de uma vez
  const frase = (chk, antes, num, depois) => criar('label', { className: 'frase' }, [chk, criar('span', { textContent: antes }), num, criar('span', { textContent: depois })]);
  const subtitulo = (t) => criar('p', { className: 'subtitulo', textContent: t });
  const mais = (filhos) => criar('details', { className: 'mais-opcoes' }, [criar('summary', { textContent: 'Mais opções' }), criar('div', { className: 'secao-corpo' }, filhos)]);
  const mostrarSe = (chk, el) => { const f = () => { el.hidden = !chk.checked; }; chk.addEventListener('change', f); f(); return el; };

  const secAuto = secao('Bônus e horas', 'upar', 'só no Automático', [
    subtitulo('Quando tiver bônus'),
    frase(usarEvento, 'Ir upar com evento de XP de', bonusEvento, '% ou mais'),
    frase(usarShiny, 'Ir caçar shiny com bônus de shiny de', shinyMin, '% ou mais'),
    criar('p', { className: 'nota', textContent: 'Twitch e Kick dão +15% de shiny cada. O Shiny Boost da loja dá +100%.' }),
    criar('div', { className: 'campo-seg' }, [criar('span', { textContent: 'Se os dois bônus vierem juntos' }), prioridadeSeg.grupo]),
    subtitulo('Horas por dia (o dia vira às 18:00)'),
    criar('div', { className: 'quatro' }, [campo('Upar', hUpar), campo('Farmar', hFarm), campo('Ouro', hOuro), campo('Shiny', hShiny)]),
    campo('No resto do tempo', padrao),
    mais([
      criar('div', { className: 'duas' }, [
        campo('Bônus total de XP a partir de (%)', bonusTotal, 'VIP + Guild + evento + boosts'),
        campo('Não ir upar se o evento acaba em menos de (min)', minutos),
        campo('Não ir caçar se o bônus de shiny acaba em menos de (min)', shinyMinutos),
        campo('Com bônus e as horas de upar já feitas', alemDaCota),
        campo('Sem bônus, as horas de upar', estrategia),
        campo('Parar de upar no nível', pararNivel, 'vazio = sem limite'),
      ]),
    ]),
  ]);
  const secAtrasados = secao('Boost dos Atrasados', 'atrasados', () => liga(uparAtrasados), [
    criar('label', { className: 'check' }, [uparAtrasados, 'Upar enquanto o boost da loja durar']),
    criar('p', { className: 'nota', textContent: `A conta troca para a hunt de mais XP com mais frequência. ${estadoAtrasados}` }),
    campo('Uma troca a cada (min)', intervaloAtrasados, 'mínimo 2'),
  ]);
  const blocoPagas = criar('div', { className: 'recuo' }, [
    frase(criar('span'), 'No máximo', preyTeto, 'milhões de Coins por dia'),
    criar('p', { className: 'nota', textContent: 'A 1ª roletada paga custa 1 mi e o preço dobra a cada vez. A cartela 2 nunca é comprada.' }),
  ]);
  const secPrey = secao('Prey', 'prey', () => liga(preyLigado), [
    criar('label', { className: 'check' }, [preyLigado, 'Roletar o Prey grátis todo dia']),
    criar('p', { className: 'nota', textContent: 'Às 18:00, em cada cartela liberada, roleta e escolhe o melhor pokémon.' }),
    criar('div', { className: 'campo-seg' }, [criar('span', { textContent: 'Usar o Prey para' }), objetivoPreySeg.grupo]),
    dicaObjetivo,
    criar('div', { className: 'campo-seg' }, [criar('span', { textContent: 'Roletar até sair' }), metaSeg.grupo]),
    criar('label', { className: 'check' }, [preyPagas, 'Também gastar Coins em roletadas']),
    mostrarSe(preyPagas, blocoPagas),
    criar('p', { className: 'nota estado', textContent: estadoPrey }),
  ]);
  const linhasVenda = camposVenda.map((f) => {
    const img = criar('img', { src: f.imagem, alt: '', width: 32, height: 32, loading: 'lazy', referrerPolicy: 'no-referrer' });
    img.addEventListener('error', () => img.remove(), { once: true });
    const detalhes = criar('div', { className: 'tres' }, [campo('Guardar', f.guardar), campo('Mínimo (Gemas cada)', f.minimo), campo('Lote (0 = tudo)', f.lote)]);
    return criar('div', { className: 'item-venda' }, [
      criar('label', { className: 'item-topo' }, [criar('span', { className: 'item-img' }, [img]), criar('b', { textContent: f.nome }), f.ativo]),
      mostrarSe(f.ativo, detalhes),
    ]);
  });
  const secVenda = secao('Vender drops', 'venda', () => liga(vendaLigada), [
    criar('label', { className: 'check' }, [vendaLigada, 'Vender drops sozinho no Mercado']),
    criar('p', { className: 'nota', textContent: 'Anuncia o que passar do "guardar", 1 Gema abaixo do mais barato e nunca abaixo do seu mínimo. Precisa da Rotom Sniper. O jogo cobra 15% de taxa.' }),
    ...linhasVenda,
    mais([criar('div', { className: 'tres' }, [
      campo('Desconto (Gemas)', vendaDesconto),
      campo('Anúncios no máximo', vendaMax, '5 sem VIP, 15 com VIP'),
      campo('Olhar o Mercado a cada (min)', vendaACada),
    ])]),
    criar('p', { className: 'nota estado', textContent: estadoVenda }),
  ]);
  const secAvancado = secao('Avançado', 'limites', '', [
    criar('div', { className: 'duas' }, [
      campo('Hunt de upar pelo', uparXpDo),
      campo('No máximo uma troca a cada (min)', intervalo, 'mínimo 2'),
    ]),
  ]);
  for (const [s, el] of [[secAtrasados, uparAtrasados], [secPrey, preyLigado], [secVenda, vendaLigada]]) el.addEventListener('change', s.atualizarEstado);

  function sincronizar() {
    const p = plano();
    campoOutland.hidden = p === 'upar';
    secAuto.hidden = p !== 'auto';
    for (const x of cartoesPlano) x.classList.toggle('on', x.querySelector('input[type=radio]').checked);
  }
  for (const x of radiosPlano) x.addEventListener('change', sincronizar);

  const decisao = c.automacao && c.automacao.decisao;
  const agora = criar('p', { className: 'agora' });
  if (!r.ativa) agora.textContent = 'Desligada: a conta não troca de hunt sozinha.';
  else if (decisao && decisao.alvo) agora.innerHTML = `Agora: <b>${esc(NOME_OBJ[decisao.alvo])}</b>${decisao.hunt ? ' em <b>' + esc(nomeHunt(decisao.hunt)) + '</b>' : ''}`;
  else agora.textContent = `Agora: ${(decisao && decisao.motivo) || 'esperando a próxima leitura'}`;

  const status = criar('span', { className: 'status', role: 'status' });
  const salvar = criar('button', { type: 'submit', className: 'principal', textContent: 'Salvar' });

  const form = criar('form', { className: 'form-auto' }, [
    criar('div', { className: 'topo' }, [criar('h2', { textContent: c.nome }), criar('label', { className: 'check' }, [ativa, 'Ligada'])]),
    agora,
    criar('fieldset', { className: 'planos' }, [criar('legend', { textContent: 'O que essa conta faz' }), ...cartoesPlano]),
    campoOutland,
    criar('div', { className: 'campo-seg' }, [criar('span', { textContent: 'Quando for a hora de trocar' }), modoSeg.grupo]),
    criar('div', { className: 'secoes' }, [secAuto, secAtrasados, secPrey, secVenda, secAvancado]),
    criar('div', { className: 'botoes' }, [salvar, status]),
  ]);
  sincronizar();

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    salvar.disabled = true;
    status.textContent = '';
    try {
      const p = plano();
      if (p === 'uparAte' && !(Number(nivelAte.value) > 0)) throw new Error('diga até qual nível upar');
      const corpo = {
        ativa: ativa.checked,
        modo: modoSeg.valor(),
        plano: p,
        uparXpDo: uparXpDo.value,
        bonusEventoMinimo: usarEvento.checked ? bonusEvento.value || 100 : 0,
        bonusTotalMinimo: bonusTotal.value,
        minutosMinimosDeEvento: minutos.value,
        horasUpar: hUpar.value,
        horasFarm: hFarm.value,
        horasOuro: hOuro.value,
        horasShiny: hShiny.value,
        shinyComBonusMinimo: usarShiny.checked ? shinyMin.value || 15 : 0,
        minutosMinimosDeBonusShiny: shinyMinutos.value,
        prioridadeBonus: prioridadeSeg.valor(),
        padrao: padrao.value,
        bonusAlemDaCota: alemDaCota.value,
        estrategiaUpar: estrategia.value,
        pararDeUparNoNivel: p === 'uparAte' ? nivelAte.value : p === 'auto' && pararNivel.value !== '' ? pararNivel.value : null,
        intervaloMinimoMinutos: intervalo.value,
        uparNoAtrasados: uparAtrasados.checked,
        intervaloAtrasadosMinutos: intervaloAtrasados.value,
        preyLigado: preyLigado.checked,
        preyPagas: preyPagas.checked,
        preyTetoDia: preyTeto.value === '' ? 0 : Math.round(Number(preyTeto.value) * 1e6),
        preyMetaEstrelas: metaSeg.valor(),
        preyObjetivo: objetivoPreySeg.valor(),
        farmSempre: p === 'farm',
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
    if (formulariosMontados.has(c.id)) {
      // O formulário é montado uma vez só; o "ainda fechada" das Outlands acompanha o nível de agora.
      const nivel = c.leitura && c.leitura.treinador && c.leitura.treinador.nivel;
      const sel = [...document.querySelectorAll('select.sel-outland')].find((s) => s.dataset.conta === String(c.id));
      if (sel && nivel != null) OUTLANDS_NIVEL.forEach((_, i) => { if (sel.options[i + 1]) sel.options[i + 1].textContent = rotuloOutland(i, nivel); });
      continue;
    }
    if (!c.automacao) continue;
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
