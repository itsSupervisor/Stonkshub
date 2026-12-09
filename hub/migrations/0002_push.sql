-- Notificações no celular pelo hub: a inscrição de push de cada aparelho (endereço do serviço de push e as chaves
-- públicas do aparelho). O aviso em si chega aqui já cifrado pelo PC para o aparelho: o hub só assina e repassa.
CREATE TABLE push (
  endpoint TEXT PRIMARY KEY,
  usuario TEXT NOT NULL,
  sessao TEXT,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  aparelho TEXT,
  criado INTEGER NOT NULL
);
CREATE INDEX push_usuario ON push(usuario);
CREATE INDEX push_sessao ON push(sessao);
