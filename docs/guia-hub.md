# StonksHUB · hub central (stonkshub.com.br)

O hub é o app que todos os jogadores abrem no celular ou no navegador. Cada jogador entra com o **próprio e-mail**:
digita o e-mail, recebe um código de 6 números e, se quiser, liga os **2 fatores** (app autenticador + 8 códigos de
recuperação). Os aparelhos ficam lembrados por 30 dias desde o último uso e podem ser desconectados pela aba **Mais → Conta**.

O launcher continua rodando no PC de cada jogador. O hub só **repassa mensagens cifradas** entre o celular e o PC.

## O que o hub vê e o que não vê

| Fica no hub (Cloudflare D1) | Nunca passa pelo hub em texto aberto |
|---|---|
| e-mail, data de criação da conta | contas do jogo, ouro, drops, estoque, avisos |
| segredo do 2 fatores e hashes dos códigos de recuperação | regras de automação, mercado, lives |
| aparelhos (tipo "Chrome no Android"), data de entrada e último uso | ações (devolver ao servidor, pausar, filtros) |
| nome e id dos PCs, quando foram vistos | a chave dos PCs |
| contadores contra abuso (IP e e-mail), apagados em 1 dia | senhas do jogo (o launcher nunca guarda) |

A chave de cada PC (AES-256) nasce no PC e vai para o celular **só pelo QR** que o launcher mostra (fica depois do `#`
no link, e o navegador nunca envia essa parte ao servidor). No celular ela é guardada como "não extraível": nem o próprio
site consegue ler os bytes de volta. O id do PC entra como dado autenticado: uma mensagem de um PC não abre como sendo de outro.

O dono do hub (você) consegue ver a lista de e-mails e PCs, mas **não consegue ler nada do jogo de ninguém**.

## Como um jogador usa

1. Abre **stonkshub.com.br/app** (ou "Entrar no painel" no site), digita o e-mail e o código que chegou.
2. Toca em **Gerar código** (aparece algo como `ABCD-EFGH`, vale 10 min e uma vez).
3. No launcher, clica em **Celular** e digita o código. O launcher mostra um QR.
4. Escaneia o QR com a câmera do celular. Pronto: o app mostra as contas daquele PC.
5. Outro aparelho (tablet, PC do trabalho): entra com o mesmo e-mail e escaneia o mesmo QR (botão **Celular** no launcher).

No iPhone, o app instalado na Tela de Início guarda os dados separado do Safari. Se o QR abrir no Safari,
use **"O QR abriu em outro app? Cole o link"** dentro do app instalado (o link está em "Copie o link" na janela Celular do launcher).

## Publicar (uma vez)

Pré-requisitos: a zona `stonkshub.com.br` **ativa** na Cloudflare (nameservers da Cloudflare no registro.br).

```powershell
cd hub
npm install
npx wrangler login                              # você autoriza no navegador
npx wrangler d1 create stonkshub                # copie o database_id para wrangler.jsonc
npx wrangler d1 migrations apply stonkshub --remote
npx wrangler secret put SEGREDO                 # cole um texto aleatório longo (assina os códigos do e-mail)
npx wrangler secret put RESEND_KEY              # a chave da Resend (você digita; não fica no código)
npx wrangler deploy
```

### E-mail (Resend)

1. Crie a conta em resend.com e adicione o domínio `stonkshub.com.br`.
2. A Resend mostra registros DNS (SPF, DKIM e, se quiser, DMARC): crie-os na Cloudflare em **DNS → Records**.
3. Quando o domínio ficar "Verified", crie uma API key só com permissão de envio e guarde com `wrangler secret put RESEND_KEY`.
4. O remetente padrão é `StonksHUB <login@stonkshub.com.br>` (mude com a variável `EMAIL_DE`).

Plano grátis da Resend: 3.000 e-mails/mês e 100/dia. Cada login num aparelho novo gasta 1 e-mail.

## Custos

| Peça | Grátis | Quando passar |
|---|---|---|
| Workers + Durable Objects + D1 | 100 mil pedidos/dia | Workers Paid: US$ 5/mês (10 milhões de pedidos) |
| Resend | 3.000 e-mails/mês | US$ 20/mês (50 mil) |
| Domínio .com.br | — | ~R$ 40/ano |

Com o app aberto, cada aparelho faz 1 pedido a cada 10 s (para quando a aba some). Uma pessoa olhando 2 h por dia gasta
~720 pedidos; o plano grátis aguenta ~100 pessoas assim. O PC conectado não gasta pedidos enquanto ninguém olha
(o ping do WebSocket é respondido sem acordar o hub).

## Testar no PC (sem publicar)

```powershell
cd hub
npx wrangler d1 migrations apply stonkshub --local
npm run dev                                     # hub em http://127.0.0.1:8790, código do e-mail aparece no terminal
node test/ponta-a-ponta.mjs <log-do-wrangler>   # login, 2 fatores, vínculo, repasse cifrado, remoção
node test/pc-falso.mjs <código>                 # um PC de mentira para testar o app no navegador
```

No launcher, para apontar para o hub local: `"hub": { "url": "http://127.0.0.1:8790" }` no `config.json`.

## O túnel e o Access

Com o hub, o painel do PC **não precisa** ficar exposto na internet: o túnel (`tunel.nome`) e o Cloudflare Access
viram opcionais. O painel local (`http://127.0.0.1:8787`, senha do `config.json`) continua funcionando no próprio PC.

Se usar o túnel, ponha o nome dele em `"painel": { "hosts": ["painel.seudominio.com"] }`: o painel local só aceita
endereço IP, `localhost` e os nomes dessa lista (barra sites que tentam alcançar o painel pelo navegador).

## Segurança (código aberto)

Nada aqui depende de segredo no código: o que protege é o `SEGREDO` (no Cloudflare, mínimo 32 caracteres; sem ele o
hub se recusa a funcionar), a chave de cada PC (só no PC e nos aparelhos, via QR) e a senha do painel local.

- **Mensagens cifradas:** AES-256-GCM; o dado autenticado leva o PC e a direção (`<id>|req` / `<id>|resp`). Cada pedido
  leva um número único e a hora: o launcher recusa repetidos e com mais de 10 min de diferença, e a resposta devolve o
  mesmo número. Nem quem controla o hub repete um "ligar sniper" antigo ou troca uma resposta.
- **Login:** tentativas contadas no banco num comando só (não escapam com pedidos em paralelo), orçamento por IP
  (IPv6 por /64), por e-mail e por conta; códigos de uso único; recuperação com HMAC.
- **Launcher:** páginas do jogo só navegam para http(s) e não ganham câmera, microfone, localização nem programas
  externos; as janelas do launcher não saem da própria interface; o IPC só atende a interface; `hub.json` cifrado pelo
  Windows; porta de depuração só fora do app empacotado.
- **Limite conhecido:** quem opera o hub serve o JavaScript do app. Para conferir que é o mesmo código deste repositório,
  publique pelo GitHub Actions e compare o `sw.js`/`cripto.js` servido com o do repositório.

Testes: `cd app; node --test test/` · `cd hub; npm test` · com `npm run dev` no ar:
`node test/ponta-a-ponta.mjs <log>` e `node test/fluxo-real.mjs <log>` (launcher real: repetição, hora velha, caminho
malicioso e direção errada recusados).
