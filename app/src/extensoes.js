// Catálogo de extensões: o launcher baixa cada uma direto da Chrome Web Store (o pacote oficial do autor),
// confere a assinatura do autor e o id fixado aqui, e descompacta em dados/extensoes/<nome>.
// O código das extensões não vai no repositório nem passa pelo hub: cada PC baixa da loja.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const CATALOGO = [
  {
    nome: 'hunt',
    id: 'mhnplloljgchpfpcpbhmcokmnefodjnh',
    titulo: '/hunt for PokeIdle',
    descricao: 'Mostra onde caçar: as melhores hunts por XP/h e ouro/h. A automação upar × farmar usa o ranking dela.',
  },
  {
    nome: 'rotom',
    id: 'olccbpdjdkbfgondiiaicmlifhbcggmk',
    titulo: 'Rotom Sniper',
    descricao: 'Sniper do Mercado da Comunidade, com radar de Shiny, P5 e Nota. O Sniper do painel usa ela.',
  },
  {
    nome: 'radar',
    id: 'kklmlmnggdbakmamlphdiabbkoliokbk',
    titulo: 'Radar de Mercado',
    descricao: 'Avalia os anúncios do Mercado, alertas, reabastecer e tempo para o nível.',
  },
];

export const paginaLoja = (id) => `https://chromewebstore.google.com/detail/${id}`;
export const urlPacote = (id, versaoChrome) =>
  `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${encodeURIComponent(versaoChrome)}` +
  `&acceptformat=crx3&x=${encodeURIComponent(`id=${id}&installsource=ondemand&uc`)}`;

const MAX_PACOTE = 25 * 1024 * 1024;
const MAX_ARQUIVOS = 3000;
const MAX_DESCOMPACTADO = 80 * 1024 * 1024;

// Id de extensão do Chrome: os 16 primeiros bytes do SHA-256 da chave pública, cada meio byte vira uma letra de a a p.
export function idDaChave(chaveDer) {
  const h = crypto.createHash('sha256').update(chaveDer).digest('hex').slice(0, 32);
  return [...h].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

// Protobuf mínimo: só o que o cabeçalho CRX3 usa (varint e bytes).
function lerCampos(buf) {
  const campos = [];
  let i = 0;
  const varint = () => {
    let v = 0;
    let mult = 1;
    for (let n = 0; n < 10; n++) {
      if (i >= buf.length) throw new Error('pacote corrompido');
      const b = buf[i++];
      v += (b & 0x7f) * mult;
      if (!(b & 0x80)) return v;
      mult *= 128;
    }
    throw new Error('pacote corrompido');
  };
  while (i < buf.length) {
    const chave = varint();
    const campo = Math.floor(chave / 8);
    const tipo = chave % 8;
    if (tipo === 0) campos.push({ campo, valor: varint() });
    else if (tipo === 2) {
      const n = varint();
      if (i + n > buf.length) throw new Error('pacote corrompido');
      campos.push({ campo, valor: buf.subarray(i, i + n) });
      i += n;
    } else if (tipo === 5) i += 4;
    else if (tipo === 1) i += 8;
    else throw new Error('pacote corrompido');
  }
  return campos;
}

// CRX3: "Cr24", versão 3, tamanho do cabeçalho, cabeçalho (protobuf), zip. Confere que o pacote foi assinado
// pela chave cujo id é `idEsperado` (a do autor na loja). Devolve { zip, chave } (chave pública em DER).
export function abrirCrx(buf, idEsperado) {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'Cr24') throw new Error('não é um pacote de extensão');
  if (buf.readUInt32LE(4) !== 3) throw new Error('formato de pacote não suportado');
  const tam = buf.readUInt32LE(8);
  if (12 + tam > buf.length) throw new Error('pacote corrompido');
  const cabecalho = buf.subarray(12, 12 + tam);
  const zip = buf.subarray(12 + tam);
  const campos = lerCampos(cabecalho);
  const assinado = campos.find((c) => c.campo === 10000);
  if (!assinado || !Buffer.isBuffer(assinado.valor)) throw new Error('pacote sem assinatura');
  const idCampo = lerCampos(assinado.valor).find((c) => c.campo === 1);
  if (!idCampo || !Buffer.isBuffer(idCampo.valor) || idCampo.valor.length !== 16) throw new Error('pacote sem id');
  const id = [...idCampo.valor.toString('hex')].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
  if (id !== idEsperado) throw new Error('o pacote não é desta extensão');

  const tamAssinado = Buffer.alloc(4);
  tamAssinado.writeUInt32LE(assinado.valor.length);
  const mensagem = Buffer.concat([Buffer.from('CRX3 SignedData\x00', 'latin1'), tamAssinado, assinado.valor, zip]);
  for (const prova of campos.filter((c) => c.campo === 2 && Buffer.isBuffer(c.valor))) {
    const p = lerCampos(prova.valor);
    const chave = p.find((c) => c.campo === 1);
    const assinatura = p.find((c) => c.campo === 2);
    if (!chave || !assinatura || !Buffer.isBuffer(chave.valor) || !Buffer.isBuffer(assinatura.valor)) continue;
    if (idDaChave(chave.valor) !== idEsperado) continue;
    let ok = false;
    try {
      ok = crypto.verify('sha256', mensagem, { key: chave.valor, format: 'der', type: 'spki' }, assinatura.valor);
    } catch {}
    if (ok) return { zip, chave: Buffer.from(chave.valor) };
    throw new Error('assinatura do autor não confere');
  }
  throw new Error('pacote sem a assinatura do autor');
}

// Nome de arquivo do zip seguro para gravar: relativo, sem "..", sem unidade nem caracteres estranhos.
export function caminhoSeguro(nome) {
  const n = String(nome).replace(/\\/g, '/');
  if (!n || n.length > 260 || n.startsWith('/') || /^[a-z]:/i.test(n) || /[\x00-\x1f<>:"|?*]/.test(n)) return null;
  const partes = n.split('/').filter((p) => p !== '' && p !== '.');
  if (!partes.length || partes.some((p) => p === '..' || /[. ]$/.test(p))) return null;
  return partes.join('/');
}

// Zip mínimo (diretório central; métodos guardado e deflate). Devolve [{ nome, dados }].
export function lerZip(zip) {
  let fim = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      fim = i;
      break;
    }
  }
  if (fim < 0) throw new Error('zip corrompido');
  const total = zip.readUInt16LE(fim + 10);
  let p = zip.readUInt32LE(fim + 16);
  if (total > MAX_ARQUIVOS) throw new Error('arquivos demais no pacote');
  const saida = [];
  let soma = 0;
  for (let k = 0; k < total; k++) {
    if (p + 46 > zip.length || zip.readUInt32LE(p) !== 0x02014b50) throw new Error('zip corrompido');
    const metodo = zip.readUInt16LE(p + 10);
    const comp = zip.readUInt32LE(p + 20);
    const real = zip.readUInt32LE(p + 24);
    const nl = zip.readUInt16LE(p + 28);
    const el = zip.readUInt16LE(p + 30);
    const cl = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const nome = zip.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + el + cl;
    if (nome.endsWith('/')) continue;
    if (comp === 0xffffffff || real === 0xffffffff || local === 0xffffffff) throw new Error('zip64 não suportado');
    const seguro = caminhoSeguro(nome);
    if (!seguro) throw new Error(`nome de arquivo recusado no pacote: ${nome.slice(0, 80)}`);
    soma += real;
    if (soma > MAX_DESCOMPACTADO) throw new Error('pacote grande demais');
    if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) throw new Error('zip corrompido');
    const ini = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    if (ini + comp > zip.length) throw new Error('zip corrompido');
    const bruto = zip.subarray(ini, ini + comp);
    let dados;
    if (metodo === 0) dados = Buffer.from(bruto);
    else if (metodo === 8) dados = zlib.inflateRawSync(bruto, { maxOutputLength: Math.max(real, 1) });
    else throw new Error('compressão não suportada no pacote');
    if (dados.length !== real) throw new Error('zip corrompido');
    saida.push({ nome: seguro, dados });
  }
  return saida;
}

// Versão instalada numa pasta (ou null).
export function versaoEm(pasta) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(pasta, 'manifest.json'), 'utf8'));
    return typeof m.version === 'string' ? m.version.slice(0, 20) : null;
  } catch {
    return null;
  }
}

// Instala os arquivos do pacote em `destino` trocando a pasta inteira (só troca se tudo foi gravado).
// Mantém o id da loja: se o manifest não trouxer "key", grava a chave do autor (o storage das extensões é por id).
export function gravarExtensao(arquivos, chave, destino) {
  const manifestArq = arquivos.find((a) => a.nome === 'manifest.json');
  if (!manifestArq) throw new Error('pacote sem manifest.json');
  const manifest = JSON.parse(manifestArq.dados.toString('utf8').replace(/^﻿/, ''));
  if (!manifest.key) {
    manifest.key = chave.toString('base64');
    manifestArq.dados = Buffer.from(JSON.stringify(manifest, null, 2));
  }
  const novo = `${destino}.novo`;
  const velho = `${destino}.velho`;
  fs.rmSync(novo, { recursive: true, force: true });
  for (const a of arquivos) {
    const alvo = path.join(novo, ...a.nome.split('/'));
    if (!alvo.startsWith(novo + path.sep)) throw new Error('caminho recusado');
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.writeFileSync(alvo, a.dados);
  }
  fs.rmSync(velho, { recursive: true, force: true });
  if (fs.existsSync(destino)) fs.renameSync(destino, velho);
  fs.renameSync(novo, destino);
  fs.rmSync(velho, { recursive: true, force: true });
  return String(manifest.version || '').slice(0, 20);
}

// Baixa da loja. `buscar` = fetch (no Electron, o net.fetch da sessão; nos testes, um falso).
export async function baixarPacote(id, versaoChrome, buscar = fetch) {
  const r = await buscar(urlPacote(id, versaoChrome), { redirect: 'follow', signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`a loja respondeu ${r.status}`);
  const final = new URL(r.url || 'https://clients2.google.com/');
  if (final.protocol !== 'https:' || !/(^|\.)(google\.com|googleusercontent\.com|gvt1\.com)$/.test(final.hostname)) {
    throw new Error('a loja mandou para um endereço inesperado');
  }
  const tam = Number(r.headers.get('content-length') || 0);
  if (tam > MAX_PACOTE) throw new Error('pacote grande demais');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_PACOTE) throw new Error('pacote grande demais');
  return buf;
}

// O catálogo do PC: onde cada extensão está e qual versão. Pasta baixada (dados) vale mais que a do app.
export class Extensoes {
  constructor({ pastaDados, pastaApp, versaoChrome, buscar, registrar = () => {} }) {
    this.pasta = path.join(pastaDados, 'extensoes');
    this.pastaApp = pastaApp;
    this.versaoChrome = versaoChrome;
    this.buscar = buscar;
    this.registrar = registrar;
    this.baixando = new Set();
  }
  pastaDe(nome) {
    const baixada = path.join(this.pasta, nome);
    if (versaoEm(baixada)) return baixada;
    return path.join(this.pastaApp, nome);
  }
  listar() {
    return CATALOGO.map((e) => {
      const baixada = versaoEm(path.join(this.pasta, e.nome));
      const doApp = versaoEm(path.join(this.pastaApp, e.nome));
      return { ...e, loja: paginaLoja(e.id), versao: baixada || doApp, origem: baixada ? 'loja' : doApp ? 'pasta do app' : null, baixando: this.baixando.has(e.nome) };
    });
  }
  async baixar(nome) {
    const e = CATALOGO.find((x) => x.nome === nome);
    if (!e) throw new Error('extensão fora do catálogo');
    if (this.baixando.has(nome)) throw new Error('já está baixando');
    this.baixando.add(nome);
    try {
      const pacote = await baixarPacote(e.id, this.versaoChrome, this.buscar);
      const { zip, chave } = abrirCrx(pacote, e.id);
      fs.mkdirSync(this.pasta, { recursive: true });
      const versao = gravarExtensao(lerZip(zip), chave, path.join(this.pasta, e.nome));
      this.registrar(`extensão baixada da Chrome Web Store: ${e.titulo} ${versao}`);
      return { nome, versao };
    } finally {
      this.baixando.delete(nome);
    }
  }
  // Na abertura: baixa as que a conta usa e ainda não existem em lugar nenhum (PC novo já sai jogando).
  async garantir(nomes) {
    for (const nome of new Set(nomes)) {
      if (!CATALOGO.some((e) => e.nome === nome) || versaoEm(this.pastaDe(nome))) continue;
      try {
        await this.baixar(nome);
      } catch (erro) {
        this.registrar(`não consegui baixar a extensão ${nome}: ${erro.message || erro}`);
      }
    }
  }
  async baixarTodas() {
    const r = [];
    for (const e of CATALOGO) {
      try {
        r.push(await this.baixar(e.nome));
      } catch (erro) {
        r.push({ nome: e.nome, erro: String(erro.message || erro) });
      }
    }
    return r;
  }
}
