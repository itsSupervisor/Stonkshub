// StonksHUB · conta no hub: entrar com e-mail + código, 2 fatores, aparelhos lembrados e PCs vinculados.
// Só roda em stonkshub.com.br (modo hub); no painel local do PC nada disto aparece.
(() => {
  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const quando = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca');
  const limparErro = (msg) => String(msg || '').replace(/^Error: /, '');

  // ---------------- entrar ----------------
  let etapa = 'email';
  let email = '';
  let desafio = '';
  function irPara(e) {
    etapa = e;
    el('etapa-email').hidden = e !== 'email';
    el('etapa-codigo').hidden = e !== 'codigo';
    el('etapa-2fa').hidden = e !== '2fa';
    el('erro-entrar').textContent = '';
    const foco = { email: 'email', codigo: 'codigo-email', '2fa': 'codigo-2fa' }[e];
    setTimeout(() => el(foco).focus(), 0);
  }

  async function pedirCodigo() {
    await Stonks.hub('/h/auth/codigo', { email });
    el('email-enviado').textContent = email;
    irPara('codigo');
  }

  async function entrou() {
    el('codigo-email').value = '';
    el('codigo-2fa').value = '';
    irPara('email');
    iniciarAtualizacao();
  }

  el('form-email').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const botao = ev.submitter;
    if (botao) botao.disabled = true;
    el('erro-entrar').textContent = '';
    try {
      if (etapa === 'email') {
        email = el('email').value.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) throw new Error('Confira o e-mail.');
        await pedirCodigo();
      } else if (etapa === 'codigo') {
        const j = await Stonks.hub('/h/auth/verificar', { email, codigo: el('codigo-email').value });
        if (j.precisa2fa) {
          desafio = j.desafio;
          irPara('2fa');
        } else await entrou();
      } else {
        await Stonks.hub('/h/auth/2fa', { desafio, codigo: el('codigo-2fa').value });
        await entrou();
      }
    } catch (e) {
      el('erro-entrar').textContent = limparErro(e.message);
      if (etapa === '2fa' && /entre de novo/i.test(e.message)) irPara('email');
    } finally {
      if (botao) botao.disabled = false;
    }
  });
  el('codigo-email').addEventListener('input', (ev) => {
    if (/^\d{6}$/.test(ev.target.value)) el('form-email').requestSubmit();
  });
  el('trocar-email').addEventListener('click', () => irPara('email'));
  el('reenviar').addEventListener('click', () => pedirCodigo().catch((e) => (el('erro-entrar').textContent = limparErro(e.message))));

  // ---------------- vincular um PC ----------------
  let esperaVinculo = null;
  let pcsAntes = null;
  async function mostrarVincular(deVolta) {
    el('vincular-voltar').hidden = !deVolta;
    el('codigo-vinculo').textContent = '';
    el('vinculo-estado').textContent = '';
    el('erro-vincular').textContent = '';
    // Foto dos PCs de agora: "vinculou" só conta para um PC que entrar depois disto.
    pcsAntes = deVolta ? ((await Stonks.hub('/h/eu').catch(() => null)) || { pcs: [] }).pcs.map((p) => p.id) : null;
    mostrar('vincular');
  }

  async function checarVinculo() {
    // A chave chegou (QR escaneado neste navegador, em outra aba): pronto.
    const atual = await Stonks.pcAtual();
    const eu = await Stonks.hub('/h/eu').catch(() => null);
    if (!eu) return;
    const novos = eu.pcs.filter((p) => !(pcsAntes || []).includes(p.id));
    if (atual && eu.pcs.some((p) => p.id === atual.launcherId) && (el('vincular-voltar').hidden || novos.some((p) => p.id === atual.launcherId))) {
      clearInterval(esperaVinculo);
      esperaVinculo = null;
      iniciarAtualizacao();
      return;
    }
    if (novos.length) el('vinculo-estado').textContent = `${novos[0].nome} vinculado. Agora escaneie com a câmera deste aparelho o QR que apareceu no launcher.`;
  }

  el('gerar-codigo').addEventListener('click', async () => {
    el('erro-vincular').textContent = '';
    try {
      const eu = await Stonks.hub('/h/eu');
      pcsAntes = eu.pcs.map((p) => p.id);
      const j = await Stonks.hub('/h/pcs/codigo', {});
      el('codigo-vinculo').textContent = j.codigo;
      el('vinculo-estado').textContent = 'Digite este código no launcher. Vale por 10 minutos e uma vez só.';
      clearInterval(esperaVinculo);
      esperaVinculo = setInterval(checarVinculo, 3000);
    } catch (e) {
      if (e.status === 401) return mostrar('login');
      el('erro-vincular').textContent = limparErro(e.message);
    }
  });

  el('usar-link').addEventListener('click', async () => {
    el('erro-vincular').textContent = '';
    let id = null;
    try {
      id = await Stonks.receberVinculo(el('colar-link').value.trim());
    } catch (e) {
      return (el('erro-vincular').textContent = limparErro(e.message));
    }
    if (!id) return (el('erro-vincular').textContent = 'Esse link não é o do QR do launcher.');
    el('colar-link').value = '';
    iniciarAtualizacao();
  });
  el('vincular-voltar').addEventListener('click', () => iniciarAtualizacao());
  el('sair-vincular').addEventListener('click', async () => {
    await Stonks.hub('/h/auth/sair', {}).catch(() => {});
    mostrar('login');
  });
  el('vincular-outro').addEventListener('click', () => mostrarVincular(true));

  // Sem PC com chave neste aparelho, o painel manda para cá; a checagem roda sozinha.
  document.addEventListener('stonks:tela', (ev) => {
    if (ev.detail === 'vincular' && !esperaVinculo) esperaVinculo = setInterval(checarVinculo, 3000);
    if (ev.detail !== 'vincular' && esperaVinculo) {
      clearInterval(esperaVinculo);
      esperaVinculo = null;
    }
  });

  // ---------------- Mais → Conta ----------------
  async function desenharConta() {
    if (Stonks.modo() !== 'hub') return;
    let eu;
    try {
      eu = await Stonks.hub('/h/eu');
    } catch (e) {
      if (e.status === 401) mostrar('login');
      return;
    }
    const comChave = new Set((await Stonks.pcsComChave()).map((p) => p.launcherId));
    const atual = await Stonks.pcAtual();
    el('conta-email').textContent = `Entrou como ${eu.email}.`;

    el('conta-pcs').innerHTML =
      eu.pcs
        .map(
          (p) => `<div class="linha-conta">
        <i class="st ${p.online ? 'ok' : 'off'}"></i>
        <div class="txt"><b>${esc(p.nome)}</b><span class="muted">${p.online ? 'ligado agora' : `visto ${quando(p.visto)}`} · ${comChave.has(p.id) ? (atual && atual.launcherId === p.id ? 'este aparelho vê este PC' : 'chave neste aparelho') : 'sem a chave neste aparelho (escaneie o QR do launcher)'}</span></div>
        ${comChave.has(p.id) && !(atual && atual.launcherId === p.id) ? `<button type="button" class="btn" data-usar="${esc(p.id)}">Ver este</button>` : ''}
        <button type="button" class="btn danger" data-remover="${esc(p.id)}" data-nome="${esc(p.nome)}">Remover</button>
      </div>`,
        )
        .join('') || '<p class="muted">Nenhum PC vinculado.</p>';

    el('conta-aparelhos').innerHTML = eu.aparelhos
      .map(
        (a) => `<div class="linha-conta"><div class="txt"><b>${esc(a.nome)}${a.este ? ' · este aparelho' : ''}</b><span class="muted">entrou ${quando(a.criado)} · usado ${quando(a.visto)}</span></div>
        ${a.este ? '' : `<button type="button" class="btn danger" data-tirar="${esc(a.id)}">Desconectar</button>`}</div>`,
      )
      .join('');

    el('conta-2fa').innerHTML = eu.doisFatores
      ? `<p><i class="st ok"></i> Ligado. Ao entrar num aparelho novo, além do código do e-mail, pedimos o código do app autenticador. Restam ${eu.recuperacaoRestantes} código(s) de recuperação.${eu.recuperacaoRestantes <= 2 ? ' <b>Estão acabando: gere novos.</b>' : ''}</p>
         <form id="form-2fa-desligar" class="botoes"><input id="totp-desligar" maxlength="9" placeholder="código do app" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" required><button class="btn" name="acao" value="novos">Gerar novos códigos de recuperação</button><button class="btn danger" name="acao" value="desligar">Desligar 2 fatores</button></form>
         <p class="muted">Perdeu o celular do autenticador? Para desligar, serve também um código de recuperação (xxxx-xxxx). Para gerar novos códigos, só o do app.</p><p class="erro" id="erro-2fa"></p>`
      : `<p class="muted">Opcional: além do código do e-mail, pede o código de um app autenticador (Google Authenticator, Microsoft Authenticator, 2FAS, Aegis…) quando você entra num aparelho novo.</p>
         <div class="botoes"><button type="button" class="btn pri" id="ligar-2fa">Ligar 2 fatores</button></div><div id="passo-2fa"></div><p class="erro" id="erro-2fa"></p>`;
  }

  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b || !b.closest('#p-conta')) return;
    try {
      if (b.dataset.usar) {
        await Stonks.escolherPc(b.dataset.usar);
        iniciarAtualizacao();
        await desenharConta();
      } else if (b.dataset.remover) {
        if (!confirm(`Remover "${b.dataset.nome}" da conta? Os aparelhos param de ver esse PC até você vincular de novo.`)) return;
        await Stonks.hub(`/h/pcs/${b.dataset.remover}/remover`, {});
        await Stonks.esquecerPc(b.dataset.remover);
        await desenharConta();
      } else if (b.dataset.tirar) {
        await Stonks.hub(`/h/aparelhos/${b.dataset.tirar}/sair`, {});
        await desenharConta();
      } else if (b.id === 'ligar-2fa') {
        const j = await Stonks.hub('/h/2fa/iniciar', {});
        el('passo-2fa').innerHTML = `<ol class="passos">
          <li>No app autenticador, adicione uma conta pelo QR:</li></ol>
          <div class="qr-2fa">${j.qr}</div>
          <p class="muted">Está no celular e não dá para escanear? <a href="${esc(j.link)}">Abrir no app autenticador</a> ou digite a chave: <code class="chave">${esc(j.segredo.replace(/(.{4})/g, '$1 ').trim())}</code></p>
          <form id="form-2fa-ativar" class="botoes"><input id="totp-ativar" inputmode="numeric" maxlength="6" placeholder="código de 6 números" autocomplete="one-time-code" required><button class="btn pri">Confirmar e ligar</button></form>`;
        b.hidden = true;
      } else if (b.id === 'copiar-recuperacao') {
        await navigator.clipboard.writeText(b.dataset.codigos.split(',').join('\n'));
        b.textContent = 'Copiados';
      } else if (b.id === 'recuperacao-ok') {
        await desenharConta();
      }
    } catch (e) {
      const erro = el('erro-2fa');
      if (erro && b.closest('#conta-2fa')) erro.textContent = limparErro(e.message);
      else alert(limparErro(e.message));
    }
  });

  document.addEventListener('submit', async (ev) => {
    const f = ev.target;
    if (f.id === 'form-apagar-conta') {
      ev.preventDefault();
      el('erro-apagar').textContent = '';
      try {
        if (!confirm('Apagar a conta do hub de vez? Não dá para desfazer.')) return;
        await Stonks.hub('/h/conta/apagar', { email: el('apagar-email').value });
        for (const p of await Stonks.pcsComChave()) await Stonks.esquecerPc(p.launcherId).catch(() => {});
        mostrar('login');
      } catch (e) {
        el('erro-apagar').textContent = limparErro(e.message);
      }
      return;
    }
    if (f.id !== 'form-2fa-ativar' && f.id !== 'form-2fa-desligar') return;
    ev.preventDefault();
    el('erro-2fa').textContent = '';
    try {
      const novos = f.id === 'form-2fa-desligar' && ev.submitter && ev.submitter.value === 'novos';
      if (f.id === 'form-2fa-ativar' || novos) {
        const j = novos ? await Stonks.hub('/h/2fa/recuperacao', { codigo: el('totp-desligar').value }) : await Stonks.hub('/h/2fa/ativar', { codigo: el('totp-ativar').value });
        el('conta-2fa').innerHTML = `<p><i class="st ok"></i> ${novos ? 'Códigos novos gerados. Os antigos não valem mais.' : 'Verificação em 2 fatores ativada.'}</p>
          <p><b>Guarde estes códigos de recuperação</b> (num papel ou no gerenciador de senhas). Cada um entra uma vez se você perder o celular do autenticador. Eles não aparecem de novo.</p>
          <ul class="codigos-rec">${j.recuperacao.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ul>
          <div class="botoes"><button type="button" class="btn" id="copiar-recuperacao" data-codigos="${esc(j.recuperacao.join(','))}">Copiar códigos</button><button type="button" class="btn pri" id="recuperacao-ok">Já guardei</button></div>`;
      } else {
        await Stonks.hub('/h/2fa/desligar', { codigo: el('totp-desligar').value });
        await desenharConta();
      }
    } catch (e) {
      el('erro-2fa').textContent = limparErro(e.message);
    }
  });

  window.addEventListener('hashchange', () => {
    if (location.hash === '#mais/conta') desenharConta();
  });
  document.addEventListener('stonks:tela', (ev) => {
    if (ev.detail === 'painel' && location.hash === '#mais/conta') desenharConta();
  });
})();
