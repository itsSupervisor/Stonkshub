// StonksHUB · cifra de ponta a ponta entre o launcher (PC) e os aparelhos do jogador.
// AES-256-GCM com a chave que só o PC e os aparelhos vinculados têm; o hub só vê texto cifrado.
// O dado autenticado leva o id do PC e a direção ("<id>|req" ou "<id>|resp"): uma mensagem de um PC não serve para
// outro, e um pedido não passa por resposta. Cada pedido leva um número único (n) e a hora (t); o launcher recusa
// repetidos e velhos, e a resposta devolve o mesmo n. Assim nem quem controla o hub consegue repetir ou trocar mensagens.
// Mesmo arquivo no navegador (<script>), no service worker (importScripts) e no launcher (vm).
(function (raiz) {
  const sutil = raiz.crypto.subtle;
  const cod = new TextEncoder();
  const dec = new TextDecoder();
  const ID_PC = /^pc[a-f0-9]{16}$/;

  function paraB64url(bytes) {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function deB64url(texto) {
    const t = String(texto).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }

  const gerarChave = () => raiz.crypto.getRandomValues(new Uint8Array(32));
  const novoNonce = () => paraB64url(raiz.crypto.getRandomValues(new Uint8Array(16)));
  const ctxPedido = (id) => `${id}|req`;
  const ctxResposta = (id) => `${id}|resp`;

  // A chave fica "não extraível": dá para guardar no IndexedDB, mas nem o próprio site consegue ler os bytes.
  function importarChave(bytes, extraivel = false) {
    if (!(bytes instanceof Uint8Array) || bytes.length !== 32) throw new Error('chave inválida');
    return sutil.importKey('raw', bytes, { name: 'AES-GCM' }, extraivel, ['encrypt', 'decrypt']);
  }

  async function cifrar(chave, contexto, objeto) {
    const iv = raiz.crypto.getRandomValues(new Uint8Array(12));
    const ct = await sutil.encrypt({ name: 'AES-GCM', iv, additionalData: cod.encode(String(contexto)) }, chave, cod.encode(JSON.stringify(objeto)));
    return paraB64url(iv) + '.' + paraB64url(new Uint8Array(ct));
  }

  async function decifrar(chave, contexto, texto) {
    const [a, b] = String(texto).split('.');
    if (!a || !b) throw new Error('mensagem malformada');
    const pt = await sutil.decrypt({ name: 'AES-GCM', iv: deB64url(a), additionalData: cod.encode(String(contexto)) }, chave, deB64url(b));
    return JSON.parse(dec.decode(pt));
  }

  // Link de vínculo: o que vem depois do # nunca vai para o servidor.
  function linkVinculo(hub, launcherId, bytes) {
    if (!ID_PC.test(launcherId)) throw new Error('id de PC inválido');
    return `${String(hub).replace(/\/+$/, '')}/app/#vincular=${launcherId}.${paraB64url(bytes)}`;
  }
  function lerVinculo(hash) {
    const m = /(?:^#|&)vincular=(pc[a-f0-9]{16})\.([A-Za-z0-9_-]{43})$/.exec(String(hash || ''));
    return m ? { launcherId: m[1], bytes: deB64url(m[2]) } : null;
  }

  raiz.StonksCripto = { paraB64url, deB64url, gerarChave, importarChave, cifrar, decifrar, linkVinculo, lerVinculo, novoNonce, ctxPedido, ctxResposta, ID_PC };
})(typeof self !== 'undefined' ? self : globalThis);
