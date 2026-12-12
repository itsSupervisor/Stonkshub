// Janela Ajustes: cada mudança salva na hora (dados/ajustes.json) e vale sem reiniciar.
const A = window.launcher.ajustes;
const $ = (id) => document.getElementById(id);
let atual = null;

const aviso = (t) => ($('aviso').textContent = t || '');
async function salvar(mudanca) {
  try {
    aviso('');
    const r = await A.salvar(mudanca);
    desenhar(r);
  } catch (e) {
    aviso(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    desenhar(await A.ler());
  }
}

function desenhar(r) {
  atual = r;
  const a = r.ajustes;
  for (const inp of document.querySelectorAll('input[data-a]')) inp.checked = !!a[inp.dataset.a];
  $('linha-minimizado').hidden = !a.iniciarComSistema;
  $('fps').replaceChildren(
    ...r.fps.map((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = n ? String(n) : 'Sem limite';
      b.className = a.fps === n ? 'ativo' : '';
      b.setAttribute('aria-pressed', String(a.fps === n));
      b.addEventListener('click', () => salvar({ fps: n }));
      return b;
    }),
  );
  $('recarga').replaceChildren(
    ...r.recarga.map((h) => {
      const o = document.createElement('option');
      o.value = String(h);
      o.textContent = h ? `A cada ${h} h` : 'Nunca';
      o.selected = a.recarregarHoras === h;
      return o;
    }),
  );
  $('voltar').replaceChildren(
    ...(r.voltar || []).map((m) => {
      const o = document.createElement('option');
      o.value = String(m);
      o.textContent = m ? `Depois de ${m} min` : 'Nunca (pergunta)';
      o.selected = a.voltarSozinhoMin === m;
      return o;
    }),
  );
}

for (const inp of document.querySelectorAll('input[data-a]')) inp.addEventListener('change', () => salvar({ [inp.dataset.a]: inp.checked }));
$('recarga').addEventListener('change', () => salvar({ recarregarHoras: Number($('recarga').value) }));
$('voltar').addEventListener('change', () => salvar({ voltarSozinhoMin: Number($('voltar').value) }));

window.launcher.aoSkin((t) => aplicarSkinNaPagina(t));
window.launcher.skins.atual().then(aplicarSkinNaPagina).catch(() => {});
A.ler().then(desenhar).catch((e) => aviso(String(e.message || e)));
