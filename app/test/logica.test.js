import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularLayout, trocarDeLugar } from '../src/layout.js';
import { validarConfig, MAX_CONTAS } from '../src/config.js';
import { lerTelaDoJogo } from '../src/leitor.js';
import { compararSeguro, lerCookieSessao } from '../src/painel.js';

const area = { x: 0, y: 64, w: 1600, h: 896 };

test('grid com 4 contas vira 2×2 sem sair da área', () => {
  const caixas = calcularLayout({ ids: ['a', 'b', 'c', 'd'], modo: 'grid', area, espaco: 0 });
  assert.deepEqual(caixas.map((c) => [c.x, c.y, c.width, c.height]), [
    [0, 64, 800, 448], [800, 64, 800, 448], [0, 512, 800, 448], [800, 512, 800, 448],
  ]);
});

test('foco deixa a conta escolhida grande e as outras na lateral', () => {
  const caixas = calcularLayout({ ids: ['a', 'b', 'c'], modo: 'foco', foco: 'b', area, espaco: 0 });
  const b = caixas.find((c) => c.id === 'b');
  assert.equal(b.x, 0);
  assert.equal(b.width, 1600 - Math.round(1600 * 0.22));
  assert.ok(caixas.filter((c) => c.id !== 'b').every((c) => c.x === b.width));
});

test('colunas divide a largura igualmente', () => {
  const caixas = calcularLayout({ ids: ['a', 'b'], modo: 'colunas', area, espaco: 0 });
  assert.deepEqual(caixas.map((c) => c.width), [800, 800]);
});

test('trocar de lugar troca só as duas contas', () => {
  assert.deepEqual(trocarDeLugar(['a', 'b', 'c', 'd'], 'a', 'd'), ['d', 'b', 'c', 'a']);
  assert.deepEqual(trocarDeLugar(['a', 'b'], 'a', 'x'), ['a', 'b']);
});

const configBase = () => ({
  painel: { senha: 'uma-senha-bem-longa' },
  jogos: [{ id: 'pokeidle', nome: 'PokeIdle', url: 'https://pokeidle.io/app', automacao: true }],
  contas: [{ id: 'conta1', jogo: 'pokeidle' }],
});

test('config recusa mais de 4 contas', () => {
  const c = configBase();
  c.contas = Array.from({ length: MAX_CONTAS + 1 }, (_, i) => ({ id: `c${i}`, jogo: 'pokeidle' }));
  assert.throws(() => validarConfig(c), /no máximo 4 contas/);
});

test('config recusa senha fraca, ids repetidos e jogo inexistente', () => {
  const fraca = configBase();
  fraca.painel.senha = 'curta';
  assert.throws(() => validarConfig(fraca), /painel.senha/);
  const repetida = configBase();
  repetida.contas.push({ id: 'conta1', jogo: 'pokeidle' });
  assert.throws(() => validarConfig(repetida), /mesmo id/);
  const semJogo = configBase();
  semJogo.contas[0].jogo = 'outro';
  assert.throws(() => validarConfig(semJogo), /jogo que não existe/);
  assert.doesNotThrow(() => validarConfig(configBase()));
});

// DOM falso, mínimo, para o leitor: elementos com id, classes, texto, filhos e visibilidade.
function no({ id = '', tag = 'div', classes = [], texto = '', filhos = [], visivel = true }) {
  const e = {
    id, tagName: tag.toUpperCase(), children: filhos, classList: { contains: (c) => classes.includes(c) },
    checkVisibility: () => visivel, offsetParent: visivel ? {} : null,
    contains: (outro) => outro === e || filhos.some((f) => f.contains(outro)),
    get innerText() { return filhos.length ? filhos.filter((f) => f.checkVisibility()).map((f) => f.innerText).join('\n') : texto; },
    get textContent() { return filhos.length ? filhos.map((f) => f.textContent).join('') : texto; },
  };
  return e;
}
const botaoNo = (texto, visivel = true) => no({ tag: 'button', texto, visivel });

function comPagina(filhos, fn) {
  const body = no({ filhos });
  const todos = [];
  const andar = (e) => { todos.push(e); e.children.forEach(andar); };
  andar(body);
  const anterior = globalThis.document;
  globalThis.document = {
    body,
    querySelector: (sel) => todos.find((e) => sel.startsWith('#') && e.id === sel.slice(1)) || null,
    querySelectorAll: (sel) => todos.filter((e) => sel === 'button' && e.tagName === 'BUTTON'),
  };
  try {
    return fn();
  } finally {
    globalThis.document = anterior;
  }
}

// Reproduz a página logada de 08/12 (ids reais do jogo), com um chat tentando enganar o leitor.
const paginaLogada = () => [
  no({ id: 'p-treinador', texto: 'Treinador1\nNv 910\n812.529 / 41.268.700 xp\n56.052.699\n1\n0\nIndique & Ganhe\nVIP' }),
  no({ id: 'btn-votar', tag: 'button', classes: ['tem-voto'] }),
  no({ id: 'btn-passe', tag: 'button', classes: [] }),
  no({ filhos: [
    no({ id: 'evento-faixa', filhos: [no({ id: 'evento-texto', texto: '🎉 EVENTO! +500% XP · +50% farm' }), no({ id: 'evento-tempo', texto: '⏱ 24:01:13' })] }),
    no({ id: 'eco-onde', tag: 'button', texto: 'Numel · nível 500' }),
    no({ id: 'hud-log', texto: 'Numel Nv500 escapou e sumiu\nNumel derrotado! +632.058 xp treinador, +632.058 xp pokemon, +1.855 ouro (+350 do bônus de loot) · Loot Boost' }),
  ] }),
  no({ filhos: [
    no({ id: 'p-chat', filhos: [
      no({ texto: '19:20 troll [1]: EVENTO! +900% XP · +900% farm ⏱ 99:00:00' }),
      no({ texto: '19:20 troll [1]: Conta aberta em outro lugar' }),
      botaoNo('Jogar aqui'),
      botaoNo('Recarregar agora'),
    ] }),
  ] }),
];

test('leitor lê a página logada pelos ids do jogo (treinador, hunt, evento, abate, voto)', () => {
  const l = comPagina(paginaLogada(), () => lerTelaDoJogo(['Boss Token']));
  assert.equal(l.estado, 'jogando');
  assert.deepEqual(l.treinador, {
    nome: 'Treinador1', nivel: 910, xp: { atual: 812529, proximo: 41268700 }, ouro: 56052699, diamantes: 1, gemas: 0,
  });
  assert.deepEqual(l.hunt, { nome: 'Numel', nivel: 500, outland: null });
  assert.deepEqual(l.evento, { descricao: '+500% XP · +50% farm', bonusXp: 500, bonusFarm: 50, restaSegundos: 24 * 3600 + 73 });
  assert.deepEqual(l.ultimoAbate, { alvo: 'Numel', xpTreinador: 632058, xpPokemon: 632058, ouro: 1855 });
  assert.equal(l.votoLiberado, true);
  assert.equal(l.premioDoPasse, false);
});

test('leitor separa nome, Outland e nível da hunt', () => {
  const pagina = paginaLogada();
  pagina[3].children[1] = no({ id: 'eco-onde', tag: 'button', texto: 'Ancient Pupitar · Outland 3 · nível 150' });
  const l = comPagina(pagina, () => lerTelaDoJogo([]));
  assert.deepEqual(l.hunt, { nome: 'Ancient Pupitar', nivel: 150, outland: 3 });
});

test('o chat não engana o leitor (evento falso, "outra sessão" falsa, botões no chat)', () => {
  const semEvento = paginaLogada();
  semEvento[3].children[0] = no({ id: 'evento-faixa', visivel: false });
  const l = comPagina(semEvento, () => lerTelaDoJogo([]));
  assert.equal(l.estado, 'jogando');
  assert.equal(l.evento, null);
});

test('leitor lê o Modo Ultra Economia e os drops', () => {
  const texto = [
    'MODO ULTRA ECONOMIA', 'caçando', 'Sessão 13h 22min',
    'XP treinador', '443.459.735', '33.170.551/h',
    'Gold', '12.993.000', '971.914/h',
    'Drops raros', 'Boss Tokens ×2', 'Fragmento de Bicicleta', '×1',
  ].join('\n');
  const l = comPagina([no({ texto }), botaoNo('Voltar ao jogo')], () =>
    lerTelaDoJogo(['Boss Token', 'Fragmento de Bicicleta', 'Osso do Sacrifício'])
  );
  assert.equal(l.estado, 'jogando');
  assert.equal(l.cacando, true);
  assert.equal(l.sessao, '13h 22min');
  assert.deepEqual(l.xpTreinador, { total: 443459735, porHora: 33170551 });
  assert.deepEqual(l.ouro, { total: 12993000, porHora: 971914 });
  assert.deepEqual(l.drops, { 'Boss Token': 2, 'Fragmento de Bicicleta': 1 });
});

test('leitor lê os drops em ícones (v1.542) e a hunt da Outland sem nível', () => {
  const slot = (campo, n) => Object.assign(no({ tag: 'button', classes: ['eco-slot'], texto: n }), { dataset: { campo } });
  const slots = [slot('bossTokens', '3'), slot('fragChave', ''), slot('fragBicicleta', '1'), slot('xyz', '9')];
  const pagina = paginaLogada();
  pagina[3].children[1] = no({ id: 'eco-onde', tag: 'button', texto: 'Enraged Typhlosion · Outland 14' });
  pagina.push(no({ id: 'eco-achados', filhos: slots }));
  const anterior = globalThis.document;
  const l = comPagina(pagina, () => {
    const qsa = globalThis.document.querySelectorAll;
    globalThis.document.querySelectorAll = (sel) => (sel.includes('eco-slot') ? slots : qsa(sel));
    return lerTelaDoJogo(['Boss Token']);
  });
  assert.equal(globalThis.document, anterior);
  assert.deepEqual(l.drops, { 'Boss Token': 3, 'Fragmento de Bicicleta': 1 });
  assert.deepEqual(l.hunt, { nome: 'Enraged Typhlosion', nivel: null, outland: 14 });
});

test('leitor lê drops e shinies do modo Ultra', () => {
  const li = (nome, n) => ({ querySelector: (s) => (s === 'span' ? { textContent: nome } : s === 'b' ? { textContent: n } : null) });
  const itens = [li('Boss Tokens', '×1.234'), li('Fragmento de Shiny Stone', '×3'), li('Coisa nova', '×9')];
  const l = comPagina(paginaLogada(), () => {
    const qsa = globalThis.document.querySelectorAll;
    const qs = globalThis.document.querySelector;
    globalThis.document.querySelectorAll = (sel) => (sel.includes('ultra-drops') ? itens : qsa(sel));
    globalThis.document.querySelector = (sel) =>
      sel === '#ultra [data-u="shiniesVistos"]' ? { textContent: '2' } : sel === '#ultra [data-u="shinies"]' ? { textContent: '1' } : qs(sel);
    return lerTelaDoJogo([]);
  });
  assert.deepEqual(l.drops, { 'Boss Token': 1234, 'Fragmento de Shiny Stone': 3 });
  assert.deepEqual(l.shiny, { vistos: 2, capturados: 1 });
});

test('leitor reconhece outra sessão e desconexão (fora do chat)', () => {
  assert.equal(comPagina([no({ texto: 'Conta aberta em outro lugar' }), botaoNo('Jogar aqui')], () => lerTelaDoJogo([])).estado, 'outra-sessao');
  assert.equal(comPagina([no({ texto: 'Sem conexão' }), botaoNo('Recarregar agora')], () => lerTelaDoJogo([])).estado, 'desconectado');
  // Botão escondido não conta.
  assert.equal(comPagina([no({ texto: 'Conta aberta em outro lugar' }), botaoNo('Jogar aqui', false)], () => lerTelaDoJogo([])).estado, 'desconhecido');
});

test('sessão do painel: cookie e comparação de senha', () => {
  const token = 'a'.repeat(64);
  assert.equal(lerCookieSessao(`x=1; sessao=${token}; y=2`), token);
  assert.equal(lerCookieSessao('sessao=curto'), null);
  assert.equal(compararSeguro('senha-certa', 'senha-certa'), true);
  assert.equal(compararSeguro('senha-errada', 'senha-certa'), false);
});

test('instalado: config.json nasce do exemplo com senha aleatória e não é sobrescrito', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { criarConfigInicial, carregarConfig } = await import('../src/config.js');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'stonks-cfg-'));
  const exemplo = new URL('../config.example.json', import.meta.url);
  assert.equal(criarConfigInicial(pasta, exemplo, () => 'senha-aleatoria-de-teste-123'), true);
  const c = carregarConfig(pasta);
  assert.equal(c.painel.senha, 'senha-aleatoria-de-teste-123');
  assert.equal(criarConfigInicial(pasta, exemplo, () => 'outra-senha-qualquer-456'), false);
  assert.equal(carregarConfig(pasta).painel.senha, 'senha-aleatoria-de-teste-123');
  fs.rmSync(pasta, { recursive: true, force: true });
});

test('leitor: ouro, diamantes e gemas dos campos do treinador, mesmo com o painel escondido (Economia e Ultra)', async () => {
  const campos = { 'tr-gold': '26.114', 'tr-diamantes': '1', 'tr-gemas': '227', 'tr-level': '633' };
  const antes = { document: globalThis.document, window: globalThis.window };
  globalThis.window = {};
  globalThis.document = {
    body: { innerText: 'MODO ECONOMIA\nLUCRO LÍQUIDO\n32.298\n1.086.611/h\n−5.460 em gastos', children: [] },
    documentElement: { classList: { contains: () => false } },
    querySelector: (sel) => {
      if (sel === 'body') return globalThis.document.body;
      const id = sel.startsWith('#') ? sel.slice(1) : null;
      return id && campos[id] ? { textContent: campos[id], innerText: campos[id] } : null;
    },
    querySelectorAll: () => [],
  };
  try {
    const l = lerTelaDoJogo([]);
    assert.equal(l.treinador.ouro, 26114);
    assert.equal(l.treinador.gemas, 227);
    assert.equal(l.treinador.diamantes, 1);
    assert.equal(l.treinador.nivel, 633);
    assert.deepEqual(l.ouro, { total: 32298, porHora: 1086611 });
  } finally {
    globalThis.document = antes.document;
    globalThis.window = antes.window;
  }
});

test('leitor: XP do treinador no nível no Ultra (estado da /hunt, senão a porcentagem da barra)', () => {
  const antes = { document: globalThis.document, window: globalThis.window };
  const pagina = (campos) => ({
    body: { innerText: 'MODO ULTRA ECONOMIA\ncaçando\nXP treinador\n31.677.180.133\n5.781.683.413/h', children: [] },
    documentElement: { classList: { contains: () => true } },
    querySelector: (sel) => {
      const id = sel.startsWith('#') ? sel.slice(1) : null;
      return id && campos[id] != null ? { textContent: campos[id], innerText: campos[id] } : null;
    },
    querySelectorAll: () => [],
  });
  try {
    // Pelo estado: a mesma conta que o jogo faz (xp − xpNivel) / (xpProximo − xpNivel).
    globalThis.window = { __pokeidleHunt: { calculo: { eu: () => ({ level: 910, xp: 1_250, xpNivel: 1_000, xpProximo: 2_000, gold: 5 }) } } };
    globalThis.document = pagina({ 'tr-xp-txt': '99,00%' });
    let l = lerTelaDoJogo([]);
    assert.equal(l.estado, 'jogando');
    assert.equal(l.treinador.nivel, 910);
    assert.deepEqual(l.treinador.progresso, { pct: 25, dentro: 250, faixa: 1_000, falta: 750 });
    // Sem o estado: lê "41,27%" da barra escondida.
    globalThis.window = {};
    globalThis.document = pagina({ 'tr-xp-txt': '41,27%', 'tr-level': '633' });
    l = lerTelaDoJogo([]);
    assert.equal(l.treinador.nivel, 633);
    assert.deepEqual(l.treinador.progresso, { pct: 41.27, dentro: null, faixa: null, falta: null });
    // Jogo carregando: o HTML nasce com "1" no nível. Sem o estado, isso não vira nível 1.
    globalThis.document = pagina({ 'tr-level': '1', 'tr-gold': '5' });
    l = lerTelaDoJogo([]);
    assert.equal(l.treinador.nivel, null);
    // Com o estado, vale o nível de verdade.
    globalThis.window = { __pokeidleHunt: { calculo: { eu: () => ({ level: 4003 }) } } };
    l = lerTelaDoJogo([]);
    assert.equal(l.treinador.nivel, 4003);
  } finally {
    globalThis.document = antes.document;
    globalThis.window = antes.window;
  }
});

test('leitor: estoque de poções e revives com ponto de milhar ("21.498") vira 21498', async () => {
  const chip = (title, q, on = true) => ({ title, classList: { contains: (c) => c === 'on' && on }, querySelector: () => ({ textContent: q }) });
  const caixas = {
    'auto-potion-opts': [chip('Ultra Potion', '21.498'), chip('Hyper Potion — acabou', '0', false)],
    'auto-revive-opts': [chip('Revive', '2.999')],
  };
  const antes = { document: globalThis.document, window: globalThis.window };
  globalThis.window = {};
  globalThis.document = {
    body: { innerText: '', children: [] },
    querySelector: (sel) => {
      const id = sel.startsWith('#') ? sel.slice(1) : null;
      if (id && caixas[id]) return { querySelectorAll: () => caixas[id] };
      return null;
    },
    querySelectorAll: () => [],
  };
  try {
    const l = lerTelaDoJogo([]);
    assert.equal(l.estoque.pocoes, 21498);
    assert.equal(l.estoque.revives, 2999);
    assert.equal(l.estoque.itens[1].nome, 'Hyper Potion');
  } finally {
    globalThis.document = antes.document;
    globalThis.window = antes.window;
  }
});
