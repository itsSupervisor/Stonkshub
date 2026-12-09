// Gera o QR e o "copia e cola" do Pix do "Apoie o dev". A chave Pix é pública por natureza (é o que se mostra para receber).
// Uso (na pasta app): node scripts/gerar-pix.mjs <chave> [nome] [cidade]
// Depois: cd ../hub && npx wrangler deploy
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { brCode } from '../src/pix.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA = path.join(RAIZ, 'public', 'apoio');
const [chave, nome, cidade] = process.argv.slice(2);
if (!chave) {
  console.error('Uso: node scripts/gerar-pix.mjs <chave> [nome] [cidade]');
  process.exit(1);
}
const copiaECola = brCode({ chave, nome, cidade });
fs.mkdirSync(PASTA, { recursive: true });
fs.writeFileSync(path.join(PASTA, 'pix.svg'), await QRCode.toString(copiaECola, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }));
fs.writeFileSync(path.join(PASTA, 'pix.json'), JSON.stringify({ copiaECola, qr: '/apoio/pix.svg' }, null, 2) + '\n');
console.log('Pix pronto em public/apoio/ (pix.svg e pix.json). Confira lendo o QR no app do seu banco antes de publicar.');
