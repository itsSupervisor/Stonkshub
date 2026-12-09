// Janela "Celular": vínculo do PC ao StonksHUB (código do app) e QR com a chave de ponta a ponta.
const $ = (id) => document.getElementById(id);
const ROTULO = { conectado: 'Conectado ao StonksHUB', conectando: 'Conectando ao StonksHUB…', 'sem conexão': 'Sem conexão com o StonksHUB: tentando novamente', desvinculado: 'Este PC ainda não está vinculado', 'indisponível': 'StonksHUB indisponível (veja o log)' };

function desenhar(s) {
  $('estado').textContent = ROTULO[s.estado] || s.estado;
  $('estado').className = 'estado ' + (s.estado === 'conectado' ? 'ok' : s.vinculado ? 'warn' : '');
  if (s.hub) $('hub-url').textContent = s.hub.replace(/^https?:\/\//, '');
  $('passo-codigo').hidden = !!s.vinculado;
  $('passo-qr').hidden = !s.vinculado;
  if (s.qr) $('qr').src = s.qr;
  if (s.link) $('link').value = s.link;
}

async function atualizar() {
  try {
    desenhar(await window.launcher.hubEstado());
  } catch (e) {
    $('erro').textContent = String(e.message || e);
  }
}

$('form-codigo').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('erro').textContent = '';
  const botao = ev.submitter;
  botao.disabled = true;
  try {
    desenhar(await window.launcher.hubVincular($('codigo').value));
    $('codigo').value = '';
  } catch (e) {
    $('erro').textContent = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  } finally {
    botao.disabled = false;
  }
});

$('copiar').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('link').value);
  $('copiar').textContent = 'Copiado';
  setTimeout(() => ($('copiar').textContent = 'Copiar link'), 1500);
});

$('desvincular').addEventListener('click', async () => {
  if (!confirm('Desvincular este PC? Os celulares deixam de ver as contas daqui até você vincular de novo.')) return;
  desenhar(await window.launcher.hubDesvincular());
});

atualizar();
setInterval(atualizar, 3000);

// Na skin do launcher, como as outras janelas.
window.launcher.aoSkin((t) => aplicarSkinNaPagina(t));
window.launcher.skins.atual().then(aplicarSkinNaPagina).catch(() => {});
