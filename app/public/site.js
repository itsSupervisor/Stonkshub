// StonksHUB · site público (stonkshub.com.br/). O painel e o app do celular ficam em /app/.
(() => {
  const $ = (id) => document.getElementById(id);

  // Links antigos (QR do launcher, notificações) apontavam para a raiz: leva para o painel sem perder o # nem o ?decisao.
  if (/vincular=|^#decisao\//.test(location.hash) || /[?&]decisao=/.test(location.search)) {
    location.replace('/app/' + location.search + location.hash);
    return;
  }
  // No launcher local (sem hub), a raiz é o painel.
  fetch('/h/modo', { cache: 'no-store' })
    .then((r) => { if (r.status === 404) location.replace('/app/' + location.search + location.hash); })
    .catch(() => {});

  // Navegação dentro do site sem # na barra.
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    const href = a.getAttribute('href');
    e.preventDefault();
    if (href === '#') return scrollTo({ top: 0, behavior: 'smooth' });
    const alvo = document.getElementById(href.slice(1));
    if (alvo) alvo.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });

  // Download: /baixar.json diz onde está o instalador. Sem endereço, os botões ficam em "em breve" e levam ao aviso.
  const botoes = ['s-baixar', 's-baixar-topo', 's-baixar-fim'].map($).filter(Boolean);
  for (const b of botoes) {
    b.setAttribute('aria-disabled', 'true');
    b.addEventListener('click', (e) => {
      if (b.getAttribute('aria-disabled') !== 'true') return;
      e.preventDefault();
      e.stopPropagation();
      scrollTo({ top: 0, behavior: 'smooth' });
      $('s-baixar-nota').classList.add('s-piscar');
      setTimeout(() => $('s-baixar-nota').classList.remove('s-piscar'), 1200);
    });
  }
  const SISTEMAS = {
    windows: { nome: 'Windows', detalhe: 'Windows 10 e 11' },
    mac: { nome: 'Mac', detalhe: 'beta · macOS 12 ou mais novo · Apple Silicon (o de Intel fica no GitHub)' },
    linux: { nome: 'Linux', detalhe: 'beta · Linux 64 bits, arquivo AppImage' },
  };
  const ua = navigator.userAgent;
  const meu = /Mac OS X|Macintosh/.test(ua) && !/iPhone|iPad/.test(ua) ? 'mac' : /Linux|X11/.test(ua) && !/Android/.test(ua) ? 'linux' : 'windows';
  for (const s of document.querySelectorAll('[data-so-nome]')) s.textContent = 'Baixar para ' + SISTEMAS[meu].nome;
  fetch('/baixar.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      const valido = (x) => x && typeof x.url === 'string' && x.url.startsWith('https://');
      const w = d && d[meu];
      const outros = Object.keys(SISTEMAS).filter((k) => k !== meu && valido(d && d[k]));
      if (outros.length) {
        const caixa = $('s-outros').querySelector('[data-outros]');
        caixa.textContent = '';
        outros.forEach((k, i) => {
          if (i) caixa.append(' e ');
          const a = document.createElement('a');
          a.href = d[k].url;
          a.textContent = SISTEMAS[k].nome + (k === 'windows' ? '' : ' (beta)');
          caixa.append(a);
        });
        $('s-outros').hidden = false;
      }
      if (!valido(w)) return;
      for (const b of botoes) {
        b.href = w.url;
        b.removeAttribute('aria-disabled');
      }
      $('s-baixar-nota').textContent = `${SISTEMAS[meu].detalhe}.`;
    })
    .catch(() => {});

  // Apoie o dev: mesma fonte do painel (/apoio/pix.json); sem o arquivo, a seção fica escondida.
  fetch('/apoio/pix.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((pix) => {
      if (!pix || typeof pix.copiaECola !== 'string' || !/^000201/.test(pix.copiaECola) || pix.copiaECola.length > 300) return;
      $('s-apoio').hidden = false;
      $('s-pix-qr').src = '/apoio/pix.svg';
    const LINK_PIX = /^https:\/\/nubank\.com\.br\/cobrar\/[\w/-]{4,120}$/;
    const DISCORD = /^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]{2,40}$/;
    if (LINK_PIX.test(String(pix.link || ''))) Object.assign(document.getElementById('s-pix-link'), { href: pix.link, hidden: false });
    const an = pix.anuncio || {};
    if (DISCORD.test(String(an.discord || ''))) Object.assign(document.getElementById('s-discord'), { href: an.discord, hidden: false });
    if (typeof an.preco === 'string' && an.preco.trim()) document.getElementById('s-preco').textContent = ` (${an.preco.trim().slice(0, 40)})`;
      $('s-pix-copiar').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(pix.copiaECola);
          $('s-pix-ok').textContent = 'Copiado! Cole no app do seu banco, em Pix → Pix Copia e Cola.';
        } catch {
          $('s-pix-ok').textContent = pix.copiaECola;
        }
      });
    })
    .catch(() => {});
})();

// Antes o service worker valia para o site inteiro; agora é só do painel (/app/). Solta o registro antigo da raiz.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => { if (new URL(r.scope).pathname === '/') r.unregister(); })).catch(() => {});
}

// Vitrine: as 4 gravações rodando. "Economia" mostra como as contas ficam com o launcher fora da tela:
// o jogo segue, mas cada conta desenha só 2 quadros por segundo (o vídeo continua e o quadro é copiado a cada 500 ms).
(() => {
  const janela = document.querySelector('.s-janela');
  if (!janela) return;
  const contas = [...janela.querySelectorAll('.s-conta')].map((c) => ({ c, v: c.querySelector('video'), q: c.querySelector('canvas') }));
  // A conta aberta em outro aparelho fica parada até alguém tocar em Devolver.
  const tocar = () => contas.forEach(({ c, v }) => { if (c.dataset.cena !== 'outra') v.play().catch(() => {}); });
  // Economia de energia do navegador/aparelho pode barrar o autoplay: tenta de novo no primeiro toque ou rolagem.
  tocar();
  const destravar = () => { tocar(); removeEventListener('pointerdown', destravar); removeEventListener('scroll', destravar); removeEventListener('keydown', destravar); };
  addEventListener('pointerdown', destravar, { passive: true });
  addEventListener('scroll', destravar, { passive: true });
  addEventListener('keydown', destravar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tocar(); });

  let relogio = null;
  const copiar = () => contas.forEach(({ v, q }) => { if (v.readyState >= 2) q.getContext('2d').drawImage(v, 0, 0, q.width, q.height); });
  const usar = (modo) => {
    janela.dataset.modo = modo;
    for (const b of janela.querySelectorAll('[data-modo-btn]')) b.setAttribute('aria-pressed', String(b.dataset.modoBtn === modo));
    clearInterval(relogio);
    relogio = null;
    const qps = document.getElementById('s-qps');
    if (modo === 'economia') {
      copiar();
      relogio = setInterval(copiar, 500);
      qps.textContent = '2 quadros/s · fora da tela';
    } else {
      qps.textContent = '60 quadros/s';
    }
    tocar();
  };
  for (const b of janela.querySelectorAll('[data-modo-btn]')) b.addEventListener('click', () => usar(b.dataset.modoBtn));
  // Quem pediu menos movimento (ou economia de energia no sistema) começa na Economia: o jogo aparece, mexendo pouco.
  usar(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'economia' : 'normal');
})();

// Vitrine: os botões dos avisos mostram o que o launcher faz depois (só ilustração, nada sai daqui).
(() => {
  const feitos = {
    shiny: { titulo: 'Indo caçar shiny', texto: 'Bônus da Twitch e da Kick ativo.', estado: 'Caçando shiny', ponto: 'ok', canto: 'Shiny ✦', cena: 'shiny' },
    torre: { titulo: 'Subindo a torre', texto: 'Volta para a hunt quando terminar.', estado: 'Na torre', ponto: 'ok', canto: 'Subindo…', cena: 'subindo' },
    devolver: { titulo: 'Conta de volta', texto: 'Jogando aqui de novo.', estado: 'Farmando', ponto: 'ok', canto: 'Jogando', cena: 'farm' },
  };
  for (const b of document.querySelectorAll('.s-pop [data-acao]')) {
    b.addEventListener('click', () => {
      const f = feitos[b.dataset.acao];
      const pop = b.closest('.s-pop');
      const conta = b.closest('.s-conta');
      pop.classList.add('s-feito');
      pop.querySelector('b').textContent = f.titulo;
      pop.querySelector('span').textContent = f.texto;
      pop.querySelector('.st').className = 'st ok';
      conta.querySelector(':scope > span').textContent = f.estado;
      conta.querySelector(':scope > b .st').className = 'st ' + f.ponto;
      conta.querySelector(':scope > em').textContent = f.canto;
      conta.dataset.cena = f.cena;
      const v = conta.querySelector('.s-jogo');
      // Subir a torre: troca a hunt pela gravação real da Torre Eterna.
      if (v && f.cena === 'subindo' && v.dataset.subindo) v.src = v.dataset.subindo;
      if (v && v.paused) v.play().catch(() => {});
      b.remove();
    });
  }
})();

// Abas que trocam uma foto (modos do launcher e skins).
(() => {
  for (const grupo of document.querySelectorAll('[data-trocar]')) {
    const img = document.getElementById(grupo.dataset.trocar);
    if (!img) continue;
    const botoes = [...grupo.querySelectorAll('button[data-src]')];
    // já baixa as outras fotos quando o grupo aparece, para a troca ser na hora
    const pre = new IntersectionObserver((itens) => {
      if (!itens.some((i) => i.isIntersecting)) return;
      for (const b of botoes) new Image().src = b.dataset.src;
      pre.disconnect();
    }, { rootMargin: '400px' });
    pre.observe(grupo);
    for (const b of botoes) {
      b.addEventListener('click', () => {
        for (const o of botoes) o.setAttribute('aria-pressed', String(o === b));
        if (img.getAttribute('src') === b.dataset.src) return;
        img.classList.add('trocando');
        const nova = new Image();
        nova.onload = nova.onerror = () => {
          img.src = b.dataset.src;
          img.alt = b.dataset.alt || '';
          img.classList.remove('trocando');
        };
        nova.src = b.dataset.src;
      });
    }
  }
})();

// Perfis: o painel de foguetes troca o cartão e pode ser arrastado; ao soltar, gruda na borda mais próxima do palco.
(() => {
  const palco = document.querySelector('[data-palco-perfis]');
  if (!palco) return;
  const dock = palco.querySelector('.s-dock');
  const M = 12;
  let borda = 'esquerda', pos = 18, arraste = null, mexeu = false;
  const cartao = () => palco.querySelector('.s-fly:not([hidden])');
  function posicionarCartao() {
    const f = cartao();
    if (!f) return;
    const W = palco.clientWidth, H = palco.clientHeight, fw = f.offsetWidth, fh = f.offsetHeight;
    const d = { x: dock.offsetLeft, y: dock.offsetTop, w: dock.offsetWidth, h: dock.offsetHeight };
    let x, y;
    if (borda === 'esquerda') { x = d.x + d.w + 10; y = d.y; }
    else if (borda === 'direita') { x = d.x - 10 - fw; y = d.y; }
    else if (borda === 'cima') { x = d.x; y = d.y + d.h + 10; }
    else { x = d.x; y = d.y - 10 - fh; }
    f.style.left = Math.max(M, Math.min(x, W - fw - M)) + 'px';
    f.style.top = Math.max(M, Math.min(y, H - fh - M)) + 'px';
  }
  function grudar() {
    dock.dataset.borda = borda;
    const W = palco.clientWidth, H = palco.clientHeight, w = dock.offsetWidth, h = dock.offsetHeight;
    if (borda === 'esquerda' || borda === 'direita') {
      dock.style.top = Math.max(M, Math.min(pos, H - h - M)) + 'px';
      dock.style.left = (borda === 'esquerda' ? M : W - w - M) + 'px';
    } else {
      dock.style.left = Math.max(M, Math.min(pos, W - w - M)) + 'px';
      dock.style.top = (borda === 'cima' ? M : H - h - M) + 'px';
    }
    posicionarCartao();
  }
  dock.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    arraste = { dx: e.clientX - dock.offsetLeft, dy: e.clientY - dock.offsetTop, x: e.clientX, y: e.clientY };
    mexeu = false;
  });
  window.addEventListener('pointermove', (e) => {
    if (!arraste) return;
    if (!mexeu) {
      if (Math.abs(e.clientX - arraste.x) + Math.abs(e.clientY - arraste.y) < 6) return;
      mexeu = true;
      dock.setPointerCapture?.(e.pointerId);
      dock.classList.remove('solto');
      dock.classList.add('arrastando');
      palco.classList.add('mexeu');
    }
    const W = palco.clientWidth, H = palco.clientHeight;
    dock.style.left = Math.max(0, Math.min(e.clientX - arraste.dx, W - dock.offsetWidth)) + 'px';
    dock.style.top = Math.max(0, Math.min(e.clientY - arraste.dy, H - dock.offsetHeight)) + 'px';
    posicionarCartao();
  });
  window.addEventListener('pointerup', () => {
    if (!arraste) return;
    arraste = null;
    if (!mexeu) return;
    setTimeout(() => { mexeu = false; }, 0);
    dock.classList.remove('arrastando');
    const cx = dock.offsetLeft + dock.offsetWidth / 2, cy = dock.offsetTop + dock.offsetHeight / 2;
    const dist = { esquerda: cx, direita: palco.clientWidth - cx, cima: cy, baixo: palco.clientHeight - cy };
    borda = Object.keys(dist).reduce((a, b) => (dist[b] < dist[a] ? b : a));
    pos = borda === 'esquerda' || borda === 'direita' ? dock.offsetTop : dock.offsetLeft;
    dock.classList.add('solto');
    grudar();
  });
  dock.addEventListener('click', (e) => {
    if (mexeu) { e.preventDefault(); e.stopPropagation(); return; }
    const b = e.target.closest('[data-perfil]');
    if (!b) return;
    for (const p of dock.querySelectorAll('[data-perfil]')) {
      const on = p === b;
      p.classList.toggle('on', on);
      p.setAttribute('aria-pressed', String(on));
      palco.querySelector('#perfil-' + p.dataset.perfil).hidden = !on;
    }
    posicionarCartao();
  }, true);
  dock.addEventListener('transitionend', posicionarCartao);
  new ResizeObserver(grudar).observe(palco);
  grudar();
})();

// Copiar o prompt de criar skin com IA.
for (const b of document.querySelectorAll('[data-copiar]')) {
  b.addEventListener('click', async () => {
    const alvo = document.getElementById(b.dataset.copiar);
    const rotulo = b.querySelector('span');
    try {
      await navigator.clipboard.writeText(alvo.textContent);
      rotulo.textContent = 'Prompt copiado';
      b.classList.add('feito');
    } catch {
      alvo.closest('details').open = true;
      rotulo.textContent = 'Selecione e copie abaixo';
    }
    setTimeout(() => { rotulo.textContent = 'Copiar o prompt'; b.classList.remove('feito'); }, 2500);
  });
}
