// StonksHUB · parte de app: service worker, notificações (Web Push), tema e instalação.
(() => {
  const el = (id) => document.getElementById(id);
  const temSW = 'serviceWorker' in navigator;
  const temPush = temSW && 'PushManager' in window && 'Notification' in window;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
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
      aparelhos = (await chamar('/api/push/chave')).aparelhos;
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

  el('push-ligar')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return estadoPush('Permissão negada.');
      const { chave } = await chamar('/api/push/chave');
      const r = registro || (await navigator.serviceWorker.getRegistration());
      if (!r) throw new Error('o app não terminou de instalar neste navegador (service worker)');
      const sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveParaBytes(chave) });
      await chamar('/api/push/inscrever', { inscricao: sub.toJSON() });
      await estadoPush('Pronto.');
    } catch (e) {
      await estadoPush('Não foi possível: ' + e.message + '.');
    } finally {
      b.disabled = false;
    }
  });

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
      const sub = await inscricaoAtual();
      if (sub) {
        await chamar('/api/push/sair', { endpoint: sub.endpoint }).catch(() => {});
        await sub.unsubscribe();
      }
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
    el('instalar').hidden = false;
  });
  el('instalar')?.addEventListener('click', async () => {
    if (!pedido) return;
    pedido.prompt();
    await pedido.userChoice.catch(() => {});
    pedido = null;
    el('instalar').hidden = true;
  });

  // Ao entrar em "Mais", atualiza o estado das notificações.
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#mais')) estadoPush();
  });
})();
