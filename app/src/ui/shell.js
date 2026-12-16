// Janela principal no visual Ônix: barra do topo (números do dia, evento, CPU/RAM), faixa de contas (pílulas,
// arrastar para trocar de lugar) e um cartão por conta com cabeçalho e leituras, em volta da tela do jogo.
// As telas do jogo são views do processo principal; ele manda onde cada uma está e aqui o cartão é desenhado em volta.
const ESTADOS = {
  jogando: ['ok', 'Jogando'],
  'outra-sessao': ['ask', 'Aberta em outro lugar'],
  login: ['ask', 'Precisa entrar'],
  termos: ['ask', 'Aceitar os Termos'],
  pausada: ['off', 'Vigia pausada'],
  desconectado: ['err', 'Desconectado'],
  parada: ['stop', 'Parada'],
  fechado: ['off', 'Fechada'],
  desconhecido: ['off', 'Carregando'],
};
const PEDEM = new Set(['outra-sessao', 'login', 'termos']);

const $ = (id) => document.getElementById(id);
let ultimo = null;
let telas = [];
let cantos = 12;
let respiro = 6;
let raio = 8;
let dock = 'esquerda';
let arrastando = null;

const fmt = (n) => (n == null || !Number.isFinite(Number(n)) ? '—' : Number(n).toLocaleString('pt-BR'));
function curto(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  const casas = (x) => (x >= 100 ? 0 : x >= 10 ? 1 : 2);
  if (v >= 1e9) return `${(v / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: casas(v / 1e9) })} bi`;
  if (v >= 1e6) return `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: casas(v / 1e6) })} mi`;
  return fmt(Math.round(v));
}
const hms = (s) => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((x, i) => (i ? String(x).padStart(2, '0') : String(x))).join(':');

function el(tag, props = {}, filhos = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const f of filhos) if (f != null) e.append(f);
  return e;
}
const marca = (tipo) => el('i', { class: `st ${tipo}` });

async function acao(id, nome) {
  try {
    await window.launcher.acao(id, nome);
  } catch (e) {
    $('atividade').textContent = `Erro: ${e.message}`;
  }
  atualizar();
}

// Estado mostrado para a conta: o do jogo, ou "Estoque baixo" quando joga com poção/revive acabando.
function estadoDe(c) {
  // Jogo sem automação (outro jogo de navegador): o launcher só abre a página, não lê a tela.
  if (c.automacaoJogo === false && ['desconhecido', 'jogando'].includes(c.estado || 'desconhecido') && !c.pausada) return ['ok', 'Aberto', 'aberto'];
  if (c.pausada && c.estado !== 'outra-sessao') return ['off', 'Vigia pausada', 'pausada'];
  const baixo = c.estoque && (c.estoque.pocoesBaixo || c.estoque.revivesBaixo);
  if (c.estado === 'jogando' && baixo) return ['warn', 'Estoque baixo', c.estado];
  const [tipo, rotulo] = ESTADOS[c.estado] || ESTADOS.desconhecido;
  return [tipo, rotulo, c.estado];
}
const inicial = (c, i) => (/^conta\s*\d+$/i.test(c.nome) ? String(i + 1) : (c.nome || '?').trim().charAt(0).toUpperCase());

function sessaoDe(c) {
  const l = c.leitura || {};
  if (l.sessao) return l.sessao.replace(/\s+/g, ' ');
  if (!c.iniciadaEm) return '—';
  const min = Math.max(0, Math.floor((Date.now() - c.iniciadaEm) / 60000));
  return min >= 60 ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}min` : `${min} min`;
}

// ---------- arrastar para trocar de lugar (pílulas e cabeçalhos dos cartões) ----------
function arrastavel(alvo, id) {
  alvo.draggable = true;
  alvo.addEventListener('dragstart', (e) => {
    arrastando = id;
    e.dataTransfer.effectAllowed = 'move';
  });
  alvo.addEventListener('dragover', (e) => {
    if (arrastando && arrastando !== id) {
      e.preventDefault();
      alvo.classList.add('alvo');
    }
  });
  alvo.addEventListener('dragleave', () => alvo.classList.remove('alvo'));
  alvo.addEventListener('drop', (e) => {
    e.preventDefault();
    alvo.classList.remove('alvo');
    if (arrastando && arrastando !== id) window.launcher.trocar(arrastando, id).then(atualizar);
    arrastando = null;
  });
  alvo.addEventListener('dragend', () => (arrastando = null));
}

// ---------- barra do topo ----------
function desenharTopo(estado) {
  const contas = estado.contas;
  const soma = (f) => contas.reduce((s, c) => s + (Number(f(c)) || 0), 0);
  const algum = (f) => contas.some((c) => f(c) != null);
  const l = (c) => c.leitura || {};
  $('n-gemas').textContent = algum((c) => l(c).treinador && l(c).treinador.gemas) ? fmt(soma((c) => l(c).treinador && l(c).treinador.gemas)) : '—';
  $('n-jogando').textContent = `${contas.filter((c) => c.estado === 'jogando').length} de ${contas.length}`;
  $('n-ouro').textContent = algum((c) => l(c).ouro && l(c).ouro.porHora) ? curto(soma((c) => l(c).ouro && l(c).ouro.porHora)) : '—';
  const drops = soma((c) => c.valorDropsEmGemas);
  $('n-drops').textContent = drops ? `≈ ${fmt(Math.round(drops))} Gemas` : '—';
  const s = estado.sistema;
  const vir = (n) => String(n).replace('.', ',');
  $('sistema').textContent = s ? `CPU ${s.cpu}% · RAM ${vir(s.ramGb)} GB${s.livesGb ? ` (lives ${vir(s.livesGb)})` : ''}` : '';
  $('sistema').title = s && s.pcGb ? `O StonksHUB usa ${s.ramPct}% dos ${vir(s.pcGb)} GB de RAM do PC; o PC inteiro está em ${s.pcPct}%.` : '';
  const a = estado.atividade && estado.atividade[0];
  $('atividade').textContent = a ? `${new Date(a.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · ${a.nomeConta ? a.nomeConta + ': ' : ''}${a.titulo}` : '';
  desenharEvento();
}

function desenharEvento() {
  const com = ultimo && ultimo.contas.find((c) => c.leitura && c.leitura.evento && c.leitura.evento.bonusXp);
  const caixa = $('evento');
  if (!com) return (caixa.hidden = true);
  const ev = com.leitura.evento;
  caixa.hidden = false;
  $('evento-texto').textContent = `Evento · ${ev.descricao || `+${ev.bonusXp}% XP`}`;
  if (ev.restaSegundos != null) {
    const passou = Math.floor((Date.now() - Date.parse(com.leitura.lidoEm || Date.now())) / 1000);
    $('evento-tempo').textContent = hms(Math.max(0, ev.restaSegundos - passou));
  } else $('evento-tempo').textContent = '';
}

// ---------- faixa das contas ----------
function desenharFaixa(estado) {
  const { ui } = estado;
  const todasAsContas = estado.contas;
  const contas = todasAsContas.filter((c) => !ui.perfil || c.perfil === ui.perfil);
  for (const b of document.querySelectorAll('[data-modo]')) b.classList.toggle('ativo', b.dataset.modo === ui.modo);
  $('todas').classList.toggle('on', ui.modo !== 'foco');
  $('contas').replaceChildren(
    ...contas.map((c, i) => {
      const [tipo, rotulo, chave] = estadoDe(c);
      const p = el('button', {
        type: 'button',
        class: `pilula${PEDEM.has(chave) ? ' pede' : ''}${ui.modo === 'foco' && ui.foco === c.id ? ' on' : ''}`,
        title: `${c.nome}: ${rotulo}. Clique para abrir o menu da conta; arraste para trocar de lugar.`,
        'aria-haspopup': 'menu',
        on: { click: () => window.abrirMenuConta && window.abrirMenuConta(c.id, p) },
      }, [el('span', { class: 'av', 'data-i': String(i % 4), textContent: inicial(c, i) }), el('span', { textContent: c.nome }), marca(tipo), el('i', { class: 'seta', 'aria-hidden': 'true' })]);
      p.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (window.abrirMenuConta) window.abrirMenuConta(c.id, p);
      });
      arrastavel(p, c.id);
      return p;
    }),
  );
  const mais = $('mais-conta');
  const cheio = todasAsContas.length >= (estado.maxContas || 4);
  mais.disabled = cheio;
  mais.title = cheio ? `O launcher já tem ${estado.maxContas || 4} contas, o máximo pelos Termos do PokeIdle.` : 'Adicionar uma conta a este perfil';
  const pedem = todasAsContas.filter((c) => PEDEM.has(estadoDe(c)[2]));
  $('sino-n').hidden = !pedem.length;
  $('sino-n').textContent = String(pedem.length);
  $('sino').title = pedem.length ? `${pedem.map((c) => c.nome).join(', ')} precisa de você` : 'Nenhuma conta precisa de você agora';
  $('sino').onclick = () => window.abrirAvisos && window.abrirAvisos();
}

// ---------- cartões ----------
function rd(rotulo, valor, extra) {
  return el('div', { class: 'rd' }, [el('small', { textContent: rotulo }), el('span', { textContent: valor }), extra || null]);
}
function texto(rotulo, t) {
  return el('div', { class: 'rd larga texto' }, [el('small', { textContent: rotulo }), t]);
}
function botao(t, cls, fn) {
  return el('button', { type: 'button', class: `btn${cls ? ' ' + cls : ''}`, textContent: t, on: { click: fn } });
}

function leiturasDe(c, onde) {
  const [, , chave] = estadoDe(c);
  if (chave === 'outra-sessao') {
    return [texto('O que aconteceu', 'Alguém abriu esta conta em outro aparelho. O jogo só deixa um lugar por vez.'),
      botao('Voltar ao launcher', 'pri', () => acao(c.id, 'jogar-aqui')), botao('Deixar onde está', '', () => acao(c.id, 'pausar'))];
  }
  if (chave === 'login') return [texto('Precisa de você', 'Entre na conta pela tela do jogo. O launcher nunca digita a sua senha.')];
  if (chave === 'termos') return [texto('Precisa de você', 'Os Termos do jogo mudaram. Leia e aceite você mesmo na tela do jogo.')];
  if (chave === 'pausada') return [texto('Vigia pausada', 'O launcher parou de vigiar esta conta.'), botao('Voltar a vigiar', '', () => acao(c.id, 'retomar'))];
  const l = c.leitura || {};
  const e = c.estoque || {};
  const xp = l.xpTreinador && l.xpTreinador.porHora;
  const pocoes = e.pocoes != null ? e.pocoes : l.estoque && l.estoque.pocoes;
  const revives = e.revives != null ? e.revives : l.estoque && l.estoque.revives;
  const itens = [
    rd('Sessão', sessaoDe(c)),
    rd('XP por hora', xp ? curto(xp) : l.xpTreinador ? 'sem XP' : '—'),
    rd('Ouro por hora', curto(l.ouro && l.ouro.porHora)),
    rd('Abates por hora', fmt(l.abates && l.abates.porHora)),
    rd('Poções', fmt(pocoes), e.pocoesBaixo ? el('span', { class: 'stt' }, [marca('warn'), 'baixo']) : null),
    rd('Revives', fmt(revives), e.revivesBaixo ? el('span', { class: 'stt' }, [marca('warn'), 'baixo']) : null),
  ];
  if (l.hunt && (onde === 'faixa' || onde === 'lado')) {
    const h = el('div', { class: onde === 'faixa' ? 'rd' : 'rd larga' }, [el('small', { textContent: 'Hunt' }), el('span', { textContent: `${l.hunt.nome} · ${l.hunt.nivel != null ? `nível ${fmt(l.hunt.nivel)}` : `Outland ${l.hunt.outland}`}` })]);
    itens.push(h);
  }
  return onde === 'baixo' ? itens.slice(0, 6) : itens;
}

// XP do treinador no nível: o jogo esconde a própria barra no Ultra, então o cabeçalho mostra "Nv 910 · 41,27%".
const pctXp = (p) => `${Number(p).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
const dicaXp = (nivel, prog) => {
  if (!prog) return 'Nível do treinador';
  const prox = nivel ? ` para o nível ${fmt(nivel + 1)}` : '';
  return prog.falta != null ? `XP do treinador: ${pctXp(prog.pct)}. Faltam ${fmt(prog.falta)} xp${prox}.` : `XP do treinador: ${pctXp(prog.pct)}${prox}.`;
};

const alternarFoco =(id, emFoco) => (emFoco ? window.launcher.mudarModo('grid') : window.launcher.focar(id)).then(atualizar);

function cartao(c, i, tela, ui) {
  const [tipo, rotulo, chave] = estadoDe(c);
  const l = c.leitura || {};
  const w = tela.celula.width;
  const nivel = l.treinador && l.treinador.nivel;
  const prog = l.treinador && l.treinador.progresso;
  const emFoco = ui.modo === 'foco' && (ui.foco === c.id || (!ui.foco && i === 0));
  const cab = el('div', { class: 'cab' }, [
    el('i', { class: 'alca', title: 'Arrastar para trocar de lugar' }),
    el('span', { class: 'av', 'data-i': String(i % 4), textContent: inicial(c, i) }),
    el('b', { textContent: c.nome }),
    nivel || prog ? el('span', { class: 'fraco nv', title: dicaXp(nivel, prog) }, [
      el('span', {}, [
        nivel ? el('span', { textContent: `Nv ${fmt(nivel)}` }) : null,
        prog ? el('span', { class: nivel ? 'nv-pct' : '', textContent: nivel ? ` · ${pctXp(prog.pct)}` : pctXp(prog.pct) }) : null,
      ]),
      prog ? el('i', { class: 'xpbar', 'aria-hidden': 'true' }, [el('i', { style: `width:${Math.max(2, Math.min(100, prog.pct))}%` })]) : null,
    ]) : null,
    el('span', { class: `stt ${tipo === 'ask' ? 'ask' : ''}` }, [marca(tipo), el('span', { textContent: rotulo })]),
    el('span', { class: 'sp' }),
    el('span', { class: 'zoom' }, [
      el('button', { type: 'button', class: 'ic', textContent: '−', title: 'Diminuir zoom', on: { click: () => window.launcher.zoom(c.id, -1).then(atualizar) } }),
      el('span', { textContent: `${Math.round((c.zoom || 1) * 100)}%` }),
      el('button', { type: 'button', class: 'ic', textContent: '+', title: 'Aumentar zoom', on: { click: () => window.launcher.zoom(c.id, 1).then(atualizar) } }),
    ]),
    el('button', { type: 'button', class: 'ic', textContent: '⟳', title: 'Recarregar a página', on: { click: () => acao(c.id, 'recarregar') } }),
    el('button', { type: 'button', class: 'ic cache', textContent: 'Cache', title: 'Limpar o cache (o login continua salvo)', on: { click: () => confirm(`Limpar o cache de ${c.nome}? O login continua salvo.`) && acao(c.id, 'limpar-cache') } }),
    // Um botão com nome para pôr a conta em foco (tela grande) e voltar: antes só o "···" fazia isso, sem dizer.
    el('button', { type: 'button', class: `ic focar${emFoco ? ' on' : ''}`, title: emFoco ? 'Voltar a ver todas as contas' : 'Deixar esta conta em foco, com a tela grande (ou dê dois cliques no cabeçalho)', on: { click: () => alternarFoco(c.id, emFoco) } }, [
      el('span', { class: 'ico', textContent: emFoco ? '⤡' : '⤢' }),
      el('span', { class: 'txt', textContent: emFoco ? 'Voltar' : 'Focar' }),
    ]),
    el('button', { type: 'button', class: 'ic', textContent: '···', title: 'Menu da conta', on: { click: (e) => window.abrirMenuConta && window.abrirMenuConta(c.id, e.currentTarget.closest('.cab')) } }),
  ]);
  cab.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    alternarFoco(c.id, emFoco);
  });
  arrastavel(cab, c.id);
  const corpo = el('div', { class: `corpo${tela.leituras ? ' ' + tela.leituras : ''}` }, [
    el('div', { class: 'jogo' }, [el('div', { textContent: chave === 'outra-sessao' ? 'Tela do jogo pausada' : `Tela do jogo${l.hunt ? ' · ' + l.hunt.nome : ''}` })]),
    tela.leituras ? el('div', { class: `leituras${['outra-sessao', 'pausada', 'login', 'termos'].includes(chave) ? ' decisao' : ''}` }, leiturasDe(c, tela.leituras)) : null,
  ]);
  if (tela.leituras) corpo.style.setProperty('--t', `${tela.tamanho}px`);
  const s = el('section', { class: `cartao${PEDEM.has(chave) ? ' pede' : ''}${w < 520 ? ' estreito' : ''}${w < 360 ? ' mini' : ''}`, 'data-id': c.id, 'aria-label': `${c.nome}: ${rotulo}` }, [cab, corpo]);
  for (const [k, v] of [['--x', tela.celula.x], ['--y', tela.celula.y], ['--w', tela.celula.width], ['--h', tela.celula.height], ['--cantos', cantos], ['--respiro', respiro], ['--raio', raio]]) s.style.setProperty(k, `${v}px`);
  s.addEventListener('contextmenu', (e) => {
    if (!e.target.closest('.cab')) return;
    e.preventDefault();
    if (window.abrirMenuConta) window.abrirMenuConta(c.id, e.target.closest('.cab'));
  });
  return s;
}

function desenharCartoes() {
  if (!ultimo || arrastando) return;
  const porId = new Map(ultimo.contas.map((c, i) => [c.id, [c, i]]));
  $('cartoes').replaceChildren(...telas.filter((t) => porId.has(t.id)).map((t) => cartao(...porId.get(t.id), t, ultimo.ui)));
}

function desenhar(estado) {
  if (Array.isArray(estado.telas) && estado.telas.length) telas = estado.telas;
  if (estado.cantos != null) cantos = estado.cantos;
  desenharTopo(estado);
  if (arrastando) return; // não redesenha no meio de um arrastar
  desenharFaixa(estado);
  desenharCartoes();
  if (window.desenharDock) window.desenharDock(estado);
  if (window.conferirBoasVindas) window.conferirBoasVindas(estado);
  if (window.conferirTutorial) window.conferirTutorial(estado);
}

async function atualizar() {
  try {
    ultimo = await window.launcher.estado();
    desenhar(ultimo);
  } catch (e) {
    $('atividade').textContent = `Erro: ${e.message}`;
  }
}

for (const b of document.querySelectorAll('[data-modo]')) b.addEventListener('click', () => window.launcher.mudarModo(b.dataset.modo).then(atualizar));
$('todas').addEventListener('click', () => window.launcher.mudarModo(ultimo && ultimo.ui.modo === 'foco' ? 'grid' : (ultimo && ultimo.ui.modo) || 'grid').then(atualizar));
$('btn-lives').addEventListener('click', () => window.launcher.mostrarLives());
$('btn-celular').addEventListener('click', () => window.launcher.abrirCelular());
$('btn-skins').addEventListener('click', () => window.launcher.skins.abrir());
$('btn-ajustes').addEventListener('click', () => window.launcher.ajustes.abrir());
window.launcher.aoAtividade(() => atualizar());

// Modo do jogo em todas as contas: Normal, Economia ou Ultra Economia (os interruptores do próprio jogo).
const botoesEco = document.querySelectorAll('[data-eco]');
const marcarEco = (m) => { for (const b of botoesEco) b.classList.toggle('ativo', b.dataset.eco === (m || 'normal')); };
window.launcher.ajustes.ler().then((r) => marcarEco(r.ajustes.modoJogo)).catch(() => {});
for (const b of botoesEco) {
  b.addEventListener('click', () => {
    marcarEco(b.dataset.eco);
    window.launcher.ajustes.salvar({ modoJogo: b.dataset.eco }).then((r) => marcarEco(r.ajustes.modoJogo)).catch(() => {});
  });
}

// Versão nova baixada: aparece o botão Atualizar. Só instala com o clique (o launcher pergunta antes).
function mostrarAtualizacao(e) {
  const b = $('btn-atualizar');
  if (!e || e.fase === 'nada') { b.hidden = true; return; }
  b.hidden = false;
  b.disabled = e.fase !== 'pronta';
  b.textContent = e.fase === 'pronta' ? 'Atualizar para ' + e.versao : 'Baixando ' + e.versao + '… ' + (e.porcento || 0) + '%';
  b.title = e.fase === 'pronta' ? 'Instalar a versão nova: o launcher fecha, instala e abre de novo' : 'Baixando a versão nova em segundo plano';
}
window.launcher.aoAtualizacao(mostrarAtualizacao);
window.launcher.atualizacao().then(mostrarAtualizacao).catch(() => {});
$('btn-atualizar').addEventListener('click', async () => {
  const r = await window.launcher.atualizar().catch((e) => ({ ok: false, motivo: e.message }));
  if (!r.ok && r.motivo && r.motivo !== 'cancelado') $('atividade').textContent = r.motivo;
});
window.launcher.aoLayout((l) => {
  if (l && Array.isArray(l.telas)) telas = l.telas;
  if (l && l.cantos != null) cantos = l.cantos;
  if (l && l.respiro != null) respiro = l.respiro;
  if (l && l.raio != null) raio = l.raio;
  if (l && l.dock) dock = l.dock;
  desenharCartoes();
  if (window.desenharDock && ultimo) window.desenharDock(ultimo);
});
// Skin: aplica a que está em uso e acompanha as trocas (e a prévia do editor).
window.launcher.aoSkin((t) => aplicarSkinNaPagina(t));
window.launcher.skins.atual().then(aplicarSkinNaPagina).catch(() => {});
window.addEventListener('stonks:atualizar', () => atualizar());
atualizar();
// Janela minimizada ou escondida: a barra não se redesenha (ninguém está vendo). Volta na hora ao abrir.
setInterval(() => { if (!document.hidden) atualizar(); }, 3000);
setInterval(() => { if (!document.hidden) desenharEvento(); }, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { atualizar(); desenharEvento(); } });
