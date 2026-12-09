// Atualização pelo launcher (Windows e Linux AppImage), a partir da Release do GitHub (latest.yml).
// Baixa a versão nova em segundo plano e AVISA; só instala quando a pessoa clica em "Atualizar".
// No Mac a atualização pelo app exige assinatura da Apple: lá fica só o aviso de versão nova (versao.js).

export const CHECAR_A_CADA_MS = 6 * 60 * 60 * 1000;

// Só o instalado se atualiza: rodando do código (npm start) ou no Mac, não.
export function podeAtualizarSozinho({ empacotado, plataforma, appImage }) {
  if (!empacotado) return false;
  if (plataforma === 'win32') return true;
  return plataforma === 'linux' && !!appImage;
}

// Estado mostrado no botão do launcher: nada | baixando | pronta.
export function estadoInicial() {
  return { fase: 'nada', versao: null, porcento: 0 };
}

export function iniciarAtualizador({ autoUpdater, avisar, registrar, aoMudar = () => {} }) {
  autoUpdater.autoDownload = true; // baixar sem instalar não muda nada no PC da pessoa
  autoUpdater.autoInstallOnAppQuit = false; // instalar só com o clique
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = { info: () => {}, warn: (m) => registrar(`atualização: ${m}`), error: (m) => registrar(`atualização: ${m}`), debug: () => {} };

  let estado = estadoInicial();
  const mudar = (novo) => {
    estado = { ...estado, ...novo };
    aoMudar(estado);
  };

  autoUpdater.on('update-available', (info) => {
    registrar(`atualização: baixando a versão ${info.version}`);
    mudar({ fase: 'baixando', versao: info.version, porcento: 0 });
  });
  autoUpdater.on('download-progress', (p) => mudar({ porcento: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (info) => {
    const nova = estado.fase !== 'pronta' || estado.versao !== info.version;
    mudar({ fase: 'pronta', versao: info.version, porcento: 100 });
    if (nova) avisar(info.version);
  });
  autoUpdater.on('error', (e) => {
    registrar(`atualização: ${e && e.message ? e.message : e}`);
    if (estado.fase === 'baixando') mudar({ fase: 'nada', porcento: 0 });
  });

  const checar = () => autoUpdater.checkForUpdates().catch((e) => registrar(`atualização: não consegui checar (${e.message})`));
  checar();
  return {
    estado: () => estado,
    // Chamado pelo clique em "Atualizar": fecha, instala sem janelas do instalador e abre o launcher de novo.
    instalar: () => {
      if (estado.fase !== 'pronta') return false;
      registrar(`atualização: instalando a versão ${estado.versao} (pedido pelo usuário)`);
      autoUpdater.quitAndInstall(true, true);
      return true;
    },
    intervalo: setInterval(checar, CHECAR_A_CADA_MS),
  };
}
