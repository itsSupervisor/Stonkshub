// Ações que o launcher faz no jogo PELA INTERFACE, como um jogador: clica nos mesmos botões.
// Nenhuma chamada direta às APIs do jogo.
//
// Caminho para trocar de hunt (observado em 08/12/2026, v1.528.12):
//   button[data-modal="mapa"] → button.mapa-reg-bt[data-regiao=R] → button.mapa-modo-bt[data-modo="lista"]
//   → (Outland) select#f-outland → button.ml-linha[data-slug=S] ("CAÇAR ▸"; a atual tem a classe "on")
//   → #modal-fechar

export async function irParaHunt(alvo) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (el) => !!el && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
  const aguardar = async (fn, ms = 6000) => {
    const fim = Date.now() + ms;
    while (Date.now() < fim) {
      const v = fn();
      if (v) return v;
      await espera(150);
    }
    return null;
  };
  const fechar = () => {
    const b = document.querySelector('#modal-fechar');
    if (visivel(b)) b.click();
  };

  try {
    const botaoMapa = document.querySelector('button[data-modal="mapa"]');
    if (!botaoMapa) return { ok: false, motivo: 'não achei o botão Mapa' };
    botaoMapa.click();

    const regiao = await aguardar(() => document.querySelector(`button.mapa-reg-bt[data-regiao="${alvo.regiao}"]`));
    if (!regiao) return fechar(), { ok: false, motivo: `não achei a região ${alvo.regiao}` };
    if (regiao.classList.contains('mapa-area-travada')) return fechar(), { ok: false, motivo: `região ${alvo.regiao} travada para o nível atual` };
    regiao.click();
    await espera(600);

    const lista = await aguardar(() => document.querySelector('button.mapa-modo-bt[data-modo="lista"]'));
    if (lista && !lista.classList.contains('on')) lista.click();

    let outlandJaEstava = true;
    if (alvo.regiao === 'outland') {
      const sel = await aguardar(() => document.querySelector('select#f-outland'));
      if (!sel) return fechar(), { ok: false, motivo: 'não achei a escolha de Outland' };
      const opcao = [...sel.options].find((o) => new RegExp(`^\\s*Outland ${alvo.outland}\\s*·`).test(o.textContent));
      if (!opcao) return fechar(), { ok: false, motivo: `não achei a Outland ${alvo.outland}` };
      if (opcao.disabled) return fechar(), { ok: false, motivo: `Outland ${alvo.outland} travada para o nível atual` };
      if (sel.value !== opcao.value) {
        outlandJaEstava = false;
        sel.value = opcao.value;
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        await espera(800);
      }
    }

    // A hunt atual aparece em #eco-onde: "Numel · nível 500" ou "Ancient Pupitar · Outland 3 · nível 150".
    const naHuntCerta = () => {
      const t = ((document.querySelector('#eco-onde') || {}).textContent || '').toLowerCase();
      const partes = t.split('·').map((s) => s.trim());
      const nome = (partes[0] || '').replace(/\s+/g, '_');
      const bateNome = alvo.slug === nome || alvo.slug.startsWith(nome + '_');
      const bateOutland = alvo.regiao !== 'outland' || partes.some((p) => p === `outland ${alvo.outland}`);
      return !!nome && bateNome && bateOutland;
    };

    if (outlandJaEstava && naHuntCerta()) {
      fechar();
      return { ok: true, jaEstava: true, motivo: 'já estava nessa hunt' };
    }

    // O jogo só deixa trocar de hunt fora de combate ("Em combate — espere 3s sem tomar nem dar dano") e alguns
    // segundos depois de entrar numa área: caçando, essa janela abre entre as ondas. Por isso tenta de novo por até
    // ~75 s, como um jogador que clica até passar. Com a tela estreita (o jogo vira a versão de celular, abaixo de
    // 720 px), clicar na linha só abre a ficha da hunt: a troca é no botão "Caçar" da ficha (#hunt-analyser .ha-cacar).
    // A lista pode ser redesenhada depois de trocar a região ou a Outland: procura a linha de novo a cada tentativa
    // e só dá a troca como feita quando a hunt na tela mudar.
    const fim = Date.now() + 75_000;
    let tentativa = 0;
    let bloqueio = '';
    while (Date.now() < fim) {
      tentativa++;
      if (!visivel(document.querySelector('#modal-fechar'))) {
        document.querySelector('button[data-modal="mapa"]').click();
        await espera(1000);
      }
      const linha = await aguardar(() => document.querySelector(`button.ml-linha[data-slug="${alvo.slug}"]`));
      if (!linha) return fechar(), { ok: false, motivo: `não achei a área ${alvo.slug}` };
      if (linha.getAttribute('aria-disabled') === 'true') return fechar(), { ok: false, motivo: `a área ${alvo.slug} está travada` };
      linha.click();
      await espera(400);
      const cacar = document.querySelector('#hunt-analyser .ha-cacar');
      if (visivel(cacar)) {
        if (cacar.disabled) return fechar(), { ok: false, motivo: `a área ${alvo.slug} está travada para o nível atual` };
        cacar.click();
      }
      if (await aguardar(naHuntCerta, 2500)) {
        fechar();
        return { ok: true, jaEstava: false, motivo: `hunt trocada (tentativa ${tentativa})` };
      }
      const aviso = [...document.querySelectorAll('.toast, #toast, [class*="toast"]')].map((t) => (t.textContent || '').trim()).find((t) => /espere|wait|espera/i.test(t));
      if (aviso) bloqueio = aviso.slice(0, 120);
      await espera(1200);
    }
    fechar();
    return { ok: false, motivo: `cliquei na área por 75 s, mas a hunt não mudou${bloqueio ? ` (o jogo disse: ${bloqueio})` : ''}` };
  } catch (erro) {
    fechar();
    return { ok: false, motivo: String((erro && erro.message) || erro) };
  }
}

// Lê (sem caçar nada) as áreas de uma região e, na Outland, as opções de 1 a 40. Abre e fecha o mapa.
export async function listarAreas(regiao) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (el) => !!el && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
  const aguardar = async (fn, ms = 6000) => {
    const fim = Date.now() + ms;
    while (Date.now() < fim) {
      const v = fn();
      if (v) return v;
      await espera(150);
    }
    return null;
  };
  const fechar = () => {
    const b = document.querySelector('#modal-fechar');
    if (visivel(b)) b.click();
  };
  try {
    const botaoMapa = document.querySelector('button[data-modal="mapa"]');
    if (!botaoMapa) return { ok: false, motivo: 'não achei o botão Mapa' };
    botaoMapa.click();
    const bt = await aguardar(() => document.querySelector(`button.mapa-reg-bt[data-regiao="${regiao}"]`));
    if (!bt) return fechar(), { ok: false, motivo: `não achei a região ${regiao}` };
    bt.click();
    await espera(600);
    const lista = await aguardar(() => document.querySelector('button.mapa-modo-bt[data-modo="lista"]'));
    if (lista && !lista.classList.contains('on')) lista.click();
    await aguardar(() => document.querySelector('button.ml-linha'));
    const areas = [...document.querySelectorAll('button.ml-linha')].map((b) => {
      const partes = (b.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
      const nivel = (partes.find((p) => /^Nv\s/.test(p)) || '').replace(/\D/g, '');
      return { slug: b.dataset.slug, nome: partes[0] || b.dataset.slug, nivel: nivel ? Number(nivel) : null, atual: b.classList.contains('on') };
    });
    const sel = document.querySelector('select#f-outland');
    const outlands =
      regiao === 'outland' && sel
        ? [...sel.options].map((o) => {
            const t = o.textContent.replace(/\s+/g, ' ').trim();
            const n = t.match(/^Outland (\d+)/);
            const nv = t.match(/Nv ([\d.]+)/);
            return { numero: n ? Number(n[1]) : null, texto: t, nivelMinimo: nv ? Number(nv[1].replace(/\./g, '')) : 0, travada: o.disabled };
          })
        : [];
    fechar();
    return { ok: true, regiao, areas, outlands };
  } catch (erro) {
    fechar();
    return { ok: false, motivo: String((erro && erro.message) || erro) };
  }
}

export function scriptListarAreas(regiao) {
  if (!/^[a-z]{1,20}$/.test(regiao)) throw new Error('região inválida');
  return `(${listarAreas.toString()})(${JSON.stringify(regiao)})`;
}

export function scriptIrParaHunt(alvo) {
  return `(${irParaHunt.toString()})(${JSON.stringify(alvo)})`;
}

// O ranking da extensão /hunt (roda na página, no mundo MAIN, onde a extensão expõe window.__pokeidleHunt).
// Lê só o que a extensão já calcula para o pokémon em campo: nada de chamar o servidor do jogo.
export async function rankingHunt() {
  const P = window.__pokeidleHunt;
  if (!P || !P.calculo || !P.engine || !P.carregarJogo) return { ok: false, motivo: 'a extensão /hunt não está carregada' };
  if (!P.calculo.pronto()) return { ok: false, motivo: 'a /hunt ainda não leu o pokémon em campo' };
  try {
    const jogo = await P.carregarJogo();
    const pk = P.calculo.pkAtivo();
    // A automação decide pelos filtros dela, não pelo que está escolhido na janela da /hunt: todas as regiões, só as
    // hunts liberadas, com poção. Da /hunt vem só o que é estado do jogo (a tipagem do dia).
    const daTela = P.calculo.opcoes() || {};
    const op = { ordem: 'xp', soLiberadas: true, comPocao: true, tipoDoDia: daTela.tipoDoDia ?? null };
    const r = P.engine.analisar(pk, P.calculo.contexto(jogo, pk), op);
    const linhas = r.linhas
      .filter((l) => l.liberada && !l.inviavel)
      .map((l) => ({
        slug: l.slug, nome: l.nome, nivel: l.nivel, regiao: l.regiao,
        kph: Math.round(l.kph || 0),
        xpTreinadorH: Math.round(l.xpTreinadorH || 0),
        xpPokemonH: Math.round(l.xpPokemonH || 0),
        ouroH: Math.round(l.ouroH || 0),
        shinyH: l.shinyH || 0,
      }));
    const melhor = (lista, campo) => lista.reduce((m, l) => (!m || l[campo] > m[campo] ? l : m), null);
    return {
      ok: true,
      pokemon: { nome: pk.nome, nivel: pk.level },
      bonusXp: r.bonusXp ? { treinador: r.bonusXp.treinador, pokemon: r.bonusXp.pokemon } : null,
      melhores: {
        xpTreinador: melhor(linhas, 'xpTreinadorH'),
        xpPokemon: melhor(linhas, 'xpPokemonH'),
        ouro: melhor(linhas, 'ouroH'),
        outland: melhor(linhas.filter((l) => l.regiao === 'outland'), 'kph'),
        // Na Outland não rola shiny.
        shiny: melhor(linhas.filter((l) => l.regiao !== 'outland' && l.shinyH > 0), 'shinyH'),
      },
      total: linhas.length,
    };
  } catch (erro) {
    return { ok: false, motivo: `a /hunt falhou: ${String((erro && erro.message) || erro).slice(0, 200)}` };
  }
}

export function scriptRankingHunt() {
  return `(${rankingHunt.toString()})()`;
}

// Os bônus ativos agora (shiny, captura, XP de live) e o estado da Twitch e da Kick, lidos do estado do jogo que a /hunt
// já guarda (window.__pokeidleHunt.calculo.eu()). Nada de chamar o servidor.
export async function bonusJogo() {
  const P = window.__pokeidleHunt;
  const eu = P && P.calculo && P.calculo.eu && P.calculo.eu();
  if (!eu) return { ok: false, motivo: 'a /hunt ainda não leu o estado do jogo' };
  const agora = Date.now();
  let tipos = [];
  try {
    const jogo = await P.carregarJogo();
    const pk = P.calculo.pkAtivo();
    tipos = (pk && P.calculo.contexto(jogo, pk).consts.tiposBoost) || [];
  } catch (e) { /* sem o multiplicador da loja, vale 2 (o do jogo em 12/2026) */ }
  const multLoja = (chave) => Number((tipos.find((b) => b.chave === chave) || {}).mult) || 2;
  const fontes = { shiny: [], captura: [], xp: [] };
  const lojaAte = (eu.loja && eu.loja.boosts) || {};
  if (agora < (lojaAte.shiny || 0)) fontes.shiny.push({ nome: 'Shiny Boost (loja)', mult: multLoja('shiny'), ate: lojaAte.shiny });
  if (agora < (lojaAte.captura || 0)) fontes.captura.push({ nome: 'Capture Boost (loja)', mult: multLoja('captura'), ate: lojaAte.captura });
  const lives = {};
  for (const [chave, nome] of [['twitch', 'Twitch'], ['kick', 'Kick']]) {
    const l = eu[chave];
    if (!l) continue;
    const pct = Number(l.pct) || 0;
    for (const tipo of ['shiny', 'captura', 'xp']) {
      const ate = Number(l.bonus && l.bonus[tipo]) || 0;
      if (agora < ate && pct > 0) fontes[tipo].push({ nome, mult: 1 + pct / 100, ate });
    }
    lives[chave] = {
      vinculado: !!l.vinculado,
      login: l.login || null,
      pct,
      minutos: Number(l.minutos) || 60,
      recompensas: (l.recompensas || []).map((r) => ({ tipo: r.tipo, titulo: r.titulo, custo: Number(r.custo) || 0 })),
      pacotes: (l.pacotes || []).map(Number).filter(Boolean),
      bonusAte: { shiny: Number(l.bonus && l.bonus.shiny) || 0, captura: Number(l.bonus && l.bonus.captura) || 0, xp: Number(l.bonus && l.bonus.xp) || 0 },
      aoVivo: (l.oficiais || []).filter((o) => o.aoVivo && o.ativo !== false).map((o) => ({ canal: String(o.login || o.slug || ''), nome: o.nome, espectadores: Number(o.espectadores) || 0 })),
      oficiais: (l.oficiais || []).filter((o) => o.ativo !== false).map((o) => String(o.login || o.slug || '')),
    };
  }
  const resumo = (lista) => ({
    mult: lista.reduce((m, f) => m * f.mult, 1),
    restaMin: lista.length ? Math.max(...lista.map((f) => f.ate - agora)) / 60000 : 0,
    fontes: lista,
  });
  // Boost dos Atrasados (o "bônus de novato" da loja): eu.loja.atrasados.alvo é o nível em que ele acaba; vale enquanto o
  // treinador estiver abaixo dele. XP ×500 até o nv 3000 e ×10 depois (shared/boost-atrasados.mjs do jogo, v1.540.6).
  const at = eu.loja && eu.loja.atrasados;
  const nivelAgora = Math.floor(Number(eu.level)) || 0;
  const alvoAt = at ? Math.floor(Number(at.alvo)) || 0 : 0;
  const atrasados = alvoAt > nivelAgora
    ? { ativo: true, alvo: alvoAt, nivel: nivelAgora, mult: Number(at.mult) > 1 ? Number(at.mult) : nivelAgora < 3000 ? 500 : 10 }
    : { ativo: false, alvo: alvoAt || null, nivel: nivelAgora };
  return { ok: true, agora, shiny: resumo(fontes.shiny), captura: resumo(fontes.captura), xpLives: resumo(fontes.xp), lives, atrasados };
}

export function scriptBonusJogo() {
  return `(${bonusJogo.toString()})()`;
}

// ---------- Torre Eterna ----------
// Caminho (lido do cliente do jogo, v1.537.4): #ir-centro (ou #eco-ir-centro no modo economia) → button[data-modal="torre"]
//   → #trr-janela: .trr-j-estado.<livre|usada|curso|fechada|carregando> · button[data-trr-alvo=N] (classe "sem" = faltam
//   tokens) · #trr-entrar → caixa de confirmação do próprio jogo: #confirmar-sim ("Subir (×custo)").
// Antes de subir, guarda a hunt atual (região e área marcadas no mapa) para voltar a ela quando a torre acabar.
export async function subirTorre(alvo) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (el) => !!el && !el.classList.contains('hidden') && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
  const aguardar = async (fn, ms = 8000) => {
    const fim = Date.now() + ms;
    while (Date.now() < fim) {
      const v = fn();
      if (v) return v;
      await espera(200);
    }
    return null;
  };
  const fechar = () => {
    const b = document.querySelector('#modal-fechar');
    if (visivel(b)) b.click();
  };
  const estadoJanela = () => {
    const e = document.querySelector('#trr-janela .trr-j-estado');
    if (!e) return null;
    return ['curso', 'usada', 'fechada', 'carregando', 'livre'].find((id) => e.classList.contains(id)) || 'livre';
  };
  const pedeCentro = () => [...document.querySelectorAll('#trr-janela .trr-j-detalhe')].some((p) => /centro pok/i.test(p.textContent || ''));
  const abrirTorre = async () => {
    const menu = document.querySelector('button[data-modal="torre"]');
    if (!menu || menu.classList.contains('hidden')) return 'fechada';
    const antes = document.querySelector('#trr-janela');
    if (antes) antes.remove(); // nada de ler a janela da vez anterior
    menu.click();
    const ok = await aguardar(() => document.querySelector('#trr-entrar') && estadoJanela() !== 'carregando' && estadoJanela());
    return ok ? null : 'a janela da Torre não abriu';
  };
  const irAoCentro = async () => {
    const bt = [document.querySelector('#ir-centro'), document.querySelector('#eco-ir-centro')].find(visivel);
    if (!bt) return false;
    await aguardar(() => !bt.disabled, 20000);
    if (bt.disabled) return false;
    bt.click();
    await espera(2500);
    return true;
  };

  try {
    if (!Number.isInteger(alvo)) return { ok: false, motivo: 'andar inválido' };
    const P = window.__pokeidleHunt;
    const eu = P && P.calculo && P.calculo.eu && P.calculo.eu();
    if (eu && eu.torre) return { ok: false, motivo: 'curso' };

    // 1) a hunt atual, para voltar depois
    let voltar = null;
    const botaoMapa = document.querySelector('button[data-modal="mapa"]');
    if (botaoMapa) {
      botaoMapa.click();
      const lista = await aguardar(() => document.querySelector('button.mapa-modo-bt[data-modo="lista"]'), 6000);
      if (lista && !lista.classList.contains('on')) lista.click();
      const linha = await aguardar(() => document.querySelector('button.ml-linha.on'), 4000);
      const reg = document.querySelector('button.mapa-reg-bt.on, button.mapa-reg-bt[aria-pressed="true"], button.mapa-reg-bt[aria-current="true"]');
      if (linha && reg) {
        voltar = { regiao: reg.dataset.regiao, slug: linha.dataset.slug, outland: null, nome: ((linha.innerText || '').split('\n')[0] || '').trim().slice(0, 40) };
        if (voltar.regiao === 'outland') {
          const sel = document.querySelector('select#f-outland');
          const op = sel && sel.options[sel.selectedIndex];
          const n = op && op.textContent.match(/Outland (\d+)/);
          voltar.outland = n ? Number(n[1]) : null;
        }
      }
      fechar();
      await espera(500);
    }

    // 2) a janela da Torre (a entrada é pelo Centro Pokemon)
    let erro = await abrirTorre();
    if (erro) return fechar(), { ok: false, motivo: erro, voltar };
    if (pedeCentro()) {
      fechar();
      await espera(400);
      if (!(await irAoCentro())) return { ok: false, motivo: 'não consegui ir ao Centro Pokemon', voltar };
      erro = await abrirTorre();
      if (erro) return fechar(), { ok: false, motivo: erro, voltar };
      await aguardar(() => !pedeCentro(), 5000);
      if (pedeCentro()) return fechar(), { ok: false, motivo: 'o jogo ainda pede o Centro Pokemon', voltar };
    }
    const est = estadoJanela();
    if (est !== 'livre') return fechar(), { ok: false, motivo: est, voltar };

    // No Centro, cura a equipe na enfermeira antes: o jogo não deixa subir com a equipe caída ("Cure a equipe antes de subir").
    const curar = [document.querySelector('#centro-curar'), document.querySelector('#eco-curar')].find(visivel);
    if (curar && !curar.disabled) {
      fechar();
      await espera(400);
      curar.click();
      await espera(2000);
      erro = await abrirTorre();
      if (erro) return fechar(), { ok: false, motivo: erro, voltar };
    }

    // 3) o andar alvo
    const botaoAlvo = () => document.querySelector(`#trr-janela button[data-trr-alvo="${alvo}"]`);
    if (!botaoAlvo()) return fechar(), { ok: false, motivo: `o jogo não oferece o andar ${alvo}`, voltar };
    botaoAlvo().click();
    if (!(await aguardar(() => botaoAlvo() && botaoAlvo().classList.contains('on'), 4000))) return fechar(), { ok: false, motivo: 'não consegui escolher o andar', voltar };
    if (botaoAlvo().classList.contains('sem')) return fechar(), { ok: false, motivo: 'tokens', voltar };
    const entrar = document.querySelector('#trr-entrar');
    if (!entrar || entrar.disabled) return fechar(), { ok: false, motivo: /token/i.test((entrar && entrar.textContent) || '') ? 'tokens' : 'o botão de entrar está travado', voltar };
    entrar.click();

    // 4) a confirmação do próprio jogo: só clica se for a da Torre
    const sim = await aguardar(() => { const b = document.querySelector('#confirmar-sim'); return visivel(b) ? b : null; }, 6000);
    if (!sim) return fechar(), { ok: false, motivo: 'a confirmação não apareceu', voltar };
    if (!/^\s*subir\b/i.test(sim.textContent || '')) {
      const nao = document.querySelector('#confirmar-nao');
      if (nao) nao.click();
      return fechar(), { ok: false, motivo: `confirmação inesperada: ${(sim.textContent || '').trim().slice(0, 40)}`, voltar };
    }
    sim.click();

    // 5) entrou? Se o jogo recusar, o motivo aparece por 2,6 s no aviso #toast: guarda o texto.
    let recusa = '';
    const entrou = await aguardar(() => {
      const toast = document.querySelector('#toast');
      if (visivel(toast) && (toast.textContent || '').trim()) recusa = toast.textContent.trim().slice(0, 140);
      const e2 = P && P.calculo && P.calculo.eu && P.calculo.eu();
      return (e2 && e2.torre) || estadoJanela() === 'curso' || visivel(document.querySelector('#torre-sair')) || visivel(document.querySelector('#eco-torre-sair'));
    }, 15000);
    fechar();
    if (entrou) return { ok: true, motivo: `subindo até ${alvo}`, voltar };
    if (/já usou a entrada/i.test(recusa)) return { ok: false, motivo: 'usada', voltar };
    if (/faltam boss tokens/i.test(recusa)) return { ok: false, motivo: 'tokens', voltar };
    return { ok: false, motivo: recusa ? `o jogo recusou: ${recusa}` : 'confirmei, mas a subida não começou', voltar };
  } catch (e) {
    fechar();
    return { ok: false, motivo: String((e && e.message) || e) };
  }
}

export function scriptSubirTorre(alvo) {
  if (![10, 20, 30, 40, 50, 60, 100].includes(alvo)) throw new Error('andar inválido');
  return `(${subirTorre.toString()})(${JSON.stringify(alvo)})`;
}

// Só lê: a conta está na torre agora? (estado que a /hunt remonta, ou o botão "Sair da Torre" na tela)
export function lerTorre() {
  const visivel = (el) => !!el && !el.classList.contains('hidden') && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
  const P = window.__pokeidleHunt;
  const eu = P && P.calculo && P.calculo.eu && P.calculo.eu();
  const t = eu && eu.torre;
  const naTela = visivel(document.querySelector('#torre-sair')) || visivel(document.querySelector('#eco-torre-sair'));
  return { ok: true, emCurso: !!t || naTela, andar: t && Number.isFinite(Number(t.andar)) ? Number(t.andar) : null, alvo: t && Number.isFinite(Number(t.alvo)) ? Number(t.alvo) : null };
}

export const scriptLerTorre = () => `(${lerTorre.toString()})()`;

// ---------- Modo do jogo (Normal, Economia, Ultra Economia) ----------
// Lido do cliente do jogo em 12/2026: #btn-config → #cfg-aba-desempenho → interruptores #cfg-economia e #cfg-ultra (classe
// "on" quando ligados). O jogo guarda a escolha no localStorage (cfg-economia / cfg-ultra = '1').
export async function modoDoJogo(alvo) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const ler = () => ({ economia: localStorage.getItem('cfg-economia') === '1', ultra: localStorage.getItem('cfg-ultra') === '1' });
  const quer = { economia: alvo === 'economia', ultra: alvo === 'ultra' };
  const igual = (m) => m.ultra === quer.ultra && (quer.ultra || m.economia === quer.economia);
  // O jogo só mostra o Ultra numa conta pronta para ele (visual escolhido e pokémon no time); senão guarda a escolha e
  // segue na tela normal. A classe "modo-ultra" / "modo-economia" no <html> diz o que está na tela de verdade.
  const naTela = () => {
    const c = document.documentElement && document.documentElement.classList;
    if (!c) return true; // sem como saber: não acusa
    if (quer.ultra) return c.contains('modo-ultra');
    return !c.contains('modo-ultra') && c.contains('modo-economia') === quer.economia;
  };
  const resposta = (mudou) => (naTela()
    ? { ok: true, mudou, modo: alvo }
    : { ok: true, mudou, modo: alvo, foraDaTela: quer.ultra ? 'o jogo guardou o Ultra, mas não abriu a tela do Ultra nesta conta' : 'o jogo guardou o modo, mas a tela não mudou' });
  const antes = ler();
  if (igual(antes)) return resposta(false);
  const cfg = document.getElementById('btn-config');
  if (!cfg) return { ok: false, motivo: 'não achei o botão de Configurações do jogo' };
  cfg.click();
  await espera(900);
  const aba = document.getElementById('cfg-aba-desempenho');
  if (!aba) return { ok: false, motivo: 'não achei a aba Desempenho' };
  aba.click();
  await espera(600);
  const bt = { economia: document.getElementById('cfg-economia'), ultra: document.getElementById('cfg-ultra') };
  if (!bt.economia || !bt.ultra) return { ok: false, motivo: 'não achei os interruptores de economia' };
  const ligado = (b) => b.classList.contains('on');
  // Primeiro desliga o que sobra, depois liga o que falta.
  for (const k of ['ultra', 'economia']) if (ligado(bt[k]) && !quer[k]) { bt[k].click(); await espera(700); }
  for (const k of ['economia', 'ultra']) if (!ligado(bt[k]) && quer[k]) { bt[k].click(); await espera(700); }
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await espera(500);
  const depois = ler();
  return igual(depois) ? resposta(true) : { ok: false, motivo: 'o jogo não aceitou a troca', antes, depois };
}

export const MODOS_JOGO = ['normal', 'economia', 'ultra'];
export function scriptModoDoJogo(alvo) {
  if (!MODOS_JOGO.includes(alvo)) throw new Error('modo do jogo inválido');
  return `(${modoDoJogo.toString()})(${JSON.stringify(alvo)})`;
}

// ---------- Prey (Mochila → Prey) ----------
// Lido do cliente do jogo 1.540 em 12/2026: o estado vem de eu.automation.prey (o mesmo que a janela desenha), e as
// regras de shared/prey.mjs (custo da roletada, cartelas liberadas). A conta de quanto cada opção rende é a da /hunt
// (engine.analisarPrey), feita só para as cartelas que ainda pedem decisão (`analisar`).
export async function lerPrey(analisar, ordem = 'xp') {
  const P = window.__pokeidleHunt;
  if (!P || !P.calculo || !P.engine || !P.carregarJogo) return { ok: false, motivo: 'a extensão /hunt não está carregada' };
  if (!P.calculo.pronto()) return { ok: false, motivo: 'a /hunt ainda não leu o pokémon em campo' };
  try {
    const jogo = await P.carregarJogo();
    const { prey, sazonal } = jogo.mod || {};
    if (!prey || !prey.normalizarPrey || !sazonal || !sazonal.chaveDoDiaSazonal) return { ok: false, motivo: 'esta versão do jogo não tem o Prey que eu conheço' };
    const eu = P.calculo.eu();
    const dia = sazonal.chaveDoDiaSazonal(Date.now());
    const estado = prey.normalizarPrey(eu && eu.automation && eu.automation.prey, dia);
    const liberadas = prey.cartelasLiberadas(eu && eu.automation);
    const pk = P.calculo.pkAtivo();
    let efeitos = [];
    let bestiario;
    const ctx = P.calculo.contexto(jogo, pk);
    try {
      efeitos = P.engine._interno.preyDoJogador({ mod: jogo.mod, eu });
      bestiario = P.engine._interno.bestiarioDoJogador({ mod: jogo.mod, eu, especies: jogo.especies, hunts: ctx.hunts });
    } catch { /* a conta segue sem eles */ }
    const cartelas = [];
    for (let i = 0; i < estado.cartelas.length; i++) {
      const c = estado.cartelas[i];
      const n = (c && c.n) || [0, 0, 0];
      const item = {
        i, bloqueada: i >= liberadas, lista: (c && c.lista) || [], pk: c ? c.pk : null, bonus: c ? c.bonus : null, est: c ? c.est : null,
        custos: { pokemon: prey.custoDaRoletada(n[0]), bonus: prey.custoDaRoletada(n[1]), estrelas: prey.custoDaRoletada(n[2]) },
        analise: null,
      };
      if (analisar && !item.bloqueada && item.bonus && item.lista.length) {
        try {
          const op = { ...P.calculo.opcoes(), ordem: ordem === 'shiny' ? 'shiny' : 'xp', soLiberadas: false, comPocao: true, prey: efeitos.filter((e) => e.cartela !== i), bestiario };
          const r = P.engine.analisarPrey(pk, ctx, op, { i, lista: item.lista, bonus: item.bonus, est: item.est });
          if (r) item.analise = { opcoes: r.opcoes.map((o) => ({ pokeId: o.pokeId, nome: o.nome, liberada: !!o.liberada, valor: Math.round(o.valor || 0), ganhoNaHunt: o.ganhoNaHunt, passa: !!o.passa, hunt: o.hunt ? o.hunt.nome : null })) };
        } catch (erro) {
          item.erro = String((erro && erro.message) || erro).slice(0, 160);
        }
      }
      cartelas.push(item);
    }
    return { ok: true, dia, gold: Math.floor(Number(eu && eu.gold) || 0), cartelas };
  } catch (erro) {
    return { ok: false, motivo: `a leitura do Prey falhou: ${String((erro && erro.message) || erro).slice(0, 200)}` };
  }
}

export const scriptLerPrey = (analisar, objetivo = 'xp') => `(${lerPrey.toString()})(${JSON.stringify(!!analisar)}, ${JSON.stringify(objetivo === 'shiny' ? 'shiny' : 'xp')})`;

// Faz um passo do Prey pela janela do próprio jogo, com os cliques de um jogador: abre a Mochila → Prey, clica e
// confirma. `acao`: { tipo: 'gratis' | 'escolher' | 'roletar', cartela, pk?, cat?, custo? }. Na roletada paga confere
// antes de confirmar que o preço é o mesmo que o launcher aprovou; se mudou, não confirma.
export async function agirPrey(acao) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (el) => !!el && !el.hidden && !el.classList.contains('hidden') && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
  const ate = async (cond, ms) => {
    const fim = Date.now() + ms;
    while (Date.now() < fim) {
      const v = cond();
      if (v) return v;
      await espera(250);
    }
    return null;
  };
  const P = window.__pokeidleHunt;
  if (!P || !P.calculo || !P.carregarJogo) return { ok: false, motivo: 'a extensão /hunt não está carregada' };
  const jogo = await P.carregarJogo();
  const { prey, sazonal } = jogo.mod || {};
  const cartelaAgora = () => {
    const eu = P.calculo.eu();
    return prey.normalizarPrey(eu && eu.automation && eu.automation.prey, sazonal.chaveDoDiaSazonal(Date.now())).cartelas[acao.cartela] || null;
  };
  const fecharJanela = () => {
    const x = document.querySelector('#modal-fechar');
    if (x && visivel(document.querySelector('#modal'))) x.click();
  };
  const antes = cartelaAgora();

  // 1. Abre a janela do Prey.
  if (!document.querySelector('#pry')) {
    const bolsa = document.querySelector('#btn-bolsa');
    if (!bolsa) return { ok: false, motivo: 'não achei o botão da Mochila' };
    bolsa.click();
    const aba = await ate(() => document.querySelector('.mochila-bolso[data-aba="prey"]'), 8000);
    if (!aba) { fecharJanela(); return { ok: false, motivo: 'a Mochila não mostrou o Prey' }; }
    aba.click();
  }
  const el = await ate(() => document.querySelector(`#pry .pry-cartela[data-cartela="${acao.cartela}"]`), 8000);
  if (!el) { fecharJanela(); return { ok: false, motivo: 'a janela do Prey não abriu' }; }
  await espera(600);

  const confirmar = async () => {
    const sim = await ate(() => (visivel(document.querySelector('#confirmar')) ? document.querySelector('#confirmar-sim') : null), 6000);
    if (!sim) return false;
    sim.click();
    return true;
  };

  let mudou = null;
  if (acao.tipo === 'gratis') {
    const bt = el.querySelector('.pry-girar');
    if (!bt || bt.hidden || bt.disabled) { fecharJanela(); return { ok: false, motivo: 'o botão da roletada grátis não está livre' }; }
    bt.click();
    mudou = await ate(() => { const c = cartelaAgora(); return c && c.bonus ? c : null; }, 15000);
  } else if (acao.tipo === 'escolher') {
    const cel = await ate(() => el.querySelector(`.pry-c-pk[data-pk="${Number(acao.pk)}"]`), 6000);
    if (!cel) { fecharJanela(); return { ok: false, motivo: 'a opção não apareceu na cartela' }; }
    await espera(2500); // a roleta termina de girar antes de aceitar a escolha
    cel.click();
    if (!(await confirmar())) { fecharJanela(); return { ok: false, motivo: 'o jogo não pediu a confirmação da escolha' }; }
    mudou = await ate(() => { const c = cartelaAgora(); return c && c.pk === Number(acao.pk) ? c : null; }, 15000);
  } else if (acao.tipo === 'roletar') {
    const k = ['pokemon', 'bonus', 'estrelas'].indexOf(acao.cat);
    if (k < 0) return { ok: false, motivo: 'parte da cartela desconhecida' };
    const nAntes = (antes && antes.n && antes.n[k]) || 0;
    const custo = prey.custoDaRoletada(nAntes);
    if (custo !== Number(acao.custo)) { fecharJanela(); return { ok: false, motivo: `o preço mudou (${custo.toLocaleString('pt-BR')} Coins): não roletei` }; }
    const bt = el.querySelector(`.pry-re[data-cat="${acao.cat}"]`);
    if (!bt || bt.disabled) { fecharJanela(); return { ok: false, motivo: 'o botão de roletar de novo não está livre' }; }
    bt.click();
    if (!(await confirmar())) { fecharJanela(); return { ok: false, motivo: 'o jogo não pediu a confirmação da roletada' }; }
    mudou = await ate(() => { const c = cartelaAgora(); return c && c.n && c.n[k] > nAntes ? c : null; }, 15000);
  } else {
    return { ok: false, motivo: 'ação do Prey desconhecida' };
  }
  await espera(3500); // deixa a roleta parar antes do próximo passo
  fecharJanela();
  if (!mudou) return { ok: false, motivo: 'cliquei, mas o Prey não mudou' };
  return { ok: true, cartela: { pk: mudou.pk, bonus: mudou.bonus, est: mudou.est } };
}

export function scriptAgirPrey(acao) {
  if (!acao || !['gratis', 'escolher', 'roletar'].includes(acao.tipo) || !Number.isInteger(acao.cartela)) throw new Error('ação do Prey inválida');
  return `(${agirPrey.toString()})(${JSON.stringify({ tipo: acao.tipo, cartela: acao.cartela, pk: acao.pk ?? null, cat: acao.cat ?? null, custo: acao.custo ?? null })})`;
}
