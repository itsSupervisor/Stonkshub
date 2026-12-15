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
    const peloHub = this.hub ? this.hub() : null;
    if (!this.inscricoes.length && !(peloHub && peloHub.dados)) return 0;
    const agora = Date.now();
    if (!deveEnviar(this.ultimos, n.tag, agora, urgente || n.insistente)) return 0;
    this.ultimos.set(n.tag, agora);
    // pc: de qual PC veio o aviso (no app, o botão da notificação age neste PC e não em outro).
    const corpo = JSON.stringify({ ...n, pc: this.origem ? this.origem() : null });
    const opcoes = { TTL: 6 * 3600, urgency: n.insistente ? 'high' : 'normal', topic: n.tag.replace(/[^a-z0-9_-]/gi, '').slice(0, 32) };
    let enviados = 0;
    const mortos = [];
    // Pelo hub: chega em todos os aparelhos da conta (de qualquer PC). Quem também está inscrito direto neste PC
    // (painel local) não recebe dobrado.
    const diretos = new Set(this.inscricoes.map((x) => x.endpoint));
    this.ultimoEnvio = { em: agora, tag: n.tag, diretos: this.inscricoes.length, hub: null };
    const viaHub = peloHub && peloHub.dados
      ? this.enviarPeloHub(peloHub, corpo, opcoes, diretos).catch((e) => {
          this.ultimoEnvio.hub = { erro: e.message };
          this.registrar(`push pelo hub falhou (${e.message})`);
          return 0;
        })
      : Promise.resolve(0);
    await Promise.all(
      this.inscricoes.map(async (s) => {
        try {
          await webpush.sendNotification(s, corpo, opcoes);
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
    const total = enviados + (await viaHub);
    this.ultimoEnvio.enviados = total;
    // Ninguém recebeu: fica no log o motivo (sem aparelho, hub fora, serviço do celular recusou).
    if (!total) this.registrar(`push "${n.tag}" não chegou a nenhum aparelho: ${this.explicar()}`);
    return total;
  }

  // Frase curta para o log e para o botão "Testar" do app.
  explicar() {
    const u = this.ultimoEnvio;
    if (!u) return 'nenhum aviso enviado ainda';
    const h = u.hub;
    if (h && h.erro) return `o hub falhou (${h.erro})`;
    if (h && h.destinos === 0 && !u.diretos) return 'nenhum celular inscrito (abra o app no celular e toque em Ativar notificações)';
    if (h && h.destinos > 0 && !h.enviados) {
      const porque = (h.falhas || []).map((f) => `${f.servico} ${f.status}`).join(', ');
      return `o hub tentou ${h.destinos} aparelho(s) e o serviço do celular recusou${porque ? ` (${porque})` : ''}`;
    }
    if (!h && !u.diretos) return 'este PC não está ligado ao hub e não tem celular inscrito';
    return `enviado para ${u.enviados || 0} aparelho(s)`;
  }

  // O aviso vai cifrado para cada aparelho (aes128gcm, com as chaves públicas da inscrição): o hub não lê.
  async enviarPeloHub(hub, corpo, opcoes, pular = new Set()) {
    const destinos = (await hub.destinosPush()).filter((d) => d && !pular.has(d.endpoint) && validarInscricao({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }));
    this.ultimoEnvio && (this.ultimoEnvio.hub = { destinos: destinos.length, enviados: 0 });
    if (!destinos.length) return 0;
    const itens = [];
    for (const d of destinos.slice(0, 20)) {
      try {
        const c = webpush.encrypt(d.p256dh, d.auth, corpo, 'aes128gcm');
        itens.push({ endpoint: d.endpoint, corpo: Buffer.from(c.cipherText).toString('base64url') });
      } catch (e) {
        this.registrar(`push: inscrição com chave inválida (${e.message})`);
      }
    }
    if (!itens.length) return 0;
    const r = await hub.enviarPush({ itens, ttl: opcoes.TTL, urgencia: opcoes.urgency, topico: opcoes.topic || undefined });
    const enviados = Number(r.enviados) || 0;
    if (this.ultimoEnvio) this.ultimoEnvio.hub = { destinos: itens.length, enviados, falhas: Array.isArray(r.falhas) ? r.falhas.slice(0, 5) : [] };
    return enviados;
  }
}
