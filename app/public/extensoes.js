// Catálogo de extensões: cada uma abre na Chrome Web Store (para usar no Chrome) e, com o launcher, baixa
// direto da loja para o PC (o launcher confere a assinatura do autor). Usa api, criar e esc de painel.js.
(function () {
  const CATALOGO = [
    { nome: 'hunt', id: 'mhnplloljgchpfpcpbhmcokmnefodjnh', titulo: '/hunt for PokeIdle', descricao: 'Mostra onde caçar: as melhores hunts por XP/h e ouro/h. A automação upar × farmar usa o ranking dela.' },
    { nome: 'rotom', id: 'olccbpdjdkbfgondiiaicmlifhbcggmk', titulo: 'Rotom Sniper', descricao: 'Sniper do Mercado da Comunidade, com radar de Shiny, P5 e Nota. O Sniper do painel usa ela.' },
    { nome: 'radar', id: 'kklmlmnggdbakmamlphdiabbkoliokbk', titulo: 'Radar de Mercado', descricao: 'Avalia os anúncios do Mercado, alertas, reabastecer e tempo para o nível.' },
  ];
  const loja = (id) => `https://chromewebstore.google.com/detail/${id}`;
  let noPc = null; // nome → { versao, origem } (null: sem launcher)
  let ocupado = false;

  function desenhar(aviso) {
    const lista = document.getElementById('extensoes');
    if (!lista) return;
    lista.replaceChildren(
      ...CATALOGO.map((e) => {
        const pc = noPc && noPc[e.nome];
        const status = criar('div', { className: 'linha' });
        if (!noPc) status.textContent = 'Instale no Chrome pela loja.';
        else if (pc && pc.versao) status.append('No PC: ', criar('b', { textContent: `v${pc.versao}` }), pc.origem === 'loja' ? ' (da Chrome Web Store)' : ' (pasta do app)');
        else status.textContent = 'Ainda não está no PC.';
        const botoes = [criar('a', { className: 'btn', href: loja(e.id), target: '_blank', rel: 'noopener noreferrer', textContent: 'Abrir na Chrome Web Store ↗' })];
        if (noPc) {
          const b = criar('button', { type: 'button', className: 'btn pri', textContent: pc && pc.versao ? 'Atualizar no PC' : 'Baixar no PC', disabled: ocupado });
          b.addEventListener('click', () => baixar(e.nome));
          botoes.unshift(b);
        }
        return criar('div', { className: 'card' }, [
          criar('h3', { textContent: e.titulo }),
          criar('p', { className: 'muted', textContent: e.descricao }),
          status,
          criar('div', { className: 'botoes' }, botoes),
        ]);
      }),
    );
    const todas = document.getElementById('extensoes-todas');
    todas.hidden = !noPc;
    todas.disabled = ocupado;
    if (aviso != null) document.getElementById('extensoes-aviso').textContent = aviso;
  }

  async function carregar() {
    try {
      const r = await api('/api/extensoes');
      noPc = Object.fromEntries((r.extensoes || []).map((e) => [e.nome, { versao: e.versao, origem: e.origem }]));
    } catch {
      noPc = null;
    }
    desenhar();
  }

  async function baixar(nome) {
    ocupado = true;
    desenhar(nome === 'todas' ? 'Baixando as três da Chrome Web Store…' : 'Baixando da Chrome Web Store…');
    let aviso;
    try {
      const r = await api(`/api/extensoes/${encodeURIComponent(nome)}/baixar`, { method: 'POST', body: '{}' });
      const itens = Array.isArray(r.resultado) ? r.resultado : [r.resultado];
      const erros = itens.filter((i) => i.erro);
      aviso = erros.length
        ? 'Falhou: ' + erros.map((i) => `${i.nome} (${i.erro})`).join(', ')
        : 'Pronto. Passa a valer na próxima vez que o launcher for aberto.';
    } catch (e) {
      aviso = 'Erro: ' + e.message;
    }
    ocupado = false;
    await carregar();
    desenhar(aviso);
  }

  function iniciar() {
    const todas = document.getElementById('extensoes-todas');
    if (!todas) return;
    todas.addEventListener('click', () => baixar('todas'));
    desenhar();
    document.addEventListener('stonks:tela', (ev) => { if (ev.detail === 'painel') carregar(); });
    addEventListener('hashchange', () => { if (location.hash === '#mais/extensoes') carregar(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
