// Ponte entre a barra do launcher (página local) e o processo principal.
// Só expõe estas funções; a página não tem acesso ao Node.
const { contextBridge, ipcRenderer } = require('electron');

// O sistema (Windows, Mac ou Linux) decide onde ficam os botões da janela; o CSS abre espaço para eles.
window.addEventListener('DOMContentLoaded', () => { document.documentElement.dataset.so = process.platform; });

contextBridge.exposeInMainWorld('launcher', {
  estado: () => ipcRenderer.invoke('estado'),
  mudarModo: (modo) => ipcRenderer.invoke('ui:modo', modo),
  focar: (id) => ipcRenderer.invoke('ui:foco', id),
  trocar: (a, b) => ipcRenderer.invoke('ui:trocar', a, b),
  zoom: (id, delta) => ipcRenderer.invoke('conta:zoom', id, delta),
  acao: (id, nome) => ipcRenderer.invoke('conta:acao', id, nome),
  mostrarLives: () => ipcRenderer.invoke('lives:mostrar'),
  // Menu da conta: o painel (Automação, Mercado, Torre...) numa janela, a página de uma extensão da conta e CPU/RAM dela.
  abrirPainel: (parte) => ipcRenderer.invoke('painel:abrir', parte),
  abrirExtensao: (id, qual) => ipcRenderer.invoke('conta:extensao', id, qual),
  detalhesConta: (id) => ipcRenderer.invoke('conta:detalhes', id),
  abrirCelular: () => ipcRenderer.invoke('hub:abrir'),
  hubEstado: () => ipcRenderer.invoke('hub:estado'),
  hubVincular: (codigo) => ipcRenderer.invoke('hub:vincular', codigo),
  hubDesvincular: () => ipcRenderer.invoke('hub:desvincular'),
  aoAtividade: (fn) => ipcRenderer.on('atividade', (_e, item) => fn(item)),
  // Atualização do launcher: estado (nada | baixando | pronta) e o clique em Atualizar.
  atualizacao: () => ipcRenderer.invoke('app:atualizacao'),
  atualizar: () => ipcRenderer.invoke('app:atualizar'),
  aoAtualizacao: (fn) => ipcRenderer.on('atualizacao', (_e, estado) => fn(estado)),
  // Onde ficam os cartões das contas (o processo principal calcula; a barra desenha cabeçalho e leituras).
  aoLayout: (fn) => ipcRenderer.on('layout', (_e, l) => fn(l)),
  // Skins (só dados: cores, números e uma imagem conferida no processo principal).
  aoSkin: (fn) => ipcRenderer.on('skin', (_e, skin) => fn(skin)),
  skins: {
    abrir: () => ipcRenderer.invoke('skin:abrir'),
    atual: () => ipcRenderer.invoke('skin:atual'),
    listar: () => ipcRenderer.invoke('skin:listar'),
    usar: (id) => ipcRenderer.invoke('skin:usar', id),
    previa: (skin) => ipcRenderer.invoke('skin:previa', skin),
    cancelarPrevia: () => ipcRenderer.invoke('skin:cancelarPrevia'),
    salvar: (skin, id) => ipcRenderer.invoke('skin:salvar', skin, id),
    apagar: (id) => ipcRenderer.invoke('skin:apagar', id),
    importar: () => ipcRenderer.invoke('skin:importar'),
    exportar: (id) => ipcRenderer.invoke('skin:exportar', id),
    imagem: (tipo) => ipcRenderer.invoke('skin:imagem', tipo === 'pequena' ? 'pequena' : 'fundo'),
  },
  // Perfis (cada um com o seu jogo e as suas contas) e as contas de cada perfil.
  perfis: {
    escolher: (id) => ipcRenderer.invoke('perfil:escolher', id),
    criar: (dados) => ipcRenderer.invoke('perfil:criar', dados),
    renomear: (id, nome) => ipcRenderer.invoke('perfil:renomear', id, nome),
    imagem: (id, dados) => ipcRenderer.invoke('perfil:imagem', id, dados),
    apagar: (id) => ipcRenderer.invoke('perfil:apagar', id),
    dock: (borda) => ipcRenderer.invoke('ui:dock', borda),
  },
  contas: {
    criar: (dados) => ipcRenderer.invoke('conta:criar', dados),
    renomear: (id, nome) => ipcRenderer.invoke('conta:renomear', id, nome),
    remover: (id) => ipcRenderer.invoke('conta:remover', id),
  },
  // Algo da página por cima das telas do jogo (aviso, janelinha): as telas somem enquanto isso.
  tutorialConcluido: () => ipcRenderer.invoke('tutorial:concluir'),
  cobrir: (sim) => ipcRenderer.invoke('ui:cobrir', !!sim),
  // Primeira abertura: entrar no StonksHUB com e-mail e código e escolher o jogo.
  boasVindas: {
    estado: () => ipcRenderer.invoke('boasvindas:estado'),
    pedirCodigo: (email) => ipcRenderer.invoke('boasvindas:codigo', email),
    entrar: (email, codigo) => ipcRenderer.invoke('boasvindas:entrar', email, codigo),
    segundoFator: (desafio, codigo) => ipcRenderer.invoke('boasvindas:2fa', desafio, codigo),
    jogo: (dados) => ipcRenderer.invoke('boasvindas:jogo', dados),
    concluir: () => ipcRenderer.invoke('boasvindas:concluir'),
  },
  lives: {
    estado: () => ipcRenderer.invoke('lives:janela'),
    entrar: (conta, p) => ipcRenderer.invoke('lives:entrar', conta, p),
    jaEntrei: (conta, p) => ipcRenderer.invoke('lives:jaEntrei', conta, p),
    ligar: (conta, sim) => ipcRenderer.invoke('lives:ligar', conta, !!sim),
    canais: (conta, p, delta) => ipcRenderer.invoke('lives:canais', conta, p, Number(delta) || 0),
    rects: (r) => ipcRenderer.invoke('lives:rects', r),
    aoEstado: (fn) => ipcRenderer.on('lives:estado', (_e, e) => fn(e)),
  },
  ajustes: {
    abrir: () => ipcRenderer.invoke('ajustes:abrir'),
    ler: () => ipcRenderer.invoke('ajustes:ler'),
    salvar: (a) => ipcRenderer.invoke('ajustes:salvar', a),
  },
});
