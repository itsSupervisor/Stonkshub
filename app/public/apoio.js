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
    const LINK_PIX = /^https:\/\/nubank\.com\.br\/cobrar\/[\w/-]{4,120}$/;
    const DISCORD = /^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]{2,40}$/;
    if (LINK_PIX.test(String(pix.link || ''))) Object.assign(document.getElementById('apoio-link'), { href: pix.link, hidden: false });
    const an = pix.anuncio || {};
    if (DISCORD.test(String(an.discord || ''))) Object.assign(document.getElementById('apoio-discord'), { href: an.discord, hidden: false });
    if (typeof an.preco === 'string' && an.preco.trim()) document.getElementById('apoio-preco').textContent = ` (${an.preco.trim().slice(0, 40)})`;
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
