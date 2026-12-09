// Perfis (painel dos foguetes), contas novas, o sino com os avisos e as boas-vindas da primeira abertura.
// Tudo o que aparece por cima das telas do jogo pede ao processo principal para esconder as telas enquanto isso
// (as telas do jogo ficam acima da página e cobririam o que estiver aqui).
(() => {
  const $ = (id) => document.getElementById(id);
  const L = window.launcher;
  let estadoAtual = null;

  function el(tag, props = {}, filhos = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') e.className = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
      else if (k === 'html') e.innerHTML = v;
      else if (k in e) e[k] = v;
      else e.setAttribute(k, v);
    }
    for (const f of filhos) if (f != null) e.append(f);
    return e;
  }

  const FOGUETE = '<svg viewBox="-20 -20 40 40"><g class="rkg"><g transform="rotate(40) scale(.6) translate(0 -3)"><path class="fl" d="M-4.2 12.9C-4.4 17.5-1.7 20 0 25.5 1.7 20 4.4 17.5 4.2 12.9Z" fill="#f08a3c"/><path class="fl" d="M-1.7 14C-1.8 16-.7 17.2 0 19.6 .7 17.2 1.8 16 1.7 14Z" fill="#ffe08a"/><path class="fin" d="M-5.6 0C-10 3-12.4 7.5-12.6 14.5L-5.6 10ZM5.6 0C10 3 12.4 7.5 12.6 14.5L5.6 10ZM-3.4 8.9h6.8l1.1 2.5h-9Z"/><circle cy="-4" r="2.9" fill="#1c262d"/><path class="body" fill-rule="evenodd" d="M0-18C3.6-13.6 5.6-9 5.6-3.5V7.5H-5.6V-3.5C-5.6-9-3.6-13.6 0-18ZM0-6.8a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z"/></g></g></svg>';
  const foguete = (v, grande) => el('span', { class: `rk v${v}${grande ? ' grande' : ''}`, 'aria-hidden': 'true', html: FOGUETE });
  const PEDEM = new Set(['outra-sessao', 'login', 'termos']);

  // ---------- camada por cima (janelinhas) ----------
  let aberta = null;
  async function abrir(conteudo, { larga = false, fixa = false } = {}) {
    await L.cobrir(true).catch(() => {});
    const camada = $('camada');
    const caixa = el('div', { class: `modal${larga ? ' larga' : ''}`, role: 'dialog', 'aria-modal': 'true' }, [conteudo]);
    camada.replaceChildren(caixa);
    camada.hidden = false;
    camada.onclick = (e) => { if (!fixa && e.target === camada) fechar(); };
    aberta = { fixa };
    const f = caixa.querySelector('input, button');
    if (f) setTimeout(() => f.focus(), 30);
  }
  async function fechar() {
    $('camada').hidden = true;
    $('camada').replaceChildren();
    aberta = null;
    await L.cobrir(false).catch(() => {});
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('avisos').hidden) fecharAvisos();
    else if (aberta && !aberta.fixa) fechar();
  });

  const campo = (rotulo, input, dica) => el('label', { class: 'campo' }, [el('span', { textContent: rotulo }), input, dica ? el('small', { textContent: dica }) : null]);
  const erroEl = () => el('p', { class: 'erro', role: 'alert' });
  const mostrarErro = (e, err) => { e.textContent = String((err && err.message) || err || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); };
  async function enviar(botao, erro, fn) {
    botao.disabled = true;
    erro.textContent = '';
    try {
      await fn();
    } catch (err) {
      mostrarErro(erro, err);
    } finally {
      botao.disabled = false;
    }
  }

  // Escolha do jogo (PokeIdle ou outro jogo de navegador por endereço https).
  function escolhaDeJogo(jogos) {
    let escolhido = (jogos.find((j) => j.id === 'pokeidle') || jogos[0] || { id: 'novo' }).id;
    const nome = el('input', { type: 'text', placeholder: 'Nome do jogo', maxLength: 30 });
    const url = el('input', { type: 'url', placeholder: 'https://endereco-do-jogo.com', spellcheck: false });
    const extra = el('div', { class: 'jogo-novo', hidden: true }, [campo('Nome', nome), campo('Endereço', url, 'O launcher abre a página do jogo. A troca de hunt, a torre e as extensões são do PokeIdle.')]);
    const opcoes = el('div', { class: 'jogos' });
    const marcar = () => {
      for (const b of opcoes.children) b.setAttribute('aria-pressed', String(b.dataset.jogo === escolhido));
      extra.hidden = escolhido !== 'novo';
    };
    const cartaoJogo = (id, titulo, sub) => el('button', { type: 'button', class: 'op-jogo', 'data-jogo': id, on: { click: () => { escolhido = id; marcar(); } } }, [el('b', { textContent: titulo }), el('small', { textContent: sub })]);
    for (const j of jogos) opcoes.append(cartaoJogo(j.id, j.nome, j.automacao ? 'Troca de hunt, torre, lives e extensões' : 'Jogo de navegador'));
    opcoes.append(cartaoJogo('novo', 'Outro jogo', 'Qualquer jogo de navegador com endereço https'));
    marcar();
    return { el: el('div', {}, [opcoes, extra]), valor: () => ({ jogo: escolhido, jogoNome: nome.value, url: url.value }) };
  }

  // ---------- painel dos perfis: cápsula flutuante com os foguetes; o clique abre o cartão do perfil ----------
  let arrastandoDock = false;
  let flyAberto = null; // id do perfil com o cartão aberto
  const ROTULO_PT = { ok: 'ok', warn: 'warn', ask: 'ask', err: 'err', stop: 'stop', off: 'off' };

  // O círculo do perfil: a imagem própria (se tiver) ou o foguete.
  function circulo(p, grande) {
    if (p.imagem) {
      const s = el('span', { class: `rk img${grande ? ' grande' : ''}`, 'aria-hidden': 'true' });
      s.style.backgroundImage = `url("${p.imagem}")`;
      return s;
    }
    return foguete(p.variante, grande);
  }

  window.desenharDock = (estado) => {
    estadoAtual = estado;
    const d = $('dock');
    if (arrastandoDock) return;
    d.dataset.borda = (estado.ui && estado.ui.dock) || 'esquerda';
    const perfis = estado.perfis || [];
    const pedePorPerfil = (p) => estado.contas.filter((c) => c.perfil === p.id && PEDEM.has(c.estado) && !c.pausada).length;
    const botoes = perfis.map((p) => {
      const n = pedePorPerfil(p);
      const on = estado.ui.perfil === p.id;
      return el('button', {
        type: 'button',
        class: `pf${on ? ' on' : ''}${flyAberto === p.id ? ' aberto' : ''}`,
        title: `${p.nome} · ${p.jogoNome}${n ? ` · ${n} ${n === 1 ? 'precisa' : 'precisam'} de você` : ''}`,
        'aria-pressed': String(on),
        'aria-label': `Perfil ${p.nome}`,
        on: { click: () => (flyAberto === p.id ? fecharFly() : abrirFly(p.id)) },
      }, [circulo(p), n ? el('i', { class: 'st ask pt-canto', title: `${n} precisa de você` }) : null]);
    });
    const cheio = estado.contas.length >= (estado.maxContas || 4);
    const mais = el('button', { type: 'button', class: 'pf mais', textContent: '+', title: cheio ? 'O launcher já tem 4 contas, o máximo. Remova uma para criar outro perfil.' : 'Novo perfil (com o seu jogo e as suas contas)', disabled: cheio, on: { click: () => { fecharFly(); novoPerfil(); } } });
    const alca = el('i', { class: 'alca-dock', title: 'Arraste para outra borda' });
    alca.addEventListener('pointerdown', comecarArrasto);
    d.replaceChildren(alca, ...botoes, mais);
    if (flyAberto) desenharFly();
  };

  async function abrirFly(id) {
    flyAberto = id;
    await L.cobrir(true).catch(() => {});
    window.desenharDock(estadoAtual);
  }
  async function fecharFly() {
    if (!flyAberto) return;
    flyAberto = null;
    $('fly').hidden = true;
    window.desenharDock(estadoAtual);
    await L.cobrir(false).catch(() => {});
  }

  function desenharFly() {
    const e = estadoAtual;
    const p = (e.perfis || []).find((x) => x.id === flyAberto);
    const fly = $('fly');
    if (!p) return fecharFly();
    const contasDoPerfil = e.contas.filter((c) => c.perfil === p.id);
    const naTela = e.ui.perfil === p.id;
    const abrirPerfil = async (focar) => {
      await fecharFly();
      if (!naTela) await L.perfis.escolher(p.id);
      if (focar) await L.focar(focar);
      window.dispatchEvent(new Event('stonks:atualizar'));
    };
    fly.dataset.borda = (e.ui && e.ui.dock) || 'esquerda';
    fly.replaceChildren(...[
      el('div', { class: 'fly-topo' }, [
        circulo(p, true),
        el('div', {}, [
          el('b', { textContent: p.nome }),
          e.perfis[0] && e.perfis[0].id === p.id ? el('span', { class: 'tag', textContent: 'Padrão' }) : null,
          el('small', { textContent: `${contasDoPerfil.length} ${contasDoPerfil.length === 1 ? 'conta' : 'contas'} · ${p.jogoNome}` }),
        ]),
        el('button', { type: 'button', class: 'ic', title: 'Nome, imagem e apagar', textContent: '⋯', on: { click: () => { fecharFly().then(() => menuDoPerfil(p)); } } }),
      ]),
      el('p', { class: 'fly-jogo' }, [p.jogoNome, el('small', { textContent: `${e.contas.length} de ${e.maxContas || 4}` })]),
      ...contasDoPerfil.map((c, i) => {
        const [tipo, rotulo] = estadoDe(c);
        return el('button', { type: 'button', class: 'fly-conta', title: `Ver ${c.nome}`, on: { click: () => abrirPerfil(c.id) } }, [
          el('span', { class: 'av', 'data-i': String(e.contas.indexOf(c) % 4), textContent: inicial(c, i) }),
          el('b', { textContent: c.nome }),
          el('em', { class: ROTULO_PT[tipo] || '' }, [el('i', { class: `st ${tipo}` }), rotulo]),
        ]);
      }),
      contasDoPerfil.length ? null : el('p', { class: 'fraco', style: 'margin:10px 0 0', textContent: 'Nenhuma conta neste perfil ainda.' }),
      naTela
        ? el('button', { type: 'button', class: 'btn fly-btn', textContent: '+ Adicionar conta', disabled: e.contas.length >= (e.maxContas || 4), on: { click: () => { fecharFly().then(() => $('mais-conta').click()); } } })
        : el('button', { type: 'button', class: 'btn pri fly-btn', textContent: 'Abrir este perfil', on: { click: () => abrirPerfil(null) } }),
    ].filter(Boolean));
    fly.hidden = false;
  }
  document.addEventListener('mousedown', (ev) => {
    if (flyAberto && !$('fly').contains(ev.target) && !$('dock').contains(ev.target)) fecharFly();
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && flyAberto) fecharFly(); });

  async function comecarArrasto(e) {
    e.preventDefault();
    await fecharFly();
    arrastandoDock = true;
    await L.cobrir(true).catch(() => {});
    const alvos = $('alvos-dock');
    alvos.hidden = false;
    const perto = (x, y) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const ds = { esquerda: x, direita: w - x, cima: Math.abs(y - 116), baixo: h - y };
      return Object.entries(ds).sort((a, b) => a[1] - b[1])[0][0];
    };
    const mover = (ev) => {
      const b = perto(ev.clientX, ev.clientY);
      for (const i of alvos.children) i.classList.toggle('on', i.dataset.borda === b);
    };
    const soltar = async (ev) => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      const b = perto(ev.clientX, ev.clientY);
      alvos.hidden = true;
      arrastandoDock = false;
      await L.perfis.dock(b).catch(() => {});
      await L.cobrir(false).catch(() => {});
      window.dispatchEvent(new Event('stonks:atualizar'));
    };
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
    mover(e);
  }

  // Reduz a imagem escolhida para 128×128 (corte no centro) antes de guardar no perfil.
  function lerImagem(arquivo) {
    return new Promise((ok, falha) => {
      if (!/^image\/(png|jpeg|webp|gif)$/.test(arquivo.type)) return falha(new Error('Escolha uma imagem PNG, JPG, WebP ou GIF.'));
      const leitor = new FileReader();
      const img = new Image();
      img.onload = () => {
        const lado = Math.min(img.width, img.height);
        const cv = document.createElement('canvas');
        cv.width = cv.height = 128;
        cv.getContext('2d').drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, 128, 128);
        ok(cv.toDataURL('image/webp', 0.9));
      };
      img.onerror = () => falha(new Error('Não deu para abrir essa imagem.'));
      leitor.onload = () => { img.src = leitor.result; };
      leitor.onerror = () => falha(new Error('Não deu para ler o arquivo.'));
      leitor.readAsDataURL(arquivo);
    });
  }

  function novoPerfil() {
    const e = estadoAtual;
    const nome = el('input', { type: 'text', value: `Perfil ${(e.perfis || []).length + 1}`, maxLength: 30 });
    const conta = el('input', { type: 'text', value: `Conta ${e.contas.length + 1}`, maxLength: 30 });
    const jogo = escolhaDeJogo(e.jogos || []);
    const erro = erroEl();
    const ok = el('button', { type: 'submit', class: 'btn pri', textContent: 'Criar e abrir' });
    const form = el('form', { class: 'form', on: { submit: (ev) => { ev.preventDefault(); enviar(ok, erro, async () => { await L.perfis.criar({ nome: nome.value, contaNome: conta.value, ...jogo.valor() }); await fechar(); window.dispatchEvent(new Event('stonks:atualizar')); }); } } }, [
      el('h2', { textContent: 'Novo perfil' }),
      el('p', { class: 'fraco', textContent: 'Cada perfil tem o seu jogo e as suas contas, com login e regras separados. As contas de todos os perfis continuam jogando.' }),
      campo('Nome do perfil', nome),
      el('span', { class: 'rot', textContent: 'Jogo' }),
      jogo.el,
      campo('Primeira conta', conta),
      erro,
      el('div', { class: 'acoes' }, [el('button', { type: 'button', class: 'btn', textContent: 'Cancelar', on: { click: fechar } }), ok]),
    ]);
    abrir(form, { larga: true });
  }

  function menuDoPerfil(p) {
    const nome = el('input', { type: 'text', value: p.nome, maxLength: 30 });
    const erro = erroEl();
    const atualizar = () => window.dispatchEvent(new Event('stonks:atualizar'));
    let escolha = p.imagem ? { imagem: p.imagem } : { variante: p.variante };
    const previa = el('div', { class: 'previa-pf' });
    const opcoes = el('div', { class: 'imagens-pf' });
    const marcar = () => {
      previa.replaceChildren(circulo({ ...p, imagem: escolha.imagem, variante: escolha.variante ?? p.variante }, true));
      for (const b of opcoes.querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', String(escolha.imagem == null && Number(b.dataset.v) === escolha.variante));
    };
    for (let v = 0; v < 6; v++) opcoes.append(el('button', { type: 'button', class: 'pf', 'data-v': String(v), title: 'Usar este foguete', on: { click: () => { escolha = { variante: v }; marcar(); } } }, [foguete(v)]));
    const arquivo = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true, on: { change: async () => {
      erro.textContent = '';
      try {
        if (arquivo.files[0]) escolha = { imagem: await lerImagem(arquivo.files[0]) };
        marcar();
      } catch (err) {
        mostrarErro(erro, err);
      }
      arquivo.value = '';
    } } });
    opcoes.append(el('button', { type: 'button', class: 'btn imagem-propria', textContent: 'Escolher imagem…', title: 'Qualquer imagem do seu PC (fica só neste launcher)', on: { click: () => arquivo.click() } }), arquivo);
    marcar();
    const salvar = el('button', { type: 'submit', class: 'btn pri', textContent: 'Salvar' });
    const apagar = el('button', { type: 'button', class: 'btn perigo', textContent: 'Apagar perfil', disabled: p.contas.length > 0 || estadoAtual.perfis.length <= 1,
      title: p.contas.length ? 'Remova as contas deste perfil antes' : estadoAtual.perfis.length <= 1 ? 'Precisa ficar pelo menos um perfil' : '',
      on: { click: () => enviar(apagar, erro, async () => { await L.perfis.apagar(p.id); await fechar(); atualizar(); }) } });
    const form = el('form', { class: 'form', on: { submit: (ev) => { ev.preventDefault(); enviar(salvar, erro, async () => {
      await L.perfis.renomear(p.id, nome.value);
      await L.perfis.imagem(p.id, escolha);
      await fechar();
      atualizar();
    }); } } }, [
      el('div', { class: 'modal-topo' }, [previa, el('div', {}, [el('h2', { textContent: p.nome }), el('p', { class: 'fraco', textContent: `${p.jogoNome} · ${p.contas.length} ${p.contas.length === 1 ? 'conta' : 'contas'}` })])]),
      campo('Nome do perfil', nome),
      el('span', { class: 'rot', textContent: 'Imagem do círculo' }),
      opcoes,
      erro,
      el('div', { class: 'acoes' }, [apagar, el('span', { class: 'sp' }), el('button', { type: 'button', class: 'btn', textContent: 'Fechar', on: { click: fechar } }), salvar]),
    ]);
    abrir(form);
  }

  // + Conta (no perfil que está na tela)
  $('mais-conta').addEventListener('click', () => {
    const e = estadoAtual;
    if (!e) return;
    const p = (e.perfis || []).find((x) => x.id === e.ui.perfil);
    const nome = el('input', { type: 'text', value: `Conta ${e.contas.length + 1}`, maxLength: 30 });
    const erro = erroEl();
    const ok = el('button', { type: 'submit', class: 'btn pri', textContent: 'Adicionar e abrir' });
    const resta = (e.maxContas || 4) - e.contas.length;
    const form = el('form', { class: 'form', on: { submit: (ev) => { ev.preventDefault(); enviar(ok, erro, async () => { await L.contas.criar({ perfil: e.ui.perfil, nome: nome.value }); await fechar(); window.dispatchEvent(new Event('stonks:atualizar')); }); } } }, [
      el('h2', { textContent: 'Adicionar conta' }),
      el('p', { class: 'fraco', textContent: `No perfil ${p ? p.nome : ''} (${p ? p.jogoNome : ''}). Depois você entra na conta pela tela do jogo: o launcher nunca digita a sua senha. ${resta === 1 ? 'Esta é a última vaga' : `Ainda cabem ${resta} contas`} (máximo de ${e.maxContas || 4} no launcher, pelos Termos do PokeIdle).` }),
      campo('Nome da conta', nome, 'Só para você reconhecer no launcher e no celular.'),
      erro,
      el('div', { class: 'acoes' }, [el('button', { type: 'button', class: 'btn', textContent: 'Cancelar', on: { click: fechar } }), ok]),
    ]);
    abrir(form);
  });

  // Clique direito na conta: renomear ou remover.
  window.menuDaConta = (c) => {
    const nome = el('input', { type: 'text', value: c.nome, maxLength: 30 });
    const erro = erroEl();
    const salvar = el('button', { type: 'submit', class: 'btn pri', textContent: 'Salvar' });
    const remover = el('button', { type: 'button', class: 'btn perigo', textContent: 'Remover conta', on: { click: () => enviar(remover, erro, async () => { await fechar(); await L.contas.remover(c.id); window.dispatchEvent(new Event('stonks:atualizar')); }) } });
    const form = el('form', { class: 'form', on: { submit: (ev) => { ev.preventDefault(); enviar(salvar, erro, async () => { await L.contas.renomear(c.id, nome.value); await fechar(); window.dispatchEvent(new Event('stonks:atualizar')); }); } } }, [
      el('h2', { textContent: c.nome }),
      el('p', { class: 'fraco', textContent: c.jogo ? c.jogo.nome : '' }),
      campo('Nome da conta', nome),
      erro,
      el('div', { class: 'acoes' }, [remover, el('span', { class: 'sp' }), el('button', { type: 'button', class: 'btn', textContent: 'Fechar', on: { click: fechar } }), salvar]),
    ]);
    abrir(form);
  };

  // ---------- sino: quem precisa de você e os últimos avisos ----------
  async function fecharAvisos() {
    $('avisos').hidden = true;
    await L.cobrir(false).catch(() => {});
  }
  window.abrirAvisos = async () => {
    const painel = $('avisos');
    if (!painel.hidden) return fecharAvisos();
    const e = await L.estado();
    const pedem = e.contas.filter((c) => PEDEM.has(c.estado) && !c.pausada);
    const rotulo = { 'outra-sessao': 'Aberta em outro lugar', login: 'Precisa entrar', termos: 'Aceitar os Termos' };
    const hora = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const perfilDe = (c) => (e.perfis || []).find((p) => p.id === c.perfil);
    painel.replaceChildren(...[
      el('div', { class: 'av-topo' }, [el('b', { textContent: 'Avisos' }), el('button', { type: 'button', class: 'ic', textContent: '×', title: 'Fechar', on: { click: fecharAvisos } })]),
      pedem.length ? el('p', { class: 'av-sec', textContent: 'Precisa de você' }) : null,
      ...pedem.map((c) => el('button', { type: 'button', class: 'av-item pede', on: { click: async () => { await fecharAvisos(); const p = perfilDe(c); if (p && p.id !== e.ui.perfil) await L.perfis.escolher(p.id); await L.focar(c.id); window.dispatchEvent(new Event('stonks:atualizar')); } } }, [
        el('b', { textContent: c.nome }), el('span', { textContent: `${rotulo[c.estado] || ''}${perfilDe(c) && (e.perfis || []).length > 1 ? ` · ${perfilDe(c).nome}` : ''}` }), el('em', { textContent: 'Ver' }),
      ])),
      el('p', { class: 'av-sec', textContent: 'Últimos avisos' }),
      ...(e.atividade || []).slice(0, 30).map((a) => el('div', { class: 'av-item' }, [
        el('b', { textContent: `${a.nomeConta ? a.nomeConta + ': ' : ''}${a.titulo}` }), el('span', { textContent: a.mensagem || '' }), el('small', { textContent: hora(a.em) }),
      ])),
      (e.atividade || []).length ? null : el('p', { class: 'fraco', style: 'padding:10px 16px', textContent: 'Nada por aqui ainda.' }),
    ].filter(Boolean));
    const sino = $('sino').getBoundingClientRect();
    painel.style.left = `${Math.max(12, Math.min(sino.left - 20, window.innerWidth - 440))}px`;
    await L.cobrir(true).catch(() => {});
    painel.hidden = false;
  };
  document.addEventListener('mousedown', (ev) => {
    const p = $('avisos');
    if (!p.hidden && !p.contains(ev.target) && !$('sino').contains(ev.target)) fecharAvisos();
  });

  // ---------- boas-vindas ----------
  let boasVindasAberta = false;
  window.conferirBoasVindas = (estado) => {
    if (boasVindasAberta || !estado.boasVindas || !estado.boasVindas.precisa) return;
    boasVindasAberta = true;
    const bv = estado.boasVindas;
    if (bv.hub !== 'vinculado') passoConta(bv);
    else passoJogo(bv);
  };

  const topoBV = (titulo, texto) => el('div', { class: 'bv-topo' }, [el('span', { class: 'logo grande', role: 'img', 'aria-label': 'StonksHUB' }, [el('i')]), el('h1', { textContent: titulo }), el('p', { class: 'fraco', textContent: texto })]);

  function passoConta(bv) {
    const email = el('input', { type: 'email', placeholder: 'voce@email.com', autocomplete: 'email', required: true, maxLength: 200 });
    const codigo = el('input', { type: 'text', inputMode: 'numeric', placeholder: '000000', maxLength: 6, autocomplete: 'one-time-code', class: 'codigo' });
    const fator = el('input', { type: 'text', placeholder: 'Código do app autenticador ou de recuperação', maxLength: 20 });
    const erro = erroEl();
    const ok = el('button', { type: 'submit', class: 'btn pri grande', textContent: 'Receber código' });
    const parteCodigo = el('div', { hidden: true }, [campo('Código de 6 números', codigo, 'Chegou no seu e-mail (veja também o spam). Vale por 10 minutos.')]);
    const parteFator = el('div', { hidden: true }, [campo('Segundo fator', fator)]);
    let fase = 'email';
    let desafio = null;
    const form = el('form', { class: 'form bv', on: { submit: (ev) => { ev.preventDefault(); enviar(ok, erro, async () => {
      if (fase === 'email') {
        await L.boasVindas.pedirCodigo(email.value);
        fase = 'codigo';
        email.readOnly = true;
        parteCodigo.hidden = false;
        ok.textContent = 'Entrar';
        setTimeout(() => codigo.focus(), 30);
        return;
      }
      const r = fase === 'codigo' ? await L.boasVindas.entrar(email.value, codigo.value) : await L.boasVindas.segundoFator(desafio, fator.value);
      if (r && r.precisa2fa) {
        fase = '2fa';
        desafio = r.desafio;
        parteFator.hidden = false;
        setTimeout(() => fator.focus(), 30);
        return;
      }
      passoQr(r, bv);
    }); } } }, [
      topoBV('Bem-vindo ao StonksHUB', 'Crie a sua conta ou entre com o seu e-mail. Sem senha: mandamos um código de 6 números. Com ela, você acompanha e controla tudo pelo celular.'),
      campo('E-mail', email),
      parteCodigo,
      parteFator,
      erro,
      ok,
      el('button', { type: 'button', class: 'lnk-simples', textContent: 'Entrar depois', on: { click: () => passoJogo(bv) } }),
      el('p', { class: 'miudo', textContent: 'O hub só repassa dados cifrados entre este PC e os seus aparelhos: ninguém, nem o StonksHUB, consegue ler.' }),
    ]);
    abrir(form, { larga: true, fixa: true });
  }

  function passoQr(hubEstado, bv) {
    const continuar = el('button', { type: 'button', class: 'btn pri grande', textContent: 'Continuar', on: { click: () => passoJogo(bv) } });
    abrir(el('div', { class: 'form bv' }, [
      topoBV('Pronto, este PC está na sua conta', 'Para ver e controlar pelo celular: abra stonkshub.com.br no celular, entre com o mesmo e-mail e escaneie este QR com a câmera.'),
      hubEstado && hubEstado.qr ? el('img', { class: 'qr', src: hubEstado.qr, alt: 'QR code para o celular' }) : null,
      el('p', { class: 'miudo', textContent: 'O QR leva a chave que deixa só os seus aparelhos lerem os dados deste PC. Dá para fazer isso depois, no botão Celular.' }),
      continuar,
    ]), { larga: true, fixa: true });
  }

  function passoJogo(bv) {
    if (!bv.precisaJogo) {
      L.boasVindas.concluir().finally(() => { fechar(); window.dispatchEvent(new Event('stonks:atualizar')); });
      return;
    }
    const jogo = escolhaDeJogo(bv.jogos || []);
    const perfil = el('input', { type: 'text', value: 'Principal', maxLength: 30 });
    const conta = el('input', { type: 'text', value: 'Conta 1', maxLength: 30 });
    const erro = erroEl();
    const ok = el('button', { type: 'submit', class: 'btn pri grande', textContent: 'Abrir o jogo' });
    const form = el('form', { class: 'form bv', on: { submit: (ev) => { ev.preventDefault(); enviar(ok, erro, async () => {
      await L.boasVindas.jogo({ perfilNome: perfil.value, contaNome: conta.value, ...jogo.valor() });
      await fechar();
      window.dispatchEvent(new Event('stonks:atualizar'));
    }); } } }, [
      topoBV('Qual jogo você vai abrir?', 'Cada perfil tem um jogo e até 4 contas no total. Dá para criar outros perfis depois, no + do painel dos foguetes.'),
      jogo.el,
      el('div', { class: 'duas' }, [campo('Nome do perfil', perfil), campo('Primeira conta', conta)]),
      erro,
      ok,
    ]);
    abrir(form, { larga: true, fixa: true });
  }
})();
