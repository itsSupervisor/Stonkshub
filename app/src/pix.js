// Pix "copia e cola" (BR Code estático do Banco Central) para o "Apoie o dev". Sem valor fixo: quem apoia escolhe.

// CRC16-CCITT (polinômio 0x1021, começa em 0xFFFF), como pede o BR Code.
export function crc16(texto) {
  let crc = 0xffff;
  for (const b of Buffer.from(texto, 'utf8')) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const campo = (id, valor) => {
  const v = String(valor);
  if (Buffer.byteLength(v, 'utf8') > 99) throw new Error(`campo ${id} grande demais`);
  return id + String(Buffer.byteLength(v, 'utf8')).padStart(2, '0') + v;
};
// Nome e cidade no BR Code: só letras sem acento, números e espaço.
const limpo = (s, max) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, '').trim().toUpperCase().slice(0, max);

// Chave aleatória (EVP) é um UUID; aceita também e-mail, telefone (+55...) e CPF/CNPJ só com números.
export function validarChave(chave) {
  const c = String(chave || '').trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c)) return c.toLowerCase();
  if (/^[^\s@]{1,64}@[^\s@]{1,77}$/.test(c)) return c.toLowerCase();
  if (/^\+55\d{10,11}$/.test(c) || /^\d{11}$|^\d{14}$/.test(c)) return c;
  throw new Error('chave Pix inválida (use a chave aleatória, e-mail, +55 com DDD, CPF ou CNPJ só com números)');
}

export function brCode({ chave, nome = 'STONKSHUB', cidade = 'BRASIL', mensagem = 'Apoio StonksHUB' }) {
  const conta = campo('00', 'br.gov.bcb.pix') + campo('01', validarChave(chave)) + (mensagem ? campo('02', String(mensagem).slice(0, 40)) : '');
  const corpo =
    campo('00', '01') +
    campo('26', conta) +
    campo('52', '0000') +
    campo('53', '986') +
    campo('58', 'BR') +
    campo('59', limpo(nome, 25) || 'STONKSHUB') +
    campo('60', limpo(cidade, 15) || 'BRASIL') +
    campo('62', campo('05', '***')) +
    '6304';
  return corpo + crc16(corpo);
}
