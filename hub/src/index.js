// StonksHUB · hub central (Cloudflare Worker). Conta por e-mail + código, 2 fatores opcional, aparelhos lembrados,
// vínculo dos PCs e repasse das mensagens entre o celular e o launcher do jogador.
// O hub nunca vê os dados do jogo: tudo vai cifrado de ponta a ponta com a chave que só o PC e os aparelhos têm.
import QRCode from 'qrcode';
import { codigoTotp, conferirTotp, linkOtpauth, novoSegredo } from './totp.js';
import {
  DIA, DURACAO_SESSAO, MAX_PCS, MAX_SESSOES, MIN, TENTATIVAS_CODIGO, VALIDADE_CODIGO,
  codigoNumerico, codigoVinculo, codigosRecuperacao, hmac, idValido, limparCodigoVinculo, nomeAparelho,
  normalizarEmail, sha256, tokenAleatorio,
} from './regras.js';
import { MAX_CORPO, MAX_INSCRICOES, MAX_ITENS, cabecalhoVapid, deB64u, inscricaoValida, opcoesEnvio } from './push.js';
export { Sala } from './sala.js';

const json = (dados, status = 200, extra = {}) =>
  new Response(JSON.stringify(dados), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });
const erro = (msg, status = 400) => json({ erro: msg }, status);
// Erro que pode ir para o usuário; qualquer outro vira "erro interno" (não vaza detalhes do banco).
class ErroHub extends Error {
  constructor(msg, status = 400) {
    super(msg);
    this.status = status;
  }
}
const agora = () => Date.now();

function lerCookie(req) {
  const m = /(?:^|;\s*)hub=([a-f0-9]{64})(?:;|$)/.exec(req.headers.get('Cookie') || '');
  return m ? m[1] : null;
}
const cookieSessao = (token, maxAge) => `hub=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
// Sem o segredo o hub não funciona (o código é aberto: um valor padrão seria público). Só o modo dev tem reserva.
function segredo(env) {
  if (env.SEGREDO && env.SEGREDO.length >= 32) return env.SEGREDO;
  if (env.DEV === '1') return 'so-para-desenvolvimento';
  throw new ErroHub('Hub sem configuração. Avise o administrador.', 500);
}
// IPv6: limita pelo /64 (um atacante troca de endereço dentro do mesmo bloco à vontade).
export function chaveIp(bruto) {
  const ipStr = String(bruto || 'local');
  return ipStr.includes(':') ? ipStr.split(':').slice(0, 4).join(':') + '::/64' : ipStr;
}
const ip = (req) => chaveIp(req.headers.get('CF-Connecting-IP'));

async function corpo(req, max = 200_000) {
  if (Number(req.headers.get('Content-Length') || 0) > max) throw new ErroHub('Pedido grande demais.', 413);
  const t = await req.text();
  if (t.length > max) throw new ErroHub('Pedido grande demais.', 413);
  return t ? JSON.parse(t) : {};
}

// Gasta uma vez do limite, num comando só (pedidos em paralelo não escapam). Pedido barrado não conta.
async function consumir(env, chave, max, janelaMs) {
  const t = agora();
  const r = await env.DB.prepare(
    `INSERT INTO limites (chave, n, janela) VALUES (?1, 1, ?2)
     ON CONFLICT(chave) DO UPDATE SET
       n = CASE WHEN ?2 - limites.janela >= ?3 THEN 1 ELSE limites.n + 1 END,
       janela = CASE WHEN ?2 - limites.janela >= ?3 THEN ?2 ELSE limites.janela END
     WHERE ?2 - limites.janela >= ?3 OR limites.n < ?4
     RETURNING n`,
  ).bind(chave, t, janelaMs, max).first();
  return !!r;
}
const recuperacaoHash = (env, codigo) => hmac(segredo(env), 'rec:' + codigo);

// Segredo colado pelo PowerShell pode vir com BOM (U+FEFF) ou espaço/quebra de linha: o Resend recusa a chave.
const limparSegredo = (s) => String(s || '').replace(/^\uFEFF/, '').trim();

async function enviarEmail(env, para, codigo) {
  const chave = limparSegredo(env.RESEND_KEY);
  if (!chave) {
    if (env.DEV === '1') {
      console.log(`[dev] código de ${para}: ${codigo}`);
      return;
    }
    throw new ErroHub('Envio de e-mail não configurado.', 500);
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.EMAIL_DE || 'StonksHUB <login@stonkshub.com.br>',
      to: [para],
      subject: `${codigo} é o seu código do StonksHUB`,
      text: `Seu código para entrar no StonksHUB: ${codigo}\n\nVale por 10 minutos. Se não foi você, ignore este e-mail.`,
      html: `<div style="font-family:system-ui,sans-serif;max-width:420px"><p>Seu código para entrar no <b>StonksHUB</b>:</p><p style="font-size:32px;letter-spacing:6px;font-weight:700;margin:16px 0">${codigo}</p><p style="color:#6b6257">Vale por 10 minutos. Se não foi você, ignore este e-mail.</p></div>`,
    }),
  });
  if (!r.ok) {
    console.log('resend', r.status, (await r.text().catch(() => '')).slice(0, 300));
    throw new ErroHub('O e-mail não saiu. Tente de novo em alguns minutos.', 502);
  }
}

async function criarSessao(env, usuario, req) {
  const token = tokenAleatorio();
  const t = agora();
  await env.DB.prepare('INSERT INTO sessoes (hash, usuario, aparelho, criado, visto, expira) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256(token), usuario, nomeAparelho(req.headers.get('User-Agent') || ''), t, t, t + DURACAO_SESSAO).run();
  // Guarda no máximo 20 aparelhos: os mais antigos saem.
  await env.DB.prepare('DELETE FROM sessoes WHERE usuario = ? AND hash NOT IN (SELECT hash FROM sessoes WHERE usuario = ? ORDER BY visto DESC LIMIT ?)').bind(usuario, usuario, MAX_SESSOES).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookieSessao(token, DURACAO_SESSAO / 1000) });
}

async function sessaoDe(env, req) {
  const token = lerCookie(req);
  if (!token) return null;
  const hash = await sha256(token);
  const s = await env.DB.prepare('SELECT s.hash, s.usuario, s.visto, s.expira, u.email FROM sessoes s JOIN usuarios u ON u.id = s.usuario WHERE s.hash = ?').bind(hash).first();
  if (!s) return null;
  const t = agora();
  if (s.expira < t) {
    await env.DB.prepare('DELETE FROM sessoes WHERE hash = ?').bind(hash).run();
    return null;
  }
  // Renova no máximo uma vez por hora (menos escrita no banco).
  if (t - s.visto > 60 * MIN) {
    await env.DB.prepare('UPDATE sessoes SET visto = ?, expira = ? WHERE hash = ?').bind(t, t + DURACAO_SESSAO, hash).run();
    s.renovar = token;
  }
  return s;
}

// Confere o código do app (TOTP, sem repetir passo) ou um de recuperação (uso único). Tudo com troca atômica no banco.
async function segundoFator(env, usuario, entrada, { soApp = false } = {}) {
  const codigo = String(entrada || '').trim().toLowerCase();
  const u = await env.DB.prepare('SELECT totp_segredo, totp_passo, recuperacao FROM usuarios WHERE id = ? AND totp_ativo = 1').bind(usuario).first();
  if (!u || !u.totp_segredo) return false;
  const passo = await conferirTotp(u.totp_segredo, codigo, agora(), u.totp_passo);
  if (passo) {
    const r = await env.DB.prepare('UPDATE usuarios SET totp_passo = ? WHERE id = ? AND totp_passo < ? RETURNING id').bind(passo, usuario, passo).first();
    return !!r;
  }
  if (soApp || !/^[a-z0-9]{4}-[a-z0-9]{4}$/.test(codigo)) return false;
  const lista = JSON.parse(u.recuperacao || '[]');
  const h = await recuperacaoHash(env, codigo);
  if (!lista.includes(h)) return false;
  // Troca só se ninguém mexeu na lista ao mesmo tempo (o mesmo código não vale duas vezes).
  const r = await env.DB.prepare('UPDATE usuarios SET recuperacao = ? WHERE id = ? AND recuperacao = ? RETURNING id')
    .bind(JSON.stringify(lista.filter((x) => x !== h)), usuario, u.recuperacao).first();
  return !!r;
}

const sala = (env, usuario) => env.SALA.get(env.SALA.idFromName(usuario));

// ---------------- rotas ----------------
async function rotas(req, env, url) {
  const p = url.pathname;
  const m = req.method;
  if (m !== 'GET' && req.headers.get('X-Painel') !== '1') return erro('requisição recusada', 403);

  if (p === '/h/modo') return json({ hub: true });

  // 1) e-mail → código
  if (p === '/h/auth/codigo' && m === 'POST') {
    const email = normalizarEmail((await corpo(req)).email);
    if (!email) return erro('E-mail inválido.');
    // Ordem importa: o IP primeiro (um IP barrado não gasta o limite de ninguém), depois 1 por minuto e 10 por hora por e-mail.
    if (!(await consumir(env, `ip:${ip(req)}`, 20, 60 * MIN))) return erro('Muitos pedidos de código deste aparelho. Espere um pouco.', 429);
    if (!(await consumir(env, `email1:${email}`, 1, MIN))) return erro('Já mandamos um código há menos de 1 minuto. Veja o e-mail (e o spam).', 429);
    if (!(await consumir(env, `email:${email}`, 10, 60 * MIN))) return erro('Muitos códigos para este e-mail. Espere um pouco.', 429);
    segredo(env);
    const codigo = codigoNumerico();
    await env.DB.prepare('INSERT INTO codigos (email, hash, expira, tentativas) VALUES (?, ?, ?, 0) ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, expira = excluded.expira, tentativas = 0')
      .bind(email, await hmac(segredo(env), `${email}:${codigo}`), agora() + VALIDADE_CODIGO).run();
    await enviarEmail(env, email, codigo);
    return json({ ok: true });
  }

  // 2) código → sessão (ou pede o 2º fator)
  if (p === '/h/auth/verificar' && m === 'POST') {
    const b = await corpo(req);
    const email = normalizarEmail(b.email);
    const codigo = String(b.codigo || '').replace(/\D/g, '');
    if (!email || codigo.length !== 6) return erro('Código inválido.');
    // Orçamento de tentativas que um código novo não zera: por IP e por e-mail.
    if (!(await consumir(env, `verif-ip:${ip(req)}`, 30, 60 * MIN)) || !(await consumir(env, `verif:${email}`, 25, 60 * MIN)))
      return erro('Muitas tentativas. Espere um pouco e peça outro código.', 429);
    // Conta a tentativa e lê o código num comando só: 5 tentativas valem mesmo com pedidos em paralelo.
    const c = await env.DB.prepare('UPDATE codigos SET tentativas = tentativas + 1 WHERE email = ? AND tentativas < ? AND expira > ? RETURNING hash')
      .bind(email, TENTATIVAS_CODIGO, agora()).first();
    if (!c) return erro('Código vencido. Peça outro.', 401);
    const esperado = await hmac(segredo(env), `${email}:${codigo}`);
    if (c.hash !== esperado) return erro('Código errado.', 401);
    // Uso único: só um pedido consegue apagar.
    const usado = await env.DB.prepare('DELETE FROM codigos WHERE email = ? AND hash = ? RETURNING email').bind(email, esperado).first();
    if (!usado) return erro('Código vencido. Peça outro.', 401);
    let u = await env.DB.prepare('SELECT id, totp_ativo FROM usuarios WHERE email = ?').bind(email).first();
    if (!u) {
      await env.DB.prepare('INSERT INTO usuarios (id, email, criado) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING').bind('u' + tokenAleatorio(12), email, agora()).run();
      u = await env.DB.prepare('SELECT id, totp_ativo FROM usuarios WHERE email = ?').bind(email).first();
    }
    if (u.totp_ativo) {
      const desafio = tokenAleatorio();
      await env.DB.prepare('INSERT INTO desafios (hash, usuario, expira) VALUES (?, ?, ?)').bind(await sha256(desafio), u.id, agora() + 5 * MIN).run();
      return json({ precisa2fa: true, desafio });
    }
    return criarSessao(env, u.id, req);
  }

  // 3) 2º fator: código do app autenticador ou um código de recuperação
  if (p === '/h/auth/2fa' && m === 'POST') {
    const b = await corpo(req);
    const hd = await sha256(String(b.desafio || ''));
    const d = await env.DB.prepare('UPDATE desafios SET tentativas = tentativas + 1 WHERE hash = ? AND tentativas < ? AND expira > ? RETURNING usuario')
      .bind(hd, TENTATIVAS_CODIGO, agora()).first();
    if (!d) return erro('Tempo esgotado. Entre de novo.', 401);
    // Orçamento por conta: um desafio novo (outro código do e-mail) não zera.
    if (!(await consumir(env, `2fa:${d.usuario}`, 10, 60 * MIN))) return erro('Muitas tentativas. Espere um pouco.', 429);
    if (!(await segundoFator(env, d.usuario, b.codigo))) return erro('Código errado.', 401);
    const usado = await env.DB.prepare('DELETE FROM desafios WHERE hash = ? RETURNING usuario').bind(hd).first();
    if (!usado) return erro('Tempo esgotado. Entre de novo.', 401);
    return criarSessao(env, d.usuario, req);
  }

  // O PC se registra com o código que o jogador gerou no app (sem sessão: o código é a prova).
  if (p === '/h/pcs/registrar' && m === 'POST') {
    const b = await corpo(req);
    if (!(await consumir(env, `reg:${ip(req)}`, 10, 60 * MIN))) return erro('Muitas tentativas. Espere um pouco.', 429);
    const h = await sha256(limparCodigoVinculo(b.codigo));
    const v0 = await env.DB.prepare('SELECT usuario FROM vinculos WHERE hash = ? AND expira > ?').bind(h, agora()).first();
    if (!v0) return erro('Código de vínculo inválido ou vencido. Gere outro no app.', 401);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM pcs WHERE usuario = ?').bind(v0.usuario).first();
    if (n.n >= MAX_PCS) return erro(`No máximo ${MAX_PCS} PCs por conta. Remova um em Mais → Conta.`);
    // Uso único mesmo com pedidos em paralelo.
    const v = await env.DB.prepare('DELETE FROM vinculos WHERE hash = ? AND expira > ? RETURNING usuario').bind(h, agora()).first();
    if (!v) return erro('Código de vínculo inválido ou vencido. Gere outro no app.', 401);
    const id = 'pc' + tokenAleatorio(8);
    const token = tokenAleatorio();
    await env.DB.prepare('INSERT INTO pcs (id, usuario, nome, token_hash, criado) VALUES (?, ?, ?, ?, ?)')
      .bind(id, v.usuario, String(b.nome || 'PC').slice(0, 60), await sha256(token), agora()).run();
    return json({ ok: true, launcherId: id, token });
  }

  // O launcher conecta aqui (WebSocket) com o token no subprotocolo.
  if (p === '/h/pcs/ws') {
    if (req.headers.get('Upgrade') !== 'websocket') return erro('esperava WebSocket', 426);
    const proto = (req.headers.get('Sec-WebSocket-Protocol') || '').split(',').map((s) => s.trim());
    const token = proto.find((x) => /^[a-f0-9]{64}$/.test(x));
    if (!proto.includes('stonks') || !token) return erro('token ausente', 401);
    const pc = await env.DB.prepare('SELECT id, usuario FROM pcs WHERE token_hash = ?').bind(await sha256(token)).first();
    if (!pc) {
      const [cliente, servidor] = Object.values(new WebSocketPair());
      servidor.accept();
      servidor.close(4001, 'PC removido da conta');
      return new Response(null, { status: 101, webSocket: cliente, headers: { 'Sec-WebSocket-Protocol': 'stonks' } });
    }
    await env.DB.prepare('UPDATE pcs SET visto = ? WHERE id = ?').bind(agora(), pc.id).run();
    return sala(env, pc.usuario).fetch(new Request(`https://sala/ws?l=${pc.id}`, req));
  }

  // O PC manda os avisos do celular por aqui (token do PC no Authorization). Ele cifra cada aviso para o aparelho;
  // o hub só confere que a inscrição é da mesma conta, assina (VAPID) e entrega ao serviço de push.
  if (p === '/h/push/destinos' || p === '/h/push/enviar') {
    const tok = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('Authorization') || '');
    if (!tok) return erro('token ausente', 401);
    const pc = await env.DB.prepare('SELECT id, usuario FROM pcs WHERE token_hash = ?').bind(await sha256(tok[1])).first();
    if (!pc) return json({ erro: 'PC removido da conta', pcRemovido: true }, 401);
    if (p === '/h/push/destinos' && m === 'GET') {
      if (!(await consumir(env, `pd:${pc.id}`, 240, 60 * MIN))) return erro('Muitos pedidos. Espere um pouco.', 429);
      const r = (await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push WHERE usuario = ?').bind(pc.usuario).all()).results;
      return json({ destinos: r });
    }
    if (p === '/h/push/enviar' && m === 'POST') {
      const publica = limparSegredo(env.VAPID_PUBLICA), privada = limparSegredo(env.VAPID_PRIVADA);
      if (!publica || !privada) return erro('Notificações do hub não configuradas.', 503);
      if (!(await consumir(env, `pe:${pc.id}`, 300, 60 * MIN))) return erro('Muitos avisos nesta hora.', 429);
      const b = await corpo(req, 160_000);
      const itens = Array.isArray(b.itens) ? b.itens.slice(0, MAX_ITENS) : [];
      const { ttl, urgencia, topico } = opcoesEnvio(b);
      let enviados = 0;
      const mortos = [];
      const falhas = []; // volta para o PC: sem isso, "o celular não recebe" não tem como ser explicado

      for (const it of itens) {
        if (!it || typeof it.endpoint !== 'string' || typeof it.corpo !== 'string' || it.corpo.length > 6000) continue;
        const dono = await env.DB.prepare('SELECT 1 AS ok FROM push WHERE endpoint = ? AND usuario = ?').bind(it.endpoint, pc.usuario).first();
        if (!dono) continue;
        let bytes;
        try {
          bytes = deB64u(it.corpo);
        } catch {
          continue;
        }
        if (!bytes.length || bytes.length > MAX_CORPO) continue;
        const destino = new URL(it.endpoint);
        const r = await fetch(it.endpoint, {
          method: 'POST',
          headers: {
            TTL: String(ttl),
            Urgency: urgencia,
            ...(topico ? { Topic: topico } : {}),
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            Authorization: await cabecalhoVapid(publica, privada, destino.origin),
          },
          body: bytes,
        }).catch(() => null);
        if (r && (r.status === 404 || r.status === 410)) mortos.push(it.endpoint);
        else if (r && r.ok) enviados++;
        else {
          const motivo = r ? String(await r.text().catch(() => '')).slice(0, 80) : '';
          falhas.push({ servico: destino.hostname.split('.').slice(-2, -1)[0] || destino.hostname, status: r ? r.status : 0, motivo });
          console.log('push', destino.hostname, r ? r.status : 'sem resposta', motivo);
        }
      }
      if (mortos.length) await env.DB.batch(mortos.map((e) => env.DB.prepare('DELETE FROM push WHERE endpoint = ? AND usuario = ?').bind(e, pc.usuario)));
      return json({ enviados, mortos: mortos.length, falhas });
    }
    return erro('não encontrado', 404);
  }

  // ---- daqui para baixo, só com sessão ----
  const s = await sessaoDe(env, req);
  if (!s) return erro('não autenticado', 401);
  const resposta = await comSessao(req, env, url, s);
  // Sessão usada é renovada: o navegador também ganha mais 30 dias.
  if (s.renovar && p !== '/h/auth/sair' && p !== '/h/conta/apagar') resposta.headers.append('Set-Cookie', cookieSessao(s.renovar, DURACAO_SESSAO / 1000));
  return resposta;
}

async function comSessao(req, env, url, s) {
  const p = url.pathname;
  const m = req.method;

  if (p === '/h/auth/sair' && m === 'POST') {
    // Saiu deste aparelho: ele também para de receber os avisos.
    await env.DB.batch([env.DB.prepare('DELETE FROM sessoes WHERE hash = ?').bind(s.hash), env.DB.prepare('DELETE FROM push WHERE sessao = ?').bind(s.hash)]);
    return json({ ok: true }, 200, { 'Set-Cookie': cookieSessao('', 0) });
  }

  if (p === '/h/eu' && m === 'GET') {
    const u = await env.DB.prepare('SELECT email, totp_ativo, recuperacao FROM usuarios WHERE id = ?').bind(s.usuario).first();
    const sessoes = (await env.DB.prepare('SELECT hash, aparelho, criado, visto FROM sessoes WHERE usuario = ? ORDER BY visto DESC').bind(s.usuario).all()).results;
    const pcs = (await env.DB.prepare('SELECT id, nome, criado, visto FROM pcs WHERE usuario = ? ORDER BY criado').bind(s.usuario).all()).results;
    let online = [];
    try {
      online = await (await sala(env, s.usuario).fetch('https://sala/online')).json();
    } catch {}
    return json({
      email: u.email,
      doisFatores: !!u.totp_ativo,
      recuperacaoRestantes: JSON.parse(u.recuperacao || '[]').length,
      aparelhos: sessoes.map((x) => ({ id: x.hash.slice(0, 16), nome: x.aparelho, criado: x.criado, visto: x.visto, este: x.hash === s.hash })),
      pcs: pcs.map((x) => ({ ...x, online: online.includes(x.id) })),
    });
  }

  const mAparelho = /^\/h\/aparelhos\/([a-f0-9]{16})\/sair$/.exec(p);
  if (mAparelho && m === 'POST') {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM sessoes WHERE usuario = ? AND substr(hash, 1, 16) = ?").bind(s.usuario, mAparelho[1]),
      env.DB.prepare("DELETE FROM push WHERE usuario = ? AND substr(sessao, 1, 16) = ?").bind(s.usuario, mAparelho[1]),
    ]);
    return json({ ok: true });
  }

  if (p === '/h/2fa/iniciar' && m === 'POST') {
    const u = await env.DB.prepare('SELECT totp_ativo FROM usuarios WHERE id = ?').bind(s.usuario).first();
    if (u.totp_ativo) return erro('O 2 fatores já está ligado.');
    const seg = novoSegredo();
    await env.DB.prepare('UPDATE usuarios SET totp_segredo = ? WHERE id = ?').bind(seg, s.usuario).run();
    const link = linkOtpauth(seg, s.email);
    const qr = await QRCode.toString(link, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return json({ segredo: seg, link, qr });
  }

  if (p === '/h/2fa/ativar' && m === 'POST') {
    const u = await env.DB.prepare('SELECT totp_segredo, totp_ativo FROM usuarios WHERE id = ?').bind(s.usuario).first();
    if (u.totp_ativo || !u.totp_segredo) return erro('Comece de novo pelo botão de ligar.');
    const passo = await conferirTotp(u.totp_segredo, (await corpo(req)).codigo, agora());
    if (!passo) return erro('Código errado. Confira a hora do celular e tente de novo.');
    const codigos = codigosRecuperacao();
    const hashes = await Promise.all(codigos.map((c) => recuperacaoHash(env, c)));
    await env.DB.prepare('UPDATE usuarios SET totp_ativo = 1, totp_passo = ?, recuperacao = ? WHERE id = ? AND totp_ativo = 0').bind(passo, JSON.stringify(hashes), s.usuario).run();
    return json({ ok: true, recuperacao: codigos });
  }

  if (p === '/h/2fa/desligar' && m === 'POST') {
    const u = await env.DB.prepare('SELECT totp_ativo FROM usuarios WHERE id = ?').bind(s.usuario).first();
    if (!u.totp_ativo) return json({ ok: true });
    if (!(await consumir(env, `2fa:${s.usuario}`, 10, 60 * MIN))) return erro('Muitas tentativas. Espere um pouco.', 429);
    // Aceita o código do app ou um de recuperação (quem perdeu o celular consegue desligar).
    if (!(await segundoFator(env, s.usuario, (await corpo(req)).codigo))) return erro('Código errado.');
    await env.DB.prepare('UPDATE usuarios SET totp_ativo = 0, totp_segredo = NULL, totp_passo = 0, recuperacao = NULL WHERE id = ?').bind(s.usuario).run();
    return json({ ok: true });
  }

  // Novos códigos de recuperação (os antigos deixam de valer). Pede o código do app.
  if (p === '/h/2fa/recuperacao' && m === 'POST') {
    const u = await env.DB.prepare('SELECT totp_ativo FROM usuarios WHERE id = ?').bind(s.usuario).first();
    if (!u.totp_ativo) return erro('Ligue o 2 fatores primeiro.');
    if (!(await consumir(env, `2fa:${s.usuario}`, 10, 60 * MIN))) return erro('Muitas tentativas. Espere um pouco.', 429);
    if (!(await segundoFator(env, s.usuario, (await corpo(req)).codigo, { soApp: true }))) return erro('Código do app errado.');
    const codigos = codigosRecuperacao();
    const hashes = await Promise.all(codigos.map((c) => recuperacaoHash(env, c)));
    await env.DB.prepare('UPDATE usuarios SET recuperacao = ? WHERE id = ?').bind(JSON.stringify(hashes), s.usuario).run();
    return json({ ok: true, recuperacao: codigos });
  }

  if (p === '/h/pcs/codigo' && m === 'POST') {
    if (!(await consumir(env, `cod:${s.usuario}`, 10, 60 * MIN))) return erro('Muitos códigos. Espere um pouco.', 429);
    const codigo = codigoVinculo();
    await env.DB.prepare('INSERT INTO vinculos (hash, usuario, expira) VALUES (?, ?, ?)').bind(await sha256(limparCodigoVinculo(codigo)), s.usuario, agora() + VALIDADE_CODIGO).run();
    await env.DB.prepare('DELETE FROM vinculos WHERE expira < ?').bind(agora()).run();
    return json({ codigo, validoAte: agora() + VALIDADE_CODIGO });
  }

  // Apagar a conta: confirma digitando o e-mail; some tudo do usuário (e-mail, sessões, PCs, 2 fatores).
  if (p === '/h/conta/apagar' && m === 'POST') {
    const b = await corpo(req);
    if (normalizarEmail(b.email) !== s.email) return erro('Digite o e-mail desta conta para confirmar.');
    const pcs = (await env.DB.prepare('SELECT id FROM pcs WHERE usuario = ?').bind(s.usuario).all()).results;
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessoes WHERE usuario = ?').bind(s.usuario),
      env.DB.prepare('DELETE FROM push WHERE usuario = ?').bind(s.usuario),
      env.DB.prepare('DELETE FROM pcs WHERE usuario = ?').bind(s.usuario),
      env.DB.prepare('DELETE FROM vinculos WHERE usuario = ?').bind(s.usuario),
      env.DB.prepare('DELETE FROM desafios WHERE usuario = ?').bind(s.usuario),
      env.DB.prepare('DELETE FROM codigos WHERE email = ?').bind(s.email),
      env.DB.prepare('DELETE FROM usuarios WHERE id = ?').bind(s.usuario),
    ]);
    for (const pc of pcs) await sala(env, s.usuario).fetch('https://sala/expulsar?l=' + pc.id, { method: 'POST' }).catch(() => {});
    return json({ ok: true }, 200, { 'Set-Cookie': cookieSessao('', 0) });
  }

  // Notificações: o aparelho se inscreve uma vez e recebe os avisos de todos os PCs da conta.
  if (p === '/h/push/chave' && m === 'GET') {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM push WHERE usuario = ?').bind(s.usuario).first();
    return json({ chave: limparSegredo(env.VAPID_PUBLICA) || null, aparelhos: n.n });
  }
  if (p === '/h/push/inscrever' && m === 'POST') {
    if (!(await consumir(env, `pi:${s.usuario}`, 30, 60 * MIN))) return erro('Muitos pedidos. Espere um pouco.', 429);
    const b = await corpo(req);
    const i = b.inscricao;
    // No modo dev (teste de ponta a ponta) aceita também um serviço de push falso em 127.0.0.1.
    const devLocal = env.DEV === '1' && i && typeof i.endpoint === 'string' && /^http:\/\/127\.0\.0\.1:\d{2,5}\/[\w/-]{1,100}$/.test(i.endpoint);
    if (!inscricaoValida(i) && !(devLocal && inscricaoValida({ ...i, endpoint: 'https://fcm.googleapis.com/x' }))) return erro('Inscrição de notificação inválida.');
    await env.DB.prepare(
      'INSERT INTO push (endpoint, usuario, sessao, p256dh, auth, aparelho, criado) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET usuario = excluded.usuario, sessao = excluded.sessao, p256dh = excluded.p256dh, auth = excluded.auth, aparelho = excluded.aparelho',
    ).bind(i.endpoint, s.usuario, s.hash, i.keys.p256dh, i.keys.auth, nomeAparelho(req.headers.get('User-Agent') || ''), agora()).run();
    // No máximo MAX_INSCRICOES por conta: as mais antigas saem.
    await env.DB.prepare('DELETE FROM push WHERE usuario = ? AND endpoint NOT IN (SELECT endpoint FROM push WHERE usuario = ? ORDER BY criado DESC LIMIT ?)').bind(s.usuario, s.usuario, MAX_INSCRICOES).run();
    return json({ ok: true });
  }
  if (p === '/h/push/sair' && m === 'POST') {
    const b = await corpo(req);
    if (typeof b.endpoint === 'string') await env.DB.prepare('DELETE FROM push WHERE endpoint = ? AND usuario = ?').bind(b.endpoint, s.usuario).run();
    return json({ ok: true });
  }

  const mRemover = /^\/h\/pcs\/(pc[a-f0-9]{16})\/remover$/.exec(p);
  if (mRemover && m === 'POST') {
    await env.DB.prepare('DELETE FROM pcs WHERE id = ? AND usuario = ?').bind(mRemover[1], s.usuario).run();
    await sala(env, s.usuario).fetch(`https://sala/expulsar?l=${mRemover[1]}`, { method: 'POST' });
    return json({ ok: true });
  }

  // Repasse cifrado: aparelho → PC → aparelho. O hub confere só que o PC é desta conta.
  const mR = /^\/h\/r\/([^/]+)$/.exec(p);
  if (mR && m === 'POST') {
    if (!idValido(mR[1])) return erro('PC inválido');
    const pc = await env.DB.prepare('SELECT id FROM pcs WHERE id = ? AND usuario = ?').bind(mR[1], s.usuario).first();
    if (!pc) return json({ erro: 'Este PC não está (mais) na sua conta.', pcRemovido: true }, 404);
    const b = await corpo(req, 160_000);
    if (typeof b.msg !== 'string' || b.msg.length > 150_000) return erro('mensagem inválida');
    return sala(env, s.usuario).fetch(`https://sala/rpc?l=${pc.id}`, { method: 'POST', body: JSON.stringify({ msg: b.msg }) });
  }

  return erro('não encontrado', 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/h/')) return env.ASSETS.fetch(req);
    try {
      return await rotas(req, env, url);
    } catch (e) {
      console.log('erro', url.pathname, e && e.stack);
      if (e instanceof ErroHub) return erro(e.message, e.status);
      if (e instanceof SyntaxError) return erro('JSON inválido');
      return erro('Erro interno. Tente de novo.', 500);
    }
  },
  // Limpeza diária de códigos, desafios e sessões vencidas.
  async scheduled(evento, env) {
    const t = agora();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM codigos WHERE expira < ?').bind(t),
      env.DB.prepare('DELETE FROM desafios WHERE expira < ?').bind(t),
      env.DB.prepare('DELETE FROM vinculos WHERE expira < ?').bind(t),
      env.DB.prepare('DELETE FROM sessoes WHERE expira < ?').bind(t),
      env.DB.prepare('DELETE FROM limites WHERE janela < ?').bind(t - DIA),
    ]);
  },
};

