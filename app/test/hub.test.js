import test from 'node:test';
import assert from 'node:assert/strict';
import { pedidoPermitido, validarHub, HUB_PADRAO } from '../src/hub.js';
import { pedidoInterno } from '../src/painel.js';

test('pelo hub só passa a API do painel, sem login/logout por senha', () => {
  assert.equal(pedidoPermitido({ metodo: 'GET', caminho: '/api/estado' }), true);
  assert.equal(pedidoPermitido({ metodo: 'POST', caminho: '/api/contas/c1/pausar' }), true);
  assert.equal(pedidoPermitido({ metodo: 'GET', caminho: '/api/contas/c1/areas?regiao=Kanto' }), true);
  assert.equal(pedidoPermitido({ metodo: 'POST', caminho: '/api/login' }), false);
  assert.equal(pedidoPermitido({ metodo: 'POST', caminho: '/api/logout' }), false);
  assert.equal(pedidoPermitido({ metodo: 'GET', caminho: '/api/../config.json' }), false);
  assert.equal(pedidoPermitido({ metodo: 'GET', caminho: '/index.html' }), false);
  assert.equal(pedidoPermitido({ metodo: 'DELETE', caminho: '/api/estado' }), false);
  assert.equal(pedidoPermitido({ metodo: 'GET', caminho: 'http://outro/api/x' }), false);
  assert.equal(pedidoPermitido(null), false);
});

test('endereço do hub: https, ou http só no próprio PC', () => {
  assert.equal(validarHub(undefined).url, HUB_PADRAO);
  assert.equal(validarHub({ url: 'https://stonkshub.com.br/' }).url, 'https://stonkshub.com.br');
  assert.equal(validarHub({ url: 'http://127.0.0.1:8790' }).url, 'http://127.0.0.1:8790');
  assert.throws(() => validarHub({ url: 'http://stonkshub.com.br' }));
  assert.throws(() => validarHub({ url: 'javascript:alert(1)' }));
});

test('pedido interno: segredo certo, vindo do próprio PC e nunca pelo túnel', () => {
  const s = 'a'.repeat(64);
  const req = (h, ip = '127.0.0.1') => ({ headers: h, socket: { remoteAddress: ip } });
  assert.equal(pedidoInterno(req({ 'x-interno': s }), s), true);
  assert.equal(pedidoInterno(req({ 'x-interno': s }, '::ffff:127.0.0.1'), s), true);
  assert.equal(pedidoInterno(req({ 'x-interno': 'b'.repeat(64) }), s), false);
  assert.equal(pedidoInterno(req({ 'x-interno': s }, '192.168.0.9'), s), false);
  assert.equal(pedidoInterno(req({ 'x-interno': s, 'cf-ray': '1' }), s), false);
  assert.equal(pedidoInterno(req({}), s), false);
  assert.equal(pedidoInterno(req({ 'x-interno': '' }), ''), false);
});

// ---- travas da varredura de segurança ----
import { Repetidos } from '../src/hub.js';
import { hostPermitido, Tentativas } from '../src/painel.js';
import { endpointPermitido } from '../src/push.js';
import { navegacaoPermitida } from '../src/blindagem.js';

test('caminho com pontos codificados não escapa de /api', () => {
  for (const c of ['/api/%2e%2e/api/login', '/api/.%2e/x', '/api/../login', '/api//login', '/api/%2E%2E/x', '/api/a%2fb', '/api/login', '/api/logout'])
    assert.equal(pedidoPermitido({ metodo: 'POST', caminho: c }), false, c);
  assert.equal(pedidoPermitido({ metodo: 'GET', caminho: '/api/estado' }), true);
  assert.equal(pedidoPermitido({ metodo: 'GET', caminho: '/api/contas/c1/areas?regiao=kanto' }), true);
});

test('pedido repetido ou velho é recusado', () => {
  const r = new Repetidos(60_000);
  const n = 'A'.repeat(22);
  assert.equal(r.aceitar(n, 1_000_000, 1_000_000), true);
  assert.equal(r.aceitar(n, 1_000_000, 1_000_500), false);
  assert.equal(r.aceitar('B'.repeat(22), 1_000_000, 1_100_000), false);
  assert.equal(r.aceitar('curto', 1_000_000, 1_000_000), false);
});

test('Host: IP e localhost passam, domínio estranho não (DNS rebinding)', () => {
  assert.equal(hostPermitido('127.0.0.1:8787'), true);
  assert.equal(hostPermitido('localhost:8787'), true);
  assert.equal(hostPermitido('192.168.0.10:8787'), true);
  assert.equal(hostPermitido('[::1]:8787'), true);
  assert.equal(hostPermitido('ataque.example.com:8787'), false);
  assert.equal(hostPermitido('painel.meusite.com', ['painel.meusite.com']), true);
  assert.equal(hostPermitido(''), false);
});

test('senha errada tranca só o aparelho que errou, com espera que dobra', () => {
  const t = new Tentativas(3, 1000);
  for (let i = 0; i < 3; i++) t.errou('atacante', 0);
  assert.equal(t.bloqueado('atacante', 10), true);
  assert.equal(t.bloqueado('dono', 10), false);
  assert.equal(t.bloqueado('atacante', 1001), false);
  for (let i = 0; i < 3; i++) t.errou('atacante', 1001);
  assert.equal(t.bloqueado('atacante', 1001 + 1500), true, 'segunda vez espera o dobro');
});

test('push só para serviços conhecidos', () => {
  assert.equal(endpointPermitido('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(endpointPermitido('https://web.push.apple.com/xyz'), true);
  assert.equal(endpointPermitido('https://127.0.0.1:8787/api/x'), false);
  assert.equal(endpointPermitido('https://fcm.googleapis.com.evil.com/x'), false);
  assert.equal(endpointPermitido('http://fcm.googleapis.com/x'), false);
});

test('janelas do launcher não saem da interface; páginas web só http(s)', () => {
  const ui = 'file:///C:/app/src/ui/';
  assert.equal(navegacaoPermitida('file:///C:/app/src/ui/shell.html', 'https://ataque.com', ui), false);
  assert.equal(navegacaoPermitida('file:///C:/app/src/ui/shell.html', 'file:///C:/app/src/ui/celular.html', ui), true);
  assert.equal(navegacaoPermitida('https://jogo.com', 'search-ms:query=x', ui), false);
  assert.equal(navegacaoPermitida('https://jogo.com', 'ms-settings:', ui), false);
  assert.equal(navegacaoPermitida('https://jogo.com', 'https://accounts.google.com', ui), true);
});

// ---- anúncios da vitrine ----
import { lerFicha, tipoImagem, nomeArquivo } from '../src/anuncio.js';

test('ficha da extensão vira os 4 dados básicos', () => {
  const t = ['# Charizard — ficha do PokeIdle', 'Espécie: Charizard', 'Shiny: sim', 'Nível: 50', 'Potência: P5', 'Qualidade: 1.579', 'IV somado: 151', 'Nota da Calculadora: 8.4'].join('\n');
  const { ficha, faltam } = lerFicha(t);
  assert.deepEqual(faltam, []);
  assert.deepEqual(ficha, { especie: 'Charizard', shiny: true, nivel: 50, nota: 8.4, iv: 151, qualidade: 1.579, potencia: 5 });
  assert.equal(lerFicha('Espécie: Gengar\nNível: 10').faltam.join(), 'nota,iv,qualidade,potencia');
  assert.equal(lerFicha('Qualidade: 1,62\nEspécie: X').ficha.qualidade, 1.62);
});

test('imagem do anúncio: só PNG/JPG/WebP/GIF de verdade', () => {
  assert.equal(tipoImagem(Buffer.from('89504e470d0a1a0a0000000d', 'hex')), 'png');
  assert.equal(tipoImagem(Buffer.from('ffd8ffe000104a4649460001', 'hex')), 'jpg');
  assert.equal(tipoImagem(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'webp');
  assert.equal(tipoImagem(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')), null);
  assert.equal(tipoImagem(Buffer.from('<html><script>')), null);
  assert.equal(nomeArquivo('Mr. Mime Ação', 'png', 'ab12cd'), 'mr-mime-acao-ab12cd.png');
});

// ---- Pix do "Apoie o dev" ----
import { crc16, brCode, validarChave } from '../src/pix.js';

test('Pix copia e cola: CRC e formato do Banco Central', () => {
  assert.equal(crc16('123456789'), '29B1');
  // exemplo do manual do BR Code (BCB)
  const corpo = '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304';
  assert.equal(crc16(corpo), '1D3D');
  const c = brCode({ chave: '123E4567-E12B-12D1-A456-426655440000', nome: 'João Ação', cidade: 'São Paulo', mensagem: '' });
  assert.match(c, /^00020126580014br\.gov\.bcb\.pix0136123e4567-e12b-12d1-a456-426655440000520400005303986/);
  assert.ok(c.includes('5909JOAO ACAO6009SAO PAULO'));
  assert.equal(c.slice(-4), crc16(c.slice(0, -4)));
  assert.throws(() => validarChave('não é chave'));
});
