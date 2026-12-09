import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validarSkin, lerArquivoSkin, escreverArquivoSkin, lerImagem, paraTela, Skins, SKINS_PRONTAS, FORMATO, CORES } from '../src/skins.js';

// PNG de 1x1 de verdade.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const pngUrl = `data:image/png;base64,${PNG.toString('base64')}`;

test('skin: só cores #rrggbb; o que vier errado vira a cor padrão', () => {
  const s = validarSkin({ nome: 'Teste', cores: { fundo: '#ABCDEF', barra: 'red', texto: 'url(javascript:alert(1))', borda: '#12345' } });
  assert.equal(s.cores.fundo, '#abcdef');
  assert.equal(s.cores.barra, '#0c0b0a');
  assert.equal(s.cores.texto, '#f3eee6');
  assert.equal(s.cores.borda, '#2b2723');
  assert.deepEqual(Object.keys(s.cores), Object.keys(CORES));
});

test('skin: números presos na faixa, texto sem < > nem controle, nome obrigatório', () => {
  const s = validarSkin({ nome: '  <b>Minha</b>\n skin  ', autor: 'x'.repeat(80), moldura: 999, cantos: -5, escurecer: '40' });
  assert.equal(s.nome, 'bMinha/b skin');
  assert.equal(s.autor.length, 40);
  assert.equal(s.moldura, 24);
  assert.equal(s.cantos, 0);
  assert.equal(s.escurecer, 40);
  assert.throws(() => validarSkin({ nome: '   ' }), /nome/);
  assert.throws(() => validarSkin(null), /inválida/);
  assert.throws(() => validarSkin({ nome: 'a', formato: 'outra-coisa' }), /não é uma skin/);
});

test('imagem: aceita PNG de verdade; recusa SVG, HTML disfarçado e tipo trocado', () => {
  assert.equal(lerImagem(pngUrl), pngUrl);
  // diz que é JPEG, mas os bytes são PNG: sai como PNG (o tipo real vem dos bytes)
  assert.equal(lerImagem(`data:image/jpeg;base64,${PNG.toString('base64')}`), pngUrl);
  assert.equal(lerImagem(null), null);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  assert.throws(() => lerImagem(`data:image/svg+xml;base64,${svg}`), /inválida/);
  assert.throws(() => lerImagem(`data:image/png;base64,${svg}`), /não é PNG/);
  assert.throws(() => lerImagem('https://exemplo.com/x.png'), /inválida/);
  assert.throws(() => lerImagem(`data:image/png;base64,${Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]).toString('base64')}`), /grande demais/);
});

test('arquivo .stonkskin: ida e volta; recusa JSON qualquer', () => {
  const arq = escreverArquivoSkin({ nome: 'Ida', cores: { destaque: '#ff00aa' }, moldura: 8, imagem: pngUrl });
  const s = lerArquivoSkin(Buffer.from(arq));
  assert.equal(s.formato, FORMATO);
  assert.equal(s.cores.destaque, '#ff00aa');
  assert.equal(s.moldura, 8);
  assert.equal(s.imagem, pngUrl);
  assert.throws(() => lerArquivoSkin(Buffer.from('{"nome":"x"}')), /não é uma skin/);
  assert.throws(() => lerArquivoSkin(Buffer.from('não é json')), /JSON inválido/);
  const t = paraTela(s);
  assert.deepEqual(Object.keys(t).sort(), ['avatares', 'cantos', 'cores', 'enfeite', 'escurecer', 'estilo', 'fonte', 'imagem', 'logo', 'moldura']);
});

test('Skins: prontas não mudam nem somem; as suas salvam, importam e apagam', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-'));
  const sk = new Skins(pasta);
  assert.equal(sk.listar().length, SKINS_PRONTAS.length);
  assert.equal(sk.achar('nao-existe').id, 'padrao');
  const id = sk.salvar({ nome: 'Ação Total!', cores: { fundo: '#000000' } });
  assert.match(id, /^acao-total-[0-9a-f]{6}$/);
  assert.equal(sk.achar(id).cores.fundo, '#000000');
  sk.salvar({ nome: 'Ação Total 2', cores: {} }, id);
  assert.equal(sk.achar(id).nome, 'Ação Total 2');
  assert.throws(() => sk.salvar({ nome: 'x' }, 'padrao'), /pronta/);
  assert.throws(() => sk.salvar({ nome: 'x' }, '../fora'), /pronta/);
  assert.throws(() => sk.apagar('pixel'), /pronta/);
  const imp = sk.importar(Buffer.from(escreverArquivoSkin({ nome: 'De fora' })));
  assert.equal(sk.minhas().length, 2);
  sk.apagar(imp);
  sk.apagar(id);
  assert.equal(sk.minhas().length, 0);
  // arquivo estragado na pasta é ignorado, não derruba a lista
  fs.writeFileSync(path.join(pasta, 'skins', 'quebrada.stonkskin'), '{');
  assert.equal(sk.listar().length, SKINS_PRONTAS.length);
  fs.rmSync(pasta, { recursive: true, force: true });
});

test('skin com estilo: só estilo, fonte e enfeite da lista; o resto vira o padrão', async () => {
  const { ESTILOS, FONTES, ENFEITES } = await import('../src/skins.js');
  const s = validarSkin({ nome: 'Pixel', estilo: 'pixel', fonte: 'fantasia', enfeite: 'coracoes' });
  assert.deepEqual([s.estilo, s.fonte, s.enfeite], ['pixel', 'fantasia', 'coracoes']);
  const ruim = validarSkin({ nome: 'x', estilo: 'url(x)', fonte: '__proto__', enfeite: { a: 1 } });
  assert.deepEqual([ruim.estilo, ruim.fonte, ruim.enfeite], ['liso', 'moderna', 'nenhum']);
  for (const p of SKINS_PRONTAS) {
    const v = validarSkin(p);
    assert.ok(Object.hasOwn(ESTILOS, v.estilo) && Object.hasOwn(FONTES, v.fonte) && Object.hasOwn(ENFEITES, v.enfeite), p.id);
  }
  assert.ok(['pixel', 'rosinha', 'sombrio'].every((id) => SKINS_PRONTAS.some((p) => p.id === id)));
});

test('logo e avatares próprios: imagens de verdade, até 512 KB cada, no máximo 4 avatares', async () => {
  const { MAX_IMAGEM_PEQUENA } = await import('../src/skins.js');
  const s = validarSkin({ nome: 'Minha', logo: pngUrl, avatares: [pngUrl, null, pngUrl, pngUrl, pngUrl, pngUrl] });
  assert.equal(s.logo, pngUrl);
  assert.deepEqual(s.avatares, [pngUrl, null, pngUrl, pngUrl]);
  assert.deepEqual(validarSkin({ nome: 'x' }).avatares, [null, null, null, null]);
  const grande = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGEM_PEQUENA)]);
  assert.throws(() => validarSkin({ nome: 'x', logo: `data:image/png;base64,${grande.toString('base64')}` }), /grande demais/);
  assert.throws(() => validarSkin({ nome: 'x', avatares: ['data:image/svg+xml;base64,PHN2Zz4='] }), /inválida/);
  const t = paraTela(s);
  assert.equal(t.avatares.length, 4);
});
