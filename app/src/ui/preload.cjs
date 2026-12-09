// Ponte entre a barra do launcher (página local) e o processo principal.
// Só expõe estas funções; a página não tem acesso ao Node.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  estado: () => ipcRenderer.invoke('estado'),
  mudarModo: (modo) => ipcRenderer.invoke('ui:modo', modo),
  focar: (id) => ipcRenderer.invoke('ui:foco', id),
  trocar: (a, b) => ipcRenderer.invoke('ui:trocar', a, b),
  zoom: (id, delta) => ipcRenderer.invoke('conta:zoom', id, delta),
  acao: (id, nome) => ipcRenderer.invoke('conta:acao', id, nome),
  mostrarLives: () => ipcRenderer.invoke('lives:mostrar'),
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
  ajustes: {
    abrir: () => ipcRenderer.invoke('ajustes:abrir'),
    ler: () => ipcRenderer.invoke('ajustes:ler'),
    salvar: (a) => ipcRenderer.invoke('ajustes:salvar', a),
  },
});
