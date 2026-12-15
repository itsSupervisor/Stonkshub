// StonksHUB · parte de app: service worker, notificações (Web Push), tema e instalação.
(() => {
  const el = (id) => document.getElementById(id);
  const temSW = 'serviceWorker' in navigator;
  const temPush = temSW && 'PushManager' in window && 'Notification' in window;
  // iPadOS se apresenta como Mac: o toque denuncia.
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const celular = ios || /android|mobile/i.test(navigator.userAgent);
  const instalado = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let registro = null;

  if (temSW) {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/app/' })
      .then((r) => {
        registro = r;
        estadoPush();
      })
      .catch(() => estadoPush());
  }

  // Pelo launcher local ou cifrado pelo hub (transporte.js).
  const chamar = async (caminho, corpo) => {
    const { status, corpo: j } = await Stonks.chamar(caminho, corpo === undefined ? {} : { method: 'POST', body: JSON.stringify(corpo) });
    if (status < 200 || status >= 300) throw new Error((j && j.erro) || `erro ${status}`);
    return j;
  };

  const chaveParaBytes = (b64) => {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const bruto = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bruto, (c) => c.charCodeAt(0));
  };

  async function inscricaoAtual() {
    if (!temPush) return null;
    // getRegistration não fica esperando para sempre quando o service worker não registrou.
    const r = registro || (await navigator.serviceWorker.getRegistration());
    return r ? r.pushManager.getSubscription() : null;
  }

  async function estadoPush(msg) {
    const alvo = el('push-estado');
    if (!alvo) return;
    const ligar = el('push-ligar');
    const testar = el('push-testar');
    const desligar = el('push-desligar');
    if (!temPush) {
      alvo.textContent = ios && !instalado
        ? 'No iPhone, as notificações só funcionam com o app na Tela de Início (Safari → Compartilhar → Adicionar à Tela de Início). Abra por lá e volte aqui.'
        : 'Este navegador não recebe notificações. Use o Chrome no Android ou o app na Tela de Início no iPhone.';
      ligar.hidden = testar.hidden = desligar.hidden = true;
      return;
    }
    if (!window.isSecureContext) {
      alvo.textContent = 'Notificações precisam do endereço com https (o túnel da Cloudflare) ou de localhost.';
      ligar.hidden = testar.hidden = desligar.hidden = true;
      return;
    }
    let sub = null;
    try {
      sub = await inscricaoAtual();
    } catch {}
    let aparelhos = null;
    try {
      const k = await chavePush();
      aparelhos = Array.isArray(k.aparelhos) ? k.aparelhos.length : k.aparelhos;
    } catch {}
    const negado = Notification.permission === 'denied';
    ligar.hidden = !!sub || negado;
    testar.hidden = desligar.hidden = !sub;
    alvo.textContent =
      (msg ? msg + ' ' : '') +
      (negado
        ? 'As notificações estão bloqueadas para este site. Libere nas configurações do navegador.'
        : sub
          ? 'Ativadas neste aparelho.'
          : 'Desativadas neste aparelho.') +
      (aparelhos != null ? ` Aparelhos que recebem: ${aparelhos}.` : '');
  }

  // Pelo hub, o aparelho se inscreve uma vez na conta e recebe os avisos de todos os PCs (cada PC cifra o aviso
  // para este aparelho; o hub só repassa). No painel local, a inscrição fica no próprio PC.
  // Só vai pelo hub quando o PC também sabe mandar por ele (launcher 0.1.2+); senão fica direto no PC, como antes.
  async function chavePush() {
    const doPc = await chamar('/api/push/chave');
    if (doPc.viaHub && (await Stonks.detectar()) === 'hub') {
      const k = await Stonks.hub('/h/push/chave').catch(() => null);
      if (k && k.chave) return { ...k, hub: true };
    }
    return { ...doPc, hub: false };
  }

  // Se a chave mudou (PC reinstalado, ou a troca do PC para o hub), a inscrição antiga não serve mais: refaz.
  async function inscrever() {
    const { chave, hub } = await chavePush();
    if (!chave) throw new Error('o launcher deste PC ainda não preparou as notificações');
    const r = registro || (await navigator.serviceWorker.getRegistration());
    if (!r) throw new Error('o app não terminou de instalar neste navegador (service worker)');
    let sub = await r.pushManager.getSubscription();
    const atual = sub && sub.options && sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
    const nova = chaveParaBytes(chave);
    if (sub && atual && (atual.length !== nova.length || atual.some((b, i) => b !== nova[i]))) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }
    if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: nova });
    if (hub) await Stonks.hub('/h/push/inscrever', { inscricao: sub.toJSON() });
    else await chamar('/api/push/inscrever', { inscricao: sub.toJSON() });
  }

  async function ligarPush() {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return estadoPush('Permissão negada.');
    await inscrever();
    precisaReativar = false;
    await estadoPush('Pronto. A partir de agora os avisos chegam aqui, mesmo com o app fechado.');
  }

  el('push-ligar')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      await ligarPush();
    } catch (e) {
      await estadoPush('Não foi possível: ' + e.message + '.');
    } finally {
      b.disabled = false;
      conferirFaixa();
    }
  });

  // Ao abrir o painel com as notificações já ativas: confirma a inscrição no PC (ele pode ter sido reinstalado).
  // Se a permissão já existe mas a inscrição sumiu (o iPhone apaga ao reinstalar o app na Tela de Início, por
  // exemplo), refaz sozinho; se o navegador exigir um toque, a faixa "Reative as notificações" aparece.
  let conferida = false;
  let precisaReativar = false;
  async function conferirInscricao() {
    if (conferida || !temPush || Notification.permission !== 'granted') return;
    conferida = true;
    try {
      await inscrever();
      precisaReativar = false;
    } catch {
      conferida = false;
      precisaReativar = !(await inscricaoAtual().catch(() => null));
    }
    conferirFaixa();
  }

  // "Sair deste aparelho": o celular deixa de receber os avisos (tira a inscrição do PC e do navegador).
  async function sairDasNotificacoes() {
    try {
      const sub = await inscricaoAtual();
      if (!sub) return;
      if ((await Stonks.detectar()) === 'hub') await Stonks.hub('/h/push/sair', { endpoint: sub.endpoint }).catch(() => {});
      await chamar('/api/push/sair', { endpoint: sub.endpoint }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    } catch {}
  }
  window.StonksPush = { sair: sairDasNotificacoes };

  el('push-testar')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const j = await chamar('/api/push/teste', {});
      await estadoPush('Teste: ' + (j.resultado || 'enviado') + '.');
    } catch (e) {
      await estadoPush('Não foi possível: ' + e.message + '.');
    } finally {
      b.disabled = false;
    }
  });

  el('push-desligar')?.addEventListener('click', async () => {
    try {
      await sairDasNotificacoes();
    } finally {
      estadoPush();
    }
  });

  // Tema: seguir o sistema, escuro ou claro (fica salvo neste aparelho).
  const marcarTema = () => {
    const atual = document.documentElement.dataset.theme || 'auto';
    for (const b of document.querySelectorAll('[data-tema]')) b.classList.toggle('pri', b.dataset.tema === atual);
  };
  el('temas')?.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-tema]');
    if (!b) return;
    const t = b.dataset.tema;
    if (t === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
    try {
      if (t === 'auto') localStorage.removeItem('tema');
      else localStorage.setItem('tema', t);
    } catch {}
    marcarTema();
  });
  marcarTema();

  // Botão "Instalar o app" quando o navegador oferece (Chrome/Edge no Android e no computador).
  let pedido = null;
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    pedido = ev;
    if (el('instalar')) el('instalar').hidden = false;
    conferirFaixa();
  });
  async function instalarAgora() {
    if (!pedido) return;
    pedido.prompt();
    await pedido.userChoice.catch(() => {});
    pedido = null;
    if (el('instalar')) el('instalar').hidden = true;
    conferirFaixa();
  }
  el('instalar')?.addEventListener('click', instalarAgora);
  window.addEventListener('appinstalled', () => {
    pedido = null;
    faixa.hidden = true;
  });

  // ---------- faixa: instalar na tela inicial e ativar as notificações ----------
  // Aparece sozinha em quem abre o painel pelo navegador; "Agora não" esconde por 7 dias (só neste aparelho).
  const DIA = 86_400_000;
  const pausado = (k) => {
    try {
      return Date.now() < Number(localStorage.getItem(k) || 0);
    } catch {
      return false;
    }
  };
  const pausar = (k, dias) => {
    try {
      localStorage.setItem(k, String(Date.now() + dias * DIA));
    } catch {}
  };
  const faixa = document.createElement('div');
  faixa.className = 'faixa-app';
  faixa.hidden = true;
  faixa.setAttribute('role', 'region');
  faixa.setAttribute('aria-live', 'polite');
  document.body.append(faixa);

  function mostrarFaixa({ titulo, texto, botao, acao, chave }) {
    const h = document.createElement('b');
    h.textContent = titulo;
    const p = document.createElement('p');
    p.textContent = texto;
    const botoes = document.createElement('div');
    botoes.className = 'faixa-botoes';
    if (botao) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn pri';
      b.textContent = botao;
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await acao();
        } catch (e) {
          p.textContent = 'Não foi possível: ' + e.message + '.';
          return;
        } finally {
          b.disabled = false;
        }
        conferirFaixa();
      });
      botoes.append(b);
    }
    const nao = document.createElement('button');
    nao.type = 'button';
    nao.className = 'btn';
    nao.textContent = botao ? 'Agora não' : 'Entendi';
    nao.addEventListener('click', () => {
      pausar(chave, 7);
      conferirFaixa();
    });
    botoes.append(nao);
    const icone = document.createElement('img');
    icone.src = '/icones/icone-192.png';
    icone.alt = '';
    const corpo = document.createElement('div');
    corpo.append(h, p, botoes);
    faixa.replaceChildren(icone, corpo);
    faixa.hidden = false;
  }

  let noPainel = false;
  async function conferirFaixa() {
    if (!instalado && !pausado('faixa-instalar')) {
      if (pedido)
        return mostrarFaixa({ titulo: 'Instale o StonksHUB', texto: 'Ele fica na tela inicial como um app, abre em tela cheia e recebe as notificações.', botao: 'Instalar', acao: instalarAgora, chave: 'faixa-instalar' });
      if (ios)
        return mostrarFaixa({ titulo: 'Adicione à Tela de Início', texto: 'No Safari, toque em Compartilhar (o quadrado com a seta para cima) e depois em "Adicionar à Tela de Início". No iPhone, as notificações só chegam assim.', chave: 'faixa-instalar' });
      if (celular)
        return mostrarFaixa({ titulo: 'Coloque na tela inicial', texto: 'Abra o menu do navegador (⋮) e toque em "Instalar app" ou "Adicionar à tela inicial". Ele abre como um app.', chave: 'faixa-instalar' });
    }
    // Notificações: só com o painel aberto (precisa do PC) e onde o aparelho consegue receber.
    if (noPainel && temPush && window.isSecureContext && Notification.permission === 'default' && !pausado('faixa-push') && !(await inscricaoAtual().catch(() => null)))
      return mostrarFaixa({ titulo: 'Ative as notificações', texto: 'Shiny novo, conta caída, torre e sniper chegam neste celular, mesmo com o app fechado. É só uma vez neste aparelho.', botao: 'Ativar', acao: ligarPush, chave: 'faixa-push' });
    if (noPainel && temPush && window.isSecureContext && Notification.permission === 'granted' && precisaReativar)
      return mostrarFaixa({ titulo: 'Reative as notificações', texto: 'Este celular deixou de estar inscrito e os avisos pararam de chegar. Um toque resolve.', botao: 'Reativar', acao: ligarPush, chave: 'faixa-push-reativar' });
    faixa.hidden = true;
  }
  document.addEventListener('stonks:tela', (ev) => {
    noPainel = ev.detail === 'painel';
    if (noPainel) conferirInscricao();
    conferirFaixa();
  });
  // O Chrome avisa que dá para instalar (beforeinstallprompt) um pouco depois de carregar.
  setTimeout(() => {
    if (!document.getElementById('tela-painel')?.hidden) noPainel = true;
    conferirFaixa();
  }, 1500);

  // Ao entrar em "Mais", atualiza o estado das notificações.
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#mais')) estadoPush();
  });
})();
