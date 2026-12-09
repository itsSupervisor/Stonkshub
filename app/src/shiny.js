// Aviso de shiny novo na conta. Só observa: a extensão /hunt já remonta o estado do jogo (window.__pokeidleHunt),
// com a lista de pokémon da conta. Quando aparece um pokémon com id que a conta não tinha e ele é shiny, avisa.
// Não clica em nada, não manda nada ao jogo e não lê o chat.

// Roda na página do jogo (mundo MAIN). Na primeira vez instala o vigia; em toda chamada devolve os shiny novos
// desde a última chamada. O primeiro estado que chega vira a base (o que a conta já tinha não avisa).
export function vigiaShiny() {
  const P = window.__pokeidleHunt;
  if (!P || typeof P.on !== 'function') return { ok: false, novos: [] };
  let v = window.__stonksShiny;
  if (!v) {
    v = window.__stonksShiny = { conhecidos: null, novos: [] };
    P.on('estado', (eu) => {
      const lista = eu && Array.isArray(eu.pokemons) ? eu.pokemons : null;
      if (!lista) return;
      if (!v.conhecidos) {
        v.conhecidos = new Set(lista.filter((p) => p && p.id != null).map((p) => String(p.id)));
        return;
      }
      for (const p of lista) {
        if (!p || p.id == null) continue;
        const id = String(p.id);
        if (v.conhecidos.has(id)) continue;
        v.conhecidos.add(id);
        if ((p.shiny === true || p.shiny === 1) && v.novos.length < 20) {
          const iv = p.ivs && typeof p.ivs === 'object' ? Object.values(p.ivs).reduce((s, x) => s + (Number(x) || 0), 0) : null;
          v.novos.push({ id, nome: p.nome, level: p.level, potencia: p.potencia, qualidade: p.quality ?? p.qualidade, iv });
        }
      }
    });
  }
  return { ok: true, novos: v.novos.splice(0) };
}

export const scriptVigiaShiny = () => `(${vigiaShiny.toString()})()`;

// Confere o que voltou da página (vem de um mundo que o launcher não controla): só texto curto e números.
export function lerShinys(r) {
  if (!r || !Array.isArray(r.novos)) return [];
  const num = (x) => (Number.isFinite(Number(x)) && x !== null && x !== '' ? Number(x) : null);
  return r.novos.slice(0, 5).map((p) => ({
    nome: (typeof p.nome === 'string' ? p.nome : '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || 'Pokémon',
    nivel: num(p.level),
    potencia: num(p.potencia),
    qualidade: num(p.qualidade),
    iv: num(p.iv),
  }));
}

// "Nv 120 · IV 142 · P3 · Q 0,912"
export function textoShiny(pk) {
  const partes = [];
  if (pk.nivel != null) partes.push(`Nv ${pk.nivel.toLocaleString('pt-BR')}`);
  if (pk.iv != null) partes.push(`IV ${pk.iv}`);
  if (pk.potencia != null) partes.push(`P${pk.potencia}`);
  if (pk.qualidade != null) partes.push(`Q ${pk.qualidade.toFixed(3).replace('.', ',')}`);
  return partes.length ? partes.join(' · ') : 'Shiny novo na conta.';
}
