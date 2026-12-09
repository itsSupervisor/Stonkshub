// Tutorial da primeira abertura: passo a passo pelas partes do launcher, obrigatório (sem pular) e só uma vez.
// Enquanto ele roda, as telas do jogo ficam escondidas (elas ficam acima da página e cobririam os destaques).
(() => {
  const $ = (id) => document.getElementById(id);
  const L = window.launcher;
  let rodando = false;

  const PASSOS = [
    { titulo: 'Bem-vindo ao StonksHUB', texto: 'Em um minuto você conhece o launcher. São poucos passos, e eles só aparecem desta vez.' },
    { alvo: () => $('dock'), titulo: 'Perfis', texto: 'Cada foguete é um perfil, com o seu jogo e as suas contas. Clique num foguete para ver as contas dele e trocar de perfil. O + cria outro perfil, e pelos pontinhos você arrasta o painel para outra borda. No ⋯ do cartão do perfil você troca o nome e a imagem.' },
    { alvo: () => $('mais-conta'), titulo: 'Adicionar contas', texto: 'O + Conta coloca mais uma conta no perfil que está na tela. Cabem até 4 contas no launcher, o máximo pelos Termos do PokeIdle.' },
    { alvo: () => document.querySelector('.cartao'), titulo: 'A tela de cada conta', texto: 'Cada conta tem o seu cartão com a tela do jogo. Entre na conta por ali, como num navegador: o launcher nunca digita nem guarda a sua senha. Clique com o botão direito no nome da conta para renomear ou remover.' },
    { alvo: () => $('sino'), titulo: 'Avisos', texto: 'O sino mostra as contas que precisam de você (entrar, aceitar os Termos ou uma sessão aberta em outro lugar) e os últimos avisos.' },
    { alvo: () => document.querySelector('.seg[data-tipo="ver"]') || document.querySelector('.seg'), titulo: 'Jeitos de ver', texto: 'Grid mostra as contas lado a lado, Colunas uma ao lado da outra e Foco deixa uma conta grande com as outras menores.' },
    { alvo: () => $('modo-jogo'), titulo: 'Economia do jogo', texto: 'Para o PC aguentar mais contas, use os modos do próprio jogo. Normal mostra a batalha. Economia desliga a cena da batalha, e a caça continua igual. Ultra deixa só uma caixa com XP, ouro e drops: é o mais leve, bom para PC fraco ou para 4 contas. Vale para todas as contas de uma vez.' },
    { alvo: () => $('btn-lives'), titulo: 'Lives', texto: 'Cada conta pode assistir 2 lives da Twitch e 2 da Kick, dos canais oficiais do PokeIdle, em 160p e sem som. Entre na Twitch e na Kick de cada conta por essa janela.' },
    { alvo: () => $('btn-celular'), titulo: 'Celular', texto: 'Escaneie o QR com o celular para acompanhar e controlar o launcher de longe. Os dados vão cifrados: só os seus aparelhos conseguem ler.' },
    { alvo: () => $('btn-skins'), titulo: 'Skins e Ajustes', texto: 'Em Skins você muda a cara do launcher. Em Ajustes ficam o início com o sistema, o repouso, o FPS e a recarga das telas.' },
    { titulo: 'Tudo pronto', texto: 'Agora entre na sua conta pela tela do jogo. Qualquer dúvida, o sino e o celular avisam quando algo precisar de você.' },
  ];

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

  async function iniciar() {
    rodando = true;
    await L.cobrir(true).catch(() => {});
    const camada = el('div', { class: 'tutorial', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tutorial' });
    const foco = el('div', { class: 'tut-foco' });
    const caixa = el('div', { class: 'tut-caixa' });
    camada.append(foco, caixa);
    document.body.append(camada);
    let i = 0;
    // Teclado: só avança e volta (Esc não fecha: o tutorial é obrigatório).
    const tecla = (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); }
      if (ev.key === 'ArrowRight' || ev.key === 'Enter') { ev.preventDefault(); ir(i + 1); }
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); ir(i - 1); }
    };
    document.addEventListener('keydown', tecla, true);

    function posicionar() {
      const p = PASSOS[i];
      const alvo = p.alvo ? p.alvo() : null;
      const r = alvo && alvo.getBoundingClientRect();
      if (!r || !r.width) {
        foco.hidden = true;
        caixa.className = 'tut-caixa meio';
        caixa.style.left = caixa.style.top = '';
        return;
      }
      const m = 6;
      foco.hidden = false;
      Object.assign(foco.style, { left: `${r.left - m}px`, top: `${r.top - m}px`, width: `${r.width + 2 * m}px`, height: `${r.height + 2 * m}px` });
      caixa.className = 'tut-caixa';
      const w = caixa.offsetWidth;
      const h = caixa.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Ao lado do destaque quando cabe (painel e cartão grandes), senão embaixo ou em cima.
      let x;
      let y;
      if (r.width > vw * 0.5) {
        x = r.left + r.width / 2 - w / 2;
        y = Math.min(r.top + 80, vh - h - 20);
      } else if (r.right + 16 + w < vw && r.height > 120) {
        x = r.right + 16;
        y = r.top;
      } else if (r.bottom + 16 + h < vh) {
        x = r.left + r.width / 2 - w / 2;
        y = r.bottom + 16;
      } else {
        x = r.left + r.width / 2 - w / 2;
        y = r.top - h - 16;
      }
      caixa.style.left = `${Math.max(16, Math.min(x, vw - w - 16))}px`;
      caixa.style.top = `${Math.max(16, Math.min(y, vh - h - 16))}px`;
    }

    async function ir(n) {
      if (n < 0) return;
      if (n >= PASSOS.length) return concluir();
      i = n;
      const p = PASSOS[i];
      const ultimo = i === PASSOS.length - 1;
      const proximo = el('button', { type: 'button', class: 'btn pri', textContent: ultimo ? 'Começar a usar' : i === 0 ? 'Começar' : 'Próximo', on: { click: () => ir(i + 1) } });
      caixa.replaceChildren(
        el('p', { class: 'tut-passo', textContent: i === 0 || ultimo ? 'Tutorial' : `Passo ${i} de ${PASSOS.length - 2}` }),
        el('h2', { textContent: p.titulo }),
        el('p', { class: 'tut-texto', textContent: p.texto }),
        el('div', { class: 'tut-acoes' }, [
          el('span', { class: 'tut-pontos' }, PASSOS.map((_, k) => el('i', { class: k === i ? 'on' : '' }))),
          i > 0 ? el('button', { type: 'button', class: 'btn', textContent: 'Voltar', on: { click: () => ir(i - 1) } }) : null,
          proximo,
        ]),
      );
      posicionar();
      setTimeout(() => proximo.focus(), 30);
    }

    async function concluir() {
      document.removeEventListener('keydown', tecla, true);
      window.removeEventListener('resize', posicionar);
      await L.tutorialConcluido().catch(() => {});
      camada.remove();
      rodando = false;
      await L.cobrir(false).catch(() => {});
      window.dispatchEvent(new Event('stonks:atualizar'));
    }

    window.addEventListener('resize', posicionar);
    ir(0);
  }

  // Roda depois das boas-vindas, quando nenhuma janelinha estiver aberta.
  window.conferirTutorial = (estado) => {
    if (rodando || estado.tutorial || (estado.boasVindas && estado.boasVindas.precisa)) return;
    if (!$('camada').hidden || !document.querySelector('.cartao')) return;
    iniciar();
  };
})();
