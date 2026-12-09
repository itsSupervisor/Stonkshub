// StonksHUB · como o app fala com o launcher.
// Local (painel do próprio PC): fetch direto em /api. Hub (stonkshub.com.br): cada pedido vai cifrado para o PC
// escolhido, com a chave que só este aparelho e o PC têm (guardada no IndexedDB, sem poder ser lida de volta).
(function () {
  const C = window.StonksCripto;
  // Endereços do hub: o modo vem do endereço, não de uma resposta da rede (sem internet não cai no modo local).
  const HOSTS_HUB = /^(stonkshub\.com\.br|www\.stonkshub\.com\.br|[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev)$/i;
  let modo = null;
  let pendente = null; // vínculo lido do link, esperando a conta confirmar que o PC é dela

  async function detectar() {
    if (modo) return modo;
    if (HOSTS_HUB.test(location.hostname)) modo = 'hub';
    else {
      try {
        const r = await fetch('/h/modo', { cache: 'no-store' });
        if (r.ok && (await r.json().catch(() => ({}))).hub) modo = 'hub';
        else if (r.status === 404) modo = 'local';
      } catch {
        /* sem rede: decide na próxima */
      }
    }
    document.documentElement.dataset.modo = modo || 'local';
    return modo || 'local';
  }

  // ---- IndexedDB: chaves dos PCs e PC escolhido ----
  function abrir() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('stonkshub', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('pcs', { keyPath: 'launcherId' });
        r.result.createObjectStore('config');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function op(loja, escrita, fn) {
    const db = await abrir();
    return new Promise((res, rej) => {
      const tx = db.transaction(loja, escrita ? 'readwrite' : 'readonly');
      const pedido = fn(tx.objectStore(loja));
      tx.oncomplete = () => res(pedido && pedido.result);
      tx.onerror = () => rej(tx.error);
    });
  }
  const pcsComChave = () => op('pcs', false, (s) => s.getAll());
  const salvarPc = (pc) => op('pcs', true, (s) => s.put(pc));
  const esquecerPc = (id) => op('pcs', true, (s) => s.delete(id));
  const escolherPc = (id) => op('config', true, (s) => s.put(id, 'atual'));
  async function pcAtual() {
    const pcs = await pcsComChave();
    if (!pcs.length) return null;
    const id = await op('config', false, (s) => s.get('atual'));
    return pcs.find((p) => p.launcherId === id) || pcs[0];
  }

  // Link do QR do launcher: https://stonkshub.com.br/#vincular=<id>.<chave>
  // A chave sai da barra de endereço na hora; só é guardada depois de a conta logada confirmar que o PC é dela.
  async function receberVinculo(texto) {
    const v = C.lerVinculo(texto === undefined ? location.hash : String(texto).replace(/^[^#]*/, ''));
    if (texto === undefined && /vincular=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
    if (!v) return null;
    pendente = { launcherId: v.launcherId, chave: await C.importarChave(v.bytes) };
    return finalizarVinculo();
  }

  // Devolve o id salvo, null se ainda falta login, ou lança erro se o PC não é desta conta.
  async function finalizarVinculo() {
    if (!pendente) return null;
    const r = await fetch('/h/eu', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
    if (!r || r.status === 401) return null; // entra primeiro; o vínculo espera na memória
    const eu = await r.json().catch(() => ({}));
    const v = pendente;
    pendente = null;
    if (!r.ok || !Array.isArray(eu.pcs) || !eu.pcs.some((p) => p.id === v.launcherId)) {
      throw new Error('Este link é de um PC que não está na sua conta. Gere o código no app e vincule o PC primeiro.');
    }
    const ja = (await pcsComChave()).find((p) => p.launcherId === v.launcherId);
    if (ja && !confirm('Este aparelho já tem a chave deste PC. Trocar pela do link? (Só confirme se o link veio do QR do seu launcher.)')) return v.launcherId;
    await salvarPc({ launcherId: v.launcherId, chave: v.chave, adicionado: Date.now() });
    await escolherPc(v.launcherId);
    return v.launcherId;
  }

  // Rotas do próprio hub (/h/*): conta, 2 fatores, aparelhos e PCs.
  async function hub(caminho, corpo) {
    const r = await fetch(caminho, {
      method: corpo === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'X-Painel': '1', 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.erro || `erro ${r.status}`);
      e.status = r.status;
      throw e;
    }
    return j;
  }

  const semRede = () => ({ status: 503, corpo: { erro: 'Sem conexão com o StonksHUB. Confira a internet.', doHub: true } });

  // Pedido ao launcher. Devolve { status, corpo } nos dois modos.
  async function chamar(caminho, opcoes = {}) {
    const metodo = opcoes.method || 'GET';
    if ((await detectar()) === 'local') {
      const r = await fetch(caminho, {
        ...opcoes,
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-Painel': '1', 'Content-Type': 'application/json', ...(opcoes.headers || {}) },
      });
      return { status: r.status, corpo: await r.json().catch(() => ({})) };
    }
    if (pendente) await finalizarVinculo().catch((e) => alert(e.message));
    const pc = await pcAtual();
    if (!pc) {
      // Primeiro a conta: sem sessão vai para o login, com sessão para o vínculo.
      const s = await fetch('/h/eu', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
      if (!s) return semRede();
      if (s.status === 401) return { status: 401, corpo: { erro: 'não autenticado' } };
      return { status: 409, corpo: { erro: 'Nenhum PC vinculado neste aparelho.', semPc: true } };
    }
    // n = número único e t = hora: o PC recusa pedidos repetidos ou velhos; a resposta tem que trazer o mesmo n.
    const n = C.novoNonce();
    const pedido = { metodo, caminho, corpo: opcoes.body ? JSON.parse(opcoes.body) : undefined, aparelho: navigator.userAgent, n, t: Date.now() };
    let r;
    try {
      r = await fetch(`/h/r/${pc.launcherId}`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-Painel': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ msg: await C.cifrar(pc.chave, C.ctxPedido(pc.launcherId), pedido) }),
      });
    } catch {
      return semRede();
    }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) return { status: 401, corpo: { erro: 'não autenticado' } };
    // Só esquece a chave quando o hub diz com todas as letras que o PC saiu da conta.
    if (r.status === 404 && j.pcRemovido) return { status: 409, corpo: { erro: j.erro || 'Este PC saiu da sua conta.', semPc: true, removido: pc.launcherId } };
    if (!r.ok) return { status: r.status, corpo: { erro: j.erro || `erro ${r.status}`, doHub: true } };
    try {
      const resp = await C.decifrar(pc.chave, C.ctxResposta(pc.launcherId), j.msg);
      if (!resp || resp.n !== n) throw new Error('resposta trocada');
      return { status: resp.status, corpo: resp.corpo };
    } catch {
      return { status: 502, corpo: { erro: 'Resposta do PC não abriu: vincule este aparelho de novo pelo QR do launcher.', doHub: true } };
    }
  }

  window.Stonks = { detectar, chamar, hub, pcAtual, pcsComChave, escolherPc, esquecerPc, receberVinculo, finalizarVinculo, modo: () => modo };
})();
