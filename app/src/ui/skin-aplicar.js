// Põe a skin (já conferida no processo principal) nesta página: só variáveis CSS e a imagem de fundo.
function aplicarSkinNaPagina(t) {
  if (!t || !t.cores) return;
  const s = document.documentElement.style;
  const c = t.cores;
  const vars = { fundo: c.fundo, barra: c.barra, cartao: c.cartao, borda: c.borda, texto: c.texto, fraco: c.fraco, verde: c.verde, amarelo: c.amarelo, vermelho: c.vermelho, roxo: c.destaque, azul: c.destaque };
  for (const [k, v] of Object.entries(vars)) if (/^#[0-9a-f]{6}$/i.test(v)) s.setProperty(`--${k}`, v);
  // Estilo, fonte e enfeite: só nomes conhecidos (o CSS de cada um está em estilos.css).
  const lista = { estilo: ['liso', 'pixel', 'fofo', 'sombrio'], fonte: ['moderna', 'pixel', 'fantasia', 'fofa'], enfeite: ['nenhum', 'pixels', 'coracoes', 'estrelas', 'runas', 'brasas'] };
  for (const [k, ok] of Object.entries(lista)) document.documentElement.dataset[k] = ok.includes(t[k]) ? t[k] : ok[0];
  // Logo e avatares próprios (imagens já conferidas no processo principal).
  const img = (v) => typeof v === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(v);
  const raiz = document.documentElement;
  if (img(t.logo)) { s.setProperty('--logo-proprio', `url("${t.logo}")`); raiz.dataset.logo = 'proprio'; }
  else { s.removeProperty('--logo-proprio'); delete raiz.dataset.logo; }
  for (let i = 0; i < 4; i++) {
    const a = Array.isArray(t.avatares) ? t.avatares[i] : null;
    if (img(a)) { s.setProperty(`--av${i + 1}`, `url("${a}")`); raiz.dataset[`av${i + 1}`] = 'sim'; }
    else { s.removeProperty(`--av${i + 1}`); delete raiz.dataset[`av${i + 1}`]; }
  }
  const b = document.body.style;
  if (t.imagem && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(t.imagem)) {
    const e = Math.min(0.9, Math.max(0, (Number(t.escurecer) || 0) / 100));
    b.backgroundImage = `linear-gradient(rgba(0,0,0,${e}), rgba(0,0,0,${e})), url("${t.imagem}")`;
    b.backgroundSize = 'cover';
    b.backgroundPosition = 'center';
  } else {
    b.backgroundImage = '';
  }
}
