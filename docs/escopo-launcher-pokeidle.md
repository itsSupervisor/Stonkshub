# Escopo — Launcher PokeIdle com painel e app (PWA)

Documento de passagem para a conversa que vai construir o projeto. Escrito em 08/12/2026.
O contexto completo da pesquisa (economia do jogo, farm, PvP, preços) está no arquivo irmão **`pesquisa-pokeidle.md`**.

---

## 1. Objetivo

Manter **4 contas** do PokeIdle (pokeidle.io, MMO idle de pokemon que roda no navegador) **abertas e caçando 24h por dia** numa máquina física, com:

- um **painel web** para ver e controlar as 4 contas de qualquer lugar;
- um **app para Android e iPhone** (PWA) com **notificações** quando algo precisar de atenção;
- **retomada interativa** quando uma conta for aberta em outro aparelho.

Uso principal: **farm de drops raros na Outland** (fragmentos e Boss Tokens vendidos no Mercado por Gemas, que viram USDT). O jogo é idle: a caça roda no servidor do jogo enquanto a aba estiver aberta e conectada.

---

## 2. Regras do jogo que o projeto PRECISA respeitar (Termos de Uso, lidos em 08/12/2026 em pokeidle.io/terms)

1. **Proibido VPN, VPS, servidor em datacenter ou proxy** para criar conta, entrar ou jogar. Só vale conexão residencial legítima, Wi-Fi convencional ou dados móveis. Pena: suspensão a banimento permanente; a equipe bloqueia faixas de IP/ASNs de datacenter inteiros.
2. **Multicontas:** até **4 contas por pessoa** (somando redes e aparelhos). Cada **rede**: até 4 contas criadas e **4 conectadas ao mesmo tempo** (redes compartilhadas — escritório, escola — seguem o mesmo limite, sem liberação). **Mais de 4 contas no mesmo aparelho** (identificador do navegador) = multiconta. Passou de 4 → **todas** as contas da pessoa banidas e saques travados.
3. **Automação é permitida** (inclusive a extensão oficial do jogo, no Discord, canal #how-to-play), desde que **não explore falhas, não burle limites** (contas por pessoa/rede, travas do Mercado) **nem sobrecarregue o servidor**.
4. **Uma sessão por conta:** abrir a conta em outra aba/aparelho pausa a anterior, que mostra **"Conta aberta em outro lugar"** e o botão **"Jogar aqui"**.
5. **Queda de conexão:** o servidor segura a sessão por **90 s**; voltando nesse tempo, continua de onde estava.
6. **Saque de Gemas:** se uma conta de fora do grupo de vínculo do usuário entrar pela mesma rede/navegador nos últimos 30 dias, o saque trava. O grupo aceita até 4 contas.

**Consequências para o projeto:** trava de no máximo 4 contas no código; nenhum proxy/VPN no tráfego do jogo; o túnel de acesso remoto (Cloudflare) transporta **só o painel**, nunca o tráfego do jogo; nenhuma requisição ao servidor do jogo além da própria página aberta; leituras só do DOM, em intervalo baixo.

---

## 3. Decisões do usuário

| Tema | Decisão |
| --- | --- |
| Máquina | **Servidor físico no escritório do Feedcrew** (internet comercial de operadora, não datacenter). |
| Acesso de fora | **Link na internet**: Cloudflare Tunnel + Cloudflare Access (login por e-mail/código). |
| Avisos | **App para Android e iPhone** → **PWA** com Web Push (sem lojas). |
| Conta aberta em outro lugar | **Decidir na hora**: notificação com a escolha **"Devolver ao servidor"** (clica em "Jogar aqui") ou **"Deixar onde está"** (o launcher para de vigiar aquela conta até o usuário mandar voltar). O "outro lugar" é o celular/PC do usuário; não haverá dois launchers. |

### Pendências do usuário (Fase 0)
- Confirmar que a internet do escritório é de operadora comum (fibra/cabo), sem VPN corporativa no caminho do tráfego do jogo.
- Confirmar que **ninguém mais joga PokeIdle na rede do escritório** (o limite de 4 é por rede, e contas alheias travam o saque).
- Confirmar permissão da empresa para rodar isso na máquina/rede.
- Informar sistema operacional e RAM do servidor.
- Ter um domínio no Cloudflare (~R$ 40–60/ano) para o túnel com Access.
- Deixar as 4 contas no mesmo grupo de vínculo (página de vínculo do jogo).

---

## 4. Arquitetura

```
[Servidor no escritório — internet comercial]
  Launcher (Node.js + Playwright)
    ├─ 4 contextos persistentes do Chromium (um perfil por conta; login salvo no perfil)
    ├─ Vigia a cada 30 s: lê o DOM, detecta estado, corrige o que der
    ├─ Histórico JSONL por conta (a cada 5 min)
    └─ Servidor HTTP: API + PWA (painel)
            │
            └──► cloudflared (Cloudflare Tunnel) ──► Cloudflare Access (login) ──► navegador / app PWA
                                                                                   └─ Web Push (VAPID)
[Monitor externo] Healthchecks.io (ping periódico; avisa se o servidor inteiro cair)
```

Stack sugerida: Node.js 20+ (a máquina de desenvolvimento tem Node 24), Playwright (Chromium), Express, `web-push` para notificações. Sem banco de dados no início (JSON/JSONL em disco).

---

## 5. Componentes e requisitos

### 5.1 Launcher
- Lê `config.json`; **recusa iniciar com mais de 4 contas**, ids repetidos ou senha fraca.
- Abre **uma conta de cada vez** (intervalo de alguns segundos).
- Chromium com flags para não estrangular abas em segundo plano: `--disable-background-timer-throttling`, `--disable-backgrounding-occluded-windows`, `--disable-renderer-backgrounding`, `--disable-features=CalculateNativeWinOcclusion`.
- Modo com janela (para o primeiro login) e opção sem janela depois.
- Vigia (30 s): lê o estado da tela; se **desconectado** → clica "Recarregar agora"; se a página fechou/travou → reinicia o contexto; se **outra sessão** → não retoma sozinho, dispara notificação e espera a decisão.
- Ações sob demanda: recarregar, "Jogar aqui", reiniciar navegador, trazer janela para a frente, captura de tela (JPEG, cache de 10 s).
- Encerramento limpo (SIGINT/SIGTERM fecha os navegadores).

### 5.2 Leitura da tela (o que já se sabe do DOM do jogo)
Textos/botões observados no jogo em 12/2026:
- `"Conta aberta em outro lugar"` + botão **"Jogar aqui"** → outra sessão.
- Botão **"Recarregar agora"** visível → desconectado.
- Botões **"Logar"** / **"Entrar"** + campo de senha → precisa de login (o DOM tem esses botões ocultos sempre; checar visibilidade com `offsetParent`).
- `"Atualizamos nossos Termos"` + botão **"Aceitar"** → precisa aceitar os Termos (**o launcher nunca aceita sozinho**; só avisa).
- **Modo Ultra Economia** (recomendado para rodar 4 contas): caixa com título `MODO ULTRA ECONOMIA`, `caçando`, `Sessão 13h 22min`, rótulos `XP treinador`, `XP pokemon`, `Gold` (valor total e `.../h`), `Shiny vistos/capturados`, lista `Drops raros` com `Nome ×N` (ex.: `Boss Tokens ×2`, `Fragmento de Bicicleta ×1`). Botão para sair: **"Voltar ao jogo"**.
- **Modo Economia**: cabeçalho `MODO ECONOMIA · Numel · nível 500`, blocos `XP TREINADOR`, `XP POKEMON`, `LUCRO LÍQUIDO`, `ABATES` (ex.: `604` e `1.003/h`), `CAPTURAS`.
- Números no formato pt-BR (`1.234.567`).
- **Abates/h no Ultra Economia não aparecem**; dá para estimar pelo ouro: na Outland cada abate paga o mesmo ouro (971.914 ouro/h ≈ 1.158 abates/h no caso medido).

### 5.3 Painel / PWA
- Cartão por conta: estado (Jogando, Aberta em outro lugar, Desconectado, Precisa entrar, Aceitar os Termos, Navegador fechado), hunt, tempo de sessão, XP/h, ouro/h, abates/h, drops da sessão e **valor estimado em Gemas** (preços editáveis no config), reinícios, últimos eventos, erro.
- Resumo das 4 contas: quantas jogando, ouro/h e abates/h somados, valor dos drops.
- Botões: Ver tela, Recarregar, Devolver ao servidor ("Jogar aqui"), Deixar onde está (pausar vigia), Reiniciar navegador.
- **Login no painel com sessão (cookie)**, não autenticação básica (melhor para PWA e push). Proteção contra CSRF nas ações (cabeçalho próprio ou token).
- PWA: `manifest.json`, ícones, service worker, layout para celular, instalável no Android e iPhone.

### 5.4 Notificações (Web Push, VAPID)
Eventos:
- conta desconectou e **não voltou em N minutos**;
- pede **login** ou **aceite dos Termos**;
- **parada**: ouro não sobe há ~10 min estando "jogando";
- **aberta em outro lugar** → abrir a tela de decisão (Devolver ao servidor / Deixar onde está);
- drop raro (opcional, desligável);
- launcher reiniciou.
Limitações: no **iPhone** o push só funciona com o PWA adicionado à tela de início (**iOS 16.4+**), e botões de ação dentro da notificação não são suportados → a decisão acontece ao tocar e abrir o app. No Android dá para usar ações na notificação.
Evitar spam: agrupar e limitar repetição por conta/evento.

### 5.5 Acesso externo
- `cloudflared` como serviço, túnel para `http://127.0.0.1:<porta>`; **não abrir porta no roteador**.
- Cloudflare Access na frente (e-mail do usuário + código).
- O painel continua escutando só em `127.0.0.1`.

### 5.6 Operação
- Início automático com o sistema (Windows: Agendador de Tarefas no logon / serviço; Linux: systemd). Navegador com janela exige sessão de usuário logada; documentar logon automático ou modo sem janela após o login.
- Monitor externo (Healthchecks.io): o launcher faz ping a cada poucos minutos.
- Logs em arquivo com rotação simples.

---

## 6. Fases e critérios de aceite

| Fase | Entrega | Pronto quando | Esforço |
| --- | --- | --- | --- |
| 0 | Pré-requisitos (usuário) | Itens da seção 3 confirmados | — |
| 1 | Launcher base, 1 conta, painel local | Roda 24h no PC de desenvolvimento; detecta e recupera desconexão; painel mostra a Sessão | ~1 dia |
| 2 | 4 contas + histórico | 4 contas estáveis por 24h; histórico JSONL; somas no painel | ~1 dia |
| 3 | PWA + login + push + retomada interativa | App instalado no Android e iPhone recebendo os eventos; decisão de retomada funcionando | ~1,5–2 dias |
| 4 | Cloudflare Tunnel + Access + monitor externo | Painel abre de fora com login; alerta chega se o servidor cair | ~0,5 dia |
| 5 | Produção no escritório | Início automático, guia de instalação em pt-BR, teste de 48h | ~0,5–1 dia |

Custo fixo previsto: só o domínio (~R$ 40–60/ano). Cloudflare Tunnel/Access, Web Push e Healthchecks.io têm plano gratuito.

---

## 7. Fora do escopo / proibido
- Rodar em VPS, nuvem ou qualquer datacenter; passar o tráfego do jogo por VPN/proxy.
- Mais de 4 contas, em qualquer momento.
- Digitar ou guardar senhas das contas do jogo (o login é feito pelo usuário, uma vez, no navegador do servidor).
- Aceitar Termos do jogo, vender ou sacar automaticamente; comprar fora do sniper do Mercado com limite (9.3.1).
- Chamar APIs internas do jogo; tudo pela página, como um jogador.

---

## 8. Estado atual do código

> **Atualizado em 08/12/2026:** o código está em `app/` (Electron, não Playwright) e já tem tudo o que esta seção dizia faltar: login do painel por cookie de sessão, PWA, Web Push com a decisão "Devolver ao servidor / Deixar onde está", "Deixar onde está" por conta, detecção de "parada", logs em arquivo, monitor externo (Healthchecks), início automático e aviso de estoque baixo. Instalação, Cloudflare e APK: `docs/guia-instalacao.md`. O texto abaixo é o histórico do rascunho.

Existe um **rascunho da Fase 1** na pasta `pokeidle-launcher/` desta sessão (copiado no Apêndice abaixo). **Não foi instalado nem testado.** Pontos a mudar:
- Autenticação do painel: hoje é básica (usuário/senha do navegador) com cabeçalho `X-Painel` contra CSRF → trocar por login com cookie de sessão (PWA/push).
- Falta: PWA, Web Push, pausa de vigia por conta ("Deixar onde está"), detecção de "parada", logs em arquivo, monitor externo, início automático.

Estrutura atual:
```
pokeidle-launcher/
  package.json            (express, playwright; "type": "module")
  config.example.json     (painel, jogo, navegador, contas, preços em Gemas)
  src/index.js            (carrega config, trava de 4 contas, abre contas, agenda vigia)
  src/conta.js            (classe Conta: Playwright, vigia, ações, histórico, captura)
  src/leitor.js           (função que roda na página e lê estado/Sessão/drops)
  src/painel.js           (Express: API, ações, captura de tela, autenticação)
  public/index.html       (painel web)
```

Preços de referência para o config (Mercado, 07/12/2026, em Gemas): Boss Token 8 · Frag. Chave 175 · Frag. Bicicleta 114 · Frag. Shiny Stone 80 · Osso do Sacrifício 6 · Frag. Ovo Shiny 599 · Frag. MEGA Stone 115 · Frag. MEGA Shiny Stone 780.

---

## 9. Decisões de 08/12/2026 (parte 2) — valem sobre as seções acima quando houver conflito

### 9.1 Produto
- **Agora só para o usuário**; depois será distribuído para outros jogadores. Nada fixo no código que impeça isso (contas, jogos e preços vêm de configuração).
- **Catálogo de jogos** desde o início; a automação, por enquanto, só para **pokeidle.io**.

### 9.2 Arquitetura (substitui a seção 4)
- O launcher vira um **app desktop em Electron** (Windows, macOS e Linux), que roda na máquina do servidor:
  - cada conta numa **sessão isolada** (`partition` persistente própria), no máximo 4;
  - as contas ficam numa janela com **grid, colunas ou foco**, com arrastar para trocar de lugar e zoom por conta;
  - o **vigia e o leitor de tela** do rascunho são reaproveitados, rodando no processo principal do Electron;
  - o mesmo processo sobe o **servidor HTTP interno** (API + PWA), exposto só em `127.0.0.1` e levado para fora pelo Cloudflare Tunnel.
- **Celular: PWA + APK Android** (o APK empacota a PWA). Apps nativos ficam para depois. No celular aparecem **só dados e ações**, nunca a tela do jogo.
- **Extensões:** algumas já vêm no launcher, com opção de instalar outras. Risco a testar logo: o Electron suporta só parte das APIs de extensão do Chrome; validar primeiro a extensão oficial do jogo.

### 9.3 Automação do jogo
- O launcher **pode navegar no jogo e trocar a hunt** (antes só lia a tela e clicava "Recarregar agora" / "Jogar aqui").
- **Upar × farmar:** o critério é escolhido pelo usuário num **painel de filtros** (ex.: com evento de XP ativo, ir upar; quando o evento acabar, voltar ao farm).
- Evento aparece no alto do mapa: `EVENTO! +500% XP · +50% farm ⏱ 24:34:41` (o cronômetro diz quando acaba).
- Continua proibido: chamar APIs internas do jogo, aceitar Termos, vender, sacar, digitar senha. Comprar: só pelo sniper do Mercado (9.3.1).

#### 9.3.1 Sniper do Mercado (decisão do usuário, 08/12/2026)
- Usa a extensão **Rotom Sniper** (a instalar no Chrome, Perfil 2, e copiar para o launcher como a /hunt).
- **Compra sozinho, com limite**: teto de Gemas por item e por dia, por conta; filtros escolhidos no painel.
- **Atualização (mesmo dia):** a Rotom Sniper 1.5.10 não compra pela página: ela se pendura no WebSocket do jogo, consulta o mercado a cada 3 s (`market.itens`/`market.listar`) e manda `market.comprar` direto, 3 vezes (+0,1 s, +0,7 s, +1,5 s depois da liberação), sincronizada ao relógio do servidor para cair no sorteio de 3 s. O usuário foi avisado de que isso pode ser visto como burla das travas do Mercado (risco de ban) e **escolheu usar a Rotom como ela é**. Exceção à regra "sem API interna": só a Rotom, nunca o código do launcher.
- O launcher controla a Rotom pelo storage dela (regras, radar, ligar/desligar) e põe por cima um **orçamento por dia** (Coins e Gemas, dia das 18:00 de Brasília) que desliga o sniper ao estourar, e avisa cada compra.
- Sem venda nem saque automáticos.

#### 9.3.2 Radar de Mercado junto com a Rotom (decisão do usuário, 08/12/2026)
- Extensão **Radar de Mercado 2.1.0** (radar-pokeidle.github.io), instalada pelo usuário no Chrome (Perfil 2) e copiada para `app/extensoes/radar` (fora do git). Ela lê o Mercado pela conexão do jogo, dá veredito (EXCEPCIONAL/ÓTIMO/BOM/JUSTO/CARO) a cada anúncio, mostra o XP/h e pode comprar (desligado de fábrica). Contato externo dela: a contagem anônima de uso e o aviso de versão (Supabase e GitHub Pages).
- O usuário pediu para **usar as duas**. Divisão para não disputarem o mesmo anúncio:
  - **Pokémon do Mercado → Radar** (compra pelo veredito mínimo, preço máximo, compras e gasto por dia, espécies). O radar da Rotom (shiny/P5/nota) e a compra do Radar não ligam juntos.
  - **Itens do Mercado → Rotom** (regras por item). A compra de itens do Radar (de apoiador) fica sempre desligada.
  - **Reposição de bolas/poções na loja → Radar.** Com ela ligada, o launcher desliga a reposição da Rotom.
- **Orçamento único:** o launcher soma no mesmo livro do dia as compras da Rotom e as do Radar (histórico do Mercado e reposições, ao preço da loja). O Radar só recebe o que sobra: gasto do dia e preço máximo limitados ao que sobra; a reserva de Coins da reposição vira "saldo − o que sobra". Comprar numa moeda sem orçamento trava o Radar inteiro.
- O que o usuário mudar no menu do Radar dentro do jogo (compra/reposição) é desfeito pelo launcher na rodada seguinte; o painel manda.
- No Electron não há notificações de extensão: os alertas do Radar não aparecem fora do jogo; as compras aparecem nos avisos do launcher.

### 9.4 Twitch e Kick
- **Cada conta do jogo tem a própria conta da Twitch e da Kick**, cada uma com login próprio (o usuário entra uma vez, à mão; o launcher só guarda a sessão).
- Cada conta assiste **2 lives de streamers diferentes** na Twitch e 2 na Kick → até **4 lives por conta do jogo, 16 no total**. O launcher **avisa sobre o consumo de RAM** ao abrir muitas lives.
- Lives em 160p, em segundo plano; prioridade de 1 a 5 por canal; resgate de pontos e baú.
- **Implementado (08/12/2026):** só canais **oficiais ao vivo** (lista vem do próprio jogo); ordem: favoritos → canal com mais pontos → mais espectadores; janela "Lives" separada, sem som; baú da Twitch coletado; pontos lidos por canal.
  - **Resgate automático por conta**, escolhido no painel: Shiny Boost, Capture Boost e/ou XP, cada um com 1 h ou pacote de 3, 5 ou 10 h; prioridade Shiny → Captura → XP; o tipo maior espera juntar em vez de gastar os pontos num menor. O resgate só vale quando o jogo mostra o bônus (aviso se não aparecer em 3 min).
  - Com o bônus de shiny ativo (≥ X% e durando ≥ N min), a automação vai **caçar shiny** na hunt com mais shiny/h da /hunt; com bônus de XP ao mesmo tempo, o painel diz quem ganha. Há também cota de horas de shiny e "caçar shiny" como padrão.
  - Canal com aviso de conteúdo adulto é pulado (não é aceito no lugar do usuário). Seletores calibrados em 08/12/2026 (Twitch e Kick logadas); o resgate confere título e preço antes de confirmar.
- **Risco aceito pelo usuário:** os Termos do PokeIdle permitem automação, mas os da Twitch e da Kick não estão cobertos.

### 9.5 Outros
- **Contas do jogo:** cada uma com o próprio login.
- **Voto no IdleHub:** o launcher avisa que o voto foi liberado e abre a página; o usuário resolve o captcha e clica.
- **Aviso de estoque baixo** de poções e revives (a opção "Voltar à hunt" do jogo só funciona enquanto houver poção ou revive).
- **A descobrir juntos no jogo:** diárias, semanais, horários de reset, e como aparecem na tela a venda no mercado, a mensagem privada e o voto liberado.

### 9.6 Textos do jogo vistos no print de 08/12/2026 (v1.528.12)
- Barra esquerda: `Treinador1 Nv 901`, XP `14.413.845 / 40.455.100 xp`, `VIP +50% XP 46 dias`, `Boost Guild +10% XP 13d`, `Boss Guild +4,8% 9m`, `Twitch ao vivo · assista`, `Kick ao vivo · assista`, `55102 online`, `BRONZE III 271 PR`.
- Menu: Pokedex, Mapa, Market, Ranks, Boss, Torre, PvP, Ginásio, Torneio, Casa, RMT, Shop, Wiki.
- Mapa: `Numel · nível 500`, `Na fila PvP 1:28`, `Ir para o Centro Pokemon`, `Desistir do Combate`.
- Log: `Numel derrotado! +630.854 xp treinador, +630.854 xp pokemon, +1.855 ouro (+350 do bônus de loot) · Loot Boost` e `Numel Nv500 escapou e sumiu`.
- Painel AUTOMAÇÕES do jogo: `Lançar até Capturar`, `Lançar sem Parar`, `Usar Revive ao desmaiar` (54 / 600), `Usar Poções` (`usar abaixo de 30%`, 464), `Voltar à hunt ao morrer/reset`.
- Em campo: `Blastoise Nv 900`, HP `14749 / 23568`, botão `Mega Evoluir`; `EQUIPE 5/5`.

---

## Apêndice — rascunho do código (não testado)

### `package.json`

```json
{
  "name": "pokeidle-launcher",
  "version": "1.0.0",
  "description": "Launcher com painel web para manter até 4 contas do PokeIdle abertas 24h numa máquina de casa.",
  "type": "module",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "instalar-navegador": "playwright install chromium"
  },
  "engines": {
    "node": ">=20"
  },
  "dependencies": {
    "express": "^4.21.2",
    "playwright": "^1.49.1"
  }
}
```

### `config.example.json`

```json
{
  "painel": {
    "host": "127.0.0.1",
    "porta": 8787,
    "senha": "TROQUE-ESTA-SENHA"
  },
  "jogo": {
    "url": "https://pokeidle.io/app"
  },
  "navegador": {
    "canal": "",
    "semJanela": false,
    "largura": 1280,
    "altura": 800
  },
  "verificarACadaSegundos": 30,
  "gravarHistoricoACadaMinutos": 5,
  "retomarSessaoAutomaticamente": false,
  "contas": [
    { "id": "conta1", "nome": "Principal" },
    { "id": "conta2", "nome": "Conta 2" },
    { "id": "conta3", "nome": "Conta 3" },
    { "id": "conta4", "nome": "Conta 4" }
  ],
  "precosEmGemas": {
    "Boss Token": 8,
    "Fragmento de Chave": 175,
    "Fragmento de Bicicleta": 114,
    "Fragmento de Shiny Stone": 80,
    "Osso do Sacrifício": 6,
    "Fragmento de Ovo Shiny": 599,
    "Fragmento de MEGA Stone": 115,
    "Fragmento de MEGA Shiny Stone": 780,
    "Mystic Ticket": 25000,
    "Safari Ticket": 600
  }
}
```

### `src/index.js`

```js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Conta } from './conta.js';
import { iniciarPainel } from './painel.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_CONTAS = 4; // Termos de Uso: até 4 contas por pessoa, por rede e por aparelho.

function carregarConfig() {
  const arquivo = path.join(RAIZ, 'config.json');
  if (!fs.existsSync(arquivo)) {
    console.error('Não achei o config.json. Copie o config.example.json para config.json e ajuste a senha do painel.');
    process.exit(1);
  }
  const config = JSON.parse(fs.readFileSync(arquivo, 'utf8'));

  if (!Array.isArray(config.contas) || config.contas.length === 0) {
    throw new Error('config.json: a lista "contas" está vazia.');
  }
  if (config.contas.length > MAX_CONTAS) {
    throw new Error(`config.json: no máximo ${MAX_CONTAS} contas. Os Termos do PokeIdle banem quem passa disso.`);
  }
  const ids = config.contas.map((c) => c.id);
  if (new Set(ids).size !== ids.length) throw new Error('config.json: há contas com o mesmo id.');

  const senha = config.painel && config.painel.senha;
  if (!senha || senha === 'TROQUE-ESTA-SENHA' || senha.length < 8) {
    throw new Error('config.json: defina "painel.senha" com pelo menos 8 caracteres (e diferente do exemplo).');
  }
  return config;
}

async function principal() {
  const config = carregarConfig();
  const pastas = { perfis: path.join(RAIZ, 'perfis'), dados: path.join(RAIZ, 'dados') };
  fs.mkdirSync(pastas.perfis, { recursive: true });
  fs.mkdirSync(pastas.dados, { recursive: true });

  const contas = config.contas.map((c) => new Conta(c, config, pastas));

  // Abre uma de cada vez, para não pesar na máquina nem no servidor do jogo.
  for (const conta of contas) {
    try {
      await conta.iniciar();
    } catch (erro) {
      conta.ultimoErro = String(erro.message || erro);
      conta.registrar(`não consegui abrir: ${conta.ultimoErro}`);
    }
    await new Promise((r) => setTimeout(r, 5_000));
  }

  iniciarPainel(config, contas, RAIZ);

  const intervalo = Math.max(15, config.verificarACadaSegundos || 30) * 1000;
  setInterval(() => {
    for (const conta of contas) conta.verificar();
  }, intervalo);
  for (const conta of contas) conta.verificar();

  const encerrar = async () => {
    console.log('Fechando os navegadores...');
    await Promise.all(contas.map((c) => c.fechar()));
    process.exit(0);
  };
  process.on('SIGINT', encerrar);
  process.on('SIGTERM', encerrar);
}

principal().catch((erro) => {
  console.error(erro.message || erro);
  process.exit(1);
});
```

### `src/conta.js`

```js
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { lerTelaDoJogo } from './leitor.js';

// Flags para o Chromium não "congelar" a aba quando a janela está minimizada
// ou atrás de outra: o jogo só continua enquanto a página estiver viva.
const FLAGS_SEM_ESTRANGULAMENTO = [
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-features=CalculateNativeWinOcclusion',
];

export class Conta {
  constructor({ id, nome }, config, pastas) {
    if (!/^[a-z0-9_-]{1,32}$/i.test(id)) {
      throw new Error(`id de conta inválido: "${id}" (use letras, números, - ou _)`);
    }
    this.id = id;
    this.nome = nome || id;
    this.config = config;
    this.pastaPerfil = path.join(pastas.perfis, id);
    this.arquivoHistorico = path.join(pastas.dados, `${id}.jsonl`);

    this.contexto = null;
    this.pagina = null;
    this.ultimaLeitura = null;
    this.ultimoErro = null;
    this.eventos = [];
    this.reinicios = 0;
    this.iniciadaEm = null;
    this.ultimoHistorico = 0;
    this.ocupada = false;
    this.cacheTela = null; // { jpeg, em }
  }

  registrar(msg) {
    const linha = `${new Date().toLocaleString('pt-BR')} · ${msg}`;
    this.eventos.unshift(linha);
    this.eventos = this.eventos.slice(0, 30);
    console.log(`[${this.id}] ${msg}`);
  }

  async iniciar() {
    fs.mkdirSync(this.pastaPerfil, { recursive: true });
    const nav = this.config.navegador || {};
    this.contexto = await chromium.launchPersistentContext(this.pastaPerfil, {
      channel: nav.canal || undefined,
      headless: !!nav.semJanela,
      viewport: { width: nav.largura || 1280, height: nav.altura || 800 },
      args: FLAGS_SEM_ESTRANGULAMENTO,
    });
    this.contexto.on('close', () => {
      this.registrar('navegador fechado');
      this.contexto = null;
      this.pagina = null;
    });
    this.pagina = this.contexto.pages()[0] || (await this.contexto.newPage());
    this.pagina.on('crash', () => this.registrar('a aba travou (crash)'));
    await this.pagina.goto(this.config.jogo.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    this.iniciadaEm = Date.now();
    this.registrar('navegador aberto');
  }

  async fechar() {
    if (this.contexto) {
      await this.contexto.close().catch(() => {});
    }
    this.contexto = null;
    this.pagina = null;
  }

  async reiniciar(motivo) {
    this.reinicios += 1;
    this.registrar(`reiniciando o navegador (${motivo})`);
    await this.fechar();
    await this.iniciar();
  }

  async clicarBotao(texto) {
    if (!this.pagina) return false;
    const botao = this.pagina.getByRole('button', { name: texto, exact: true });
    if ((await botao.count()) === 0) return false;
    await botao.first().click({ timeout: 5_000 });
    return true;
  }

  // Uma rodada do vigia: lê a tela e corrige o que dá para corrigir sozinho.
  async verificar() {
    if (this.ocupada) return;
    this.ocupada = true;
    try {
      if (!this.contexto || !this.pagina || this.pagina.isClosed()) {
        await this.reiniciar('navegador não estava aberto');
        return;
      }

      const nomesDosDrops = Object.keys(this.config.precosEmGemas || {});
      const leitura = await this.pagina.evaluate(lerTelaDoJogo, nomesDosDrops);
      this.ultimaLeitura = leitura;
      this.ultimoErro = null;

      if (leitura.estado === 'desconectado') {
        if (await this.clicarBotao('Recarregar agora')) this.registrar('jogo desconectou: cliquei em "Recarregar agora"');
      } else if (leitura.estado === 'outra-sessao' && this.config.retomarSessaoAutomaticamente) {
        if (await this.clicarBotao('Jogar aqui')) this.registrar('conta estava aberta em outro lugar: cliquei em "Jogar aqui"');
      }

      this.gravarHistoricoSePreciso(leitura);
    } catch (erro) {
      this.ultimoErro = String(erro && erro.message ? erro.message : erro).slice(0, 300);
      this.registrar(`erro ao ler a tela: ${this.ultimoErro}`);
      // A página pode ter navegado no meio da leitura. Se continuar falhando, recarrega.
      if (this.pagina && !this.pagina.isClosed()) {
        await this.pagina.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => {});
      }
    } finally {
      this.ocupada = false;
    }
  }

  gravarHistoricoSePreciso(leitura) {
    const intervalo = (this.config.gravarHistoricoACadaMinutos || 5) * 60_000;
    if (leitura.estado !== 'jogando' || Date.now() - this.ultimoHistorico < intervalo) return;
    this.ultimoHistorico = Date.now();
    fs.appendFileSync(this.arquivoHistorico, JSON.stringify({ conta: this.id, ...leitura }) + '\n');
  }

  async tela() {
    // Captura só quando o painel pede, e no máximo a cada 10 s.
    if (this.cacheTela && Date.now() - this.cacheTela.em < 10_000) return this.cacheTela.jpeg;
    if (!this.pagina || this.pagina.isClosed()) return null;
    const jpeg = await this.pagina.screenshot({ type: 'jpeg', quality: 55 });
    this.cacheTela = { jpeg, em: Date.now() };
    return jpeg;
  }

  resumo() {
    const precos = this.config.precosEmGemas || {};
    const drops = (this.ultimaLeitura && this.ultimaLeitura.drops) || {};
    const valorDrops = Object.entries(drops).reduce((soma, [nome, qtd]) => soma + (precos[nome] || 0) * qtd, 0);
    return {
      id: this.id,
      nome: this.nome,
      aberta: !!(this.pagina && !this.pagina.isClosed()),
      iniciadaEm: this.iniciadaEm,
      reinicios: this.reinicios,
      leitura: this.ultimaLeitura,
      valorDropsEmGemas: valorDrops,
      ultimoErro: this.ultimoErro,
      eventos: this.eventos.slice(0, 8),
    };
  }
}
```

### `src/leitor.js`

```js
// Função que roda DENTRO da página do jogo (page.evaluate).
// Só lê o que já está na tela: não faz requisição nenhuma ao servidor do jogo.
// Precisa ser autocontida, porque o Playwright a serializa para o navegador.

export function lerTelaDoJogo(nomesDosDrops) {
  const texto = document.body ? document.body.innerText : '';

  const botaoVisivel = (re) =>
    [...document.querySelectorAll('button')].some(
      (b) => b.offsetParent !== null && re.test((b.innerText || '').trim())
    );

  // "1.234.567" -> 1234567
  const numero = (s) => (s == null ? null : Number(String(s).replace(/\./g, '').replace(',', '.')));

  // Estado da conta, do mais grave para o mais comum.
  let estado = 'desconhecido';
  if (/Conta aberta em outro lugar/i.test(texto) && botaoVisivel(/^Jogar aqui$/i)) {
    estado = 'outra-sessao';
  } else if (botaoVisivel(/^Recarregar agora$/i)) {
    estado = 'desconectado';
  } else if (/Atualizamos nossos Termos/i.test(texto) && botaoVisivel(/^Aceitar$/i)) {
    estado = 'termos';
  } else if (botaoVisivel(/^Logar$/i) || (botaoVisivel(/^Entrar$/i) && /senha/i.test(texto))) {
    estado = 'login';
  } else if (/MODO ULTRA ECONOMIA/i.test(texto) || /MODO ECONOMIA/i.test(texto) || /Sessão/i.test(texto)) {
    estado = 'jogando';
  }

  // Valor e valor por hora logo abaixo de um rótulo da Sessão.
  // Funciona no Modo Economia ("XP TREINADOR / 63.627.172 / 105.614.760/h")
  // e no Ultra Economia ("XP treinador / 443.459.735 / 33.170.551/h").
  const parValor = (rotulo) => {
    const re = new RegExp(rotulo + '\\s*\\n\\s*([\\d.]+)(?:\\s*\\n\\s*([\\d.]+)\\s*\\/h)?', 'i');
    const m = texto.match(re);
    return m ? { total: numero(m[1]), porHora: m[2] ? numero(m[2]) : null } : null;
  };

  const sessao = (texto.match(/Sess[ãa]o\s+((?:\d+h\s*)?\d+\s*min)/i) || [])[1] || null;
  const hunt = texto.match(/([A-ZÀ-Ú][\wÀ-ú .'’-]{1,40}?)\s*·\s*n[íi]vel\s*([\d.]+)/);
  const caçando = /\bcaçando\b/i.test(texto);

  const drops = {};
  for (const nome of nomesDosDrops) {
    // "Boss Tokens ×2" ou "Fragmento de Bicicleta\n×1"
    const re = new RegExp(nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?\\s*\\n?\\s*[×x]\\s*(\\d+)', 'i');
    const m = texto.match(re);
    if (m) drops[nome] = Number(m[1]);
  }

  return {
    estado,
    caçando,
    sessao,
    hunt: hunt ? { nome: hunt[1].trim(), nivel: numero(hunt[2]) } : null,
    xpTreinador: parValor('XP treinador'),
    xpPokemon: parValor('XP pok[eé]mon'),
    ouro: parValor('Gold') || parValor('Ouro'),
    abates: parValor('Abates'),
    capturas: parValor('Capturas'),
    drops,
    lidoEm: new Date().toISOString(),
  };
}
```

### `src/painel.js`

```js
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';

// Painel web: mostra o estado das contas e permite recarregar, retomar e reiniciar.
// Protegido por senha (autenticação básica do navegador).

function compararSeguro(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function iniciarPainel(config, contas, raiz) {
  const app = express();
  const senha = config.painel.senha;

  app.use((req, res, next) => {
    const cabecalho = req.headers.authorization || '';
    const [tipo, valor] = cabecalho.split(' ');
    if (tipo === 'Basic' && valor) {
      const [, recebida] = Buffer.from(valor, 'base64').toString().split(/:(.*)/s);
      if (compararSeguro(recebida || '', senha)) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="Painel PokeIdle", charset="UTF-8"');
    res.status(401).send('Senha necessária.');
  });

  // Ações só por fetch do próprio painel: um formulário de outro site não consegue
  // mandar este cabeçalho, então não dá para disparar ações às escondidas.
  app.use((req, res, next) => {
    if (req.method === 'POST' && req.headers['x-painel'] !== '1') {
      return res.status(403).json({ erro: 'requisição recusada' });
    }
    next();
  });

  app.use(express.json());
  app.use(express.static(path.join(raiz, 'public')));

  const acharConta = (req, res) => {
    const conta = contas.find((c) => c.id === req.params.id);
    if (!conta) res.status(404).json({ erro: 'conta não encontrada' });
    return conta;
  };

  app.get('/api/estado', (req, res) => {
    res.json({
      agora: new Date().toISOString(),
      precos: config.precosEmGemas || {},
      contas: contas.map((c) => c.resumo()),
    });
  });

  app.get('/api/contas/:id/tela', async (req, res) => {
    const conta = acharConta(req, res);
    if (!conta) return;
    try {
      const jpeg = await conta.tela();
      if (!jpeg) return res.status(503).json({ erro: 'navegador fechado' });
      res.set('Content-Type', 'image/jpeg').set('Cache-Control', 'no-store').send(jpeg);
    } catch (erro) {
      res.status(500).json({ erro: String(erro.message || erro) });
    }
  });

  const acao = (nome, fn) =>
    app.post(`/api/contas/:id/${nome}`, async (req, res) => {
      const conta = acharConta(req, res);
      if (!conta) return;
      try {
        const resultado = await fn(conta);
        res.json({ ok: true, resultado });
      } catch (erro) {
        res.status(500).json({ erro: String(erro.message || erro) });
      }
    });

  acao('recarregar', async (conta) => {
    if (!conta.pagina) throw new Error('navegador fechado');
    conta.registrar('recarregada pelo painel');
    await conta.pagina.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
  });

  acao('jogar-aqui', async (conta) => {
    const clicou = await conta.clicarBotao('Jogar aqui');
    if (clicou) conta.registrar('"Jogar aqui" pelo painel');
    return clicou ? 'sessão retomada' : 'não havia botão "Jogar aqui"';
  });

  acao('reiniciar', async (conta) => {
    await conta.reiniciar('pedido pelo painel');
  });

  acao('mostrar', async (conta) => {
    if (!conta.pagina) throw new Error('navegador fechado');
    await conta.pagina.bringToFront();
    return 'janela trazida para a frente na máquina';
  });

  const { host = '127.0.0.1', porta = 8787 } = config.painel;
  app.listen(porta, host, () => {
    console.log(`Painel em http://${host === '0.0.0.0' ? 'localhost' : host}:${porta}`);
  });
}
```

### `public/index.html`

```html
<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Painel PokeIdle</title>
<style>
  :root {
    --fundo: #15111c; --cartao: #211a2c; --borda: #352a45; --texto: #ece6f5; --fraco: #9d91b0;
    --verde: #4ccb7a; --amarelo: #f2c14e; --vermelho: #ef5b6b; --azul: #6fa8ff; --roxo: #a77bf3;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--fundo); color: var(--texto); }
  header { display: flex; flex-wrap: wrap; gap: 12px 24px; align-items: baseline; padding: 16px 20px; border-bottom: 1px solid var(--borda); }
  header h1 { margin: 0; font-size: 18px; }
  .resumo { display: flex; flex-wrap: wrap; gap: 8px 20px; color: var(--fraco); }
  .resumo b { color: var(--texto); font-variant-numeric: tabular-nums; }
  main { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 16px; padding: 16px 20px 40px; }
  .cartao { background: var(--cartao); border: 1px solid var(--borda); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .topo { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .topo h2 { margin: 0; font-size: 16px; }
  .selo { padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; white-space: nowrap; }
  .s-jogando { background: #1d3a29; color: var(--verde); }
  .s-outra-sessao, .s-termos, .s-login { background: #3d3216; color: var(--amarelo); }
  .s-desconectado, .s-fechado, .s-desconhecido { background: #3d1a20; color: var(--vermelho); }
  .linha { color: var(--fraco); font-size: 13px; }
  .linha b { color: var(--texto); }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  td { padding: 3px 0; border-bottom: 1px solid var(--borda); }
  td:nth-child(2), td:nth-child(3) { text-align: right; }
  td:first-child { color: var(--fraco); }
  .drops { display: flex; flex-wrap: wrap; gap: 6px; }
  .drop { background: #2c2240; border-radius: 6px; padding: 2px 8px; font-size: 12px; }
  .botoes { display: flex; flex-wrap: wrap; gap: 6px; }
  button { background: #2c2240; color: var(--texto); border: 1px solid var(--borda); border-radius: 6px; padding: 6px 10px; cursor: pointer; font: inherit; font-size: 13px; }
  button:hover { border-color: var(--roxo); }
  button:disabled { opacity: .5; cursor: wait; }
  .tela { width: 100%; border-radius: 6px; border: 1px solid var(--borda); display: none; cursor: zoom-in; }
  .tela.ampliada { position: fixed; inset: 3vh 3vw; width: 94vw; height: 94vh; object-fit: contain; background: #000; z-index: 10; cursor: zoom-out; }
  details { color: var(--fraco); font-size: 12px; }
  details ul { margin: 6px 0 0; padding-left: 16px; }
  .aviso { color: var(--amarelo); font-size: 13px; }
  .erro { color: var(--vermelho); font-size: 12px; word-break: break-word; }
</style>
</head>
<body>
<header>
  <h1>Painel PokeIdle</h1>
  <div class="resumo" id="resumo">carregando…</div>
</header>
<main id="contas"></main>

<script>
const ROTULOS = {
  jogando: 'Jogando',
  'outra-sessao': 'Aberta em outro lugar',
  desconectado: 'Desconectado',
  login: 'Precisa entrar',
  termos: 'Aceitar os Termos',
  desconhecido: 'Carregando',
  fechado: 'Navegador fechado',
};
const DICAS = {
  login: 'Entre na conta direto na máquina (botão "Mostrar na máquina"). O login fica salvo no perfil.',
  termos: 'O jogo pede para aceitar os Termos novos. Faça isso direto na máquina.',
  'outra-sessao': 'A conta foi aberta em outro aparelho. Use "Jogar aqui" para trazer o jogo de volta para esta máquina.',
};

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('pt-BR'));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function acao(id, nome, botao) {
  botao.disabled = true;
  try {
    const r = await fetch(`/api/contas/${id}/${nome}`, { method: 'POST', headers: { 'X-Painel': '1' } });
    const j = await r.json();
    if (!r.ok) alert(j.erro || 'falhou');
    else if (typeof j.resultado === 'string') alert(j.resultado);
  } catch (e) {
    alert(e.message);
  } finally {
    botao.disabled = false;
    atualizar();
  }
}

function verTela(id) {
  const img = document.getElementById(`tela-${id}`);
  img.src = `/api/contas/${id}/tela?t=${Date.now()}`;
  img.style.display = 'block';
}

function cartao(c) {
  const l = c.leitura || {};
  const estado = c.aberta ? l.estado || 'desconhecido' : 'fechado';
  const linhaHunt = l.hunt ? `${esc(l.hunt.nome)} · nível ${fmt(l.hunt.nivel)}` : (l.caçando ? 'caçando' : '—');
  const linhaValor = (rot, v) => `<tr><td>${rot}</td><td>${fmt(v && v.total)}</td><td>${v && v.porHora != null ? fmt(v.porHora) + '/h' : ''}</td></tr>`;
  const drops = Object.entries(l.drops || {});
  return `
    <section class="cartao" data-id="${esc(c.id)}">
      <div class="topo">
        <h2>${esc(c.nome)}</h2>
        <span class="selo s-${estado}">${ROTULOS[estado] || estado}</span>
      </div>
      <div class="linha">Hunt: <b>${linhaHunt}</b> · Sessão: <b>${esc(l.sessao || '—')}</b></div>
      ${DICAS[estado] ? `<div class="aviso">${DICAS[estado]}</div>` : ''}
      <table>
        ${linhaValor('XP treinador', l.xpTreinador)}
        ${linhaValor('XP pokemon', l.xpPokemon)}
        ${linhaValor('Ouro', l.ouro)}
        ${linhaValor('Abates', l.abates)}
        ${linhaValor('Capturas', l.capturas)}
      </table>
      <div class="drops">
        ${drops.length ? drops.map(([n, q]) => `<span class="drop">${esc(n)} ×${q}</span>`).join('') : '<span class="linha">Nenhum drop raro na sessão</span>'}
      </div>
      <div class="linha">Drops da sessão ≈ <b>${fmt(c.valorDropsEmGemas)} Gemas</b> · reinícios: <b>${c.reinicios}</b> · lido ${l.lidoEm ? new Date(l.lidoEm).toLocaleTimeString('pt-BR') : '—'}</div>
      ${c.ultimoErro ? `<div class="erro">${esc(c.ultimoErro)}</div>` : ''}
      <div class="botoes">
        <button onclick="verTela('${esc(c.id)}')">Ver tela</button>
        <button onclick="acao('${esc(c.id)}','recarregar',this)">Recarregar</button>
        <button onclick="acao('${esc(c.id)}','jogar-aqui',this)">Jogar aqui</button>
        <button onclick="acao('${esc(c.id)}','mostrar',this)">Mostrar na máquina</button>
        <button onclick="if(confirm('Fechar e abrir de novo o navegador desta conta?')) acao('${esc(c.id)}','reiniciar',this)">Reiniciar navegador</button>
      </div>
      <img class="tela" id="tela-${esc(c.id)}" alt="Tela da conta ${esc(c.nome)}" onclick="this.classList.toggle('ampliada')">
      <details><summary>Últimos eventos</summary><ul>${(c.eventos || []).map((e) => `<li>${esc(e)}</li>`).join('')}</ul></details>
    </section>`;
}

let telasAbertas = new Set();

async function atualizar() {
  try {
    const r = await fetch('/api/estado', { cache: 'no-store' });
    const j = await r.json();
    // Guarda quais telas estavam visíveis para não sumirem a cada atualização.
    telasAbertas = new Set([...document.querySelectorAll('.tela')].filter((i) => i.style.display === 'block').map((i) => i.id));
    const ampliada = document.querySelector('.tela.ampliada')?.id;
    const imagens = Object.fromEntries([...document.querySelectorAll('.tela')].map((i) => [i.id, i.src]));

    document.getElementById('contas').innerHTML = j.contas.map(cartao).join('');
    for (const id of telasAbertas) {
      const img = document.getElementById(id);
      if (img) { img.src = imagens[id]; img.style.display = 'block'; if (id === ampliada) img.classList.add('ampliada'); }
    }

    const jogando = j.contas.filter((c) => c.aberta && c.leitura && c.leitura.estado === 'jogando').length;
    const ouroH = j.contas.reduce((s, c) => s + ((c.leitura && c.leitura.ouro && c.leitura.ouro.porHora) || 0), 0);
    const abatesH = j.contas.reduce((s, c) => s + ((c.leitura && c.leitura.abates && c.leitura.abates.porHora) || 0), 0);
    const valor = j.contas.reduce((s, c) => s + (c.valorDropsEmGemas || 0), 0);
    document.getElementById('resumo').innerHTML =
      `<span>Jogando: <b>${jogando}/${j.contas.length}</b></span>` +
      `<span>Ouro/h somado: <b>${fmt(ouroH)}</b></span>` +
      (abatesH ? `<span>Abates/h somados: <b>${fmt(abatesH)}</b></span>` : '') +
      `<span>Drops das sessões ≈ <b>${fmt(valor)} Gemas</b></span>` +
      `<span>Atualizado: <b>${new Date(j.agora).toLocaleTimeString('pt-BR')}</b></span>`;
  } catch (e) {
    document.getElementById('resumo').textContent = 'Sem conexão com o launcher: ' + e.message;
  }
}

atualizar();
setInterval(atualizar, 5000);
</script>
</body>
</html>
```
