import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarPerfis, adicionarJogo, adicionarPerfil, adicionarConta, removerConta, removerPerfil, renomear, definirImagem, imagemValida, exemploIntocado, primeiroPerfil } from '../src/perfis.js';
import { MAX_CONTAS } from '../src/config.js';

const base = () => ({ jogos: [{ id: 'pokeidle', nome: 'PokeIdle', url: 'https://pokeidle.io/app', automacao: true, extensoes: [] }], contas: [{ id: 'conta1', nome: 'Principal', jogo: 'pokeidle' }] });

test('config antigo ganha um perfil por jogo e as contas entram nele', () => {
  const c = normalizarPerfis(base());
  assert.equal(c.perfis.length, 1);
  assert.equal(c.contas[0].perfil, c.perfis[0].id);
  assert.equal(c.contas[0].jogo, 'pokeidle');
  assert.ok(exemploIntocado(c));
});

test('adicionar conta respeita o máximo de contas', () => {
  let c = normalizarPerfis(base());
  const p = c.perfis[0].id;
  for (let i = 1; i < MAX_CONTAS; i++) c = adicionarConta(c, { perfil: p, nome: `C${i}` }).config;
  assert.equal(c.contas.length, MAX_CONTAS);
  assert.throws(() => adicionarConta(c, { perfil: p, nome: 'demais' }));
  assert.ok(!exemploIntocado(c));
});

test('jogo novo só com https; perfil novo usa o jogo', () => {
  const c = normalizarPerfis(base());
  assert.throws(() => adicionarJogo(c, { nome: 'X', url: 'http://x.com' }));
  const r = adicionarJogo(c, { nome: 'Outro', url: 'https://outro.com' });
  const r2 = adicionarPerfil(r.config, { nome: 'Segundo', jogo: r.jogo });
  assert.equal(r2.config.perfis.length, 2);
  assert.equal(r2.perfil.jogo, r.jogo);
});

test('não apaga perfil com contas nem o último', () => {
  const c = normalizarPerfis(base());
  assert.throws(() => removerPerfil(c, c.perfis[0].id));
  const sem = removerConta(c, 'conta1');
  assert.throws(() => removerPerfil(sem, sem.perfis[0].id));
});

test('primeiro perfil reaproveita o exemplo e renomear limpa o nome', () => {
  const c = primeiroPerfil(normalizarPerfis(base()), { jogo: 'pokeidle', perfilNome: 'Meu', contaNome: '  Conta 1  ' });
  assert.equal(c.contas.length, 1);
  assert.equal(c.contas[0].nome, 'Conta 1');
  assert.equal(c.perfis[0].nome, 'Meu');
  const r = renomear(c, 'conta', 'conta1', 'Nova');
  assert.equal(r.contas[0].nome, 'Nova');
});

test('imagem do perfil: só imagem pequena; voltar ao foguete tira a imagem', () => {
  const c = normalizarPerfis(base());
  const id = c.perfis[0].id;
  const img = 'data:image/webp;base64,UklGRiIAAABXRUJQ';
  assert.ok(imagemValida(img));
  assert.ok(!imagemValida('data:image/svg+xml;base64,PHN2Zz4='));
  assert.ok(!imagemValida('javascript:alert(1)'));
  assert.ok(!imagemValida('data:image/png;base64,' + 'A'.repeat(200_000)));
  const comImg = normalizarPerfis(definirImagem(c, id, { imagem: img }));
  assert.equal(comImg.perfis[0].imagem, img);
  const semImg = normalizarPerfis(definirImagem(comImg, id, { variante: 3 }));
  assert.equal(semImg.perfis[0].imagem, undefined);
  assert.equal(semImg.perfis[0].variante, 3);
  assert.throws(() => definirImagem(c, id, { imagem: 'data:text/html;base64,AAAA' }));
});
