// Função que roda DENTRO da página do jogo (webContents.executeJavaScript).
// Só lê o que já está na tela: não faz requisição nenhuma ao servidor do jogo.
// Precisa ser autocontida, porque vai como texto para a página.
//
// IDs do jogo observados em 08/12/2026 (v1.528.12):
//   #p-treinador (nome, "Nv 910", #tr-xp-txt, ouro, diamantes, gemas) · #evento-faixa (#evento-texto, #evento-tempo)
//   #eco-onde (hunt "Numel · nível 500") · #hud-log (linhas de abate) · #p-chat (chat: NUNCA usar como fonte)
//   #btn-votar.tem-voto (voto liberado) · #btn-passe.tem-premio (prêmio diário do passe)

export function lerTelaDoJogo(nomesDosDrops) {
  const $ = (sel) => document.querySelector(sel);
  const visivel = (el) => !!el && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
  const chat = $('#p-chat');

  // Texto visível da página SEM o chat: qualquer jogador escreve no chat, então ele não pode
  // influenciar estado, evento ou automação.
  const textoSem = (el) => {
    if (!el || el === chat || !visivel(el)) return '';
    if (!chat || !el.contains(chat)) return el.innerText || '';
    return [...el.children].map(textoSem).filter(Boolean).join('\n');
  };
  const texto = document.body ? textoSem(document.body) : '';

  const botaoVisivel = (re) =>
    [...document.querySelectorAll('button')].some(
      (b) => (!chat || !chat.contains(b)) && b.offsetParent !== null && re.test((b.innerText || '').trim())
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
  } else if (visivel($('#p-treinador')) || /MODO ULTRA ECONOMIA/i.test(texto) || /MODO ECONOMIA/i.test(texto)) {
    estado = 'jogando';
  }

  // Valor e valor por hora logo abaixo de um rótulo da Sessão (Modo Economia / Ultra Economia).
  const parValor = (rotulo) => {
    const re = new RegExp(rotulo + '\\s*\\n\\s*([\\d.]+)(?:\\s*\\n\\s*([\\d.]+)\\s*\\/h)?', 'i');
    const m = texto.match(re);
    return m ? { total: numero(m[1]), porHora: m[2] ? numero(m[2]) : null } : null;
  };

  // Treinador: "Treinador1 / Nv 910 / 812.529 / 41.268.700 xp / 56.052.699 / 1 / 0"
  // (as três linhas depois do XP são ouro, diamantes e gemas, nessa ordem).
  let treinador = null;
  const pTreinador = $('#p-treinador');
  if (pTreinador) {
    const linhas = (pTreinador.innerText || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const iXp = linhas.findIndex((l) => /^[\d.]+\s*\/\s*[\d.]+\s*xp$/i.test(l));
    const xp = iXp >= 0 ? linhas[iXp].match(/([\d.]+)\s*\/\s*([\d.]+)/) : null;
    const nivel = linhas.map((l) => l.match(/^Nv\s*([\d.]+)$/i)).find(Boolean);
    const seguintes = iXp >= 0 ? linhas.slice(iXp + 1, iXp + 4) : [];
    const valorSeNumero = (s) => (s && /^[\d.]+$/.test(s) ? numero(s) : null);
    treinador = {
      nome: linhas[0] || null,
      nivel: nivel ? numero(nivel[1]) : null,
      xp: xp ? { atual: numero(xp[1]), proximo: numero(xp[2]) } : null,
      ouro: valorSeNumero(seguintes[0]),
      diamantes: valorSeNumero(seguintes[1]),
      gemas: valorSeNumero(seguintes[2]),
    };
  }
  // Nos modos Economia e Ultra o painel do treinador some da tela, mas o jogo continua escrevendo ouro, diamantes e
  // gemas nos mesmos campos (#tr-gold, #tr-diamantes, #tr-gemas; v1.540.6). Sem eles, vale o estado que a /hunt já
  // guarda (eu.gold, eu.diamonds, eu.orbs, eu.level). Nada de chamar o servidor.
  {
    const doCampo = (id) => {
      const t = (($('#' + id) || {}).textContent || '').trim();
      return /^[\d.]+$/.test(t) ? numero(t) : null;
    };
    let eu = null;
    try {
      const P = window.__pokeidleHunt;
      eu = P && P.calculo && P.calculo.eu ? P.calculo.eu() : null;
    } catch (e) { eu = null; }
    const doEstado = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
    const t = treinador || { nome: null, nivel: null, xp: null, ouro: null, diamantes: null, gemas: null };
    if (t.ouro == null) t.ouro = doCampo('tr-gold') ?? doEstado(eu && eu.gold);
    if (t.diamantes == null) t.diamantes = doCampo('tr-diamantes') ?? doEstado(eu && eu.diamonds);
    if (t.gemas == null) t.gemas = doCampo('tr-gemas') ?? doEstado(eu && eu.orbs);
    if (t.nivel == null) t.nivel = doCampo('tr-level') ?? doEstado(eu && eu.level);
    // O HTML do jogo nasce com "1" no nível (#tr-level) até os dados chegarem. O estado da /hunt manda; sem ele,
    // um 1 é tratado como "ainda não sei" (senão a automação e o painel acham que a conta é nível 1).
    const nivelEstado = doEstado(eu && eu.level);
    if (nivelEstado != null && nivelEstado > 0) t.nivel = nivelEstado;
    else if (t.nivel === 1) t.nivel = null;
    // Quanto falta para o próximo nível. Desde a v1.542 o jogo só escreve a porcentagem em #tr-xp-txt ("41,27%"), e no
    // Ultra o painel inteiro some. Primeiro vem do estado (xp, xpNivel, xpProximo, a mesma conta que o jogo faz), e
    // só sem ele vem do texto da barra.
    let progresso = null;
    const xpTotal = doEstado(eu && eu.xp);
    const xpProx = doEstado(eu && eu.xpProximo);
    if (xpTotal != null && xpProx != null) {
      const base = doEstado(eu.xpNivel) || 0;
      const dentro = Math.max(0, xpTotal - base);
      const faixa = Math.max(1, xpProx - base);
      progresso = { pct: Math.min(99.99, Math.floor((dentro / faixa) * 10_000) / 100), dentro, faixa, falta: Math.max(0, faixa - dentro) };
    } else {
      const m = (($('#tr-xp-txt') || {}).textContent || '').trim().match(/^(\d{1,3}(?:[.,]\d{1,2})?)\s*%$/);
      if (m) progresso = { pct: Number(m[1].replace(',', '.')), dentro: null, faixa: null, falta: null };
    }
    if (progresso) t.progresso = progresso;
    if (t.ouro != null || t.gemas != null || t.nivel != null || t.progresso) treinador = t;
  }

  // Hunt: "Numel · nível 500" ou "Ancient Pupitar · Outland 3 · nível 150"
  let hunt = null;
  const textoHunt = ($('#eco-onde') && $('#eco-onde').textContent) || (texto.match(/[^\n]*·\s*n[íi]vel\s*[\d.]+/) || [])[0] || '';
  const partesHunt = textoHunt.split('·').map((s) => s.trim()).filter(Boolean);
  const parteNivel = partesHunt.find((p) => /^n[íi]vel\s*[\d.]+$/i.test(p));
  const parteOutland = partesHunt.find((p) => /^Outland\s+\d+$/i.test(p));
  // Na Outland com o "móvel" ligado o jogo escreve só "Nome · Outland 14", sem o nível (v1.542).
  if (partesHunt.length >= 2 && (parteNivel || parteOutland)) {
    hunt = {
      nome: partesHunt[0].slice(0, 40),
      nivel: parteNivel ? numero(parteNivel.replace(/[^\d.]/g, '')) : null,
      outland: parteOutland ? Number(parteOutland.replace(/\D/g, '')) : null,
    };
  }

  // Evento no alto do mapa: "🎉 EVENTO! +500% XP · +50% farm" + "⏱ 24:01:13"
  let evento = null;
  const faixa = $('#evento-faixa');
  if (visivel(faixa)) {
    const descricao = (($('#evento-texto') && $('#evento-texto').textContent) || '')
      .replace(/^[^A-Za-zÀ-ú+]*EVENTO!\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const tempo = (($('#evento-tempo') && $('#evento-tempo').textContent) || '').match(/(\d{1,3}):(\d{2}):(\d{2})/);
    const xp = descricao.match(/\+(\d+)\s*%\s*XP/i);
    const farm = descricao.match(/\+(\d+)\s*%\s*farm/i);
    evento = {
      descricao,
      bonusXp: xp ? Number(xp[1]) : 0,
      bonusFarm: farm ? Number(farm[1]) : 0,
      restaSegundos: tempo ? Number(tempo[1]) * 3600 + Number(tempo[2]) * 60 + Number(tempo[3]) : null,
    };
  }

  // Última linha de abate do log da hunt: "Numel derrotado! +632.058 xp treinador, +632.058 xp pokemon, +1.855 ouro"
  let ultimoAbate = null;
  const log = ($('#hud-log') && $('#hud-log').innerText) || '';
  const abates = [...log.matchAll(/([^\n]{1,40}?) derrotado!\s*\+([\d.]+) xp treinador,\s*\+([\d.]+) xp pok[eé]mon,\s*\+([\d.]+) ouro/gi)];
  if (abates.length) {
    const a = abates[abates.length - 1];
    ultimoAbate = { alvo: a[1].trim(), xpTreinador: numero(a[2]), xpPokemon: numero(a[3]), ouro: numero(a[4]) };
  }

  // Drops da sessão. Desde a v1.542 o jogo mostra só ícone + número em #eco-achados:
  // <button class="eco-slot" data-campo="bossTokens" data-chave="i70000"><span class="eco-slot-ico"></span><b>3</b></button>.
  // O campo diz qual item é; o nome é o mesmo usado na tabela de preços.
  const NOMES_POR_CAMPO = {
    bossTokens: 'Boss Token',
    fragChave: 'Fragmento de Chave',
    fragShiny: 'Fragmento de Shiny Stone',
    fragBicicleta: 'Fragmento de Bicicleta',
    ossoSacrificio: 'Osso do Sacrifício',
    fragMega: 'Fragmento de MEGA Stone',
    fragMegaShiny: 'Fragmento de MEGA Shiny Stone',
    tmPeca: 'Peça de TM',
    tmPecaAoe: 'Peça de TM AoE',
    ticketMistico: 'Mystic Ticket',
    ticketSafari: 'Safari Ticket',
    fragOvoShiny: 'Fragmento de Ovo Shiny',
  };
  const drops = {};
  for (const slot of document.querySelectorAll('#eco-achados .eco-slot[data-campo]')) {
    const campo = (slot.dataset && slot.dataset.campo) || '';
    const nome = NOMES_POR_CAMPO[campo];
    if (!nome) continue;
    const n = Number(String(slot.textContent || '').replace(/\D/g, '')) || 0;
    if (n > 0) drops[nome] = Math.max(drops[nome] || 0, n);
  }
  // Modo Ultra (v1.542): lista em texto, "<li><span>Boss Tokens</span><b>×3</b></li>", com o nome em português do jogo.
  const CAMPO_POR_NOME_ULTRA = {
    'boss tokens': 'bossTokens', 'fragmento de chave': 'fragChave', 'fragmento de shiny stone': 'fragShiny',
    'fragmento de bicicleta': 'fragBicicleta', 'osso do sacrifício': 'ossoSacrificio', 'fragmento de mega stone': 'fragMega',
    'fragmento de mega stone shiny': 'fragMegaShiny', 'fragmento de z-move': 'tmPeca', 'tm disk aoe piece': 'tmPecaAoe',
    'mystic ticket': 'ticketMistico', 'safari ticket': 'ticketSafari', 'fragmento de ovo shiny': 'fragOvoShiny',
  };
  for (const li of document.querySelectorAll('#ultra .ultra-drops li')) {
    const rotulo = ((li.querySelector && li.querySelector('span')) || {}).textContent || '';
    const nome = NOMES_POR_CAMPO[CAMPO_POR_NOME_ULTRA[rotulo.trim().toLowerCase()]];
    if (!nome) continue;
    const n = Number(String(((li.querySelector && li.querySelector('b')) || {}).textContent || '').replace(/\D/g, '')) || 0;
    if (n > 0) drops[nome] = Math.max(drops[nome] || 0, n);
  }
  // Formato antigo, em texto ("Boss Tokens ×2"): só se os ícones não trouxeram nada.
  for (const nome of Object.keys(drops).length ? [] : nomesDosDrops) {
    // "Boss Tokens ×2" ou "Fragmento de Bicicleta\n×1"
    const re = new RegExp(nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?\\s*\\n?\\s*[×x]\\s*(\\d+)', 'i');
    const m = texto.match(re);
    if (m) drops[nome] = Number(m[1]);
  }

  // Shinies da sessão: Ultra (<b data-u="shiniesVistos">) ou Economia (.eco-slot-shiny[data-campo] <b>).
  const contarShiny = (campo) => {
    const els = [$(`#ultra [data-u="${campo}"]`), $(`#eco-achados .eco-slot-shiny[data-campo="${campo}"] b`)];
    const ns = els.filter(Boolean).map((el) => String(el.textContent || '').replace(/\D/g, '')).filter(Boolean).map(Number);
    return ns.length ? Math.max(...ns) : null;
  };
  const vistos = contarShiny('shiniesVistos');
  const capturados = contarShiny('shinies');
  const shiny = vistos != null || capturados != null ? { vistos: vistos || 0, capturados: capturados || 0 } : null;

  // Estoque de poções e revives: chips do painel de automações do jogo (#auto-potion-opts / #auto-revive-opts).
  // Soma só os itens marcados para uso ("on"); o título traz o nome, ".q" a quantidade.
  const lerChips = (id) => {
    const caixa = $('#' + id);
    if (!caixa || typeof caixa.querySelectorAll !== 'function') return null;
    const itens = [...caixa.querySelectorAll('.auto-chip')].map((b) => ({
      nome: (b.title || '').replace(/\s*[—-]\s*acabou\s*$/i, '').trim(),
      qtd: Number(((b.querySelector('.q') || {}).textContent || '').replace(/\D/g, '')) || 0,
      usar: b.classList.contains('on'),
    }));
    if (!itens.length) return null;
    const usados = itens.some((i) => i.usar) ? itens.filter((i) => i.usar) : itens;
    return { total: usados.reduce((s, i) => s + i.qtd, 0), itens };
  };
  const chipsPocao = lerChips('auto-potion-opts');
  const chipsRevive = lerChips('auto-revive-opts');
  const ligado = (id) => { const e = $('#' + id); return e ? !!e.checked : null; };
  const estoque = chipsPocao || chipsRevive
    ? {
        pocoes: chipsPocao ? chipsPocao.total : null,
        revives: chipsRevive ? chipsRevive.total : null,
        itens: [...(chipsPocao ? chipsPocao.itens : []), ...(chipsRevive ? chipsRevive.itens : [])],
        autoPocao: ligado('auto-potion'),
        autoRevive: ligado('auto-revive'),
      }
    : null;

  const temClasse = (sel, classe) => !!($(sel) && $(sel).classList.contains(classe));

  // Main da conta: o Pokémon ativo da equipe (#time .poke-linha.ativo). O jogo desenha o sprite num canvas;
  // tiramos uma foto pequena (48 px) para o cartão da conta no painel. Sem ele, o painel mostra a letra.
  let main = null;
  try {
    const linha = document.querySelector('#time .poke-linha.ativo') || document.querySelector('#time .poke-linha');
    if (linha) {
      const nomeEl = linha.querySelector('.pl-nome');
      const nomeMain = nomeEl ? String(nomeEl.textContent || '').replace(/\s+/g, ' ').replace(/\s*(Nv|Lv)\.?\s*\d.*$/i, '').trim().slice(0, 40) : '';
      let imagem = null;
      // Mais leve: a foto só é tirada de novo quando o main muda ou a cada 10 min.
      const guardado = window.__stonksMain;
      if (guardado && guardado.nome === nomeMain && guardado.imagem && Date.now() - guardado.em < 600000) imagem = guardado.imagem;
      const fonte = imagem ? null : linha.querySelector('canvas, img');
      const w = fonte && (fonte.tagName === 'CANVAS' ? fonte.width : fonte.naturalWidth);
      const h = fonte && (fonte.tagName === 'CANVAS' ? fonte.height : fonte.naturalHeight);
      if (w > 1 && h > 1) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 48;
        const ctx = cv.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        const esc = Math.min(48 / w, 48 / h);
        const nw = Math.round(w * esc), nh = Math.round(h * esc);
        ctx.drawImage(fonte, (48 - nw) >> 1, (48 - nh) >> 1, nw, nh);
        const url = cv.toDataURL('image/png');
        // Canvas ainda vazio (sprite carregando) vira um PNG minúsculo: ignora.
        if (url.startsWith('data:image/png') && url.length > 400 && url.length < 30000) {
          imagem = url;
          window.__stonksMain = { nome: nomeMain, imagem, em: Date.now() };
        }
      }
      if (nomeMain || imagem) main = { nome: nomeMain || null, imagem };
    }
  } catch (e) { main = null; }

  return {
    estado,
    main,
    cacando: /\bcaçando\b/i.test(texto),
    sessao: (texto.match(/Sess[ãa]o\s+((?:\d+h\s*)?\d+\s*min)/i) || [])[1] || (() => {
      // Relógio da sessão no placar (v1.542): "1:23:45" ou "12:34".
      const m = (($('.eco-tempo') || {}).textContent || '').trim().match(/^(?:(\d+):)?(\d{1,2}):\d{2}$/);
      if (!m) return null;
      return m[1] && Number(m[1]) > 0 ? `${Number(m[1])}h ${Number(m[2])}min` : `${Number(m[2])}min`;
    })(),
    treinador,
    hunt,
    evento,
    ultimoAbate,
    votoLiberado: temClasse('#btn-votar', 'tem-voto'),
    premioDoPasse: temClasse('#btn-passe', 'tem-premio'),
    xpTreinador: parValor('XP treinador'),
    xpPokemon: parValor('XP pok[eé]mon'),
    // Ultra: "Gold"; Economia: "Lucro líquido" (o ouro da sessão menos o gasto, com o /h logo abaixo).
    ouro: parValor('Gold') || parValor('Ouro') || parValor('Lucro l[íi]quido'),
    abates: parValor('Abates'),
    capturas: parValor('Capturas'),
    drops,
    shiny,
    estoque,
    lidoEm: new Date().toISOString(),
  };
}

// Texto pronto para executeJavaScript.
export function scriptLeitor(nomesDosDrops) {
  return `(${lerTelaDoJogo.toString()})(${JSON.stringify(nomesDosDrops)})`;
}

// Clica num botão VISÍVEL (fora do chat) com o texto exato. Devolve true se clicou.
export function scriptClicarBotao(texto) {
  return `(() => {
    const alvo = ${JSON.stringify(texto)};
    const chat = document.querySelector('#p-chat');
    const b = [...document.querySelectorAll('button')].find(
      (el) => (!chat || !chat.contains(el)) && el.offsetParent !== null && (el.innerText || '').trim() === alvo
    );
    if (!b) return false;
    b.click();
    return true;
  })()`;
}
