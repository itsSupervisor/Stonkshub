// Coloca um anúncio pago na vitrine do topo do Início.
// Uso (na pasta app):
//   node scripts/novo-anuncio.mjs --ficha ficha.txt --imagem foto.png --preco "1.200 Gemas" [--link https://...] [--ate 2026-12-31]
// A ficha é o texto copiado da extensão Radar ou do "Copiar p/ ChatGPT" do jogo: o script tira dela os 4 dados
// básicos (Nota, IV somado, Qualidade, Potência), mais espécie, nível e shiny. Depois: cd ../hub && npx wrangler deploy
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerFicha, tipoImagem, nomeArquivo, MAX_IMAGEM, MAX_ANUNCIOS } from '../src/anuncio.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA = path.join(RAIZ, 'public', 'anuncios');
const ARQ = path.join(PASTA, 'anuncios.json');

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const sair = (msg) => {
  console.error('Erro: ' + msg);
  process.exit(1);
};

if (!args.ficha || !args.imagem || !args.preco) sair('use --ficha <arquivo.txt> --imagem <foto> --preco "<texto>" [--link https://...] [--ate AAAA-MM-DD]');
const { ficha, faltam } = lerFicha(fs.readFileSync(args.ficha, 'utf8'));
if (faltam.length) sair(`a ficha não tem: ${faltam.join(', ')}. Peça a ficha completa ao anunciante.`);

const img = fs.readFileSync(args.imagem);
if (img.length > MAX_IMAGEM) sair(`imagem com ${Math.round(img.length / 1024)} KB; o máximo é ${MAX_IMAGEM / 1024} KB.`);
const tipo = tipoImagem(img);
if (!tipo) sair('a imagem tem que ser PNG, JPG, WebP ou GIF (SVG não é aceito).');
if (args.link && !/^https:\/\/[^\s]{4,300}$/.test(args.link)) sair('o link tem que começar com https://');
if (args.ate && !/^\d{4}-\d{2}-\d{2}$/.test(args.ate)) sair('--ate no formato AAAA-MM-DD');

const dados = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
// O primeiro anúncio pago tira os exemplos.
dados.pokemon = (dados.pokemon || []).filter((p) => p.destaque !== 'Exemplo');
if (dados.pokemon.length >= MAX_ANUNCIOS) sair(`a vitrine já tem ${MAX_ANUNCIOS} anúncios. Tire um antes.`);

const nome = nomeArquivo(ficha.especie, tipo, crypto.randomBytes(3).toString('hex'));
fs.writeFileSync(path.join(PASTA, 'img', nome), img);
const anuncio = {
  nome: ficha.especie,
  imagem: `/anuncios/img/${nome}`,
  nivel: ficha.nivel,
  nota: ficha.nota,
  iv: ficha.iv,
  qualidade: ficha.qualidade,
  potencia: ficha.potencia,
  ...(ficha.shiny ? { destaque: 'Shiny' } : {}),
  preco: String(args.preco).slice(0, 30),
  ...(args.link ? { link: args.link } : {}),
  ...(args.ate ? { ate: args.ate } : {}),
};
dados.pokemon.push(anuncio);
fs.writeFileSync(ARQ, JSON.stringify(dados, null, 2) + '\n');
console.log('Anúncio adicionado:', JSON.stringify(anuncio));
console.log(`Vitrine com ${dados.pokemon.length} anúncio(s). Publique: cd ../hub && npx wrangler deploy`);
