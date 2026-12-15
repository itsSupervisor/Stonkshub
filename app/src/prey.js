// O Prey do PokeIdle (Mochila → Prey): todo dia, às 18:00 de Brasília, cada cartela liberada ganha uma roletada
// grátis, que sorteia 9 pokémon, um bônus (Dano, Defensivo, Capture Boost ou Spawn) e de 1 a 5 estrelas. Depois o
// jogador escolhe um dos 9. Roletar de novo só uma parte (a lista, o bônus ou as estrelas) custa Coins: 1 mi na
// primeira, e dobra a cada vez na mesma parte.
//
// Aqui fica só a decisão, sem tela: dado o estado das cartelas (lido do jogo) e a conta da /hunt de quanto cada
// opção rende, diz qual é o próximo passo. As roletadas pagas só entram se o jogador ligou e ficam dentro do teto
// do dia em Coins. A cartela 2 (comprada com diamantes) nunca é desbloqueada pelo launcher.

export const PREY_CATEGORIAS = Object.freeze(['pokemon', 'bonus', 'estrelas']);

export const REGRAS_PREY_PADRAO = Object.freeze({
  preyLigado: false, // roletada grátis e escolha, todo dia
  preyPagas: false, // roletadas pagas, dentro do teto
  preyTetoDia: 0, // Coins por dia nas roletadas pagas (todas as cartelas somadas)
  preyMetaEstrelas: 4, // roleta as estrelas até chegar nisto (ou o teto acabar)
  preyObjetivo: 'xp', // 'xp' ou 'shiny': a métrica da conta da /hunt (XP/h ou shiny/h)
});

// O gasto do dia: { dia, gasto, roletadas }. Zera quando o dia do Prey muda.
export function livroDoDia(livro, dia) {
  if (!livro || livro.dia !== dia) return { dia, gasto: 0, roletadas: 0 };
  return { dia, gasto: Math.max(0, Number(livro.gasto) || 0), roletadas: Math.max(0, Number(livro.roletadas) || 0) };
}

const NOME_CAT = { pokemon: 'a lista de pokémon', bonus: 'o bônus', estrelas: 'as estrelas' };

/**
 * O próximo passo do Prey. `estado`: { dia, gold, cartelas: [{ i, bloqueada, lista, pk, bonus, est, custos, analise }] },
 * com `custos` = { pokemon, bonus, estrelas } (o preço da próxima roletada de cada parte) e `analise` =
 * { opcoes: [{ pokeId, nome, liberada, valor, ganhoNaHunt, passa }] } (a conta da /hunt, ou null).
 * Devolve { tipo: 'gratis' | 'escolher' | 'roletar' | 'nada', cartela?, pk?, cat?, custo?, motivo }.
 */
export function decidirPrey(estado, regras, livro) {
  if (!regras || !regras.preyLigado) return { tipo: 'nada', motivo: 'o Prey automático está desligado' };
  if (!estado || !Array.isArray(estado.cartelas)) return { tipo: 'nada', motivo: 'não deu para ler o Prey' };
  const gasto = (livro && livro.gasto) || 0;
  const teto = regras.preyPagas ? Math.max(0, Number(regras.preyTetoDia) || 0) : 0;
  const gold = Number(estado.gold) || 0;
  const meta = Math.min(5, Math.max(1, Number(regras.preyMetaEstrelas) || 4));
  const pra = regras.preyObjetivo === 'shiny' ? ' (mais shiny)' : '';
  const avisos = [];

  for (const c of estado.cartelas) {
    if (!c || c.bloqueada) continue;
    const n = c.i + 1;
    if (!c.bonus) return { tipo: 'gratis', cartela: c.i, motivo: `cartela ${n}: roletada grátis do dia` };

    const opcoes = (c.analise && Array.isArray(c.analise.opcoes)) ? c.analise.opcoes : null;
    if (!opcoes) {
      if (c.pk == null) avisos.push(`cartela ${n}: sem a conta da /hunt para escolher`);
      continue;
    }
    const liberadas = opcoes.filter((o) => o.liberada);
    const melhor = liberadas.reduce((m, o) => (!m || o.valor > m.valor ? o : m), null);
    const foco = c.pk != null ? opcoes.find((o) => o.pokeId === c.pk) || null : melhor;

    // O que uma roletada paga melhoraria, na ordem: sem nenhuma opção que ele cace, a lista; um bônus que não mexe
    // no XP da opção (Capture Boost, ou Defensivo onde ele não morre), o bônus; poucas estrelas, as estrelas.
    let cat = null;
    if (c.pk == null && !liberadas.length) cat = 'pokemon';
    else if (foco && foco.liberada && !(Number(foco.ganhoNaHunt) > 0.001)) cat = 'bonus';
    else if (foco && foco.liberada && (Number(c.est) || 0) < meta) cat = 'estrelas';

    if (cat && teto > 0) {
      const custo = Number(c.custos && c.custos[cat]) || 0;
      if (custo > 0 && gasto + custo <= teto && gold >= custo) {
        return { tipo: 'roletar', cartela: c.i, cat, custo, motivo: `cartela ${n}: roletar ${NOME_CAT[cat]} por ${custo.toLocaleString('pt-BR')} Coins` };
      }
      if (custo > 0) avisos.push(gold < custo ? `cartela ${n}: faltam Coins para roletar ${NOME_CAT[cat]}` : `cartela ${n}: o teto do dia não cobre roletar ${NOME_CAT[cat]} (${custo.toLocaleString('pt-BR')} Coins)`);
    }

    if (c.pk == null) {
      if (!melhor) {
        avisos.push(`cartela ${n}: nenhuma das 9 opções tem hunt liberada para o seu nível`);
        continue;
      }
      return { tipo: 'escolher', cartela: c.i, pk: melhor.pokeId, nome: melhor.nome, motivo: `cartela ${n}: escolher ${melhor.nome || `#${melhor.pokeId}`}${pra}` };
    }
  }
  return { tipo: 'nada', motivo: avisos.length ? avisos.join('; ') : 'cartelas do dia prontas' };
}
