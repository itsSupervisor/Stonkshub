// Anúncios da vitrine: lê a ficha do Pokémon (a da extensão Radar ou a do "Copiar p/ ChatGPT" do jogo)
// e confere a imagem que o anunciante mandou. Usado por scripts/novo-anuncio.mjs.

// Números da ficha vêm "à inglesa" (1.579 = um vírgula cinco sete nove); aceita vírgula também.
const decimal = (s) => {
  if (s == null) return null;
  const t = String(s).trim().replace(/\s/g, '');
  const v = Number(/,\d+$/.test(t) && !/\.\d+,/.test(t) ? t.replace(',', '.') : t.replace(/,/g, ''));
  return Number.isFinite(v) ? v : null;
};
const inteiro = (s) => {
  const v = parseInt(String(s ?? '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(v) ? v : null;
};

function campo(texto, ...rotulos) {
  for (const r of rotulos) {
    const m = new RegExp(`^\\s*[-*]?\\s*${r}\\s*[:=]\\s*(.+?)\\s*$`, 'im').exec(texto);
    if (m) return m[1];
  }
  return null;
}

// Os 4 dados básicos de todo Pokémon do Mercado (Nota, IV somado, Qualidade, Potência) + espécie, nível e shiny.
export function lerFicha(texto) {
  const t = String(texto || '').slice(0, 5000);
  const especie = (campo(t, 'Esp[eé]cie', 'Species', 'Pok[eé]mon') || (/^#\s*(.+?)\s*[—-]\s*ficha/im.exec(t) || [])[1] || '').trim();
  const shinyTxt = campo(t, 'Shiny');
  const ficha = {
    especie: especie.slice(0, 30),
    shiny: shinyTxt ? /^(sim|yes|true|s)\b/i.test(shinyTxt) : /\bshiny\b/i.test(especie),
    nivel: inteiro(campo(t, 'N[ií]vel', 'Level', 'Lv')),
    nota: decimal(campo(t, 'Nota da Calculadora', 'Nota', 'Score')),
    iv: inteiro(campo(t, 'IV somado', 'IV total', 'IVs? Total', 'IV')),
    qualidade: decimal(campo(t, 'Qualidade', 'Quality')),
    potencia: inteiro(campo(t, 'Pot[eê]ncia', 'Potency', 'Power')),
  };
  ficha.especie = ficha.especie.replace(/\s*\bshiny\b\s*/i, ' ').trim();
  const faltam = ['especie', 'nivel', 'nota', 'iv', 'qualidade', 'potencia'].filter((k) => ficha[k] == null || ficha[k] === '');
  return { ficha, faltam };
}

// Só imagem de verdade (pelos primeiros bytes, não pela extensão do nome): PNG, JPEG, WebP ou GIF. Nada de SVG.
export function tipoImagem(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  return null;
}

export const MAX_IMAGEM = 300 * 1024;
export const MAX_ANUNCIOS = 12;

export function nomeArquivo(especie, tipo, sufixo) {
  const base = String(especie || 'pokemon').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'pokemon';
  return `${base}-${sufixo}.${tipo}`;
}
