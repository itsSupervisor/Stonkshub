// Painel: Torre Eterna por conta (subir sozinho uma vez por dia, depois da virada das 18:00).
// Usa os ajudantes de painel.js (api, criar, campo, escolha, esc).
const torresMontadas = new Map();
const ALVOS_TORRE = [10, 20, 30, 40, 50, 60, 100];
const custoTorre = (a) => (a === 100 ? 10 : a / 10);

function cartaoTorre(c) {
  const r = c.torre.regras;
  const status = criar('span', { className: 'status' });
  const ligada = criar('input', { type: 'checkbox', checked: r.ligada });
  const alvo = escolha(String(r.alvo), ALVOS_TORRE.map((a) => [String(a), `${a === 100 ? 'Torre inteira (100)' : 'Andar ' + a} · ${custoTorre(a)} Boss Token${custoTorre(a) > 1 ? 's' : ''}`]));
  const depois = escolha(String(r.minutosDepois), [[0, 'logo às 18:00'], [5, '18:05'], [15, '18:15'], [30, '18:30'], [60, '19:00'], [120, '20:00'], [240, '22:00']].map(([m, t]) => [String(m), t]));
  if (![...depois.options].some((o) => o.value === String(r.minutosDepois))) depois.append(criar('option', { value: String(r.minutosDepois), textContent: `${r.minutosDepois} min depois das 18:00` }));
  depois.value = String(r.minutosDepois);
  const salvar = criar('button', { type: 'button', className: 'principal', textContent: 'Salvar torre' });
  salvar.addEventListener('click', async () => {
    status.textContent = '…';
    try {
      await api(`/api/contas/${encodeURIComponent(c.id)}/torre`, { method: 'POST', body: JSON.stringify({ ligada: ligada.checked, alvo: Number(alvo.value), minutosDepois: Number(depois.value) }) });
      status.textContent = 'salvo';
      atualizar();
    } catch (e) {
      if (e.message !== 'não autenticado') status.textContent = 'Erro: ' + e.message;
    }
  });
  const vivo = criar('div', { className: 'linha' });
  const caixa = criar('div', { className: 'form-auto' }, [
    criar('div', { className: 'topo' }, [criar('h2', { textContent: c.nome }), criar('label', { className: 'check' }, [ligada, 'Subir sozinha todo dia'])]),
    criar('p', { className: 'nota', textContent: 'A torre renova às 18:00 (Brasília). No horário escolhido, a conta vai ao Centro Pokemon, entra na torre até o andar escolhido e, quando a subida acaba, volta para a hunt. Durante a subida o launcher não recarrega a página nem troca a hunt.' }),
    criar('div', { className: 'duas' }, [campo('Até onde subir', alvo), campo('Quando subir', depois)]),
    vivo,
    criar('div', { className: 'botoes' }, [salvar, status]),
  ]);
  const atualizarVivo = (c2) => {
    const t = c2.torre;
    const h = t.hoje || {};
    vivo.textContent = t.naTorre
      ? `Subindo agora${t.agora && t.agora.andar ? ` · andar ${t.agora.andar}${t.agora.alvo ? ' de ' + t.agora.alvo : ''}` : ''}.`
      : h.motivo === 'subindo' ? 'Hoje: já subiu.'
        : h.motivo === 'usada' ? 'Hoje: a entrada já tinha sido usada.'
          : h.motivo === 'tokens' ? 'Hoje: faltaram Boss Tokens.'
            : h.motivo ? `Hoje: não subiu (${h.motivo}); tentativas ${h.tentativas} de 3.`
              : t.regras.ligada ? 'Hoje: ainda não subiu.' : 'Desligada.';
  };
  return { caixa, vivo: atualizarVivo };
}

function atualizarTorre(contas) {
  const lugar = document.getElementById('torres');
  if (!lugar) return;
  const com = contas.filter((c) => c.torre);
  for (const c of com) {
    if (!torresMontadas.has(c.id)) {
      const m = cartaoTorre(c);
      torresMontadas.set(c.id, m);
      lugar.append(m.caixa);
    }
    torresMontadas.get(c.id).vivo(c);
  }
}
