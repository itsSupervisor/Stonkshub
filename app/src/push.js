// Notificações no celular (Web Push com VAPID): Android e iPhone (iOS 16.4+, com o app na tela de início).
// As chaves VAPID e as inscrições ficam em dados/ (fora do git). O conteúdo vai cifrado até o aparelho.
import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';

const MAX_INSCRICOES = 10;
const INTERVALO_MESMO_AVISO_MS = 10 * 60_000; // o mesmo aviso (mesma conta e título) no máximo a cada 10 min

// Pura, testável: o que vai na notificação a partir de um aviso do launcher.
export function montarNotificacao({ conta, nomeConta, titulo, mensagem, estado }) {
  const decisao = estado === 'outra-sessao' && conta;
  return {
    titulo: nomeConta ? `${nomeConta}: ${titulo}` : titulo,
    corpo: String(mensagem || '').slice(0, 240),
    tag: `${conta || 'geral'}:${decisao ? 'decisao' : titulo}`,
    url: decisao ? `/app/?decisao=${encodeURIComponent(conta)}` : '/app/',
    conta: conta || null,
    // Só o Android mostra botões; no iPhone a decisão acontece ao tocar e abrir o app.
    acoes: decisao
      ? [
          { action: 'jogar-aqui', title: 'Voltar ao launcher' },
          { action: 'pausar', title: 'Deixar onde está' },
        ]
      : [],
    insistente: !!decisao,
  };
}

export function deveEnviar(ultimos, tag, agora, urgente = false) {
  if (urgente) return true;
  const antes = ultimos.get(tag);
  return !antes || agora - antes >= INTERVALO_MESMO_AVISO_MS;
}

// Só os serviços de push dos navegadores: o launcher não manda nada para um endereço escolhido por terceiros.
const SERVICOS_PUSH = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/i;
export function endpointPermitido(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && SERVICOS_PUSH.test(u.hostname) && endpoint.length <= 800;
  } catch {
    return false;
  }
}
const validarInscricao = (s) =>
  s &&
  typeof s.endpoint === 'string' &&
  endpointPermitido(s.endpoint) &&
  s.keys &&
  typeof s.keys.p256dh === 'string' &&
  typeof s.keys.auth === 'string' &&
  s.keys.p256dh.length < 200 &&
  s.keys.auth.length < 100;

export class Push {
  constructor({ pastaDados, contato, registrar = () => {} }) {
    this.arqChaves = path.join(pastaDados, 'push-vapid.json');
    this.arqInscricoes = path.join(pastaDados, 'push-inscricoes.json');
    this.registrar = registrar;
    this.ultimos = new Map();
    let chaves;
    try {
      chaves = JSON.parse(fs.readFileSync(this.arqChaves, 'utf8'));
    } catch {
      chaves = webpush.generateVAPIDKeys();
      fs.writeFileSync(this.arqChaves, JSON.stringify(chaves));
    }
    this.chavePublica = chaves.publicKey;
    // O "contato" vai para o serviço de push (Google/Apple/Mozilla) e precisa ser mailto: ou https:.
    webpush.setVapidDetails(/^(mailto:|https:\/\/)/.test(contato || '') ? contato : 'https://stonkshub.com.br', chaves.publicKey, chaves.privateKey);
    try {
      this.inscricoes = JSON.parse(fs.readFileSync(this.arqInscricoes, 'utf8'));
    } catch {
      this.inscricoes = [];
    }
  }

  salvar() {
    fs.writeFileSync(this.arqInscricoes, JSON.stringify(this.inscricoes));
  }

  inscrever(s, aparelho = '') {
    if (!validarInscricao(s)) throw new Error('inscrição inválida');
    this.inscricoes = this.inscricoes.filter((x) => x.endpoint !== s.endpoint);
    this.inscricoes.unshift({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, aparelho: String(aparelho).slice(0, 60), desde: Date.now() });
    this.inscricoes = this.inscricoes.slice(0, MAX_INSCRICOES);
    this.salvar();
  }

  sair(endpoint) {
    const antes = this.inscricoes.length;
    this.inscricoes = this.inscricoes.filter((x) => x.endpoint !== endpoint);
    if (this.inscricoes.length !== antes) this.salvar();
  }

  resumo() {
    return { aparelhos: this.inscricoes.map((x) => ({ aparelho: x.aparelho, desde: x.desde })) };
  }

  async enviar(n, { urgente = false } = {}) {
    if (!this.inscricoes.length) return 0;
    const agora = Date.now();
    if (!deveEnviar(this.ultimos, n.tag, agora, urgente || n.insistente)) return 0;
    this.ultimos.set(n.tag, agora);
    // pc: de qual PC veio o aviso (no app, o botão da notificação age neste PC e não em outro).
    const corpo = JSON.stringify({ ...n, pc: this.origem ? this.origem() : null });
    let enviados = 0;
    const mortos = [];
    await Promise.all(
      this.inscricoes.map(async (s) => {
        try {
          await webpush.sendNotification(s, corpo, { TTL: 6 * 3600, urgency: n.insistente ? 'high' : 'normal', topic: n.tag.replace(/[^a-z0-9_-]/gi, '').slice(0, 32) });
          enviados++;
        } catch (erro) {
          if (erro.statusCode === 404 || erro.statusCode === 410) mortos.push(s.endpoint);
          else this.registrar(`push falhou (${erro.statusCode || erro.message})`);
        }
      }),
    );
    if (mortos.length) {
      this.inscricoes = this.inscricoes.filter((x) => !mortos.includes(x.endpoint));
      this.salvar();
    }
    return enviados;
  }
}
