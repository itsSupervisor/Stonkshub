// Torre Eterna: subir uma vez por dia, sozinho, no andar que o usuário escolher.
// Regras do jogo (shared/torre.mjs, v1.537.4): uma entrada por dia, que renova na virada das 18:00 de Brasília
// (a mesma das cotas); alvos 10, 20, 30, 40, 50, 60 ou 100; custo 1 Boss Token a cada 10 andares e 10 para a torre
// inteira; a entrada é pelo Centro Pokemon. Sair no meio encerra a entrada do dia: durante a subida o launcher não
// recarrega a página nem troca a hunt.
import { diaDasCotas, minutosDesdeVirada, minutosAteVirada } from './automacao.js';

export const ALVOS_TORRE = Object.freeze([10, 20, 30, 40, 50, 60, 100]);
export const custoDaTorre = (alvo) => (ALVOS_TORRE.includes(alvo) ? (alvo === 100 ? 10 : alvo / 10) : null);
export const TORRE_PADRAO = Object.freeze({ ligada: false, alvo: 10, minutosDepois: 5 });
export const TENTATIVAS_POR_DIA = 3;
export const ESPERA_ENTRE_TENTATIVAS_MIN = 10;
// O jogo pede confirmação a menos de 30 min da virada; o launcher nem começa nessa janela.
export const NAO_COMECAR_ANTES_DA_VIRADA_MIN = 30;

export function validarTorre(entrada = {}) {
  const e = entrada && typeof entrada === 'object' ? entrada : {};
  const alvo = Number(e.alvo);
  const min = Number(e.minutosDepois);
  return {
    ligada: e.ligada === true,
    alvo: ALVOS_TORRE.includes(alvo) ? alvo : TORRE_PADRAO.alvo,
    minutosDepois: Number.isInteger(min) && min >= 0 && min <= 23 * 60 ? min : TORRE_PADRAO.minutosDepois,
  };
}

// Estado do dia (persistido): { dia, feito, motivo, tentativas, ultimaEm, voltar }
export const estadoTorreVazio = (agora) => ({ dia: diaDasCotas(agora), feito: false, motivo: null, tentativas: 0, ultimaEm: 0, voltar: null });

export function estadoDoDia(salvo, agora) {
  const dia = diaDasCotas(agora);
  return salvo && salvo.dia === dia ? { ...estadoTorreVazio(agora), ...salvo } : estadoTorreVazio(agora);
}

// É hora de tentar subir agora?
export function deveSubirTorre({ regras, estado, agora, jogando, ocupadaComOutraCoisa = false }) {
  if (!regras || !regras.ligada || !jogando || ocupadaComOutraCoisa) return false;
  if (!estado || estado.dia !== diaDasCotas(agora) || estado.feito) return false;
  if (estado.tentativas >= TENTATIVAS_POR_DIA) return false;
  if (minutosDesdeVirada(agora) < regras.minutosDepois) return false;
  if (minutosAteVirada(agora) < NAO_COMECAR_ANTES_DA_VIRADA_MIN) return false;
  if (estado.ultimaEm && agora - estado.ultimaEm < ESPERA_ENTRE_TENTATIVAS_MIN * 60_000) return false;
  return true;
}

// Que fazer com a resposta do jogo. motivo: 'subindo' | 'usada' | 'tokens' | 'fechada' | outro texto (erro).
export function resultadoDaTorre(r) {
  if (r && r.ok) return { feito: true, motivo: 'subindo', aviso: null };
  const m = (r && r.motivo) || 'sem resposta';
  if (m === 'usada') return { feito: true, motivo: 'usada', aviso: null };
  if (m === 'curso') return { feito: true, motivo: 'subindo', aviso: null };
  if (m === 'tokens') return { feito: true, motivo: 'tokens', aviso: ['Torre: faltam Boss Tokens', 'Não há tokens para o andar escolhido. Escolha um andar menor ou junte mais tokens.'] };
  if (m === 'fechada') return { feito: false, motivo: 'fechada', aviso: null };
  return { feito: false, motivo: m, aviso: null };
}

export const nomeDoAlvo = (alvo) => (alvo === 100 ? 'a torre inteira' : `o andar ${alvo}`);
