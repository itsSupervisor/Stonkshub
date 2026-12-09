// Notificações no celular pelo hub (Web Push com VAPID). Um celular se inscreve uma vez e recebe os avisos de
// todos os PCs da conta. O PC cifra o aviso para o aparelho (aes128gcm, RFC 8291) com as chaves públicas da
// inscrição; o hub só assina o pedido (VAPID) e entrega ao serviço de push. O conteúdo do aviso o hub não lê.

export const MAX_INSCRICOES = 10; // por conta
export const MAX_CORPO = 4096; // limite do Web Push para o corpo cifrado
export const MAX_ITENS = 20;

// Só os serviços de push dos navegadores: o hub não manda nada para um endereço escolhido por terceiros.
const SERVICOS_PUSH = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/i;
export function endpointPermitido(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && SERVICOS_PUSH.test(u.hostname) && endpoint.length <= 800;
  } catch {
    return false;
  }
}

const B64U = /^[A-Za-z0-9_-]+$/;
export function inscricaoValida(s) {
  return (
    !!s &&
    typeof s.endpoint === 'string' &&
    endpointPermitido(s.endpoint) &&
    !!s.keys &&
    typeof s.keys.p256dh === 'string' &&
    typeof s.keys.auth === 'string' &&
    B64U.test(s.keys.p256dh) &&
    B64U.test(s.keys.auth) &&
    s.keys.p256dh.length >= 80 &&
    s.keys.p256dh.length < 200 &&
    s.keys.auth.length >= 16 &&
    s.keys.auth.length < 100
  );
}

export const paraB64u = (buf) => {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const deB64u = (s) => {
  const t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const bruto = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bruto, (c) => c.charCodeAt(0));
};

// Cabeçalho Authorization do VAPID (JWT ES256 para a origem do serviço de push), válido por 12 h.
let cache = null;
export async function cabecalhoVapid(publica, privada, aud, contato = 'https://stonkshub.com.br') {
  if (!cache || cache.publica !== publica) {
    const bruto = deB64u(publica);
    if (bruto.length !== 65 || bruto[0] !== 4) throw new Error('chave VAPID pública inválida');
    const chave = await crypto.subtle.importKey(
      'jwk',
      { kty: 'EC', crv: 'P-256', x: paraB64u(bruto.slice(1, 33)), y: paraB64u(bruto.slice(33, 65)), d: privada, ext: true },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign'],
    );
    cache = { publica, chave, jwts: new Map() };
  }
  const agoraS = Math.floor(Date.now() / 1000);
  const guardado = cache.jwts.get(aud);
  if (guardado && guardado.exp - agoraS > 3600) return guardado.valor;
  const enc = (o) => paraB64u(new TextEncoder().encode(JSON.stringify(o)));
  const exp = agoraS + 12 * 3600;
  const dados = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud, exp, sub: contato })}`;
  const assinatura = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, cache.chave, new TextEncoder().encode(dados));
  const valor = `vapid t=${dados}.${paraB64u(assinatura)}, k=${publica}`;
  cache.jwts.set(aud, { exp, valor });
  return valor;
}

// Opções do envio que vêm do PC, limpas.
export function opcoesEnvio(b) {
  const ttl = Math.max(0, Math.min(24 * 3600, Math.floor(Number(b && b.ttl) || 6 * 3600)));
  const urgencia = b && b.urgencia === 'high' ? 'high' : 'normal';
  const topico = b && typeof b.topico === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(b.topico) ? b.topico : null;
  return { ttl, urgencia, topico };
}
