// Janela Lives: desenha, por conta, a Twitch e a Kick com o login e um lugar por live. Cada live é uma view do
// processo principal; esta página mede onde fica cada lugar e manda, e a live é posta em cima.
const $ = (id) => document.getElementById(id);
let estado = [];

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

async function fazer(promessa) {
  try {
    await promessa;
  } catch (e) {
    console.warn(e);
  }
  estado = await window.launcher.lives.estado().catch(() => estado);
  desenhar();
}

function situacao(pl) {
  if (pl.entrando) return ['ask', 'Entre na página abaixo e clique em "Já entrei"'];
  if (pl.conectada === true) return ['ok', 'Conectada'];
  if (pl.conectada === false) return ['ask', 'Precisa entrar'];
  return ['', 'Ainda não conferida'];
}

function plataforma(c, pl) {
  const [cls, txt] = situacao(pl);
  const entrar = el('button', { type: 'button', class: 'btn' + (pl.conectada === true ? '' : ' pri'), textContent: pl.conectada === true ? 'Trocar conta' : `Entrar na ${pl.nome}`,
    on: { click: () => fazer(window.launcher.lives.entrar(c.id, pl.p)) } });
  const ja = pl.entrando ? el('button', { type: 'button', class: 'btn pri', textContent: 'Já entrei', on: { click: () => fazer(window.launcher.lives.jaEntrei(c.id, pl.p)) } }) : null;
  const qtd = el('span', { class: 'qtd', title: 'Quantas lives desta plataforma esta conta assiste' }, [
    el('button', { type: 'button', class: 'ic', textContent: '−', disabled: pl.canais <= 0, on: { click: () => fazer(window.launcher.lives.canais(c.id, pl.p, -1)) } }),
    el('span', { textContent: `${pl.canais} ${pl.canais === 1 ? 'live' : 'lives'}` }),
    el('button', { type: 'button', class: 'ic', textContent: '+', disabled: pl.canais >= (pl.p === 'twitch' ? 2 : 4), on: { click: () => fazer(window.launcher.lives.canais(c.id, pl.p, 1)) } }),
  ]);
  const slots = pl.slots.map((s) => {
    const login = pl.entrando && s.i === 0;
    const txt = login ? ['Abrindo a página de login…']
      : s.canal ? [`Assistindo ${s.canal}`, 'carregando a live…']
        : !c.ligado ? ['Lives desligadas nesta conta', 'Ligue em "Assistir lives"']
          : pl.conectada === false ? [`Entre na ${pl.nome} para assistir`]
            : ['Esperando um canal oficial ao vivo'];
    return el('div', { class: `slot${s.aberto ? ' aberto' : ''}${login ? ' login' : ''}`, 'data-chave': s.chave }, [
      el('span', { class: 'n', textContent: `${pl.nome} ${s.i + 1}` }),
      el('div', {}, txt.map((t) => el('em', { textContent: t }))),
    ]);
  });
  return el('section', { class: 'plat' }, [
    el('div', { class: 'plat-topo' }, [el('i', { class: `marca-p ${pl.p}` }), el('b', { textContent: pl.nome }), el('span', { class: `sit ${cls}`, textContent: txt }), el('span', { class: 'sp' }), qtd, entrar, ja]),
    slots.length ? el('div', { class: 'slots' }, slots) : el('p', { class: 'vazio', style: 'margin:14px 0', textContent: `Nenhuma live da ${pl.nome} nesta conta.` }),
  ]);
}

function desenhar() {
  const raiz = $('contas-lives');
  if (!estado.length) {
    raiz.replaceChildren(el('p', { class: 'vazio', textContent: 'Nenhuma conta no launcher ainda.' }));
    medir();
    return;
  }
  raiz.replaceChildren(...estado.map((c, i) => el('article', { class: 'cl' }, [
    el('div', { class: 'cl-topo' }, [
      el('span', { class: 'av', 'data-i': String(i % 4), textContent: (c.nome || '?').trim().charAt(0).toUpperCase() }),
      el('b', { textContent: c.nome }),
      el('span', { class: 'fraco', textContent: 'usa a própria Twitch e a própria Kick' }),
      el('span', { class: 'sp' }),
      el('label', { class: 'rotulo-chave' }, [
        'Assistir lives',
        el('button', { type: 'button', class: 'chave', role: 'switch', 'aria-checked': String(!!c.ligado), on: { click: () => fazer(window.launcher.lives.ligar(c.id, !c.ligado)) } }),
      ]),
    ]),
    el('div', { class: 'plats' }, c.plataformas.map((pl) => plataforma(c, pl))),
  ])));
  medir();
}

// Onde fica cada lugar de live (só os que aparecem inteiros: a live não pode cobrir a barra da janela).
let pedido = 0;
function medir() {
  cancelAnimationFrame(pedido);
  pedido = requestAnimationFrame(() => {
    const topo = 40;
    const rects = {};
    for (const s of document.querySelectorAll('.slot[data-chave]')) {
      const r = s.getBoundingClientRect();
      if (r.top >= topo && r.bottom <= window.innerHeight && r.width > 20) rects[s.dataset.chave] = { x: r.left + 1, y: r.top + 1, w: r.width - 2, h: r.height - 2 };
    }
    window.launcher.lives.rects(rects).catch(() => {});
  });
}

window.addEventListener('resize', medir);
$('contas-lives').addEventListener('scroll', medir, { passive: true });
new ResizeObserver(medir).observe($('contas-lives'));
window.launcher.lives.aoEstado((e) => {
  estado = Array.isArray(e) ? e : [];
  desenhar();
});
window.launcher.aoSkin((t) => {
  aplicarSkinNaPagina(t);
  medir();
});
window.launcher.skins.atual().then(aplicarSkinNaPagina).catch(() => {});
window.launcher.lives.estado().then((e) => {
  estado = Array.isArray(e) ? e : [];
  desenhar();
}).catch(() => {});
