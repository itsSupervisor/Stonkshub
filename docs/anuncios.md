# Anúncios na vitrine (topo do Início)

A vitrine mostra Pokémon com imagem e os 4 dados básicos, rolando para o lado: o do meio fica colorido, os das laterais cinza.
Aparece com a etiqueta **Anúncios** (propaganda identificada). Não tem rede de anúncios nem rastreador: só imagem e
texto servidos pelo próprio StonksHUB.

Cada cartão mostra: nome, **Nv** e os selos **N** (nota da calculadora), **IV** (IV somado), **Q** (qualidade) e **P** (potência),
iguais aos do jogo. Shiny ganha o selo "Shiny".

## Entrar um anúncio pago

1. O anunciante manda:
   - a **imagem**: **PNG, WebP, JPG ou GIF**, até 300 KB, quadrada de preferência (256×256). SVG não é aceito, porque
     pode levar código. O script confere o tipo pelo conteúdo do arquivo, não pelo nome.
     A imagem tem que ser dele ou ele tem que ter direito de usar. Sprite/arte oficial de Pokémon é da
     Nintendo/The Pokémon Company: prefira print do próprio Pokémon no jogo ou arte autorizada.
   - a **ficha** do Pokémon, copiada pela extensão (botão de copiar ficha do Radar). Ela vem assim:

     ```
     # Charizard — ficha do PokeIdle
     Espécie: Charizard
     Shiny: sim
     Nível: 50
     Potência: P5
     Qualidade: 1.579
     IV somado: 151
     Nota da Calculadora: 8.4
     ```
2. Salve a ficha num arquivo `.txt` e rode, na pasta `app`:

   ```
   node scripts/novo-anuncio.mjs --ficha ficha.txt --imagem foto.png --preco "1.200 Gemas" [--link https://...] [--ate 2027-01-31]
   ```

   - `--link`: opcional, só `https://` (abre ao tocar no cartão do meio).
   - `--ate`: opcional; depois dessa data o anúncio some sozinho da vitrine.
   - O script lê os 4 dados da ficha, avisa se faltar algum, copia a imagem para `public/anuncios/img/` com nome seguro
     e acrescenta em `public/anuncios/anuncios.json`. No primeiro anúncio pago, os de "Exemplo" saem.
   - No máximo 12 anúncios.
3. Publique: `cd ../hub` e `npx wrangler deploy`. O launcher de cada jogador também mostra a vitrine no painel local
   quando for atualizado.

Para tirar um anúncio: apague a entrada no `anuncios.json` (e a imagem) e publique de novo.

# Apoie o dev (Pix)

Com a chave Pix (a aleatória é a mais indicada), rode na pasta `app`:

```
node scripts/gerar-pix.mjs <chave> [nome] [cidade]
```

Isso cria `public/apoio/pix.json` (Pix copia e cola, sem valor fixo) e `public/apoio/pix.svg` (QR). Leia o QR com o app do
seu banco para conferir e publique (`cd ../hub` e `npx wrangler deploy`). Enquanto esses arquivos não existem, a parte
"Apoie o dev" fica escondida. A chave Pix é pública por natureza: é o que se mostra para receber.

### Link do Nubank e como anunciar

`public/apoio/pix.json` também guarda:

- `link`: o link de cobrança do Nubank (`https://nubank.com.br/cobrar/...`). Vira o botão "Pagar pelo link do Nubank".
- `anuncio.discord`: o convite do Discord (`https://discord.gg/...` ou `https://discord.com/invite/...`). Vira o botão "Abrir o Discord" no passo a passo "Anuncie o seu Pokémon".
- `anuncio.preco`: o valor do anúncio, por exemplo `"R$ 10 por semana"`. Aparece no primeiro passo.

Campos vazios ficam escondidos. A pessoa paga, manda o comprovante, a ficha e a imagem no Discord, e o dono entra o anúncio com `scripts/novo-anuncio.mjs`.
