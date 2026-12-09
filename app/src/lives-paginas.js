// Scripts que rodam DENTRO das páginas da Twitch e da Kick (cada um é serializado com .toString()).
// Só leem a página e clicam como uma pessoa: nada de API.
// Os seletores da Twitch são os conhecidos em 12/2026; os da Kick são heurísticos e precisam ser conferidos com a conta logada.

export function lerTwitch() {
  const q = (s) => document.querySelector(s);
  const vis = (e) => !!(e && e.offsetParent);
  const video = q('video');
  const resumo = q('[data-test-selector="community-points-summary"]');
  // Pontos do canal (12/2026: 'copo-balance-string'; antes: 'balance-string'). O 'bits-balance-string' é dos Bits, não serve.
  const saldo = q('[data-test-selector="copo-balance-string"]') || q('[data-test-selector="balance-string"]');
  const bau = resumo && [...resumo.querySelectorAll('button')].find((b) => /claim|resgatar b[oô]nus|coletar/i.test(b.getAttribute('aria-label') || '') || b.querySelector('.claimable-bonus__icon'));
  const adulto = q('[data-a-target="player-overlay-mature-accept"], [data-a-target="content-classification-gate-overlay-start-watching-button"]');
  const offline = q('[data-a-target="player-overlay-offline"], .offline-recommendations-overlay, [data-test-selector="channel-offline-banner"]');
  return {
    // "user-menu-toggle" existe também deslogado; o que vale é o botão Entrar.
    logado: !vis(q('[data-a-target="login-button"]')),
    precisaEntrar: vis(q('[data-a-target="login-button"]')),
    tocando: !!(video && !video.paused && video.readyState > 2),
    offline: vis(offline),
    adulto: vis(adulto),
    pontosTxt: saldo ? saldo.textContent.trim() : null,
    bau: !!bau,
  };
}

export function coletarBauTwitch() {
  const resumo = document.querySelector('[data-test-selector="community-points-summary"]');
  const bau = resumo && [...resumo.querySelectorAll('button')].find((b) => /claim|resgatar b[oô]nus|coletar/i.test(b.getAttribute('aria-label') || '') || b.querySelector('.claimable-bonus__icon'));
  if (!bau) return false;
  bau.click();
  return true;
}

// Resgata a recompensa do jogo no menu de pontos do canal. `titulo` vem do jogo ("Bônus de +15% Shiny Boost").
// Estrutura vista em 08/12/2026: botão "Saldos de Pontos e Bits" abre ".reward-center__content"; cada recompensa é um
// botão com <img alt="<título>">; pacotes têm o título com " (3h)", " (5h)", " (10h)". O detalhe tem o botão
// "Resgatar<custo>". Na primeira vez aparece "Comece agora mesmo!" (só a apresentação do menu).
export async function resgatarTwitch(titulo, horas, custo) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const vis = (e) => !!(e && e.offsetParent);
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const painel = () => document.querySelector('.reward-center__content');
  const fechar = async () => {
    const f = painel() && [...painel().querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Fechar');
    if (f) f.click();
    await espera(600);
  };
  const resumo = document.querySelector('[data-test-selector="community-points-summary"]');
  const abrir = resumo && (resumo.querySelector('button[aria-label="Saldos de Pontos e Bits"]') || resumo.querySelector('button'));
  if (!abrir) return { ok: false, motivo: 'não achei o botão de pontos do canal' };
  if (!painel()) {
    abrir.click();
    await espera(2000);
  }
  if (!painel()) return { ok: false, motivo: 'o menu de pontos não abriu' };
  const comece = [...painel().querySelectorAll('button')].find((b) => vis(b) && /comece agora|get started/i.test(b.textContent));
  if (comece) {
    comece.click();
    await espera(2000);
  }
  const nome = norm(horas > 1 ? `${titulo} (${horas}h)` : titulo);
  const img = [...painel().querySelectorAll('img[alt]')].find((i) => norm(i.alt) === nome);
  const cartao = img && img.closest('button');
  if (!cartao) {
    const vistos = [...painel().querySelectorAll('img[alt]')].map((i) => i.alt).filter((t) => /pokeidle|boost/i.test(t)).slice(0, 15);
    await fechar();
    return { ok: false, motivo: `não achei a recompensa "${titulo}"${horas > 1 ? ` de ${horas} h` : ''} neste canal`, vistos };
  }
  cartao.click();
  await espera(1800);
  const confirmar = painel() && [...painel().querySelectorAll('button')].find((b) => vis(b) && /^(resgatar|redeem)\s*[\d.,]+/i.test(norm(b.textContent)));
  if (!confirmar || confirmar.disabled) {
    await fechar();
    return { ok: false, motivo: confirmar ? 'botão de resgatar desligado (pontos insuficientes?)' : 'não achei o botão de resgatar (pontos insuficientes?)' };
  }
  // Confere o custo antes de confirmar: se a Twitch mostrar outro preço, não resgata.
  const preco = Number(norm(confirmar.textContent).replace(/^\D+/, '').replace(/[.,]/g, ''));
  if (custo && preco !== Number(custo)) {
    await fechar();
    return { ok: false, motivo: `o preço na Twitch (${preco}) é diferente do esperado (${custo}); não resgatei` };
  }
  confirmar.click();
  await espera(2500);
  await fechar();
  return { ok: true, motivo: 'pedido de resgate enviado', preco };
}

export function lerKick() {
  const vis = (e) => !!(e && e.offsetParent);
  const botoes = [...document.querySelectorAll('button, a')];
  const texto = (e) => (e.textContent || '').trim();
  const video = document.querySelector('video');
  const entrar = [document.querySelector('[data-testid="login"]'), ...botoes.filter((b) => /^(entrar|log in|login)$/i.test(texto(b) || b.getAttribute('aria-label') || ''))].find(vis);
  // Pontos do canal: botão abaixo do chat (12/2026: data-testid="channel-points-button"; o texto é o saldo).
  const pontosEl = [document.querySelector('[data-testid="channel-points-button"]'), ...document.querySelectorAll('[data-testid*="point" i]')]
    .find((e) => vis(e) && /\d/.test(texto(e)));
  const offline = [...document.querySelectorAll('h1,h2,h3,span,div')].some((e) => vis(e) && /^(offline|est[aá] offline)$/i.test(texto(e)));
  return {
    altura: video ? video.videoHeight : 0,
    logado: !entrar && !!document.querySelector('[data-testid="navbar-account"]'),
    precisaEntrar: !!entrar,
    tocando: !!(video && !video.paused && video.readyState > 2),
    offline,
    adulto: false,
    pontosTxt: pontosEl ? texto(pontosEl) || pontosEl.getAttribute('aria-label') : null,
    bau: false,
  };
}

// Estrutura vista em 08/12/2026: o botão data-testid="channel-points-button" (texto = saldo) abre um [role=dialog] com
// as recompensas; cada uma é um <button> com o custo e um <p> com o título (pacotes com " (3h)" etc.). O detalhe tem
// "Voltar", "Fechar" e o botão de resgatar ("N pontos a serem atingidos" quando falta ponto).
// Só mexe DENTRO desse diálogo: a página também tem o diálogo de cookies e o de regras do chat, que não são tocados.
export async function resgatarKick(titulo, horas, custo) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  // O diálogo fechado continua na página com data-state=closed: só vale o aberto.
  const dialogo = () => [...document.querySelectorAll('[role="dialog"]')].find((d) => d.getAttribute('data-state') !== 'closed' && /pokeidle|boost/i.test(d.textContent || ''));
  const fechar = async () => {
    const d = dialogo();
    const f = d && [...d.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Fechar');
    if (f) f.click();
    await espera(600);
  };
  const abrir = document.querySelector('[data-testid="channel-points-button"]');
  if (!abrir) return { ok: false, motivo: 'não achei o botão de pontos do canal na Kick' };
  if (!dialogo()) {
    abrir.click();
    await espera(2000);
  }
  let d = dialogo();
  if (!d) return { ok: false, motivo: 'o menu de pontos da Kick não abriu' };
  // Se ficou no detalhe de outra recompensa, volta para a lista.
  const voltar = [...d.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Voltar');
  if (voltar && ![...d.querySelectorAll('button p')].length) {
    voltar.click();
    await espera(1000);
    d = dialogo();
  }
  const nome = norm(horas > 1 ? `${titulo} (${horas}h)` : titulo);
  const p = [...d.querySelectorAll('button p')].find((x) => norm(x.textContent) === nome);
  const cartao = p && p.closest('button');
  if (!cartao) {
    const vistos = [...d.querySelectorAll('button p')].map((x) => x.textContent.trim()).slice(0, 15);
    await fechar();
    return { ok: false, motivo: `não achei a recompensa "${titulo}"${horas > 1 ? ` de ${horas} h` : ''} neste canal`, vistos };
  }
  // Confere o custo no cartão ("200Bônus ...") antes de abrir.
  const preco = Number((norm(cartao.textContent).match(/^[\d.,]+/) || ['0'])[0].replace(/[.,]/g, ''));
  if (custo && preco !== Number(custo)) {
    await fechar();
    return { ok: false, motivo: `o preço na Kick (${preco}) é diferente do esperado (${custo}); não resgatei` };
  }
  cartao.click();
  await espera(1800);
  d = dialogo();
  const botoes = d ? [...d.querySelectorAll('button')].filter((b) => !b.getAttribute('aria-label')) : [];
  if (botoes.some((b) => /a serem atingidos|insuficiente|not enough/i.test(b.textContent))) {
    await fechar();
    return { ok: false, motivo: 'pontos insuficientes na Kick' };
  }
  const confirmar = botoes.find((b) => !b.disabled && /^(resgatar|redeem)/i.test(norm(b.textContent)));
  if (!confirmar) {
    const vistos = botoes.map((b) => norm(b.textContent).slice(0, 40)).filter(Boolean);
    await fechar();
    return { ok: false, motivo: 'não achei o botão de resgatar na Kick', vistos };
  }
  confirmar.click();
  await espera(2500);
  await fechar();
  return { ok: true, motivo: 'pedido de resgate enviado', preco };
}

// Kick: a qualidade escolhida não fica salva, então a cada página nova escolhe 160p no menu "Qualidade" do player,
// como uma pessoa faria (12/2026: botão aria-label "Qualidade" ou "Quality"; opções são <label> "Auto", "480p", "360p", "160p").
export async function qualidadeKick() {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const video = document.querySelector('video');
  if (!video) return false;
  video.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 50, clientY: 50 }));
  await espera(500);
  const botao = [...document.querySelectorAll('button')].find((b) => /^(qualidade|quality)$/i.test((b.getAttribute('aria-label') || '').trim()));
  if (!botao) return false;
  botao.click();
  await espera(900);
  const opcoes = [...document.querySelectorAll('label')].filter((l) => /^\d{3,4}p\d*$/i.test(l.textContent.trim()));
  const menor = opcoes.sort((a, b) => parseInt(a.textContent, 10) - parseInt(b.textContent, 10))[0];
  if (menor) menor.click();
  await espera(300);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return !!menor;
}

export const SCRIPTS = {
  twitch: {
    url: (canal) => `https://www.twitch.tv/${canal}`,
    login: 'https://www.twitch.tv/login',
    ler: () => `(${lerTwitch.toString()})()`,
    bau: () => `(${coletarBauTwitch.toString()})()`,
    resgatar: (titulo, horas, custo) => `(${resgatarTwitch.toString()})(${JSON.stringify(titulo)}, ${Number(horas) || 1}, ${Number(custo) || 0})`,
    // 160p e sem ocupar banda à toa (o som é cortado pelo launcher, não pela página).
    preparar: () => `(() => { try { localStorage.setItem('video-quality', JSON.stringify({ default: '160p30' })); return true; } catch (e) { return false; } })()`,
  },
  kick: {
    url: (canal) => `https://kick.com/${canal}`,
    login: 'https://kick.com/',
    ler: () => `(${lerKick.toString()})()`,
    bau: () => 'false',
    resgatar: (titulo, horas, custo) => `(${resgatarKick.toString()})(${JSON.stringify(titulo)}, ${Number(horas) || 1}, ${Number(custo) || 0})`,
    // Sem o "modo ambiente" (um fundo borrado com uma cópia do vídeo, que gasta placa de vídeo à toa).
    preparar: () => `(() => { try { localStorage.setItem('ambient_mode_enabled', 'false'); return true; } catch (e) { return false; } })()`,
    qualidade: () => `(${qualidadeKick.toString()})()`,
  },
};
