// Histórico de drops por dia (pedido do dono). O jogo só mostra o contador da SESSÃO (Drops raros, Shiny), que
// fica guardado no navegador e só zera no botão "Reset" do painel Sessão. O launcher soma, a cada leitura, quanto
// cada contador subiu e põe no dia de Brasília. À meia-noite o dia vira e a conta clica "Reset" no jogo.
//
// Regra da soma, por contador: subiu → soma a diferença; desceu → houve reset (nosso ou na mão), soma o valor novo;
// sumiu da tela → não mexe (leitura incompleta não pode virar reset falso e contar tudo de novo).

export const DIAS_GUARDADOS = 45;

// Dia em Brasília (UTC-3, sem horário de verão desde 2019), "AAAA-MM-DD".
export function diaBrasilia(ms) {
  return new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10);
}

export function livroVazio() {
  return { dia: null, ultimo: null, resetDia: null, resetTentativas: 0, dias: {} };
}

// Contadores de uma leitura: { 'Boss Token': 3, ..., 'Shiny visto': 1, 'Shiny capturado': 0 }.
export function contadoresDaLeitura(leitura) {
  const c = {};
  for (const [nome, qtd] of Object.entries((leitura && leitura.drops) || {})) {
    const n = Number(qtd);
    if (Number.isFinite(n) && n >= 0) c[nome] = n;
  }
  const s = leitura && leitura.shiny;
  if (s && Number.isFinite(Number(s.vistos)) && s.vistos != null) c['Shiny visto'] = Number(s.vistos);
  if (s && Number.isFinite(Number(s.capturados)) && s.capturados != null) c['Shiny capturado'] = Number(s.capturados);
  return c;
}

function diaDe(livro, dia) {
  if (!livro.dias[dia]) livro.dias[dia] = { drops: {} };
  return livro.dias[dia];
}

function aparar(livro) {
  const dias = Object.keys(livro.dias).sort();
  for (const d of dias.slice(0, Math.max(0, dias.length - DIAS_GUARDADOS))) delete livro.dias[d];
}

// Soma a leitura no livro. Devolve { livro, virouDia } (virouDia = é hora de clicar "Reset" no jogo).
// A leitura que chega logo depois da meia-noite ainda cai no dia que acabou (é o que sobrou dele).
export function somarLeitura(livroEntrada, leitura, agora) {
  const livro = livroEntrada && livroEntrada.dias ? livroEntrada : livroVazio();
  if (!leitura || leitura.estado !== 'jogando') return { livro, virouDia: false };
  const hoje = diaBrasilia(agora);
  // Livro novo: o dia de hoje começa sem "Reset" (não zera a sessão no meio do dia; o primeiro reset é na meia-noite).
  if (!livro.dia) {
    livro.dia = hoje;
    livro.resetDia = hoje;
  }
  const atual = contadoresDaLeitura(leitura);
  const ultimo = livro.ultimo || {};
  const alvo = diaDe(livro, livro.dia);
  for (const [nome, n] of Object.entries(atual)) {
    const antes = ultimo[nome];
    // Primeira leitura de todas: conta a sessão que já está na tela.
    const ganho = antes == null ? n : n >= antes ? n - antes : n;
    if (ganho > 0) alvo.drops[nome] = (alvo.drops[nome] || 0) + ganho;
    ultimo[nome] = n;
  }
  livro.ultimo = ultimo;
  let virouDia = false;
  if (hoje !== livro.dia) {
    livro.dia = hoje;
    diaDe(livro, hoje);
    livro.resetTentativas = 0;
    virouDia = true;
  }
  // O "Reset" falhou antes (conta fora da tela, etc.): tenta de novo, até 3 vezes no dia.
  if (livro.resetDia !== livro.dia && (livro.resetTentativas || 0) < 3) virouDia = true;
  aparar(livro);
  return { livro, virouDia };
}

// Depois do "Reset" no jogo: os contadores voltam do zero.
export function marcarReset(livro, ok, agora) {
  livro.resetTentativas = (livro.resetTentativas || 0) + 1;
  if (ok) {
    livro.resetDia = diaBrasilia(agora);
    livro.ultimo = {};
  }
  return livro;
}

// Roda na página do jogo: abre o painel Sessão, clica "Reset" (zera só os contadores da sessão, sem pedir
// confirmação) e fecha o painel como estava. Não mexe em mais nada.
export function scriptResetSessao() {
  return `(async () => {
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
    const painel = document.querySelector('#sessao-painel');
    const abrir = document.querySelector('#cena-sessao');
    if (!painel || !abrir) return { ok: false, motivo: 'painel Sessão não encontrado' };
    const estavaFechado = painel.classList.contains('hidden');
    if (estavaFechado) { abrir.click(); await esperar(800); }
    let botao = document.querySelector('#sessao-reset');
    for (let i = 0; i < 12 && botao && botao.disabled; i++) { await esperar(500); botao = document.querySelector('#sessao-reset'); }
    if (!botao || botao.disabled) { if (estavaFechado && !painel.classList.contains('hidden')) abrir.click(); return { ok: false, motivo: 'botão Reset não apareceu' }; }
    botao.click();
    await esperar(600);
    if (estavaFechado && !painel.classList.contains('hidden')) abrir.click();
    return { ok: true };
  })()`;
}

// Para o painel: os últimos N dias, do mais novo para o mais velho.
export function diasParaPainel(livro, n = 30) {
  if (!livro || !livro.dias) return [];
  return Object.keys(livro.dias)
    .sort()
    .reverse()
    .slice(0, n)
    .map((dia) => ({ dia, drops: { ...livro.dias[dia].drops } }));
}
