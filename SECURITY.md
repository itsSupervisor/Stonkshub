# Segurança

## Como reportar uma falha

Use o reporte privado do GitHub: aba **Security** → **Report a vulnerability** neste repositório.
Não abra issue pública para falhas que ainda não foram corrigidas.

Conte o que dá para fazer, os passos para reproduzir e o que você esperava. Respondemos assim que possível e
avisamos quando a correção for publicada. Teste só na sua própria conta e no seu próprio PC (ou no hub local,
`cd hub && npm run dev`): não acesse dados de outras pessoas nem sobrecarregue o stonkshub.com.br.

## O que o sistema promete

- O hub não consegue ler o que passa entre celular e PC: cifra AES-256-GCM de ponta a ponta, com a chave criada no
  PC e entregue ao celular só pelo QR (depois do `#`, que não vai ao servidor). Cada pedido tem nonce e horário;
  repetição e pedido velho são recusados pelo PC.
- Nenhuma proteção depende de código escondido. Os segredos ficam só na Cloudflare (hub) ou no PC do jogador
  (`config.json`, `hub.json` cifrado pelo Windows).
- Login sem senha (código por e-mail) com limites por IP e por e-mail, 2 fatores opcional (TOTP) com códigos de
  recuperação de uso único.
- O launcher bloqueia navegação para fora, janelas extras, permissões do navegador e chamadas internas de origem
  estranha; a porta de depuração só existe em desenvolvimento.
- O app do celular tem CSP rígida: sem scripts de terceiros, sem rastreadores. Os anúncios são só imagem e texto
  servidos pelo próprio hub.

## Fora do escopo

- Falhas do próprio jogo PokeIdle ou das extensões de terceiros.
- Ataques que exigem acesso ao PC do jogador já desbloqueado.
