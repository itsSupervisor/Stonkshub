import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

// Painel web (navegador e app do celular): só dados e ações, nunca a tela do jogo.
// Login com senha → cookie de sessão (HttpOnly, SameSite=Strict). Ações exigem o cabeçalho X-Painel (contra CSRF).

const DURACAO_MS = 30 * 24 * 3600 * 1000;
const JANELA_TENTATIVAS_MS = 15 * 60_000;
const MAX_TENTATIVAS = 10;

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest();
const hashToken = (t) => sha256(t).toString('hex');

// Compara hashes de tamanho fixo: não vaza o tamanho da senha.
export function compararSeguro(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

export function lerCookieSessao(cabecalho) {
  const m = /(?:^|;\s*)sessao=([a-f0-9]{64})(?:;|$)/.exec(cabecalho || '');
  return m ? m[1] : null;
}

// Host aceito: endereço IP, localhost ou um nome da lista (config.painel.hosts). Barra "DNS rebinding":
// um site malicioso que aponta o próprio domínio para 127.0.0.1 chega com o nome dele no Host.
export function hostPermitido(host, extras = []) {
  let h = String(host || '').toLowerCase();
  h = h.startsWith('[') ? h.slice(1, h.indexOf(']')) : h.replace(/:\d+$/, '');
  if (!h) return false;
  if (h === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || (h.includes(':') && /^[0-9a-f:.]+$/.test(h))) return true;
  return extras.map((x) => String(x).toLowerCase()).includes(h);
}

// Quem está tentando a senha: pelo túnel, o IP real (CF-Connecting-IP); direto, o endereço da conexão.
export function clienteDe(req) {
  const de = (req.socket && req.socket.remoteAddress) || '';
  const local = de === '127.0.0.1' || de === '::1' || de === '::ffff:127.0.0.1';
  const cf = req.headers['cf-connecting-ip'];
  return local && typeof cf === 'string' && cf.length < 60 ? 'cf:' + cf : de;
}

// Limite de senha por aparelho, com espera que dobra (um atacante não tranca o dono para fora).
export class Tentativas {
  constructor(max = MAX_TENTATIVAS, janela = JANELA_TENTATIVAS_MS) {
    this.max = max;
    this.janela = janela;
    this.mapa = new Map();
  }
  bloqueado(cliente, agora = Date.now()) {
    const t = this.mapa.get(cliente);
    return !!(t && t.ate > agora);
  }
  errou(cliente, agora = Date.now()) {
    for (const [k, v] of this.mapa) if (agora - v.ultima > 24 * 3600_000) this.mapa.delete(k);
    const t = this.mapa.get(cliente) || { n: 0, ate: 0, ultima: agora, vezes: 0 };
    if (agora - t.ultima > this.janela) t.n = 0;
    t.n += 1;
    t.ultima = agora;
    if (t.n >= this.max) {
      t.vezes += 1;
      t.ate = agora + this.janela * 2 ** Math.min(t.vezes - 1, 6);
      t.n = 0;
    }
    this.mapa.set(cliente, t);
  }
  acertou(cliente) {
    this.mapa.delete(cliente);
  }
}

export function pedidoInterno(req, segredo) {
  const s = req.headers['x-interno'];
  if (!segredo || typeof s !== 'string' || s.length !== segredo.length) return false;
  const de = req.socket && req.socket.remoteAddress;
  if (de !== '127.0.0.1' && de !== '::1' && de !== '::ffff:127.0.0.1') return false;
  // Pelo túnel da Cloudflare o pedido também vem de 127.0.0.1: esses nunca têm o segredo, mas recusamos de vez.
  if (req.headers['cf-connecting-ip'] || req.headers['cf-ray']) return false;
  return compararSeguro(s, segredo);
}

class Sessoes {
  // Guarda só o hash dos tokens, em disco, para sobreviver a um reinício do launcher.
  constructor(arquivo) {
    this.arquivo = arquivo;
    this.mapa = new Map();
    try {
      for (const [h, exp] of Object.entries(JSON.parse(fs.readFileSync(arquivo, 'utf8')))) this.mapa.set(h, exp);
    } catch {
      /* sem sessões ainda */
    }
  }
  salvar() {
    fs.writeFileSync(this.arquivo, JSON.stringify(Object.fromEntries(this.mapa)));
  }
  criar() {
    const token = crypto.randomBytes(32).toString('hex');
    this.mapa.set(hashToken(token), Date.now() + DURACAO_MS);
    this.salvar();
    return token;
  }
  valida(token) {
    if (!token) return false;
    const h = hashToken(token);
    const exp = this.mapa.get(h);
    if (!exp) return false;
    if (exp < Date.now()) {
      this.mapa.delete(h);
      this.salvar();
      return false;
    }
    return true;
  }
  remover(token) {
    if (token && this.mapa.delete(hashToken(token))) this.salvar();
  }
}

export function iniciarPainel({ config, pastaDados, pastaPublica, estadoGeral, executarAcao, salvarRegras, listarAreas, sniper, acaoLives, salvarTorre, push, extensoes, segredoInterno }) {
  const app = express();
  const sessoes = new Sessoes(path.join(pastaDados, 'sessoes-painel.json'));
  const tentativas = new Tentativas();
  const hostsExtras = Array.isArray(config.painel.hosts) ? config.painel.hosts : [];
  // Mesma política de conteúdo do app no hub (um texto do jogo nunca vira script).
  let csp = '';
  try {
    csp = (/Content-Security-Policy:\s*(.+)/.exec(fs.readFileSync(path.join(pastaPublica, '_headers'), 'utf8')) || [])[1] || '';
  } catch {}

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Frame-Options', 'DENY');
    if (csp) res.set('Content-Security-Policy', csp.trim());
    if (!hostPermitido(req.headers.host, hostsExtras)) return res.status(421).json({ erro: 'endereço não permitido' });
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  // Toda requisição que muda algo precisa do cabeçalho; um formulário de outro site não consegue mandá-lo.
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-painel'] !== '1') {
      return res.status(403).json({ erro: 'requisição recusada' });
    }
    next();
  });

  app.post('/api/login', (req, res) => {
    const cliente = clienteDe(req);
    if (tentativas.bloqueado(cliente)) return res.status(429).json({ erro: 'Muitas tentativas deste aparelho. Espere um pouco.' });
    const senha = req.body && typeof req.body.senha === 'string' ? req.body.senha : '';
    if (!compararSeguro(senha, config.painel.senha)) {
      tentativas.errou(cliente);
      return res.status(401).json({ erro: 'Senha incorreta.' });
    }
    tentativas.acertou(cliente);
    const token = sessoes.criar();
    // Pelo túnel da Cloudflare o navegador está em https: aí o cookie vai com Secure.
    const https = req.headers['x-forwarded-proto'] === 'https' || /"scheme":"https"/.test(req.headers['cf-visitor'] || '');
    res.set(
      'Set-Cookie',
      `sessao=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DURACAO_MS / 1000}${https ? '; Secure' : ''}`
    );
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => {
    sessoes.remover(lerCookieSessao(req.headers.cookie));
    res.set('Set-Cookie', 'sessao=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    res.json({ ok: true });
  });

  // Daqui para baixo, só com sessão.
  app.use('/api', (req, res, next) => {
    if (sessoes.valida(lerCookieSessao(req.headers.cookie))) return next();
    // Pedidos que chegam pelo StonksHUB (já decifrados pelo launcher): só deste PC e com o segredo do processo.
    if (pedidoInterno(req, segredoInterno)) return next();
    res.status(401).json({ erro: 'não autenticado' });
  });

  app.get('/api/estado', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(estadoGeral());
  });

  // Painel de filtros da automação upar × farmar.
  app.post('/api/contas/:id/automacao', (req, res) => {
    try {
      res.json({ ok: true, regras: salvarRegras(req.params.id, req.body || {}) });
    } catch (erro) {
      res.status(400).json({ erro: String(erro.message || erro) });
    }
  });

  // Áreas de uma região, lidas do mapa do jogo (abre e fecha o mapa na conta).
  app.get('/api/contas/:id/areas', async (req, res) => {
    try {
      res.json(await listarAreas(req.params.id, String(req.query.regiao || '')));
    } catch (erro) {
      res.status(400).json({ erro: String(erro.message || erro) });
    }
  });

  // Notificações no celular (Web Push).
  // viaHub: este PC (0.1.2+) manda os avisos pelo hub; o painel só troca o celular para o hub quando o PC confirma.
  app.get('/api/push/chave', (req, res) => {
    const h = push && push.hub ? push.hub() : null;
    res.json({ chave: push ? push.chavePublica : null, viaHub: !!(h && h.dados), ...(push ? push.resumo() : {}) });
  });
  app.post('/api/push/inscrever', (req, res) => {
    try {
      push.inscrever(req.body && req.body.inscricao, req.headers['user-agent'] && /iphone|ipad/i.test(req.headers['user-agent']) ? 'iPhone' : /android/i.test(req.headers['user-agent'] || '') ? 'Android' : 'computador');
      res.json({ ok: true });
    } catch (erro) {
      res.status(400).json({ erro: String(erro.message || erro) });
    }
  });
  app.post('/api/push/sair', (req, res) => {
    push.sair(String((req.body && req.body.endpoint) || ''));
    res.json({ ok: true });
  });
  app.post('/api/push/teste', async (req, res) => {
    const n = await push.enviar({ titulo: 'StonksHUB', corpo: 'Teste: as notificações chegam neste aparelho.', tag: 'teste', url: '/app/', conta: null, acoes: [], insistente: false }, { urgente: true });
    res.json({ ok: true, resultado: n ? `enviado para ${n} aparelho(s)` : 'nenhum aparelho inscrito' });
  });

  // Torre Eterna: ligar, andar alvo e minutos depois da virada.
  app.post('/api/contas/:id/torre', (req, res) => {
    try {
      res.json({ ok: true, torre: salvarTorre(req.params.id, req.body || {}) });
    } catch (erro) {
      res.status(400).json({ erro: String(erro.message || erro) });
    }
  });

  // Lives da Twitch e da Kick: configuração, login (na janela Lives do servidor) e mostrar a janela.
  app.post('/api/contas/:id/lives/:acao', async (req, res) => {
    try {
      res.json({ ok: true, resultado: await acaoLives(req.params.id, req.params.acao, req.body || {}) });
    } catch (erro) {
      res.status(400).json({ erro: String(erro.message || erro) });
    }
  });

  // Catálogo de extensões: versões no PC e baixar/atualizar da Chrome Web Store (só as do catálogo fixo).
  app.get('/api/extensoes', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, extensoes: extensoes ? extensoes.listar() : [] });
  });
  app.post('/api/extensoes/:nome/baixar', async (req, res) => {
    try {
      if (!extensoes) throw new Error('catálogo indisponível');
      const r = req.params.nome === 'todas' ? await extensoes.baixarTodas() : await extensoes.baixar(req.params.nome);
      res.json({ ok: true, resultado: r });
    } catch (erro) {
      res.status(400).json({ erro: String(erro.message || erro) });
    }
  });

  // Sniper do Mercado (Rotom): orçamento do dia, ligar/desligar, regras e radar.
  app.get('/api/contas/:id/sniper/catalogo', async (req, res) => {
    try {
      res.json({ ok: true, itens: await sniper.catalogo(req.params.id) });
    } catch (erro) {
      res.status(400).json({ erro: String(erro.message || erro) });
    }
  });
  app.post('/api/contas/:id/sniper/:acao', async (req, res) => {
    try {
      res.json({ ok: true, resultado: await sniper.acao(req.params.id, req.params.acao, req.body || {}) });
    } catch (erro) {
      res.status(400).json({ erro: String(erro.message || erro) });
    }
  });

  app.post('/api/contas/:id/:acao', async (req, res) => {
    try {
      const resultado = await executarAcao(req.params.id, req.params.acao);
      res.json({ ok: true, resultado });
    } catch (erro) {
      res.status(400).json({ erro: String(erro.message || erro) });
    }
  });

  // APK (TWA do Bubblewrap): o Android confere este arquivo para abrir o app sem a barra do navegador.
  // Fica em dados/assetlinks.json (gerado pelo Bubblewrap); sem ele, 404.
  app.get('/.well-known/assetlinks.json', (req, res) => {
    const arq = path.join(pastaDados, 'assetlinks.json');
    if (!fs.existsSync(arq)) return res.status(404).json([]);
    res.type('application/json').send(fs.readFileSync(arq, 'utf8'));
  });

  // Arquivos do painel (sem dados): podem abrir sem login, a página pede a senha.
  app.use(express.static(pastaPublica, { dotfiles: 'deny', index: 'index.html' }));

  // Erro sem detalhes (nada de caminho de pasta ou pilha para quem chega pelo túnel).
  // eslint-disable-next-line no-unused-vars
  app.use((erro, req, res, next) => {
    const status = erro && (erro.status || erro.statusCode);
    res.status(status >= 400 && status < 500 ? status : 500).json({ erro: status === 413 ? 'pedido grande demais' : status >= 400 && status < 500 ? 'pedido inválido' : 'erro interno' });
  });

  const { host = '127.0.0.1', porta = 8787 } = config.painel;
  const servidor = app.listen(porta, host, () => {
    console.log(`Painel em http://${host}:${porta}`);
  });
  servidor.on('error', (erro) => console.error(`Painel não subiu: ${erro.message}`));
  // Para a janela do painel aberta pelo próprio launcher (sem pedir a senha): uma sessão, só neste processo.
  servidor.novaSessao = () => sessoes.criar();
  servidor.endereco = `http://${host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host}:${porta}`;
  return servidor;
}
