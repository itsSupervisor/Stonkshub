-- StonksHUB · contas do hub. Nada de dado do jogo fica aqui: o hub só repassa mensagens cifradas.
CREATE TABLE usuarios (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  criado INTEGER NOT NULL,
  totp_segredo TEXT,
  totp_ativo INTEGER NOT NULL DEFAULT 0,
  totp_passo INTEGER NOT NULL DEFAULT 0,
  recuperacao TEXT
);
CREATE TABLE codigos (email TEXT PRIMARY KEY, hash TEXT NOT NULL, expira INTEGER NOT NULL, tentativas INTEGER NOT NULL DEFAULT 0);
CREATE TABLE desafios (hash TEXT PRIMARY KEY, usuario TEXT NOT NULL, expira INTEGER NOT NULL, tentativas INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sessoes (hash TEXT PRIMARY KEY, usuario TEXT NOT NULL, aparelho TEXT, criado INTEGER NOT NULL, visto INTEGER NOT NULL, expira INTEGER NOT NULL);
CREATE INDEX sessoes_usuario ON sessoes(usuario);
CREATE TABLE pcs (id TEXT PRIMARY KEY, usuario TEXT NOT NULL, nome TEXT, token_hash TEXT UNIQUE NOT NULL, criado INTEGER NOT NULL, visto INTEGER);
CREATE INDEX pcs_usuario ON pcs(usuario);
CREATE TABLE vinculos (hash TEXT PRIMARY KEY, usuario TEXT NOT NULL, expira INTEGER NOT NULL);
CREATE TABLE limites (chave TEXT PRIMARY KEY, n INTEGER NOT NULL, janela INTEGER NOT NULL);
