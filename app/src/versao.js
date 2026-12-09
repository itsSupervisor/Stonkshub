// Aviso de versão nova: lê o /baixar.json do site (o mesmo que o botão de download usa) e só AVISA.
// Nada é baixado nem instalado sozinho: a pessoa baixa pelo site, quando quiser.

export const SITE_VERSAO = 'https://stonkshub.com.br/baixar.json';
export const CHECAR_A_CADA_MS = 6 * 60 * 60 * 1000;

const partes = (v) => {
  const m = /^v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/.exec(String(v || '').trim());
  return m ? m.slice(1).map(Number) : null;
};

// > 0 quando a é mais nova que b; null quando alguma das duas não é X.Y.Z.
export function compararVersoes(a, b) {
  const x = partes(a);
  const y = partes(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export const chaveDoSistema = (plataforma) => (plataforma === 'darwin' ? 'mac' : plataforma === 'linux' ? 'linux' : 'windows');

// Devolve { versao } se o site tem uma versão publicada (com endereço https) mais nova que a atual; senão null.
export function versaoNova(dados, atual, plataforma) {
  const d = dados && typeof dados === 'object' ? dados[chaveDoSistema(plataforma)] : null;
  if (!d || typeof d.url !== 'string' || !d.url.startsWith('https://')) return null;
  const c = compararVersoes(d.versao, atual);
  return c !== null && c > 0 ? { versao: String(d.versao).replace(/^v/, '') } : null;
}

// Checa agora e a cada 6 h; avisa uma vez por versão nova. `buscar` é o fetch (no app: net.fetch).
export function vigiarVersao({ atual, plataforma, buscar, avisar, registrar = () => {} }) {
  let avisada = null;
  const checar = async () => {
    try {
      const r = await buscar(SITE_VERSAO, { cache: 'no-cache' });
      if (!r.ok) return;
      const nova = versaoNova(await r.json(), atual, plataforma);
      if (nova && nova.versao !== avisada) {
        avisada = nova.versao;
        avisar(nova.versao);
      }
    } catch (e) {
      registrar(`versão: não consegui checar (${e.message})`);
    }
  };
  checar();
  return setInterval(checar, CHECAR_A_CADA_MS);
}
