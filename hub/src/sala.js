// Uma "sala" por jogador (Durable Object): segura a conexão dos PCs dele e repassa as mensagens cifradas.
// Não guarda nada em disco: só passa adiante e espera a resposta.
import { DurableObject } from 'cloudflare:workers';

const ESPERA_MS = 25_000;
const MAX_PENDENTES = 40; // por sala: segura enxurrada de pedidos de um aparelho

export class Sala extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.pendentes = new Map(); // id → { pc, resolver }
    // Ping/pong sem acordar o objeto: mantém a conexão do PC viva de graça.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
  }

  // Só a conexão aberta mais nova do PC (a antiga pode estar fechando).
  conexao(pc) {
    const abertas = this.ctx.getWebSockets(pc).filter((ws) => ws.readyState === 1);
    return abertas[abertas.length - 1] || null;
  }

  // Responde na hora os pedidos que esperavam um PC que caiu.
  largarPendentes(pc, motivo) {
    for (const [id, p] of this.pendentes) {
      if (p.pc === pc) {
        this.pendentes.delete(id);
        p.resolver({ erro: motivo });
      }
    }
  }

  async fetch(req) {
    const url = new URL(req.url);
    const l = url.searchParams.get('l') || '';

    if (url.pathname === '/ws') {
      // Um PC, uma conexão: a nova derruba a antiga.
      for (const velho of this.ctx.getWebSockets(l)) velho.close(4000, 'substituída');
      this.largarPendentes(l, 'O PC reconectou. Tente de novo.');
      const [cliente, servidor] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(servidor, [l]);
      return new Response(null, { status: 101, webSocket: cliente, headers: { 'Sec-WebSocket-Protocol': 'stonks' } });
    }

    if (url.pathname === '/online') {
      const ids = new Set();
      for (const ws of this.ctx.getWebSockets()) if (ws.readyState === 1) for (const t of this.ctx.getTags(ws)) ids.add(t);
      return Response.json([...ids]);
    }

    if (url.pathname === '/expulsar') {
      for (const ws of this.ctx.getWebSockets(l)) ws.close(4001, 'PC removido da conta');
      this.largarPendentes(l, 'Este PC saiu da conta.');
      return Response.json({ ok: true });
    }

    if (url.pathname === '/rpc') {
      const ws = this.conexao(l);
      if (!ws) return Response.json({ erro: 'O PC está desligado ou sem internet.' }, { status: 503 });
      if (this.pendentes.size >= MAX_PENDENTES) return Response.json({ erro: 'Muitos pedidos ao mesmo tempo. Espere um pouco.' }, { status: 429 });
      const { msg } = await req.json();
      const id = crypto.randomUUID();
      const resposta = new Promise((resolve) => {
        const t = setTimeout(() => {
          this.pendentes.delete(id);
          resolve(null);
        }, ESPERA_MS);
        this.pendentes.set(id, {
          pc: l,
          resolver: (m) => {
            clearTimeout(t);
            resolve(m);
          },
        });
      });
      try {
        ws.send(JSON.stringify({ id, msg }));
      } catch {
        this.largarPendentes(l, 'O PC está desligado ou sem internet.');
      }
      const m = await resposta;
      if (m == null) return Response.json({ erro: 'O PC não respondeu a tempo.' }, { status: 504 });
      if (typeof m === 'object') return Response.json(m, { status: 503 });
      return Response.json({ msg: m });
    }

    return new Response('não encontrado', { status: 404 });
  }

  async webSocketMessage(ws, dados) {
    let m;
    try {
      m = JSON.parse(typeof dados === 'string' ? dados : new TextDecoder().decode(dados));
    } catch {
      return;
    }
    if (!m || typeof m.id !== 'string' || typeof m.msg !== 'string' || m.msg.length > 160_000) return;
    const p = this.pendentes.get(m.id);
    // Só o PC para quem o pedido foi pode responder.
    if (!p || !this.ctx.getTags(ws).includes(p.pc)) return;
    this.pendentes.delete(m.id);
    p.resolver(m.msg);
  }

  async webSocketClose(ws, codigo) {
    for (const t of this.ctx.getTags(ws)) if (!this.conexao(t)) this.largarPendentes(t, 'O PC desconectou. Tente de novo.');
    try {
      ws.close(codigo, 'fechada');
    } catch {}
  }

  async webSocketError(ws) {
    for (const t of this.ctx.getTags(ws)) if (!this.conexao(t)) this.largarPendentes(t, 'O PC desconectou. Tente de novo.');
  }
}
