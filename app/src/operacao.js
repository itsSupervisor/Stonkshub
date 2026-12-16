// Operação 24h: log em arquivo com rotação, monitor externo (Healthchecks.io ou parecido) e início com o sistema.
import fs from 'node:fs';
import path from 'node:path';
import { format } from 'node:util';

const TAMANHO_MAX = 5 * 1024 * 1024; // 5 MB por arquivo
const ARQUIVOS_GUARDADOS = 3; // launcher.log + launcher.1.log .. launcher.3.log

// Esconde a senha do painel e cookies, se algum dia aparecerem numa linha de log.
export function limparLinha(texto, segredos = []) {
  let t = String(texto);
  for (const s of segredos) if (s && String(s).length >= 6) t = t.split(String(s)).join('***');
  return t.replace(/sessao=[a-f0-9]{16,}/gi, 'sessao=***');
}

// Linhas que só enchem o disco: o rastreador de anúncio do site barrado (milhares por dia, sem utilidade).
export function ehRuido(texto) {
  return /Failed to load URL: https?:\/\/(www\.)?facebook\.com\/tr\b/.test(String(texto));
}

export class Log {
  constructor(pasta, segredos = []) {
    this.pasta = pasta;
    this.segredos = segredos;
    fs.mkdirSync(pasta, { recursive: true });
    this.arquivo = path.join(pasta, 'launcher.log');
  }

  girar() {
    try {
      if (fs.statSync(this.arquivo).size < TAMANHO_MAX) return;
    } catch {
      return;
    }
    for (let i = ARQUIVOS_GUARDADOS; i >= 1; i--) {
      const de = i === 1 ? this.arquivo : path.join(this.pasta, `launcher.${i - 1}.log`);
      const para = path.join(this.pasta, `launcher.${i}.log`);
      try {
        if (fs.existsSync(de)) fs.renameSync(de, para);
      } catch {
        /* arquivo em uso: tenta de novo na próxima linha */
      }
    }
  }

  escrever(nivel, ...partes) {
    if (ehRuido(format(...partes))) return;
    const linha = `${new Date().toISOString()} ${nivel} ${limparLinha(format(...partes), this.segredos).replace(/\s*\n\s*/g, ' ⏎ ')}\n`;
    try {
      this.girar();
      fs.appendFileSync(this.arquivo, linha);
    } catch {
      /* disco cheio ou sem permissão: não derruba o launcher */
    }
  }

  // Copia console.log/warn/error para o arquivo (sem deixar de mostrar no terminal).
  capturarConsole() {
    for (const [metodo, nivel] of [['log', 'INFO'], ['info', 'INFO'], ['warn', 'AVISO'], ['error', 'ERRO']]) {
      const original = console[metodo].bind(console);
      console[metodo] = (...a) => {
        this.escrever(nivel, ...a);
        original(...a);
      };
    }
    process.on('uncaughtException', (e) => this.escrever('ERRO', 'exceção não tratada:', e && e.stack ? e.stack : e));
    process.on('unhandledRejection', (e) => this.escrever('ERRO', 'promessa rejeitada:', e && e.stack ? e.stack : e));
  }
}

// Monitor externo: um "estou vivo" a cada N minutos. Se o servidor cair, o serviço de fora avisa (e-mail/Telegram).
// Só manda um GET para a URL do próprio usuário; nada do jogo nem das contas vai junto.
export function validarMonitor(m) {
  if (!m || !m.url) return null;
  if (!/^https:\/\/[^\s/]+\/\S+$/.test(m.url)) throw new Error('config.json: "monitor.url" precisa ser https (ex.: https://hc-ping.com/<seu-uuid>).');
  const minutos = Math.max(1, Math.min(60, Number(m.minutos) || 5));
  return { url: m.url.replace(/\/+$/, ''), minutos };
}

export function iniciarMonitor(monitor, { contasJogando, registrar }) {
  if (!monitor) return null;
  const pingar = async (sufixo = '') => {
    try {
      const r = await fetch(monitor.url + sufixo, { method: 'GET', signal: AbortSignal.timeout(10_000) });
      if (!r.ok) registrar(`monitor externo respondeu ${r.status}`);
    } catch (erro) {
      registrar(`monitor externo inacessível (${erro.message || erro})`);
    }
  };
  pingar('/start');
  // Com nenhuma conta jogando, manda /fail: o monitor avisa mesmo com o servidor ligado.
  return setInterval(() => pingar(contasJogando() > 0 ? '' : '/fail'), monitor.minutos * 60_000);
}

// Início junto com o sistema: Windows e macOS pelo próprio Electron; Linux por um atalho em ~/.config/autostart
// (o padrão XDG que GNOME, KDE, XFCE e os outros seguem).
export function arquivoAutostartLinux(env = process.env) {
  const base = env.XDG_CONFIG_HOME || path.join(env.HOME || '', '.config');
  return path.join(base, 'autostart', 'stonkshub.desktop');
}

// Exec= do .desktop: argumento com espaço ou caractere especial vai entre aspas, com \ " ` $ escapados.
export function desktopAutostartLinux({ exe, args = [] }) {
  const aspas = (s) => (/^[\w./:=+-]+$/.test(s) ? s : `"${String(s).replace(/[\\"`$]/g, (c) => '\\' + c)}"`);
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=StonksHUB',
    'Comment=Launcher de jogos',
    `Exec=${[exe, ...args].map(aspas).join(' ')}`,
    'X-GNOME-Autostart-enabled=true',
    'Terminal=false',
    '',
  ].join('\n');
}

export function configurarInicioAutomatico(app, ligado, minimizado = false) {
  if (process.platform === 'linux') {
    const arquivo = arquivoAutostartLinux();
    if (!ligado) {
      fs.rmSync(arquivo, { force: true });
      return 'não abre junto com o sistema';
    }
    // No AppImage o caminho certo é o do arquivo .AppImage (APPIMAGE), não o da pasta montada temporária.
    const exe = process.env.APPIMAGE || process.execPath;
    const args = [...(app.isPackaged ? [] : [app.getAppPath()]), ...(minimizado ? ['--oculto'] : [])];
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, desktopAutostartLinux({ exe, args }));
    return 'abre junto com o sistema';
  }
  const opcoes = { openAtLogin: !!ligado, args: minimizado ? ['--oculto'] : [] };
  if (!app.isPackaged) {
    // Rodando com "npx electron .": abre o electron.exe apontando para a pasta do app.
    opcoes.path = process.execPath;
    opcoes.args = [app.getAppPath(), ...opcoes.args];
  }
  app.setLoginItemSettings(opcoes);
  return ligado ? 'abre junto com o sistema' : 'não abre junto com o sistema';
}

// Túnel da Cloudflare aberto pelo próprio launcher (o cloudflared sem administrador não vira serviço do Windows).
// Leva só o painel (127.0.0.1:8787) para o domínio com o Access; o jogo nunca passa por ele.
export function validarTunel(t, env = process.env) {
  if (!t || !t.nome) return null;
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/i.test(t.nome)) throw new Error('config.json: "tunel.nome" só com letras, números e hífen.');
  const exe = t.exe || path.join(env.LOCALAPPDATA || '', 'cloudflared', 'cloudflared.exe');
  const configuracao = t.config || path.join(env.USERPROFILE || env.HOME || '', '.cloudflared', 'config.yml');
  return { nome: t.nome, exe, configuracao };
}

export class Tunel {
  constructor(tunel, registrar = () => {}) {
    this.tunel = tunel;
    this.registrar = registrar;
    this.processo = null;
    this.parando = false;
    this.conectado = false;
    this.espera = 10_000;
  }

  async iniciar() {
    if (!this.tunel || this.processo || this.parando) return;
    if (!fs.existsSync(this.tunel.exe)) return this.registrar(`túnel: não achei o cloudflared em ${this.tunel.exe}`);
    if (!fs.existsSync(this.tunel.configuracao)) return this.registrar(`túnel: não achei ${this.tunel.configuracao}`);
    const { spawn } = await import('node:child_process');
    const p = spawn(this.tunel.exe, ['tunnel', '--no-autoupdate', '--config', this.tunel.configuracao, 'run', this.tunel.nome], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    this.processo = p;
    let resto = '';
    p.stderr.on('data', (d) => {
      resto += d.toString();
      const linhas = resto.split(/\r?\n/);
      resto = linhas.pop();
      for (const l of linhas) {
        if (/Registered tunnel connection/i.test(l)) {
          if (!this.conectado) this.registrar('túnel da Cloudflare conectado');
          this.conectado = true;
          this.espera = 10_000;
        } else if (/\bERR\b/.test(l)) this.registrar(`túnel: ${l.replace(/^\S+\s+ERR\s+/, '').slice(0, 300)}`);
      }
    });
    p.on('error', (erro) => this.registrar(`túnel: ${erro.message}`));
    p.on('exit', (codigo) => {
      this.processo = null;
      this.conectado = false;
      if (this.parando) return;
      this.registrar(`túnel caiu (código ${codigo}); tentando de novo em ${Math.round(this.espera / 1000)} s`);
      setTimeout(() => this.iniciar(), this.espera);
      this.espera = Math.min(this.espera * 2, 5 * 60_000);
    });
  }

  encerrar() {
    this.parando = true;
    if (this.processo) this.processo.kill();
  }
}
