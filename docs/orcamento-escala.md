# StonksHUB · orçamento para escalar

Valores vistos em 08/12/2026, em dólar e sem impostos. A Cloudflare cobra no cartão cadastrado (final 3788).

## Hoje (1 pessoa usando o painel, 1 servidor, até 4 contas)

| Item | Plano | Custo |
|---|---|---|
| Domínio stonkshub.com.br | registro.br | o valor anual pago no registro.br |
| DNS do domínio | Cloudflare Free | US$ 0 |
| Túnel do painel (cloudflared) | incluído na conta | US$ 0 |
| Login na frente do painel (Access) | Zero Trust Free, até 50 usuários | US$ 0 |
| Notificações no celular (Web Push) | serviços do Google e da Apple | US$ 0 |
| Monitor externo | Healthchecks Hobbyist (até 20 checks; usamos 1) | US$ 0 |
| **Total por mês** | | **US$ 0** (+ domínio por ano) |

## Quando cresce, o que muda

### Mais pessoas acessando o painel (Access)
O Zero Trust Free vai até **50 usuários**. Acima disso, o plano é o **Zero Trust Standard, US$ 7 por usuário/mês**, cobrado
por todos os usuários, não só pelos que passam de 50. A troca não acontece sozinha: é preciso escolher o plano.

| Usuários no painel | Plano | Por mês |
|---|---|---|
| 1 a 50 | Free | US$ 0 |
| 51 | Standard | US$ 357 |
| 75 | Standard | US$ 525 |
| 100 | Standard | US$ 700 |

O Standard também traz 30 dias de logs, sem limite de usuários e suporte por ticket.

### Avisos por SMS, WhatsApp ou ligação quando o servidor cai (Healthchecks)
O plano grátis avisa por e-mail, Telegram, app e outras integrações, mas **não manda SMS nem liga**.

| Plano | Por mês | O que muda |
|---|---|---|
| Hobbyist | US$ 0 | 20 checks |
| Business | US$ 20 (ou US$ 192/ano) | 100 checks, 50 SMS/WhatsApp e 20 ligações por mês |
| Business Plus | US$ 80 (ou US$ 768/ano) | 1.000 checks, 500 SMS/WhatsApp e 100 ligações por mês |

Com 1 servidor, o grátis basta. Cada servidor novo usa mais 1 check.

### Mais de 4 contas do jogo
O launcher trava em 4 contas por servidor, e o design trata "perfis e mais de 4 contas" como mudança de escopo. Para
mais contas, o caminho é **outro servidor com outra internet comercial**, porque as regras do jogo não deixam usar VPN,
VPS, proxy ou datacenter.

Custo por servidor novo:
- o computador e a internet (fora da Cloudflare);
- mais 1 túnel, sem custo na conta;
- mais 1 check no Healthchecks, que cabe no grátis até 20.

O painel e o Access continuam os mesmos.

Antes de comprar uma máquina, meça a RAM e a CPU de uma conta jogando com lives ligadas. Cada live usa de 150 a 300 MB de RAM.

### App na Google Play (opcional)
O APK pode ser instalado direto no celular, sem custo. Publicar na Google Play exige uma conta de desenvolvedor do Google, com
taxa única. Confira o valor na página do Play Console antes de pagar.

## Resumo

- Até 50 pessoas no painel, 1 servidor e avisos por e-mail ou app: **US$ 0 por mês**.
- O primeiro custo que aparece é o Access acima de 50 usuários: **US$ 7 por usuário/mês**, para todos os usuários.
- Avisos por SMS ou ligação custam a partir de **US$ 20 por mês**.
