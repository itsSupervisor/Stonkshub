// Atualização automática (Windows e Linux AppImage), pelos arquivos da Release do GitHub (latest.yml).
// Baixa sozinho em segundo plano; instala de madrugada (5h) ou quando a pessoa fecha o launcher.
// No Mac a atualização automática exige app com assinatura da Apple: lá fica só o aviso de versão nova (versao.js).

export const HORA_DE_INSTALAR = 5;
export const CHECAR_A_CADA_MS = 6 * 60 * 60 * 1000;
export const ADIAR_MS = 60 * 60 * 1000;

// Só o instalado se atualiza: rodando do código (npm start) ou no Mac, não.
export function podeAtualizarSozinho({ empacotado, plataforma, appImage }) {
  if (!empacotado) return false;
  if (plataforma === 'win32') return true;
  return plataforma === 'linux' && !!appImage;
}

// Quantos ms faltam até a próxima HORA_DE_INSTALAR em ponto (hora local).
export function esperaAteAHora(agora = new Date(), hora = HORA_DE_INSTALAR) {
  const alvo = new Date(agora);
  alvo.setHours(hora, 0, 0, 0);
  if (alvo <= agora) alvo.setDate(alvo.getDate() + 1);
  return alvo - agora;
}

export function iniciarAtualizador({ autoUpdater, avisar, registrar, podeReiniciar = () => true, antesDeReiniciar = () => {} }) {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // fechou o launcher com a versão baixada: instala na saída
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = { info: () => {}, warn: (m) => registrar(`atualização: ${m}`), error: (m) => registrar(`atualização: ${m}`), debug: () => {} };

  let relogio = null;
  const instalar = () => {
    // A torre (ou outra coisa marcada) em andamento: tenta de novo daqui a 1 h.
    if (!podeReiniciar()) {
      relogio = setTimeout(instalar, ADIAR_MS);
      return;
    }
    registrar('atualização: reiniciando para instalar');
    antesDeReiniciar();
    autoUpdater.quitAndInstall(true, true); // sem janelas do instalador, e abre o launcher de novo no fim
  };

  autoUpdater.on('update-available', (info) => registrar(`atualização: baixando a versão ${info.version}`));
  autoUpdater.on('update-downloaded', (info) => {
    clearTimeout(relogio);
    relogio = setTimeout(instalar, esperaAteAHora());
    avisar(info.version);
  });
  autoUpdater.on('error', (e) => registrar(`atualização: ${e && e.message ? e.message : e}`));

  const checar = () => autoUpdater.checkForUpdates().catch((e) => registrar(`atualização: não consegui checar (${e.message})`));
  checar();
  return {
    parar: () => clearTimeout(relogio),
    instalarAgora: instalar,
    intervalo: setInterval(checar, CHECAR_A_CADA_MS),
  };
}
