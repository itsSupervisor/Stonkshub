import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { abrirCrx, lerZip, caminhoSeguro, idDaChave, gravarExtensao, urlPacote, Extensoes, CATALOGO } from '../src/extensoes.js';

// ---- ajudantes: zip, protobuf e CRX3 mínimos para montar pacotes de teste ----
function zipDe(arquivos) {
  const locais = [];
  const centrais = [];
  let pos = 0;
  for (const { nome, dados, deflate } of arquivos) {
    const n = Buffer.from(nome);
    const corpo = deflate ? zlib.deflateRawSync(dados) : dados;
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0);
    l.writeUInt16LE(deflate ? 8 : 0, 8);
    l.writeUInt32LE(corpo.length, 18);
    l.writeUInt32LE(dados.length, 22);
    l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(corpo.length, 20);
    c.writeUInt32LE(dados.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(pos, 42);
    locais.push(l, n, corpo);
    centrais.push(c, n);
    pos += 30 + n.length + corpo.length;
  }
  const dir = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(arquivos.length, 8);
  fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(dir.length, 12);
  fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...locais, dir, fim]);
}
const varint = (n) => {
  const b = [];
  while (n > 127) {
    b.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  b.push(n);
  return Buffer.from(b);
};
const campo = (num, bytes) => Buffer.concat([varint(num * 8 + 2), varint(bytes.length), bytes]);
const novaChave = () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { der: publicKey.export({ type: 'spki', format: 'der' }), privateKey };
};
const idBytes = (der) => crypto.createHash('sha256').update(der).digest().subarray(0, 16);

function crxDe(zip, chave, { assinarCom = chave, idDe = chave } = {}) {
  const assinado = campo(1, idBytes(idDe.der));
  const tam = Buffer.alloc(4);
  tam.writeUInt32LE(assinado.length);
  const msg = Buffer.concat([Buffer.from('CRX3 SignedData\x00', 'latin1'), tam, assinado, zip]);
  const assinatura = crypto.sign('sha256', msg, assinarCom.privateKey);
  const cab = Buffer.concat([campo(2, Buffer.concat([campo(1, chave.der), campo(2, assinatura)])), campo(10000, assinado)]);
  const h = Buffer.alloc(12);
  h.write('Cr24', 0, 'latin1');
  h.writeUInt32LE(3, 4);
  h.writeUInt32LE(cab.length, 8);
  return Buffer.concat([h, cab, zip]);
}

const autor = novaChave();
const ID = idDaChave(autor.der);
const manifest = Buffer.from(JSON.stringify({ name: 'Teste', version: '1.2.3', manifest_version: 3 }));
const zipBom = zipDe([
  { nome: 'manifest.json', dados: manifest },
  { nome: 'src/a.js', dados: Buffer.from('console.log(1)'.repeat(50)), deflate: true },
]);

test('id da extensão a partir da chave (o mesmo da Chrome Web Store)', () => {
  assert.match(ID, /^[a-p]{32}$/);
  // a /hunt: a chave do manifest dela dá o id da página da loja
  assert.equal(CATALOGO.find((e) => e.nome === 'hunt').id, 'mhnplloljgchpfpcpbhmcokmnefodjnh');
});

test('abrirCrx aceita o pacote assinado pelo autor e devolve o zip', () => {
  const { zip, chave } = abrirCrx(crxDe(zipBom, autor), ID);
  assert.deepEqual(zip, zipBom);
  assert.deepEqual(chave, autor.der);
});

test('abrirCrx recusa outro id, assinatura errada, zip mexido e formato estranho', () => {
  const outro = novaChave();
  assert.throws(() => abrirCrx(crxDe(zipBom, autor), idDaChave(outro.der)), /não é desta extensão/);
  assert.throws(() => abrirCrx(crxDe(zipBom, autor, { assinarCom: outro }), ID), /assinatura do autor não confere/);
  // pacote de outro autor que diz ter o id do autor certo: a chave dele não bate com o id
  assert.throws(() => abrirCrx(crxDe(zipBom, outro, { idDe: autor }), ID), /sem a assinatura do autor/);
  const mexido = Buffer.from(crxDe(zipBom, autor));
  mexido[mexido.length - 30] ^= 1;
  assert.throws(() => abrirCrx(mexido, ID), /assinatura do autor não confere/);
  assert.throws(() => abrirCrx(Buffer.from('PK\x03\x04qualquer coisa'), ID), /não é um pacote/);
});

test('lerZip lê guardado e deflate; recusa caminhos perigosos', () => {
  const arqs = lerZip(zipBom);
  assert.deepEqual(arqs.map((a) => a.nome), ['manifest.json', 'src/a.js']);
  assert.equal(arqs[1].dados.toString(), 'console.log(1)'.repeat(50));
  for (const ruim of ['../fora.js', '/abs.js', 'C:/win.js', 'a/../../b.js', 'a\\..\\..\\b.js', 'nul\x00.js']) {
    assert.throws(() => lerZip(zipDe([{ nome: ruim, dados: Buffer.from('x') }])), /recusado/, ruim);
  }
  assert.equal(caminhoSeguro('./a/./b.js'), 'a/b.js');
  assert.equal(caminhoSeguro('a/b.'), null);
});

test('gravarExtensao troca a pasta inteira e mantém o id (grava a key do autor)', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-'));
  const destino = path.join(raiz, 'teste');
  fs.mkdirSync(destino);
  fs.writeFileSync(path.join(destino, 'velho.js'), 'velho');
  assert.equal(gravarExtensao(lerZip(zipBom), autor.der, destino), '1.2.3');
  assert.ok(!fs.existsSync(path.join(destino, 'velho.js')));
  const m = JSON.parse(fs.readFileSync(path.join(destino, 'manifest.json'), 'utf8'));
  assert.equal(idDaChave(Buffer.from(m.key, 'base64')), ID);
  assert.deepEqual(fs.readdirSync(raiz), ['teste']);
  assert.throws(() => gravarExtensao([{ nome: 'a.js', dados: Buffer.from('') }], autor.der, destino), /sem manifest/);
  fs.rmSync(raiz, { recursive: true, force: true });
});

test('Extensoes: baixa só do catálogo, só da loja, e prefere a pasta baixada', async () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-'));
  const pastaApp = path.join(raiz, 'app');
  fs.mkdirSync(path.join(pastaApp, 'hunt'), { recursive: true });
  fs.writeFileSync(path.join(pastaApp, 'hunt', 'manifest.json'), '{"version":"0.9"}');
  const urls = [];
  const buscar = async (url) => {
    urls.push(url);
    return { ok: true, status: 200, url: 'https://clients2.googleusercontent.com/crx/x.crx', headers: new Headers(), arrayBuffer: async () => crxDe(zipBom, autor) };
  };
  const ex = new Extensoes({ pastaDados: path.join(raiz, 'dados'), pastaApp, versaoChrome: '140.0.1.2', buscar });
  assert.equal(ex.pastaDe('hunt'), path.join(pastaApp, 'hunt'));
  assert.equal(ex.listar().find((e) => e.nome === 'hunt').origem, 'pasta do app');
  await assert.rejects(ex.baixar('qualquer'), /fora do catálogo/);
  // o pacote falso não tem o id da /hunt: recusado, e nada é gravado
  await assert.rejects(ex.baixar('hunt'), /não é desta extensão/);
  assert.equal(ex.pastaDe('hunt'), path.join(pastaApp, 'hunt'));
  assert.ok(urls[0].startsWith('https://clients2.google.com/service/update2/crx?'));
  assert.ok(urls[0].includes(encodeURIComponent('id=mhnplloljgchpfpcpbhmcokmnefodjnh&')));

  const desvio = new Extensoes({
    pastaDados: path.join(raiz, 'dados'), pastaApp, versaoChrome: '1',
    buscar: async () => ({ ok: true, status: 200, url: 'https://exemplo.com/x.crx', headers: new Headers(), arrayBuffer: async () => Buffer.alloc(0) }),
  });
  await assert.rejects(desvio.baixar('rotom'), /endereço inesperado/);
  fs.rmSync(raiz, { recursive: true, force: true });
});

test('urlPacote pede o pacote CRX3 da extensão certa', () => {
  const u = new URL(urlPacote('abc', '140.0'));
  assert.equal(u.hostname, 'clients2.google.com');
  assert.equal(u.searchParams.get('x'), 'id=abc&installsource=ondemand&uc');
  assert.equal(u.searchParams.get('acceptformat'), 'crx3');
});
