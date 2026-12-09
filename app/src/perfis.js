// Perfis e contas (funções puras, sem Electron, para testar). Cada perfil aponta para um jogo e tem as suas contas.
// O limite de contas é do launcher inteiro (MAX_CONTAS, pelos Termos do PokeIdle), somando todos os perfis.
import { MAX_CONTAS } from './config.js';

export const MAX_PERFIS = 6;
export const VARIANTES = 6; // cores do foguete de cada perfil
export const BORDAS_DOCK = ['esquerda', 'direita', 'cima', 'baixo'];
const ID = /^[a-z0-9_-]{1,32}$/i;

export function nomeLimpo(nome, padrao) {
  const s = String(nome ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
  return s || padrao;
}

function slug(t) {
  return String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
}

function novoId(usados, base) {
  if (!usados.includes(base)) return base;
  for (let i = 2; ; i++) if (!usados.includes(`${base}${i}`)) return `${base}${i}`;
}

// Configs antigos (sem "perfis"): um perfil por jogo, o primeiro chamado "Principal". Conta sem perfil válido vai
// para o perfil do jogo dela. O jogo da conta é sempre o do perfil.
export function normalizarPerfis(config) {
  const c = structuredClone(config);
  c.contas = Array.isArray(c.contas) ? c.contas : [];
  const jogos = Array.isArray(c.jogos) ? c.jogos : [];
  let perfis = (Array.isArray(c.perfis) ? c.perfis : []).filter((p) => p && ID.test(p.id || '') && jogos.some((j) => j.id === p.jogo));
  perfis = perfis.filter((p, i) => perfis.findIndex((x) => x.id === p.id) === i);
  for (const conta of c.contas) {
    let p = perfis.find((x) => x.id === conta.perfil);
    if (!p) {
      p = perfis.find((x) => x.jogo === conta.jogo);
      if (!p) {
        const jogo = jogos.find((j) => j.id === conta.jogo);
        const primeiro = perfis.length === 0;
        p = { id: novoId(perfis.map((x) => x.id), primeiro ? 'principal' : slug(jogo ? jogo.nome : 'perfil') || 'perfil'), nome: primeiro ? 'Principal' : (jogo && jogo.nome) || 'Perfil', jogo: conta.jogo, variante: perfis.length };
        perfis.push(p);
      }
    }
    conta.perfil = p.id;
    conta.jogo = p.jogo;
  }
  c.perfis = perfis.map((p, i) => ({
    id: p.id,
    nome: nomeLimpo(p.nome, 'Perfil'),
    jogo: p.jogo,
    variante: Number.isInteger(p.variante) ? ((p.variante % VARIANTES) + VARIANTES) % VARIANTES : i % VARIANTES,
    ...(imagemValida(p.imagem) ? { imagem: p.imagem } : {}),
  }));
  return c;
}

// Imagem própria do perfil (no círculo do painel): uma imagem pequena já reduzida pela página (até ~150 KB).
export const MAX_IMAGEM = 150_000;
export const imagemValida = (s) => typeof s === 'string' && s.length <= MAX_IMAGEM && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(s);

// Troca o círculo do perfil: um dos foguetes (variante) ou uma imagem própria.
export function definirImagem(config, id, { variante, imagem } = {}) {
  const p = config.perfis.find((x) => x.id === id);
  if (!p) throw new Error('Perfil não encontrado.');
  let novo;
  if (imagem != null) {
    if (!imagemValida(imagem)) throw new Error('Imagem inválida ou grande demais (use PNG, JPG ou WebP).');
    novo = { ...p, imagem };
  } else {
    const v = Number(variante);
    if (!Number.isInteger(v) || v < 0 || v >= VARIANTES) throw new Error('Foguete inválido.');
    const { imagem: _fora, ...resto } = p;
    novo = { ...resto, variante: v };
  }
  return { ...config, perfis: config.perfis.map((x) => (x.id === id ? novo : x)) };
}

// Jogo novo a partir de um endereço https (sem automação nem extensões: o launcher só abre a página).
export function adicionarJogo(config, { nome, url }) {
  let u;
  try {
    u = new URL(String(url || '').trim());
  } catch {
    throw new Error('Endereço inválido. Cole o endereço completo do jogo, começando com https://');
  }
  if (u.protocol !== 'https:') throw new Error('Use um endereço que começa com https://');
  if (u.username || u.password) throw new Error('O endereço não pode ter usuário ou senha.');
  const existente = config.jogos.find((j) => j.url === u.href);
  if (existente) return { config, jogo: existente.id };
  const n = nomeLimpo(nome, u.hostname.replace(/^www\./, ''));
  const id = novoId(config.jogos.map((j) => j.id), slug(n) || 'jogo');
  const jogo = { id, nome: n, url: u.href, automacao: false, extensoes: [] };
  return { config: { ...config, jogos: [...config.jogos, jogo] }, jogo: id };
}

export function adicionarPerfil(config, { nome, jogo }) {
  if (!config.jogos.some((j) => j.id === jogo)) throw new Error('Jogo não encontrado.');
  if (config.perfis.length >= MAX_PERFIS) throw new Error(`No máximo ${MAX_PERFIS} perfis.`);
  const n = nomeLimpo(nome, `Perfil ${config.perfis.length + 1}`);
  const id = novoId(config.perfis.map((p) => p.id), slug(n) || 'perfil');
  const usadas = config.perfis.map((p) => p.variante);
  const livre = [...Array(VARIANTES).keys()].find((v) => !usadas.includes(v));
  const perfil = { id, nome: n, jogo, variante: livre ?? config.perfis.length % VARIANTES };
  return { config: { ...config, perfis: [...config.perfis, perfil] }, perfil };
}

export function adicionarConta(config, { perfil, nome }) {
  const p = config.perfis.find((x) => x.id === perfil);
  if (!p) throw new Error('Perfil não encontrado.');
  if (config.contas.length >= MAX_CONTAS) throw new Error(`No máximo ${MAX_CONTAS} contas no total. Os Termos do PokeIdle banem quem passa disso.`);
  const usados = config.contas.map((c) => c.id);
  let i = 1;
  while (usados.includes(`conta${i}`)) i++;
  const doPerfil = config.contas.filter((c) => c.perfil === p.id).length;
  const conta = { id: `conta${i}`, nome: nomeLimpo(nome, `Conta ${doPerfil + 1}`), jogo: p.jogo, perfil: p.id };
  return { config: { ...config, contas: [...config.contas, conta] }, conta };
}

export function removerConta(config, id) {
  if (!config.contas.some((c) => c.id === id)) throw new Error('Conta não encontrada.');
  return { ...config, contas: config.contas.filter((c) => c.id !== id) };
}

export function removerPerfil(config, id) {
  if (!config.perfis.some((p) => p.id === id)) throw new Error('Perfil não encontrado.');
  if (config.contas.some((c) => c.perfil === id)) throw new Error('Remova as contas deste perfil antes de apagar o perfil.');
  if (config.perfis.length <= 1) throw new Error('Precisa ficar pelo menos um perfil.');
  return { ...config, perfis: config.perfis.filter((p) => p.id !== id) };
}

export function renomear(config, tipo, id, nome) {
  const lista = tipo === 'perfil' ? 'perfis' : 'contas';
  const item = config[lista].find((x) => x.id === id);
  if (!item) throw new Error(tipo === 'perfil' ? 'Perfil não encontrado.' : 'Conta não encontrada.');
  const n = nomeLimpo(nome, item.nome);
  return { ...config, [lista]: config[lista].map((x) => (x.id === id ? { ...x, nome: n } : x)) };
}

// Primeira abertura: o config de exemplo traz um perfil e uma conta prontos ("Principal", PokeIdle) que ainda não
// foram usados. As boas-vindas aproveitam esse lugar em vez de criar outro (assim o id e a sessão continuam).
export function exemploIntocado(config) {
  return config.contas.length === 1 && config.contas[0].id === 'conta1' && config.contas[0].nome === 'Principal' && config.perfis.length === 1;
}

export function primeiroPerfil(config, { jogo, perfilNome, contaNome }) {
  if (!config.jogos.some((j) => j.id === jogo)) throw new Error('Jogo não encontrado.');
  const pn = nomeLimpo(perfilNome, 'Principal');
  const cn = nomeLimpo(contaNome, 'Conta 1');
  if (exemploIntocado(config)) {
    const p = config.perfis[0];
    return {
      ...config,
      perfis: [{ ...p, nome: pn, jogo }],
      contas: [{ ...config.contas[0], nome: cn, jogo, perfil: p.id }],
    };
  }
  if (config.contas.length) throw new Error('Este launcher já tem contas.');
  const r1 = adicionarPerfil({ ...config, perfis: [] }, { nome: pn, jogo });
  return adicionarConta(r1.config, { perfil: r1.perfil.id, nome: cn }).config;
}
