// Skins do launcher: cores da barra e da moldura, imagem de fundo, espaço e cantos em volta das contas.
// Uma skin é só DADOS (um arquivo .stonkskin em JSON): nada de CSS nem script de quem fez. Assim dá para
// baixar e trocar skins de qualquer pessoa sem risco: o launcher só aceita cores #rrggbb, números em faixa
// e uma imagem PNG/JPG/WebP/GIF conferida pelos primeiros bytes (SVG não, porque SVG pode ter script).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tipoImagem } from './anuncio.js';

export const FORMATO = 'stonkshub-skin';
export const MAX_IMAGEM_SKIN = 2 * 1024 * 1024;
// Logo e avatares das contas: imagens pequenas, cada uma até 512 KB.
export const MAX_IMAGEM_PEQUENA = 512 * 1024;
export const MAX_AVATARES = 4;
// Arquivo .stonkskin inteiro: fundo + logo + 4 avatares, em base64, com folga para o JSON.
export const MAX_ARQUIVO_SKIN = Math.ceil((MAX_IMAGEM_SKIN + (MAX_AVATARES + 1) * MAX_IMAGEM_PEQUENA) * 1.4) + 64 * 1024;
export const MAX_SKINS = 30;

// O que cada cor pinta (o editor mostra estes rótulos).
export const CORES = {
  fundo: 'Fundo da janela (atrás das contas)',
  barra: 'Barra de cima',
  cartao: 'Cartões das contas',
  borda: 'Bordas e botões',
  texto: 'Texto',
  fraco: 'Texto de apoio',
  destaque: 'Destaque (conta em foco, botão ativo)',
  verde: 'Jogando',
  amarelo: 'Precisa de você',
  vermelho: 'Caída ou parada',
};

// Padrão: Ônix e champanhe (design do StonksHUB).
// Estilo, fonte e enfeite: só valores desta lista (o launcher tem o CSS de cada um; a skin só escolhe).
export const ESTILOS = { liso: 'Liso', pixel: 'Pixel 2D', fofo: 'Fofo', sombrio: 'Dark fantasy' };
export const FONTES = { moderna: 'Moderna', pixel: 'Pixel', fantasia: 'Fantasia (serifada)', fofa: 'Arredondada' };
export const ENFEITES = { nenhum: 'Nenhum', pixels: 'Quadradinhos', coracoes: 'Corações', estrelas: 'Estrelas', runas: 'Runas', brasas: 'Brasas' };
const daLista = (v, lista, padrao) => (typeof v === 'string' && Object.hasOwn(lista, v) ? v : padrao);

const PADRAO = {
  fundo: '#0c0b0a', barra: '#0c0b0a', cartao: '#161412', borda: '#2b2723', texto: '#f3eee6', fraco: '#a39a8c',
  destaque: '#c2a063', verde: '#6fcf97', amarelo: '#f0a04a', vermelho: '#f0776c',
};
export const SKINS_PRONTAS = [
  { id: 'padrao', nome: 'Ônix', autor: 'StonksHUB', cores: PADRAO, moldura: 16, cantos: 12 },
  {
    id: 'pixel', nome: 'Pixel 2D', autor: 'StonksHUB', moldura: 14, cantos: 0, estilo: 'pixel', fonte: 'pixel', enfeite: 'pixels',
    cores: { fundo: '#1a1c2c', barra: '#262b44', cartao: '#333c57', borda: '#566c86', texto: '#f4f4f4', fraco: '#94b0c2', destaque: '#ffcd75', verde: '#38b764', amarelo: '#ef7d57', vermelho: '#b13e53' },
  },
  {
    id: 'rosinha', nome: 'Rosinha', autor: 'StonksHUB', moldura: 16, cantos: 20, estilo: 'fofo', fonte: 'fofa', enfeite: 'coracoes',
    cores: { fundo: '#ffe4ef', barra: '#ffd6e7', cartao: '#fff6fa', borda: '#f5a9c9', texto: '#5a2140', fraco: '#a65a80', destaque: '#ff5fa2', verde: '#2fa86e', amarelo: '#e8892f', vermelho: '#e0435a' },
  },
  {
    id: 'sombrio', nome: 'Dark Fantasy', autor: 'StonksHUB', moldura: 14, cantos: 4, estilo: 'sombrio', fonte: 'fantasia', enfeite: 'runas',
    cores: { fundo: '#0b0910', barra: '#100c16', cartao: '#16101e', borda: '#3b2948', texto: '#ece2d0', fraco: '#a3909f', destaque: '#c0392b', verde: '#7cb26e', amarelo: '#d9a441', vermelho: '#e0524d' },
  },
];

const cor = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
const inteiro = (v, min, max, padrao) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : padrao;
};
const texto = (v, max) => String(v ?? '').replace(/[\x00-\x1f<>]/g, '').trim().slice(0, max);

// Imagem de fundo em data URL: só os quatro tipos conferidos pelos bytes, até 2 MB.
export function lerImagem(dataUrl, max = MAX_IMAGEM_SKIN) {
  if (dataUrl == null || dataUrl === '') return null;
  const m = /^data:image\/(png|jpeg|webp|gif);base64,([a-z0-9+/=]+)$/i.exec(String(dataUrl));
  if (!m) throw new Error('imagem da skin inválida (use PNG, JPG, WebP ou GIF)');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > max) throw new Error(`imagem da skin grande demais (máximo ${max >= 1024 * 1024 ? `${max / 1024 / 1024} MB` : `${max / 1024} KB`})`);
  const tipo = tipoImagem(buf);
  if (!tipo) throw new Error('o arquivo da imagem não é PNG, JPG, WebP nem GIF');
  const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[tipo];
  return `data:${mime};base64,${buf.toString('base64')}`;
}

// Confere e normaliza uma skin vinda de fora. Cor faltando ou errada vira a do padrão; o resto é ignorado.
export function validarSkin(bruto) {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) throw new Error('skin inválida');
  if (bruto.formato != null && bruto.formato !== FORMATO) throw new Error('este arquivo não é uma skin do StonksHUB');
  const nome = texto(bruto.nome, 40);
  if (!nome) throw new Error('a skin precisa de um nome');
  const cores = {};
  for (const k of Object.keys(CORES)) cores[k] = cor(bruto.cores && bruto.cores[k]) || PADRAO[k];
  return {
    formato: FORMATO,
    versao: 3,
    nome,
    autor: texto(bruto.autor, 40),
    cores,
    moldura: inteiro(bruto.moldura, 0, 24, 0),
    cantos: inteiro(bruto.cantos, 0, 20, 0),
    escurecer: inteiro(bruto.escurecer, 0, 90, 0), // % de escuro por cima da imagem
    imagem: lerImagem(bruto.imagem),
    estilo: daLista(bruto.estilo, ESTILOS, 'liso'),
    fonte: daLista(bruto.fonte, FONTES, 'moderna'),
    enfeite: daLista(bruto.enfeite, ENFEITES, 'nenhum'),
    logo: lerImagem(bruto.logo, MAX_IMAGEM_PEQUENA),
    // Uma imagem por conta (1ª, 2ª, 3ª e 4ª da tela); vazio = o número ou o desenho do estilo.
    avatares: Array.from({ length: MAX_AVATARES }, (_, i) => lerImagem(Array.isArray(bruto.avatares) ? bruto.avatares[i] : null, MAX_IMAGEM_PEQUENA)),
  };
}

// Arquivo .stonkskin (o que a pessoa baixa ou compartilha).
export function lerArquivoSkin(buf) {
  if (!Buffer.isBuffer(buf) || buf.length > MAX_ARQUIVO_SKIN) throw new Error('arquivo de skin grande demais');
  let j;
  try {
    j = JSON.parse(buf.toString('utf8').replace(/^﻿/, ''));
  } catch {
    throw new Error('o arquivo não é uma skin (JSON inválido)');
  }
  if (j.formato !== FORMATO) throw new Error('este arquivo não é uma skin do StonksHUB');
  return validarSkin(j);
}
export const escreverArquivoSkin = (skin) => JSON.stringify(validarSkin(skin), null, 2);

// O que a barra recebe: só variáveis CSS com cor e números, e a imagem em data URL.
export function paraTela(skin) {
  const s = validarSkin(skin);
  return { cores: s.cores, moldura: s.moldura, cantos: s.cantos, escurecer: s.escurecer, imagem: s.imagem, estilo: s.estilo, fonte: s.fonte, enfeite: s.enfeite, logo: s.logo, avatares: s.avatares };
}

// Skins da pessoa, em dados/skins/<id>.stonkskin.
export class Skins {
  constructor(pastaDados) {
    this.pasta = path.join(pastaDados, 'skins');
  }
  idValido(id) {
    return typeof id === 'string' && /^[a-z0-9-]{1,40}$/.test(id);
  }
  minhas() {
    let nomes = [];
    try {
      nomes = fs.readdirSync(this.pasta).filter((n) => n.endsWith('.stonkskin'));
    } catch {}
    const r = [];
    for (const n of nomes.slice(0, MAX_SKINS)) {
      try {
        const s = lerArquivoSkin(fs.readFileSync(path.join(this.pasta, n)));
        r.push({ ...s, id: n.replace(/\.stonkskin$/, ''), minha: true });
      } catch {}
    }
    return r;
  }
  listar() {
    return [...SKINS_PRONTAS.map((s) => ({ ...validarSkin(s), id: s.id, minha: false })), ...this.minhas()];
  }
  achar(id) {
    return this.listar().find((s) => s.id === id) || this.listar()[0];
  }
  salvar(skin, id) {
    const s = validarSkin(skin);
    if (id != null && (!this.idValido(id) || SKINS_PRONTAS.some((p) => p.id === id))) throw new Error('não dá para mudar uma skin pronta; salve como nova');
    if (id == null && this.minhas().length >= MAX_SKINS) throw new Error(`no máximo ${MAX_SKINS} skins guardadas`);
    const novoId = id || `${s.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'skin'}-${crypto.randomBytes(3).toString('hex')}`;
    fs.mkdirSync(this.pasta, { recursive: true });
    fs.writeFileSync(path.join(this.pasta, `${novoId}.stonkskin`), escreverArquivoSkin(s));
    return novoId;
  }
  importar(buf) {
    return this.salvar(lerArquivoSkin(buf));
  }
  apagar(id) {
    if (!this.idValido(id) || SKINS_PRONTAS.some((p) => p.id === id)) throw new Error('skin pronta não pode ser apagada');
    fs.rmSync(path.join(this.pasta, `${id}.stonkskin`), { force: true });
  }
}
