# Launcher PokeIdle (Electron)

App desktop que mantém até 4 contas abertas 24h, cada uma na sua sessão isolada, com painel web/PWA para o celular.
Escopo e decisões: `../docs/escopo-launcher-pokeidle.md` (seção 9 vale sobre as anteriores).

## Rodar (desenvolvimento)

1. Node.js 20 ou mais novo.
2. Na pasta `app/`:
   ```
   npm install
   copy config.example.json config.json
   ```
3. No `config.json`, troque `painel.senha` (mínimo 12 caracteres) e ajuste as contas (no máximo 4).
4. `npm start`. Na primeira vez, entre em cada conta direto na janela do launcher; o login fica salvo na sessão da conta.
5. Painel: `http://127.0.0.1:8787` (só na própria máquina; de fora, via Cloudflare Tunnel na Fase 4).

Testes da lógica (layout, config, leitor da tela, sessão do painel): `npm run testar`.

## O que já tem
- Janela com as contas em **grid, colunas ou foco**; clique numa conta na barra para focar; **arraste** para trocar de lugar; **zoom** por conta; **limpar cache** (o login continua).
- **Vigia** a cada 30 s: lê a tela; desconectou → clica "Recarregar agora" e só avisa se não voltar em 5 min; ouro parado há 10 min → avisa e recarrega; página caiu → recarrega; aberta em outro lugar / precisa entrar / Termos → só avisa.
- **Devolver ao servidor / Deixar onde está** pela barra e pelo painel.
- Leitura do **evento** no alto do mapa (`EVENTO! +500% XP · +50% farm ⏱ 24:34:41`), da hunt e do último abate.
- Avisos na área de trabalho e na lista de atividade.
- Painel com **login por sessão** (cookie HttpOnly), proteção contra CSRF e limite de tentativas.
- Histórico JSONL por conta em `%APPDATA%/pokeidle-launcher/dados/`.

- **Automação upar × farmar × ouro** (painel → "Automação"): a **hunt é escolhida sozinha** pela extensão /hunt
  (carregada em cada conta a partir de `extensoes/hunt`, lista `extensoes` do jogo no `config.json`): upar = mais XP/h
  (do treinador ou do pokémon), farm = a Outland de maior número que o nível abre, na área com mais abates/h,
  ouro = mais ouro/h. O ranking é refeito a cada 10 min ou quando o nível muda.
  Filtros por conta:
  - upar quando o **evento** de XP passa de X% e/ou quando o **bônus total** de XP (o que a /hunt soma) passa de Y%;
    não ir upar se o evento acaba em menos de N min;
  - **horas por dia** de upar, farmar e ouro (o dia vira às **18:00 de Brasília**), com o tempo contado pela hunt na tela;
  - com bônus e a cota de upar cumprida: "o bônus manda" ou "a cota manda";
  - sem bônus, a cota de upar: guardar para o bônus (upa no fim do dia o que faltar), upar primeiro ou intercalar;
  - o que fazer com as cotas cumpridas (farm, ouro ou upar), parar de upar num nível, intervalo mínimo entre trocas,
    e o modo "só avisar" ou "trocar sozinho".
  A troca é feita pela interface do jogo (Mapa → região → LISTA → Outland → área) e só conta como feita quando a hunt
  na tela muda. Se você trocar a hunt na mão, o launcher respeita até a decisão (ou a melhor hunt) mudar.
  Filtros em `dados/automacao.json`, horas do dia em `dados/<conta>-uso.json`.
  A /hunt é de terceiros: o launcher baixa da Chrome Web Store (painel → Mais → Extensões) para `dados/extensoes/hunt`.

- **Caçar shiny** (objetivo "shiny" da automação): vai para a hunt com mais shiny/h da /hunt (fora da Outland, onde
  não rola shiny) quando o bônus de shiny ativo passa de X% (Shiny Boost da loja ×2, Twitch +15%, Kick +15%,
  multiplicados; lidos do estado do jogo que a /hunt guarda) e ainda dura N min. Com bônus de shiny e de XP juntos, o
  filtro diz quem ganha. Também há cota de horas de shiny por dia e "caçar shiny" como padrão.

- **Lives da Twitch e da Kick** (painel → "Lives"; botão "Lives" na barra do launcher): cada conta do jogo assiste até
  2 canais oficiais ao vivo na Twitch e 2 na Kick (lista e quem está ao vivo vêm do próprio jogo), em 160p e sem som,
  numa janela "Lives" (pode minimizar), com a sessão da Twitch/Kick daquela conta (`persist:twitch-<conta>`). O login é
  feito à mão, uma vez ("Entrar na Twitch" abre a página na janela Lives; o launcher não mexe por 15 min ou até "Já
  entrei"). A cada minuto: troca canal que saiu do ar, coleta o baú da Twitch, lê os pontos de cada canal (os pontos são
  por canal: favoritos e "o canal com mais pontos" vêm primeiro) e, quando um canal tem pontos para as horas escolhidas
  (1 h ou pacotes de 3, 5 e 10 h), resgata o bônus no menu de pontos do canal. Prioridade Shiny → Captura → XP; o tipo
  de prioridade maior espera juntar em vez de gastar os pontos num menor. O resgate só conta quando o jogo mostra o
  bônus; se não aparecer em 3 min, avisa. Canal com aviso de conteúdo adulto é pulado (o launcher não aceita por você).
  Calibrado em 08/12/2026 com as contas logadas: antes de confirmar, confere o título exato da recompensa e o preço (custo × horas); se não bate, não resgata. Na Kick só mexe no diálogo de pontos (nunca no de cookies nem no de regras do chat). O botão final de resgatar da Kick ainda não foi visto com pontos suficientes: se não for achado, o launcher avisa e não clica em nada.

- **Sniper do Mercado** (painel → "Sniper do Mercado (Rotom)"): usa a extensão **Rotom Sniper** (`extensoes/rotom`,
  fora do git). Quem consulta o mercado e compra é a Rotom, direto pelo WebSocket do jogo, logo depois da retenção de
  2 min (decisão do usuário de 08/12/2026, escopo 9.3.1; risco de ban aceito). O launcher, por conta:
  - grava regras por item (teto em Coins e/ou Gemas por unidade, quantidade até 20 ou sem limite) e o radar de pokémon
    (qualquer shiny, qualquer P5, nota mínima, ignorar Outland) no storage da Rotom, por uma página dela escondida;
  - tem um **orçamento por dia** em Coins e em Gemas (o dia vira às 18:00 de Brasília). Soma as compras confirmadas
    no histórico da Rotom (o preço vem do disparo do mesmo anúncio) e **desliga o sniper** quando o orçamento acaba,
    quando compra numa moeda sem orçamento ou quando uma regra compra numa moeda com orçamento 0. Uma ordem pode passar
    do que resta;
  - recusa regra cujo teto × quantidade passa do orçamento e respeita os slots (5, ou 15 com VIP);
  - avisa cada compra (notificação) e começa **desligado**: só liga pelo painel.
  Orçamentos em `dados/sniper.json`, compras do dia em `dados/<conta>-sniper.json`.

- **Radar de Mercado** (no mesmo cartão do sniper): extensão Radar (fora do git; o launcher baixa da Chrome Web Store em
  painel → Mais → Extensões).
  Mostra no jogo o veredito de cada anúncio e o painel de destaques; no painel do launcher, o XP/h e o histórico dele.
  Divisão com a Rotom (escopo 9.3.2): **Pokémon do Mercado = Radar** (veredito mínimo, preço máximo, compras e gasto
  por dia, espécies), **itens = Rotom**, **reposição de bolas/poções na loja = Radar** (mínimo → alvo, reserva de
  Coins). O orçamento do dia é um só: o launcher soma as compras das duas e o Radar só recebe o que sobra (o launcher
  reescreve no Radar o gasto e o preço máximo, e a reserva de Coins = saldo − o que sobra). Escolhas em
  `dados/<conta>-radar.json`. O menu do Radar dentro do jogo não manda na compra/reposição: o launcher desfaz.

- **Painel StonksHUB** (navegador e app do celular): abas Início, Contas,
  Avisos e Mais (embaixo no celular, no topo no computador). O Início mostra os drops do dia, o evento com contagem, o
  que precisa de você e as contas. A tela de **decisão** ("Devolver ao servidor" / "Deixar onde está") também abre
  pela notificação. Tema claro, escuro ou do sistema. As fontes são servidas pelo próprio launcher (`public/fontes`, OFL).
- **PWA instalável** (`manifest.webmanifest`, ícones em `public/icones`, gerados por `ferramentas/gerar-icones.cjs`)
  e **Web Push** (VAPID, `web-push`): Mais → Notificações → Ativar. No Android, a notificação de "aberta em outro
  lugar" traz os dois botões; no iPhone (iOS 16.4+, app na Tela de Início), tocar abre a decisão.
- **Estoque baixo** de poções e revives: lido dos chips do painel de automações do jogo (só os itens marcados para
  uso). Avisa quando cai abaixo de `estoqueMinimo` e só avisa de novo depois de repor 20% acima do mínimo.
- **Logs em arquivo** (`dados/logs/launcher.log`, gira em 5 MB × 3, sem senha), **monitor externo** (Healthchecks:
  `monitor.url`) e **início automático** (`iniciarComOSistema`).
- Guia de instalação, Cloudflare Tunnel + Access, PWA e APK: [`docs/guia-instalacao.md`](../docs/guia-instalacao.md).

Depuração (só desenvolvimento): `LAUNCHER_DEPURAR=1` abre o CDP em 127.0.0.1:9229 para ler a página; nunca deixar ligado.

## Ainda não tem
APK gerado (o guia explica como, com Bubblewrap e o domínio do túnel), Modo Economia automático, monitor de CPU/RAM, relatório flutuante, Discord, perfis e mais de 4 contas (o design trata como mudança de escopo).
