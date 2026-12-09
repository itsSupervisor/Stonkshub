# StonksHUB · guia de instalação e operação

Para o servidor do escritório (Windows 10/11) e para o celular. O launcher joga até **4 contas**. O painel fica no
celular; a tela do jogo fica só no servidor.

Regras que valem em todo o guia:
- O tráfego do jogo sai **da internet do escritório**: sem VPN, VPS, proxy ou datacenter. O túnel da Cloudflare leva
  **só o painel** (dados e botões), nunca o jogo.
- O launcher **não digita nem guarda senha do jogo** e **não aceita Termos**. O login de cada conta e os Termos novos
  são feitos à mão, direto na máquina do servidor.
- `config.json` tem a senha do painel: não vai para o git nem para conversa.

---

## 1. Instalar no servidor

1. Instale o **Node.js 20 ou mais novo** (nodejs.org, versão LTS).
2. Copie a pasta do projeto para o servidor (por exemplo `C:\StonksHUB`).
3. Na pasta `app`, rode:
   ```powershell
   npm install
   ```
4. Copie `config.example.json` para `config.json` e edite:
   - `painel.senha`: uma senha forte (o launcher recusa senha fraca);
   - `contas`: até 4, cada uma com `id`, `nome` e `jogo`;
   - `estoqueMinimo`: abaixo de quantas poções e revives avisar (0 desliga);
   - `monitor` e `iniciarComOSistema`: veja as seções 3 e 4.
5. Extensões de terceiros (/hunt, Rotom, Radar) **não vêm no projeto**: na primeira abertura o launcher baixa da Chrome Web Store
   (ou pelo painel → Mais → Extensões). Sem elas, o launcher roda, mas sem a automação correspondente.
6. Rode:
   ```powershell
   npx electron .
   ```
7. Em cada conta, **entre no jogo à mão** na janela do launcher. O login fica salvo no perfil daquela conta.
8. Twitch e Kick: painel → Mais → Lives → "Entrar na Twitch" / "Entrar na Kick". O login abre na janela "Lives" do
   servidor; entre à mão e clique em "Já entrei".

Configurações do Windows recomendadas no servidor:
- Energia: **nunca suspender** e nunca desligar o disco.
- Windows Update: horário ativo cobrindo o dia todo, para não reiniciar no meio.

## 2. Logs

- Arquivo: `%APPDATA%\pokeidle-launcher\dados\logs\launcher.log`.
- Gira em 5 MB e guarda os 3 últimos (`launcher.1.log` a `launcher.3.log`).
- A senha do painel e o cookie de sessão nunca aparecem no log (viram `***`).
- Cada aviso do painel também vai para o log, com data e hora em UTC.

## 3. Monitor externo (Healthchecks.io)

Avisa você se o **servidor inteiro** cair (sem luz, sem internet, Windows travado), quando o próprio launcher não
consegue mais mandar nada.

1. Crie uma conta grátis em healthchecks.io e um check com **Period 5 minutes** e **Grace 10 minutes**.
2. Ligue as integrações que quiser no Healthchecks (e-mail, Telegram, app).
3. Copie a URL de ping (`https://hc-ping.com/<uuid>`) para o `config.json`:
   ```json
   "monitor": { "url": "https://hc-ping.com/<uuid>", "minutos": 5 }
   ```

O que o launcher manda:
- ao abrir: `/start`;
- a cada N minutos: ping normal se **pelo menos uma conta está jogando**; `/fail` se nenhuma está;
- se não chegar nada no prazo, o Healthchecks avisa que o servidor sumiu.

## 4. Início automático

No `config.json`:
```json
"iniciarComOSistema": true
```
O launcher se registra para abrir quando o usuário do Windows entra. Com `false`, ele se remove. Sem a chave, nada
muda.

Para voltar sozinho depois de uma queda de luz:
- configure a BIOS para "ligar ao voltar a energia";
- configure o Windows para entrar no usuário do servidor sem pedir senha (netplwiz).

Isso é opcional e só faça se a máquina fica num lugar seguro.

## 5. Acesso pelo celular: Cloudflare Tunnel + Access

O painel escuta só em `127.0.0.1:8787` (deixe `painel.host` assim). O túnel publica esse endereço num domínio seu,
com https, sem abrir porta no roteador. O Cloudflare Access pede login antes de chegar na senha do painel.

Precisa de um domínio na Cloudflare (pode ser um barato, só para isso). Exemplo: `painel.seudominio.com`.

1. Baixe o `cloudflared.exe` oficial (github.com/cloudflare/cloudflared, Releases → `cloudflared-windows-amd64.exe`)
   para `%LOCALAPPDATA%cloudflaredcloudflared.exe`. Não precisa de administrador. Nos comandos abaixo, use
   esse caminho no lugar de `cloudflared`.
2. Faça login e crie o túnel:
   ```powershell
   cloudflared tunnel login
   ```
   ```powershell
   cloudflared tunnel create stonkshub
   ```
   ```powershell
   cloudflared tunnel route dns stonkshub painel.seudominio.com
   ```
3. Crie `%USERPROFILE%\.cloudflared\config.yml`:
   ```yaml
   tunnel: stonkshub
   credentials-file: C:\Users\<usuario>\.cloudflared\<id-do-tunel>.json
   ingress:
     - hostname: painel.seudominio.com
       service: http://127.0.0.1:8787
     - service: http_status:404
   ```
4. Ponha o nome do túnel no `config.json`. O próprio launcher abre o túnel junto com ele, reabre se cair e fecha
   ao sair:
   ```json
   "tunel": { "nome": "stonkshub" }
   ```
   (Com administrador, dá para usar `cloudflared service install` no lugar disso.)
5. No painel da Cloudflare: **Zero Trust → Access → Applications → Add → Self-hosted**:
   - domínio `painel.seudominio.com`;
   - política "Allow" com **só o seu e-mail** (login por código no e-mail ou Google);
   - duração da sessão: 1 mês, para o app do celular não pedir login toda hora.
6. Só se for gerar o APK (seção 7): crie uma segunda aplicação, também Self-hosted, para o caminho
   `painel.seudominio.com/.well-known/assetlinks.json`, com política **Bypass** (Everyone). Esse arquivo não tem dado
   nenhum; o Android precisa ler sem login.

O painel percebe o https do túnel e marca o cookie de sessão como `Secure`.

## 6. Instalar o app no celular (PWA)

Abra `https://painel.seudominio.com`, passe pelo Access e entre com a senha do painel.

- **Android (Chrome):** menu ⋮ → "Instalar app" (ou o botão em Mais → Tema e app).
- **iPhone (Safari, iOS 16.4+):** Compartilhar → "Adicionar à Tela de Início". **Abra pelo ícone** da Tela de Início:
  no iPhone, as notificações só funcionam assim.

Depois, no app: **Mais → Notificações → Ativar neste aparelho**, e "Mandar um teste".

O que chega como notificação:
- conta caída, parada, precisa entrar, Termos novos;
- estoque baixo;
- compras do sniper e trocas de hunt;
- voto e prêmio do passe.

"Aberta em outro lugar" é a notificação mais importante:
- no **Android**, ela traz os botões **Devolver ao servidor** e **Deixar onde está**, que funcionam sem abrir o app;
- no **iPhone**, não há botões: toque na notificação e o app abre direto na tela de decisão.

O mesmo aviso não se repete em menos de 10 minutos. São até 10 aparelhos; um aparelho que sair é removido sozinho.

As chaves das notificações ficam em `dados\push-vapid.json`. **Não apague:** se apagar, todos os aparelhos precisam
ativar de novo.

## 7. APK para Android (opcional, TWA com Bubblewrap)

O PWA instalado já se comporta como app. O APK só serve para ter um arquivo `.apk`. Ele é uma "Trusted Web
Activity": abre o mesmo painel em tela cheia, então o domínio https da seção 5 precisa estar funcionando.

Precisa de:
- Node.js;
- JDK 17 (o Bubblewrap oferece baixar);
- Android SDK (o Bubblewrap também baixa).

1. Instale o Bubblewrap:
   ```powershell
   npm install -g @bubblewrap/cli
   ```
2. Numa pasta vazia, gere o projeto a partir do manifest:
   ```powershell
   bubblewrap init --manifest https://painel.seudominio.com/manifest.webmanifest
   ```
   Responda às perguntas:
   - package id, por exemplo `app.stonkshub.painel`;
   - crie uma **chave de assinatura nova** e guarde o arquivo `.keystore` e a senha num lugar seguro. Sem eles, não
     dá para atualizar o app depois.
3. Gere o APK:
   ```powershell
   bubblewrap build
   ```
   Ele cria `app-release-signed.apk` e mostra a impressão digital SHA-256 da chave.
4. Gere o `assetlinks.json` e copie para `%APPDATA%\pokeidle-launcher\dados\assetlinks.json` no servidor (o painel
   serve em `/.well-known/assetlinks.json`):
   ```powershell
   bubblewrap fingerprint generateAssetLinks
   ```
   Lembre da política Bypass do passo 6 da seção 5.
5. Passe o APK para o celular e instale. É preciso permitir "instalar apps desconhecidos" para o app de arquivos.

Se o `assetlinks.json` não estiver certo, o app abre com uma barra de endereço no topo. Funciona, mas é o sinal de que
o passo 4 falhou.

## 8. Atualizar

1. Feche o launcher pelo X da janela principal.
2. Troque os arquivos e rode `npm install` na pasta `app`.
3. Abra o launcher de novo.

O app do celular pega a versão nova sozinho: o service worker busca na rede primeiro. Se algo ficar velho, feche e
abra o app.

## 9. Problemas comuns

| Sinal | O que fazer |
|---|---|
| "Ativar neste aparelho" não aparece no iPhone | Abra pelo ícone da Tela de Início, não pelo Safari. |
| "Notificações precisam do endereço com https" | Use o endereço do túnel, não o IP do servidor. |
| Notificação não chega | Mais → Notificações → "Mandar um teste". Veja se o celular não está em economia de bateria para o Chrome. |
| Healthchecks avisa "down" com o servidor ligado | Veja no log se há "monitor externo inacessível" (internet) ou se nenhuma conta está jogando (`/fail`). |
| Painel pede login do Access toda hora | Aumente a duração da sessão da aplicação no Access. |
| Conta em "Precisa entrar" ou "Termos" | Resolva na máquina do servidor; o launcher nunca faz isso por você. |
