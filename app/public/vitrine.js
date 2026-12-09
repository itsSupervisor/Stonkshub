// Vitrine do topo do Início: Pokémon com imagem e status, rolando para o lado.
// O do meio fica colorido; os das laterais ficam cinza. Dados em /anuncios/anuncios.json (mesmo site, sem rastreador).
(function () {
  // Imagem de anunciante: só PNG/WebP/JPG/GIF (SVG pode levar código). SVG só nos exemplos do próprio app.
  const IMAGEM_OK = /^\/anuncios\/img\/([a-z0-9_-]+\.(png|webp|gif|jpe?g)|exemplo-[0-9]+\.svg)$/i;
  const LINK_OK = /^https:\/\/[^\s]{4,300}$/;
  const parado = matchMedia('(prefers-reduced-motion: reduce)');
  let caixa = null;
  let trilho = null;
  let cartoes = [];
  let ativo = -1;
  let pausaAte = 0;

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const fmt = (v, casas) => v.toLocaleString('pt-BR', { maximumFractionDigits: casas });
  // Anúncio com data de fim ("ate": AAAA-MM-DD) some no dia seguinte.
  const valendo = (p) => !p.ate || !/^\d{4}-\d{2}-\d{2}$/.test(p.ate) || new Date(p.ate + 'T23:59:59') >= new Date();

  function el(tag, cls, texto) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (texto != null) e.textContent = String(texto);
    return e;
  }

  function cartao(p) {
    const c = el('article', 'vitrine-cartao');
    const foto = el('div', 'vitrine-foto');
    if (IMAGEM_OK.test(String(p.imagem || ''))) {
      const img = el('img');
      img.src = p.imagem;
      img.alt = String(p.nome || 'Pokémon').slice(0, 40);
      img.loading = 'lazy';
      img.decoding = 'async';
      foto.append(img);
    }
    if (p.destaque) foto.append(el('span', 'vitrine-selo', String(p.destaque).slice(0, 12)));
    c.append(foto, el('b', 'vitrine-nome', String(p.nome || '—').slice(0, 30)));
    if (num(p.nivel) != null) c.append(el('div', 'vitrine-nivel', `Nv ${fmt(p.nivel, 0)}`));
    // Os 4 dados básicos do Mercado, como nos selos do jogo: Nota, IV somado, Qualidade, Potência.
    const selos = [
      ['N', num(p.nota) != null ? fmt(p.nota, 1) : null],
      ['IV', num(p.iv) != null ? fmt(p.iv, 0) : null],
      ['Q', num(p.qualidade) != null ? fmt(p.qualidade, 2) : null],
      ['P', num(p.potencia) != null ? fmt(p.potencia, 0) : null],
    ].filter(([, v]) => v != null);
    const st = el('div', 'vitrine-status');
    for (const [r, v] of selos) {
      const s = el('span');
      s.append(el('i', null, r), document.createTextNode(r === 'P' ? v : ' ' + v));
      st.append(s);
    }
    if (!selos.length) for (const s of (Array.isArray(p.status) ? p.status : []).slice(0, 4)) st.append(el('span', null, String(s).slice(0, 24)));
    c.append(st);
    if (p.preco) c.append(el('div', 'vitrine-preco', String(p.preco).slice(0, 30)));
    if (LINK_OK.test(String(p.link || ''))) c.dataset.link = p.link;
    return c;
  }

  // O cartão mais perto do centro vira o ativo (colorido).
  function marcarAtivo() {
    const meio = trilho.scrollLeft + trilho.clientWidth / 2;
    let melhor = 0;
    let dist = Infinity;
    cartoes.forEach((c, i) => {
      const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - meio);
      if (d < dist) [dist, melhor] = [d, i];
    });
    if (melhor === ativo) return;
    ativo = melhor;
    cartoes.forEach((c, i) => {
      c.classList.toggle('ativo', i === ativo);
      c.setAttribute('aria-current', i === ativo ? 'true' : 'false');
    });
  }

  function irPara(i, suave = true) {
    const c = cartoes[(i + cartoes.length) % cartoes.length];
    trilho.scrollTo({ left: c.offsetLeft + c.offsetWidth / 2 - trilho.clientWidth / 2, behavior: suave && !parado.matches ? 'smooth' : 'auto' });
  }

  function avancarSozinho() {
    if (!caixa || caixa.hidden || document.hidden || parado.matches || Date.now() < pausaAte || cartoes.length < 2) return;
    if (!caixa.offsetParent) return; // Início não está na tela
    irPara(ativo + 1);
  }

  async function iniciar() {
    caixa = document.getElementById('vitrine');
    if (!caixa) return;
    let dados;
    try {
      const r = await fetch('/anuncios/anuncios.json', { cache: 'no-cache' });
      dados = r.ok ? await r.json() : null;
    } catch {
      dados = null;
    }
    const lista = dados && Array.isArray(dados.pokemon) ? dados.pokemon.filter(valendo).slice(0, 12) : [];
    if (!lista.length) return;
    trilho = el('div', 'vitrine-trilho');
    trilho.setAttribute('role', 'list');
    cartoes = lista.map(cartao);
    cartoes.forEach((c) => c.setAttribute('role', 'listitem'));
    trilho.append(...cartoes);
    // Propaganda identificada como propaganda.
    const rotulo = el('div', 'vitrine-rotulo', 'Anúncios');
    const anunciar = el('a', 'vitrine-anunciar', 'Anuncie o seu');
    anunciar.href = '#mais/apoio';
    rotulo.append(anunciar);
    caixa.replaceChildren(rotulo, trilho);
    caixa.hidden = false;

    let quadro = 0;
    trilho.addEventListener('scroll', () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(marcarAtivo);
    });
    // Mexeu com o dedo: a rolagem automática espera um pouco.
    for (const ev of ['pointerdown', 'touchstart', 'wheel']) trilho.addEventListener(ev, () => (pausaAte = Date.now() + 8000), { passive: true });
    trilho.addEventListener('click', (e) => {
      const c = e.target.closest('.vitrine-cartao');
      if (!c) return;
      const i = cartoes.indexOf(c);
      if (i !== ativo) return irPara(i);
      if (c.dataset.link) window.open(c.dataset.link, '_blank', 'noopener,noreferrer');
    });
    // Começa no segundo para já aparecer "cinza · colorido · cinza". Se o Início ainda está escondido (login),
    // centraliza quando ele aparecer.
    let largura = 0;
    new ResizeObserver(() => {
      if (!trilho.clientWidth || trilho.clientWidth === largura) return;
      const primeira = !largura;
      largura = trilho.clientWidth;
      irPara(primeira ? Math.min(1, cartoes.length - 1) : ativo, false);
      marcarAtivo();
    }).observe(trilho);
    setInterval(avancarSozinho, 4500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
