// "Apoie o dev": mostra o QR e o Pix copia e cola de /apoio/pix.json (gerado por scripts/gerar-pix.mjs).
// Sem o arquivo, nada aparece.
(function () {
  async function iniciar() {
    let pix = null;
    try {
      const r = await fetch('/apoio/pix.json', { cache: 'no-cache' });
      pix = r.ok ? await r.json() : null;
    } catch {}
    if (!pix || typeof pix.copiaECola !== 'string' || !/^000201/.test(pix.copiaECola) || pix.copiaECola.length > 300) return;
    for (const e of document.querySelectorAll('[data-apoio]')) e.hidden = false;
    document.getElementById('apoio-qr').src = '/apoio/pix.svg';
    const ok = document.getElementById('apoio-ok');
    document.getElementById('apoio-copiar').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(pix.copiaECola);
        ok.textContent = 'Copiado! Cole no app do seu banco, em Pix → Pix Copia e Cola.';
      } catch {
        ok.textContent = pix.copiaECola;
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
