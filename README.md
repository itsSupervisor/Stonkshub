# StonksHUB

Launcher grátis para jogos de navegador: até 4 contas abertas no PC, troca de hunt no evento de XP do PokeIdle
e avisos no celular (PWA), passando por um hub central cifrado de ponta a ponta em [stonkshub.com.br](https://stonkshub.com.br).

## Baixar

Os instaladores ficam em [Releases](https://github.com/itsSupervisor/Stonkshub/releases/latest):

| Sistema | Arquivo | Primeira abertura |
| --- | --- | --- |
| Windows 10 e 11 | `StonksHUB-Setup-X.Y.Z.exe` | Sem assinatura digital ainda: em "O Windows protegeu o computador", clique em **Mais informações → Executar assim mesmo**. |
| macOS 12+ (beta) | `StonksHUB-X.Y.Z-mac-arm64.dmg` (Apple Silicon) ou `-mac-x64.dmg` (Intel) | **Ajustes do Sistema → Privacidade e Segurança → Abrir Mesmo Assim**. |
| Linux 64 bits (beta) | `StonksHUB-X.Y.Z-linux-x86_64.AppImage` | `chmod +x StonksHUB-*.AppImage` e abra. |

Depois de instalado, no Windows e no Linux o launcher **avisa quando sai versão nova**: ele baixa em segundo plano e
aparece o botão **Atualizar** na barra. Só instala quando você clica (fecha, instala e abre de novo, com as contas e os
ajustes). No Mac ele avisa e você baixa a versão nova no site.

Confira o arquivo baixado com o `SHA256SUMS.txt` da mesma Release. Os instaladores são gerados pelo GitHub Actions
([.github/workflows/instaladores.yml](.github/workflows/instaladores.yml)), cada um no seu sistema, a partir deste código.

O código é aberto para qualquer um conferir o que ele faz e o que ele **não** faz.

## O que ele nunca faz

- **Não digita nem guarda a senha do jogo.** Você entra em cada conta direto na janela do jogo; o login fica na sessão
  da própria conta.
- **Não aceita Termos, não vende e não saca** nada por você. Compras só pelos assistentes de mercado (Rotom/Radar),
  dentro do teto diário que você define.
- **Não passa o tráfego do jogo por VPN, VPS ou proxy.** Cada conta joga direto do seu PC.
- **No máximo 4 contas**, travado no código.
- **Não pula captcha nem bloqueio de login.** Quando o jogo pede algo seu, o launcher só avisa.
- **O dono do hub não lê os seus dados.** Tudo que vai do celular ao PC passa cifrado de ponta a ponta
  (AES-256-GCM). A chave nasce no seu PC e só sai dele pelo QR do launcher. O hub só repassa mensagens que não
  consegue abrir. Não existe papel de "administrador que vê tudo".

## Partes

| Pasta | O que é |
| --- | --- |
| `app/` | Launcher (Electron), painel local e o app do celular (`app/public`). Ver [app/README.md](app/README.md). |
| `hub/` | Hub central (Cloudflare Worker + D1 + Durable Object): login por e-mail, 2 fatores, vínculo de PCs e repasse cifrado. |
| `docs/` | Guias: [hub](docs/guia-hub.md), [instalação](docs/guia-instalacao.md), [anúncios e Apoie o dev](docs/anuncios.md). |

As extensões de terceiros que o launcher usa (/hunt, Rotom Sniper, Radar de Mercado) **não** estão neste repositório:
o código delas é dos autores. O launcher baixa cada uma direto da **Chrome Web Store** (painel → Mais → Extensões, ou
sozinho na primeira abertura), confere a assinatura do autor e o id fixado em `app/src/extensoes.js`, e guarda em
`dados/extensoes/`. Quem usa o Chrome instala pelos links da loja na mesma tela.

## Rodar

```
cd app && npm install && npm start          # launcher
cd app && npm run testar                    # testes do launcher
cd hub && npm install && npm run dev        # hub local (http://127.0.0.1:8790)
cd hub && npm test                          # testes do hub
```

Segredos nunca ficam no código: a senha do painel fica no `config.json` (fora do git) e os segredos do hub ficam
na Cloudflare (`wrangler secret put SEGREDO`, `RESEND_KEY`). Detalhes em [docs/guia-hub.md](docs/guia-hub.md).

Para gerar uma versão: suba o `version` em `app/package.json`, crie a tag `vX.Y.Z` e envie. O workflow monta os três
instaladores num rascunho de Release; confira e publique.

## Privacidade e segurança

O que o hub guarda e como apagar a conta: [stonkshub.com.br/privacidade.html](https://stonkshub.com.br/privacidade.html).

Achou uma falha? Veja [SECURITY.md](SECURITY.md).

## Licença

[GNU AGPL-3.0](LICENSE). Pode usar, estudar, mudar e distribuir. Se você rodar uma versão modificada do hub
como serviço para outras pessoas, tem que publicar o código dela também.

Não tem ligação com o PokeIdle, a Nintendo ou a The Pokémon Company. Pokémon é marca dos seus donos.
