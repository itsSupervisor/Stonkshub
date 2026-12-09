// 2 fatores por app autenticador (TOTP, RFC 6238: HMAC-SHA1, 6 dígitos, 30 s). Só WebCrypto: roda no Worker e no Node.
const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(bytes) {
  let bits = 0;
  let valor = 0;
  let out = '';
  for (const b of bytes) {
    valor = (valor << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALFABETO[(valor << (5 - bits)) & 31];
  return out;
}

export function deBase32(texto) {
  const limpo = String(texto).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let valor = 0;
  const out = [];
  for (const c of limpo) {
    valor = (valor << 5) | ALFABETO.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function novoSegredo() {
  return base32(crypto.getRandomValues(new Uint8Array(20)));
}

async function hotp(segredoBytes, contador, digitos = 6) {
  const msg = new Uint8Array(8);
  let c = BigInt(contador);
  for (let i = 7; i >= 0; i--) {
    msg[i] = Number(c & 255n);
    c >>= 8n;
  }
  const chave = await crypto.subtle.importKey('raw', segredoBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', chave, msg));
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** digitos).padStart(digitos, '0');
}

export async function codigoTotp(segredoBase32, quando = Date.now(), passo = 30) {
  return hotp(deBase32(segredoBase32), Math.floor(quando / 1000 / passo));
}

// Aceita o código do passo atual e de um passo antes/depois (relógio do celular adiantado ou atrasado).
// Devolve o passo usado, para recusar o mesmo código duas vezes.
export async function conferirTotp(segredoBase32, codigo, quando = Date.now(), ultimoPasso = -1) {
  const c = String(codigo || '').replace(/\D/g, '');
  if (c.length !== 6) return null;
  const agora = Math.floor(quando / 1000 / 30);
  for (const d of [0, -1, 1]) {
    const passo = agora + d;
    if (passo <= ultimoPasso) continue;
    if ((await hotp(deBase32(segredoBase32), passo)) === c) return passo;
  }
  return null;
}

export function linkOtpauth(segredo, email, emissor = 'StonksHUB') {
  return `otpauth://totp/${encodeURIComponent(emissor)}:${encodeURIComponent(email)}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=30`;
}
