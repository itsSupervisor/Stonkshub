// Janela Skins: lista as prontas e as suas, cria/edita com prévia ao vivo no launcher, importa e exporta.
const L = window.launcher.skins;
const $ = (id) => document.getElementById(id);
let dados = { atual: 'padrao', rotulos: {}, opcoes: {}, skins: [] };
const ESCOLHAS = ['estilo', 'fonte', 'enfeite'];
let editando = null; // { id|null, skin }

function el(tag, props = {}, filhos = []) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const f of filhos) e.append(f);
  return e;
}
const aviso = (t) => ($('aviso').textContent = t || '');
async function tentar(fn) {
  try {
    aviso('');
    return await fn();
  } catch (e) {
    aviso(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
}

function miniatura(s) {
  const c = s.cores;
  const mini = el('div', { className: 'mini' });
  mini.dataset.estilo = s.estilo || 'liso';
  mini.style.backgroundColor = c.fundo;
  if (s.imagem) {
    const e = (s.escurecer || 0) / 100;
    mini.style.backgroundImage = `linear-gradient(rgba(0,0,0,${e}), rgba(0,0,0,${e})), url("${s.imagem}")`;
  }
  const barra = el('div', { className: 'mb' }, [el('i'), el('i'), el('i')]);
  barra.style.background = c.barra;
  barra.children[0].style.background = c.destaque;
  barra.children[1].style.background = c.borda;
  barra.children[2].style.background = c.borda;
  const grade = el('div', { className: 'mg' });
  const m = Math.round((s.moldura || 0) / 3);
  grade.style.padding = `${m}px`;
  grade.style.gap = `${Math.max(1, m)}px`;
  for (const ponto of [c.verde, c.verde, c.amarelo, c.vermelho]) {
    const conta = el('div', {}, [el('b')]);
    conta.style.background = c.cartao;
    conta.style.borderRadius = `${Math.round((s.cantos || 0) / 2)}px`;
    conta.firstChild.style.background = ponto;
    grade.append(conta);
  }
  mini.append(barra, grade);
  return mini;
}

function desenharLista() {
  $('lista').replaceChildren(
    ...dados.skins.map((s) => {
      const emUso = s.id === dados.atual;
      const botoes = [];
      if (!emUso) botoes.push(el('button', { className: 'pri', textContent: 'Usar', onclick: () => tentar(async () => { dados = await L.usar(s.id); desenharLista(); }) }));
      botoes.push(el('button', { textContent: s.minha ? 'Editar' : 'Fazer uma cópia', onclick: () => abrirEditor(s) }));
      botoes.push(el('button', { textContent: 'Exportar', title: 'Salvar como arquivo .stonkskin para compartilhar', onclick: () => tentar(async () => { if (await L.exportar(s.id)) aviso(`"${s.nome}" exportada.`); }) }));
      if (s.minha) botoes.push(el('button', { className: 'perigo', textContent: 'Apagar', onclick: () => tentar(async () => { dados = await L.apagar(s.id); desenharLista(); }) }));
      const artigo = el('article', { className: 'skin' + (emUso ? ' em-uso' : '') }, [
        miniatura(s),
        el('div', { className: 'info' }, [
          el('div', { className: 'nome' }, [s.nome, ...(emUso ? [el('span', { className: 'selo', textContent: 'EM USO' })] : [])]),
          el('div', { className: 'autor', textContent: s.autor ? `por ${s.autor}` : s.minha ? 'sua' : '' }),
          el('div', { className: 'linha-botoes' }, botoes),
        ]),
      ]);
      artigo.dataset.fonte = s.fonte || 'moderna';
      return artigo;
    }),
  );
}

// ---------- editor ----------
let timerPrevia = null;
function lerEditor() {
  const cores = {};
  for (const inp of $('e-cores').querySelectorAll('input')) cores[inp.dataset.cor] = inp.value;
  return {
    nome: $('e-nome').value.trim() || 'Minha skin',
    autor: $('e-autor').value.trim(),
    cores,
    moldura: Number($('e-moldura').value),
    cantos: Number($('e-cantos').value),
    escurecer: Number($('e-escurecer').value),
    imagem: editando.skin.imagem || null,
    logo: editando.skin.logo || null,
    avatares: [0, 1, 2, 3].map((i) => (editando.skin.avatares || [])[i] || null),
    ...Object.fromEntries(ESCOLHAS.map((k) => [k, $(`e-${k}`).value])),
  };
}
function mostrarValores() {
  $('e-moldura-v').textContent = `${$('e-moldura').value}px`;
  $('e-cantos-v').textContent = `${$('e-cantos').value}px`;
  $('e-escurecer-v').textContent = `${$('e-escurecer').value}%`;
  $('e-imagem-v').textContent = editando.skin.imagem ? 'com imagem' : 'sem imagem';
}
function desenharProprias() {
  const s = editando.skin;
  const slot = (rotulo, atual, trocar) => {
    const ver = el('span', { className: 'ver' });
    if (atual) ver.style.backgroundImage = `url("${atual}")`;
    else ver.textContent = '—';
    return el('div', { className: 'slot' }, [ver, el('b', { textContent: rotulo }), el('div', { className: 'linha-botoes' }, [
      el('button', { textContent: atual ? 'Trocar' : 'Escolher…', onclick: () => tentar(async () => { const img = await L.imagem('pequena'); if (img) { trocar(img); previa(); } }) }),
      ...(atual ? [el('button', { textContent: 'Tirar', onclick: () => { trocar(null); previa(); } })] : []),
    ])]);
  };
  $('e-proprias').replaceChildren(
    slot('Logo', s.logo, (v) => (s.logo = v)),
    ...[0, 1, 2, 3].map((i) => slot(`Conta ${i + 1}`, (s.avatares || [])[i], (v) => { s.avatares = [0, 1, 2, 3].map((k) => (k === i ? v : (s.avatares || [])[k] || null)); })),
  );
}
function previa() {
  mostrarValores();
  desenharProprias();
  clearTimeout(timerPrevia);
  timerPrevia = setTimeout(() => tentar(() => L.previa(lerEditor())), 120);
}
function abrirEditor(s) {
  editando = { id: s && s.minha ? s.id : null, skin: { ...(s || dados.skins[0]) } };
  const base = editando.skin;
  $('editor-titulo').textContent = editando.id ? `Editar "${base.nome}"` : s ? `Cópia de "${base.nome}"` : 'Nova skin';
  $('e-nome').value = editando.id ? base.nome : s ? `${base.nome} (minha)` : 'Minha skin';
  $('e-autor').value = editando.id ? base.autor || '' : '';
  $('e-cores').replaceChildren(
    ...Object.entries(dados.rotulos).map(([k, rotulo]) => {
      const inp = el('input', { type: 'color', value: base.cores[k], oninput: previa });
      inp.dataset.cor = k;
      return el('label', {}, [inp, rotulo]);
    }),
  );
  for (const k of ESCOLHAS) {
    const opcoes = dados.opcoes[k] || {};
    $(`e-${k}`).replaceChildren(...Object.entries(opcoes).map(([v, rotulo]) => el('option', { value: v, textContent: rotulo })));
    $(`e-${k}`).value = base[k] || Object.keys(opcoes)[0] || '';
  }
  $('e-moldura').value = base.moldura || 0;
  $('e-cantos').value = base.cantos || 0;
  $('e-escurecer').value = base.escurecer || 0;
  $('editor').hidden = false;
  mostrarValores();
  previa();
  $('editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function fecharEditor() {
  editando = null;
  $('editor').hidden = true;
  clearTimeout(timerPrevia);
}

for (const id of ['e-moldura', 'e-cantos', 'e-escurecer']) $(id).addEventListener('input', previa);
for (const k of ESCOLHAS) $(`e-${k}`).addEventListener('change', previa);
$('e-imagem').addEventListener('click', () => tentar(async () => {
  const img = await L.imagem();
  if (img) {
    editando.skin.imagem = img;
    if (!Number($('e-escurecer').value)) $('e-escurecer').value = 35;
    previa();
  }
}));
$('e-sem-imagem').addEventListener('click', () => { editando.skin.imagem = null; previa(); });
$('e-salvar').addEventListener('click', () => tentar(async () => {
  dados = await L.salvar(lerEditor(), editando.id);
  fecharEditor();
  desenharLista();
  aviso('Skin salva e em uso.');
}));
$('e-cancelar').addEventListener('click', () => tentar(async () => { fecharEditor(); await L.cancelarPrevia(); }));
$('criar').addEventListener('click', () => abrirEditor(dados.skins.find((s) => s.id === dados.atual) ? { ...dados.skins.find((s) => s.id === dados.atual), minha: false } : null));
$('importar').addEventListener('click', () => tentar(async () => {
  const antes = dados.skins.length;
  dados = await L.importar();
  desenharLista();
  if (dados.skins.length > antes) aviso('Skin importada e em uso.');
}));

window.launcher.aoSkin((t) => aplicarSkinNaPagina(t));
L.atual().then(aplicarSkinNaPagina).catch(() => {});
tentar(async () => {
  dados = await L.listar();
  desenharLista();
});
