import { minimosEstoque, avaliarEstoque, novoEstoqueBaixo } from './estoque.js';
import fs from 'node:fs';
import path from 'node:path';
import { WebContentsView, session } from 'electron';
import { scriptLeitor, scriptClicarBotao } from './leitor.js';
import { scriptIrParaHunt, scriptListarAreas, scriptRankingHunt, scriptBonusJogo, scriptSubirTorre, scriptLerTorre, scriptModoDoJogo, scriptLerPrey, scriptAgirPrey } from './acoes-jogo.js';
import { decidirPrey, livroDoDia } from './prey.js';
import { decidirVenda, scriptLerVenda, scriptAnunciar, ITENS_VENDA } from './venda.js';
import { validarTorre, estadoDoDia, deveSubirTorre, resultadoDaTorre, nomeDoAlvo, TENTATIVAS_POR_DIA } from './torre.js';
import { scriptVigiaShiny, lerShinys, textoShiny } from './shiny.js';
import { livroVazio, somarLeitura, marcarReset, scriptResetSessao, diasParaPainel } from './dropsDia.js';
import { decidir, podeTrocar, estaNaHunt, escolherHunt, objetivoDaHunt, diaDasCotas, REGRAS_PADRAO } from './automacao.js';
import { PonteRotom } from './rotom-ponte.js';
import { scriptLimitarFps, bloquearRastreador } from './ajustes.js';
import { CHAVES_RADAR, contabilizarRadar, validarCompraRadar, validarReposicaoRadar, aplicarNoRadar, precisaGravar, conflitoPokemon, escolhaVazia } from './radar.js';
import {
  contabilizar, checarOrcamento, montarRegra, montarRadar, slotsUsados, slotsMaximos, validarOrcamento, ORCAMENTO_PADRAO,
  validarReposicao, gastoReposicaoHoje, REPOSICAO_PADRAO,
} from './rotom.js';

const ZOOM_MIN = 0.3;
const ZOOM_MAX = 2;
const ESPERA_LEITURA_MS = 15_000;
const RANKING_VALE_MS = 10 * 60_000; // o ranking da /hunt é refeito a cada 10 min ou quando o nível muda
const NOME_OBJETIVO = { upar: 'upar', farm: 'farmar', ouro: 'fazer ouro', shiny: 'caçar shiny' };
const chaveHunt = (h) => (h ? `${h.regiao}:${h.slug}:${h.outland || ''}` : null);

// Estados que pedem atenção do usuário: avisa uma vez por mudança, nunca resolve sozinho.
const AVISOS = {
  'outra-sessao': ['Aberta em outro lugar', 'A conta foi aberta em outro aparelho. Escolha: voltar ao launcher ou deixar onde está.'],
  login: ['Precisa entrar', 'A conta foi desconectada do login. Entre nela pelo PC do launcher.'],
  termos: ['Aceitar os Termos', 'O jogo pede para aceitar os Termos novos. Faça isso direto na máquina.'],
};

function comLimite(promessa, ms, mensagem) {
  let timer;
  return Promise.race([
    promessa,
    new Promise((_, rejeitar) => {
      timer = setTimeout(() => rejeitar(new Error(mensagem)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

// Valor de referência dos drops em Gemas (mesmo do config.example.json), usado quando o config não traz preços.
const PRECOS_PADRAO_GEMAS = {
  'Boss Token': 8, 'Fragmento de Chave': 175, 'Fragmento de Bicicleta': 114, 'Fragmento de Shiny Stone': 80,
  'Osso do Sacrifício': 6, 'Fragmento de Ovo Shiny': 599, 'Fragmento de MEGA Stone': 115,
  'Fragmento de MEGA Shiny Stone': 780, 'Mystic Ticket': 25000, 'Safari Ticket': 600,
};

export class Conta {
  /**
   * @param def    { id, nome, jogo } do config
   * @param jogo   { id, nome, url, automacao } do config
   * @param avisar (conta, titulo, mensagem, { notificar }) => void
   */
  constructor(def, jogo, config, pastaDados, avisar) {
    this.id = def.id;
    this.nome = def.nome || def.id;
    this.jogo = jogo;
    this.config = config;
    this.avisar = avisar;
    this.arquivoHistorico = path.join(pastaDados, `${this.id}.jsonl`);

    this.view = null;
    this.ultimaLeitura = null;
    this.estoque = null;
    this.ultimoErro = null;
    this.eventos = [];
    this.reinicios = 0;
    this.iniciadaEm = null;
    this.ultimoHistorico = 0;
    this.ocupada = false;
    this.pausada = false; // "Deixar onde está": o vigia não mexe nesta conta
    this.zoom = 1;

    this.estadoAnterior = null;
    this.desconectadaDesde = null;
    this.avisouDesconectada = false;
    this.ouroVisto = { total: null, em: 0 };
    this.parada = false;

    // Automação upar × farmar × ouro
    this.regras = { ...REGRAS_PADRAO };
    this.decisao = null; // última decisão { alvo, motivo, hunt, em }
    this.destinoAtual = null; // chave da hunt para onde o launcher já levou a conta
    this.objetivoAtual = null;
    this.ultimaTrocaEm = null;
    this.sugestaoAvisada = null;
    this.ranking = null; // o último ranking da /hunt
    this.rankingEm = 0;
    this.rankingNivel = null;
    this.huntsAlvo = {}; // objetivo → hunt escolhida (para saber em que objetivo a conta está)
    this.bonusJogo = null; // bônus ativos (shiny/captura/XP das lives) e estado da Twitch/Kick, lidos do jogo

    // Torre Eterna: subir sozinho uma vez por dia (regras vêm do main; o estado do dia é persistido).
    this.torre = validarTorre({});
    this.naTorre = false;
    this.torreAgora = null; // { andar, alvo } enquanto sobe
    this.arquivoTorre = path.join(pastaDados, `${this.id}-torre.json`);
    let torreSalva = null;
    try {
      torreSalva = JSON.parse(fs.readFileSync(this.arquivoTorre, 'utf8'));
    } catch {
      /* primeira vez */
    }
    this.torreDia = estadoDoDia(torreSalva, Date.now());

    // Prey: o gasto do dia nas roletadas pagas (persistido, para o teto valer mesmo se o launcher reiniciar).
    this.arquivoPrey = path.join(pastaDados, `${this.id}-prey.json`);
    this.preyLivro = null;
    try {
      this.preyLivro = JSON.parse(fs.readFileSync(this.arquivoPrey, 'utf8'));
    } catch {
      /* primeira vez */
    }
    this.preyEm = 0;
    this.vendaEm = 0;
    this.vendaEstado = null;
    this.preyEstado = null;

    // Minutos em cada objetivo no "dia" das cotas (vira às 18:00 de Brasília). Persistido.
    this.arquivoUso = path.join(pastaDados, `${this.id}-uso.json`);
    this.uso = { dia: diaDasCotas(Date.now()), upar: 0, farm: 0, ouro: 0, shiny: 0 };
    try {
      const salvo = JSON.parse(fs.readFileSync(this.arquivoUso, 'utf8'));
      if (salvo.dia === this.uso.dia) this.uso = { ...this.uso, ...salvo };
    } catch {
      /* primeira vez */
    }
    this.usoContadoEm = null;

    // Sniper do Mercado (Rotom Sniper). O livro do dia é persistido; o orçamento vem do main.
    this.extensoes = {}; // nome da pasta → id da extensão carregada
    this.ponteRotom = null;
    this.arquivoSniper = path.join(pastaDados, `${this.id}-sniper.json`);
    this.sniper = { orcamento: { ...ORCAMENTO_PADRAO }, livro: null, estado: null, erro: null, desligouPor: null };
    try {
      this.sniper.livro = JSON.parse(fs.readFileSync(this.arquivoSniper, 'utf8'));
    } catch {
      /* primeira vez */
    }
    // Reposição automática da Rotom (loja do NPC): o teto do dia em Coins fica no launcher; o resto, na Rotom.
    this.arquivoReposicao = path.join(pastaDados, `${this.id}-reposicao.json`);
    this.reposicao = { limiteDia: REPOSICAO_PADRAO.limiteDia, desligouPor: null };
    try {
      const r = JSON.parse(fs.readFileSync(this.arquivoReposicao, 'utf8'));
      if (Number.isFinite(r.limiteDia) && r.limiteDia >= 0) this.reposicao.limiteDia = r.limiteDia;
    } catch {
      /* primeira vez */
    }
    // Radar de Mercado: o que o usuário escolheu para ele (compra de Pokémon e reposição na loja).
    this.ponteRadar = null;
    this.arquivoRadar = path.join(pastaDados, `${this.id}-radar.json`);
    this.radar = { escolha: escolhaVazia(), estado: null, erro: null };
    try {
      this.radar.escolha = { ...escolhaVazia(), ...JSON.parse(fs.readFileSync(this.arquivoRadar, 'utf8')) };
    } catch {
      /* primeira vez */
    }
  }

  carregarDropsDia() {
    if (this.dropsDia) return;
    this.arquivoDropsDia = path.join(path.dirname(this.arquivoHistorico), `${this.id}-drops-dia.json`);
    this.dropsDia = livroVazio();
    try {
      const salvo = JSON.parse(fs.readFileSync(this.arquivoDropsDia, 'utf8'));
      if (salvo && salvo.dias) this.dropsDia = salvo;
    } catch {
      /* primeira vez */
    }
  }

  async verificarDropsDia(leitura) {
    this.carregarDropsDia();
    const { livro, virouDia } = somarLeitura(this.dropsDia, leitura, Date.now());
    this.dropsDia = livro;
    if (virouDia && !this.naTorre && !this.naBoss) {
      const wc = this.webContents;
      const r = wc ? await comLimite(wc.executeJavaScript(scriptResetSessao(), true), 20_000, 'o reset da sessão demorou demais').catch((e) => ({ ok: false, motivo: e.message })) : { ok: false, motivo: 'conta fechada' };
      marcarReset(this.dropsDia, !!(r && r.ok), Date.now());
      this.registrar(r && r.ok ? 'virou o dia: zerei a Sessão do jogo (drops guardados no histórico)' : `não consegui zerar a Sessão do jogo: ${String((r && r.motivo) || 'sem resposta').slice(0, 150)}`);
    }
    fs.writeFile(this.arquivoDropsDia, JSON.stringify(this.dropsDia), () => {});
  }

  get temRadar() {
    return !!this.extensoes.radar;
  }

  ponteDoRadar() {
    if (!this.temRadar) throw new Error('o Radar de Mercado não está carregado nesta conta');
    if (!this.ponteRadar) this.ponteRadar = new PonteRotom(this.view.webContents.session, this.extensoes.radar, 'popup.html');
    return this.ponteRadar;
  }

  // ---------- Sniper do Mercado ----------
  get temSniper() {
    return !!this.extensoes.rotom;
  }

  ponte() {
    if (!this.temSniper) throw new Error('a Rotom Sniper não está carregada nesta conta');
    if (!this.ponteRotom) this.ponteRotom = new PonteRotom(this.view.webContents.session, this.extensoes.rotom);
    return this.ponteRotom;
  }

  // Lê a Rotom, soma as compras do dia, avisa cada compra e desliga o sniper se o orçamento acabou.
  // Uma rodada por vez (o vigia, o timer do orçamento e o painel chamam daqui).
  verificarSniper() {
    if (!this.sniperRodando) this.sniperRodando = this.verificarSniperAgora().finally(() => (this.sniperRodando = null));
    return this.sniperRodando;
  }

  async verificarSniperAgora() {
    if ((!this.temSniper && !this.temRadar) || !this.webContents) return;
    const s = this.temSniper ? await this.ponte().ler() : {};
    const sr = this.temRadar ? await this.ponteDoRadar().ler(CHAVES_RADAR) : null;
    let { livro, novas } = contabilizar(s.rotom_sniper_logs, this.sniper.livro);
    if (sr) {
      const r = contabilizarRadar(sr, livro);
      livro = r.livro;
      novas = [...novas, ...r.novas];
    }
    this.sniper.livro = livro;
    fs.writeFile(this.arquivoSniper, JSON.stringify(livro), () => {});
    for (const c of novas) {
      const valor = c.total ? ` por ${c.total.toLocaleString('pt-BR')} ${c.moeda === 'gemas' ? 'Gemas' : 'Coins'}` : '';
      this.registrar(`sniper comprou ${c.qtd ? c.qtd + '× ' : ''}${c.nome}${valor}`);
      this.avisar(this, 'Sniper comprou', `${c.qtd ? c.qtd + '× ' : ''}${c.nome}${valor}.`, { notificar: true });
    }
    if (sr) await this.verificarRadar(sr, s, livro);
    if (!this.temSniper) return;
    const regras = Array.isArray(s.rotom_sniper_rules) ? s.rotom_sniper_rules : [];
    const config = s.rotom_sniper_config || {};
    // A Rotom vem ligada de fábrica (sem a chave no storage). No launcher ela só liga pelo painel.
    if (s.rotom_sniper_enabled === undefined) {
      await this.ponte().gravar({ rotom_sniper_enabled: false });
      s.rotom_sniper_enabled = false;
      this.registrar('sniper deixado desligado até você ligar no painel');
    }
    let ligado = s.rotom_sniper_enabled !== false;
    const ok = checarOrcamento(livro, this.sniper.orcamento, regras, config);
    if (ligado && !ok.ok) {
      await this.ponte().gravar({ rotom_sniper_enabled: false });
      ligado = false;
      this.sniper.desligouPor = ok.motivo;
      this.registrar(`sniper desligado: ${ok.motivo}`);
      this.avisar(this, 'Sniper desligado', `${ok.motivo}.`, { notificar: true });
    }
    // Reposição: desliga quando o gasto do dia na loja do NPC chega ao teto (a Rotom não sabe de teto, só de reserva).
    const rep = s.rotom_reposicao_config;
    const gastoRep = gastoReposicaoHoje(livro);
    if (rep && rep.enabled && gastoRep >= this.reposicao.limiteDia) {
      await this.ponte().gravar({ rotom_reposicao_config: { ...rep, enabled: false } });
      rep.enabled = false;
      this.reposicao.desligouPor = `a reposição já gastou ${gastoRep.toLocaleString('pt-BR')} de ${this.reposicao.limiteDia.toLocaleString('pt-BR')} Coins hoje`;
      this.registrar(`reposição desligada: ${this.reposicao.desligouPor}`);
      this.avisar(this, 'Reposição desligada', `${this.reposicao.desligouPor}.`, { notificar: true });
    }
    this.sniper.estado = {
      reposicao: {
        config: validarReposicao({ ...(rep || {}), limiteDia: this.reposicao.limiteDia, enabled: false }),
        ligada: !!(rep && rep.enabled),
        gastoHoje: gastoRep,
        desligouPor: rep && rep.enabled ? null : this.reposicao.desligouPor,
        porRadar: !!this.radar.escolha.reposicao.ligado,
      },
      ligado,
      regras,
      config,
      vip: !!s.rotom_player_vip,
      saldo: { coins: s.rotom_player_gold ?? null, gemas: s.rotom_player_orbs ?? null },
      slots: { usados: slotsUsados(regras, config), maximo: slotsMaximos(!!s.rotom_player_vip) },
      logs: (s.rotom_sniper_logs || []).slice(0, 15).map((l) => ({ em: l.timestamp, item: l.targetName, status: l.status, preco: l.price ?? null, moeda: l.currency ?? null, detalhes: l.details })),
      orcamentoOk: ok,
      lidoEm: Date.now(),
    };
    this.sniper.erro = null;
  }

  // Grava no Radar o que sobra do orçamento (ou trava), desliga a reposição da Rotom se a do Radar está ligada, e
  // monta o estado do Radar para o painel.
  async verificarRadar(sr, s, livro) {
    const orc = this.sniper.orcamento;
    const travar = !!(livro && ((orc.coinsPorDia === 0 && livro.gasto.coins > 0) || (orc.gemasPorDia === 0 && livro.gasto.gemas > 0)));
    const saldoCoins = s.rotom_player_gold ?? (sr.reabastecerEstado ? sr.reabastecerEstado.coins : undefined);
    const novo = aplicarNoRadar({ escolha: this.radar.escolha, regrasRadar: sr.regras || {}, orcamento: orc, livro, saldoCoins, travar });
    if (precisaGravar(sr, novo)) {
      await this.ponteDoRadar().gravar({ regras: novo.regras, reabastecer: novo.reabastecer });
      if (this.radar.escolha.compra.ligado && !novo.regras.compra.ligado) this.registrar('Radar: compra de Pokémon parada (orçamento do dia)');
    }
    // Reposição: uma só. Com a do Radar ligada, a da Rotom fica desligada.
    const repRotom = s.rotom_reposicao_config;
    if (this.radar.escolha.reposicao.ligado && repRotom && repRotom.enabled) {
      await this.ponte().gravar({ rotom_reposicao_config: { ...repRotom, enabled: false } });
      this.registrar('reposição da Rotom desligada: quem repõe é o Radar');
    }
    const est = sr.reabastecerEstado || {};
    this.radar.estado = {
      compra: novo.regras.compra,
      reposicao: { ligado: novo.reabastecer.ligado, reservaCoins: novo.reabastecer.reservaCoins, estoque: est.estoque || [], ultimas: est.compras || [] },
      resta: novo.resta,
      loja: (sr.lojaCatalogo || []).map((i) => ({ kind: i.kind, id: i.id, nome: i.nome, preco: i.preco })),
      nivel: sr.nivel || null,
      registro: (sr.registro || []).slice(0, 15),
      pausaAte: sr.pausaAte || 0,
      versaoNova: sr.versao && sr.versao.nova ? sr.versao.nova : null,
      lidoEm: Date.now(),
    };
    this.radar.erro = null;
  }

  definirOrcamento(orcamento) {
    this.sniper.orcamento = validarOrcamento(orcamento);
  }

  // Ações do painel sobre o sniper. Valida contra o orçamento e os slots antes de gravar na Rotom.
  async acaoSniper(acao, dados = {}) {
    if (acao.startsWith('radar-')) return this.acaoRadar(acao, dados);
    const p = this.ponte();
    const s = await p.ler();
    const regras = Array.isArray(s.rotom_sniper_rules) ? s.rotom_sniper_rules : [];
    const config = s.rotom_sniper_config || {};
    const maximo = slotsMaximos(!!s.rotom_player_vip);
    const orc = this.sniper.orcamento;
    let msg;
    switch (acao) {
      case 'reposicao': {
        // Comprar bola, poção e revive na loja do NPC quando acabam (quem compra é a Rotom).
        const r = validarReposicao(dados, { ...(s.rotom_reposicao_config || REPOSICAO_PADRAO), limiteDia: this.reposicao.limiteDia });
        if (r.enabled && this.radar.escolha.reposicao.ligado) throw new Error('a reposição do Radar de Mercado está ligada: desligue-a antes (só uma pode repor)');
        const gasto = gastoReposicaoHoje(this.sniper.livro);
        if (r.enabled && gasto >= r.limiteDia) throw new Error(`não liguei: a reposição já gastou ${gasto.toLocaleString('pt-BR')} Coins hoje, o teto é ${r.limiteDia.toLocaleString('pt-BR')}`);
        await p.gravar({ rotom_reposicao_config: { enabled: r.enabled, reservaGold: r.reservaGold, grupos: r.grupos } });
        this.reposicao.limiteDia = r.limiteDia;
        if (r.enabled) this.reposicao.desligouPor = null;
        fs.writeFileSync(this.arquivoReposicao, JSON.stringify({ limiteDia: r.limiteDia }, null, 2));
        msg = r.enabled ? `reposição automática ligada (até ${r.limiteDia.toLocaleString('pt-BR')} Coins por dia)` : 'reposição automática desligada';
        break;
      }
      case 'ligar': {
        const ok = checarOrcamento(this.sniper.livro, orc, regras, config);
        if (!ok.ok) throw new Error(`não liguei: ${ok.motivo}`);
        await p.gravar({ rotom_sniper_enabled: true });
        this.sniper.desligouPor = null;
        msg = 'sniper ligado';
        break;
      }
      case 'desligar':
        await p.gravar({ rotom_sniper_enabled: false });
        msg = 'sniper desligado';
        break;
      case 'adicionar': {
        const catalogo = await p.catalogo();
        const item = catalogo.find((i) => Number(i.id) === Number(dados.itemId));
        const regra = montarRegra(dados, item, orc);
        if (slotsUsados(regras, config) >= maximo) regra.active = false;
        await p.gravar({ rotom_sniper_rules: [...regras, regra] });
        msg = regra.active ? `regra criada: ${regra.targetName}` : `regra criada PAUSADA (${maximo} slots ocupados): ${regra.targetName}`;
        break;
      }
      case 'remover':
        await p.gravar({ rotom_sniper_rules: regras.filter((r) => r.id !== dados.id) });
        msg = 'regra removida';
        break;
      case 'alternar': {
        const r = regras.find((x) => x.id === dados.id);
        if (!r) throw new Error('regra não encontrada');
        if (!r.active && slotsUsados(regras, config) >= maximo) throw new Error(`os ${maximo} slots estão ocupados`);
        r.active = !r.active;
        await p.gravar({ rotom_sniper_rules: regras });
        msg = r.active ? 'regra ativada' : 'regra pausada';
        break;
      }
      case 'radar': {
        const novo = montarRadar(dados, config, orc);
        if (conflitoPokemon(novo, this.radar.escolha.compra)) throw new Error('a compra de Pokémon do Radar está ligada: desligue-a antes de ligar o radar da Rotom (as duas disputariam os mesmos anúncios)');
        const usados = regras.filter((r) => r.active).length + ['snipeAnyShiny', 'snipeAnyP5', 'snipeByNote'].filter((k) => novo[k]).length;
        if (usados > maximo) throw new Error(`o radar passaria dos ${maximo} slots`);
        await p.gravar({ rotom_sniper_config: novo });
        msg = 'radar salvo';
        break;
      }
      default:
        throw new Error('ação do sniper desconhecida');
    }
    this.registrar(msg);
    await this.verificarSniper().catch(() => {});
    return msg;
  }

  async acaoRadar(acao, dados = {}) {
    const p = this.ponteDoRadar();
    const orc = this.sniper.orcamento;
    let msg;
    if (acao === 'radar-compra') {
      const compra = validarCompraRadar(dados, orc);
      const configRotom = this.temSniper ? (await this.ponte().ler()).rotom_sniper_config || {} : {};
      if (conflitoPokemon(configRotom, compra)) throw new Error('o radar da Rotom (shiny/P5/nota) está ligado: desligue-o antes (as duas disputariam os mesmos anúncios)');
      this.radar.escolha.compra = compra;
      msg = compra.ligado ? 'compra de Pokémon do Radar ligada' : 'compra de Pokémon do Radar desligada';
    } else if (acao === 'radar-reposicao') {
      const loja = (await p.ler(['lojaCatalogo'])).lojaCatalogo || [];
      this.radar.escolha.reposicao = validarReposicaoRadar(dados, orc, loja);
      msg = this.radar.escolha.reposicao.ligado ? 'reposição do Radar ligada' : 'reposição do Radar desligada';
    } else throw new Error('ação do Radar desconhecida');
    fs.writeFileSync(this.arquivoRadar, JSON.stringify(this.radar.escolha, null, 2));
    this.registrar(msg);
    await this.verificarSniper();
    return msg;
  }

  definirRegras(regras) {
    this.regras = regras;
    this.destinoAtual = null;
    this.sugestaoAvisada = null;
    this.registrar(`automação ${regras.ativa ? `ligada (${regras.modo === 'trocar' ? 'troca sozinho' : 'só avisa'})` : 'desligada'}`);
  }

  // Soma o tempo desde a última leitura ao objetivo em que a conta está (pela hunt na tela).
  contarUso(leitura) {
    const agora = Date.now();
    const dia = diaDasCotas(agora);
    if (dia !== this.uso.dia) {
      this.registrar('o dia das cotas virou (18:00 de Brasília)');
      this.uso = { dia, upar: 0, farm: 0, ouro: 0, shiny: 0 };
    }
    const antes = this.usoContadoEm;
    this.usoContadoEm = agora;
    if (antes == null || leitura.estado !== 'jogando') return;
    // Um buraco grande (máquina dormiu, conta caiu) não conta.
    const limite = Math.max(15, this.config.verificarACadaSegundos || 30) * 3 * 1000;
    const passou = agora - antes;
    if (passou <= 0 || passou > limite) return;
    const atual = this.objetivoAtual && estaNaHunt(leitura, this.huntsAlvo[this.objetivoAtual]) ? this.objetivoAtual : objetivoDaHunt(leitura, this.huntsAlvo);
    if (!atual) return;
    this.uso[atual] += passou / 60_000;
    fs.writeFile(this.arquivoUso, JSON.stringify(this.uso), () => {});
  }

  async atualizarRanking(leitura) {
    const nivel = leitura.treinador && leitura.treinador.nivel;
    // Refaz quando passa o prazo ou quando o nível muda (no máximo uma vez por minuto: com o Boost dos Atrasados o
    // nível sobe a cada leitura e o ranking não precisa ser refeito toda vez).
    const idade = Date.now() - this.rankingEm;
    if (this.ranking && idade < RANKING_VALE_MS && (nivel === this.rankingNivel || idade < 60_000)) return;
    const wc = this.webContents;
    if (!wc) return;
    const r = await comLimite(wc.executeJavaScript(scriptRankingHunt(), true), 20_000, 'a /hunt demorou demais');
    this.rankingEm = Date.now();
    this.rankingNivel = nivel;
    if (r && r.ok) {
      this.ranking = r;
    } else {
      // Mantém o último ranking bom; o motivo aparece na decisão se não houver nenhum.
      this.rankingErro = (r && r.motivo) || 'sem resposta da /hunt';
      if (!this.ranking) this.registrar(`ranking da /hunt: ${this.rankingErro}`);
    }
  }

  // Lê as áreas de uma região no mapa do jogo (abre e fecha o mapa). Para o painel de filtros.
  async listarAreas(regiao) {
    const wc = this.webContents;
    if (!wc) throw new Error('a conta não está aberta');
    return comLimite(wc.executeJavaScript(scriptListarAreas(regiao), true), 20_000, 'o mapa demorou demais');
  }

  async automatizar(leitura) {
    this.contarUso(leitura);
    if (!this.regras.ativa || leitura.estado !== 'jogando') {
      this.decisao = { ...decidir(leitura, this.regras), em: Date.now() };
      return;
    }
    await this.atualizarRanking(leitura).catch((erro) => {
      this.rankingErro = String(erro.message || erro);
    });
    const d = decidir(leitura, this.regras, {
      agora: Date.now(),
      uso: this.uso,
      bonusXp: this.ranking && this.ranking.bonusXp,
      bonusShiny: this.bonusJogo && this.bonusJogo.ok ? this.bonusJogo.shiny : null,
      atrasados: this.bonusJogo && this.bonusJogo.ok ? this.bonusJogo.atrasados : null,
    });
    const nivel = leitura.treinador && leitura.treinador.nivel;
    const destino = d.alvo ? escolherHunt(d.alvo, this.ranking, nivel, this.regras) : null;
    this.decisao = { ...d, hunt: destino, em: Date.now() };
    if (!d.alvo) return;
    if (!destino) {
      this.decisao.motivo += ` — sem hunt para ${NOME_OBJETIVO[d.alvo]}: ${this.rankingErro || 'o ranking da /hunt ainda não chegou'}`;
      return;
    }
    this.huntsAlvo[d.alvo] = destino;
    const objetivoAntes = this.objetivoAtual;
    this.objetivoAtual = d.alvo;
    const chave = chaveHunt(destino);
    const ondeVai = `${destino.nome}${destino.outland ? ` · Outland ${destino.outland}` : ''}`;

    // Já está lá (pela tela)? Então não mexe. Se o usuário trocou a hunt na mão depois que o launcher a levou,
    // a tela diz e o launcher respeita até a decisão (ou a melhor hunt) mudar.
    if (estaNaHunt(leitura, destino)) {
      this.destinoAtual = chave;
      return;
    }
    if (chave === this.destinoAtual) return;

    const titulo = `Hora de ${NOME_OBJETIVO[d.alvo]}`;
    if (this.regras.modo !== 'trocar') {
      if (this.sugestaoAvisada !== chave) {
        this.sugestaoAvisada = chave;
        this.avisar(this, titulo, `${d.motivo}. Melhor hunt: ${ondeVai}. A automação está em "só avisar".`, { notificar: true });
      }
      return;
    }

    const agora = Date.now();
    // Com o Boost dos Atrasados o nível sobe rápido e a melhor hunt muda junto: troca com o intervalo dele.
    const regrasDaTroca = d.atrasados ? { ...this.regras, intervaloMinimoMinutos: this.regras.intervaloAtrasadosMinutos } : this.regras;
    // "Upar até o nível N": no nível, a ida para a Outland não espera o intervalo entre trocas.
    const furaFila = d.imediato && objetivoAntes !== d.alvo;
    if (!furaFila && !podeTrocar({ ultimaTrocaEm: this.ultimaTrocaEm, agora, regras: regrasDaTroca })) return;
    this.ultimaTrocaEm = agora;
    const wc = this.webContents;
    if (!wc) return;
    const r = await this.foraDoUltra(wc, () => comLimite(wc.executeJavaScript(scriptIrParaHunt(destino), true), 100_000, 'a troca de hunt demorou demais'));
    if (r && r.ok) {
      this.destinoAtual = chave;
      this.registrar(`foi ${NOME_OBJETIVO[d.alvo]} em ${ondeVai} (${d.motivo}) — ${r.motivo}`);
      if (!r.jaEstava) this.avisar(this, `Foi ${NOME_OBJETIVO[d.alvo]}`, `${ondeVai}: ${d.motivo}.`, { notificar: true });
    } else {
      const motivo = (r && r.motivo) || 'sem resposta';
      this.registrar(`não consegui trocar a hunt: ${motivo}`);
      this.avisar(this, 'Não consegui trocar a hunt', motivo, { notificar: true });
    }
  }

  // No Ultra o jogo esconde o mapa e as janelas (só a caixa do Ultra fica na tela; estilo.css v1.540.6). Para trocar de
  // hunt ou subir a torre, o launcher passa para o Economia, faz o que precisa e volta ao Ultra.
  async foraDoUltra(wc, fazer) {
    const emUltra = await wc.executeJavaScript("document.documentElement.classList.contains('modo-ultra')", true).catch(() => false);
    if (!emUltra) return fazer();
    const saiu = await comLimite(wc.executeJavaScript(scriptModoDoJogo('economia'), true), 20_000, 'a saída do Ultra demorou demais').catch((e) => ({ ok: false, motivo: String(e.message || e) }));
    if (!saiu || !saiu.ok) return { ok: false, motivo: `não consegui sair do Ultra para isso: ${(saiu && saiu.motivo) || 'sem resposta'}` };
    try {
      return await fazer();
    } finally {
      const voltou = await comLimite(wc.executeJavaScript(scriptModoDoJogo('ultra'), true), 20_000, 'a volta ao Ultra demorou demais').catch((e) => ({ ok: false, motivo: String(e.message || e) }));
      if (!voltou || !voltou.ok) {
        this.registrar(`não consegui voltar ao Ultra: ${(voltou && voltou.motivo) || 'sem resposta'}`);
        // Tenta de novo nas próximas rodadas, se o Ultra for o modo escolhido no launcher.
        if (this.modoJogo === 'ultra') { this.modoPendente = true; this.modoFalhas = 0; }
      }
    }
  }

  // ---------- Modo do jogo (Normal, Economia, Ultra Economia) ----------
  // O launcher aplica o modo escolhido uma vez por conta (no clique do botão, ou na primeira leitura depois de abrir o
  // launcher). Depois disso o jogo guarda a escolha; se a pessoa mudar pelo próprio jogo, o launcher não briga com ela.
  definirModoJogo(modo) {
    this.modoJogo = modo || '';
    this.modoPendente = !!this.modoJogo;
    this.modoFalhas = 0;
    this.modoRetentarEm = null;
    this.modoForaAvisado = null;
  }

  // Logo depois do clique: aplica já, se a conta estiver jogando e livre (senão fica para a próxima rodada).
  async trocarModoJogoAgora() {
    if (this.ocupada || this.pausada || !this.ultimaLeitura || this.ultimaLeitura.estado !== 'jogando') return;
    this.ocupada = true;
    try {
      await this.aplicarModoJogo();
    } finally {
      this.ocupada = false;
    }
  }

  async aplicarModoJogo(wc = this.webContents) {
    // Depois de três falhas seguidas, espera 5 minutos e tenta de novo (antes desistia até o próximo clique).
    if (!this.modoPendente && this.modoJogo && this.modoRetentarEm && Date.now() >= this.modoRetentarEm) {
      this.modoRetentarEm = null;
      this.modoPendente = true;
      this.modoFalhas = 0;
    }
    if (!this.modoPendente || !wc) return;
    const r = await comLimite(wc.executeJavaScript(scriptModoDoJogo(this.modoJogo), true), 20_000, 'a troca de modo demorou demais').catch((e) => ({ ok: false, motivo: String(e.message || e) }));
    if (r && r.ok) {
      this.modoPendente = false;
      this.modoForaDaTela = r.foraDaTela || null;
      if (r.mudou) this.registrar(`modo do jogo: ${this.modoJogo}`);
      if (r.foraDaTela) {
        if (this.modoForaAvisado !== r.foraDaTela) this.registrar(`modo do jogo: ${r.foraDaTela}`);
        if (this.modoForaAvisado !== r.foraDaTela) this.avisar(this, 'O modo do jogo não entrou', `${r.foraDaTela}. Abra a conta e veja se o jogo pede alguma escolha (visual, time).`, { notificar: false });
        this.modoForaAvisado = r.foraDaTela;
        this.modoRetentarEm = Date.now() + 5 * 60_000;
      }
    } else {
      // Três tentativas (uma por rodada); depois espera 5 minutos, para não ficar abrindo as Configurações sem parar.
      this.modoFalhas = (this.modoFalhas || 0) + 1;
      if (this.modoFalhas >= 3) {
        this.modoPendente = false;
        this.modoRetentarEm = Date.now() + 5 * 60_000;
      }
      this.registrar(`não consegui trocar o modo do jogo: ${String((r && r.motivo) || 'sem resposta').slice(0, 150)}`);
    }
  }

  // ---------- Torre Eterna ----------
  definirTorre(regras) {
    this.torre = validarTorre(regras);
  }

  gravarTorre() {
    fs.writeFile(this.arquivoTorre, JSON.stringify(this.torreDia), () => {});
  }

  async lerTorre() {
    const wc = this.webContents;
    if (!wc) return;
    const r = await comLimite(wc.executeJavaScript(scriptLerTorre(), true), ESPERA_LEITURA_MS, 'a leitura da torre demorou demais').catch(() => null);
    if (!r || !r.ok) return;
    const estava = this.naTorre;
    this.naTorre = !!r.emCurso;
    if (this.naTorre) {
      this.torreAgora = { andar: r.andar, alvo: r.alvo, maior: Math.max(r.andar || 0, (this.torreAgora && this.torreAgora.maior) || 0) };
      if (!estava) this.registrar(`na torre${r.alvo ? ` (alvo ${r.alvo})` : ''}`);
    } else if (estava) {
      await this.torreTerminou();
    }
  }

  async torreTerminou() {
    const maior = this.torreAgora && this.torreAgora.maior;
    this.torreAgora = null;
    this.destinoAtual = null; // a automação volta a levar a conta para a hunt certa
    const voltar = this.torreDia.voltar;
    let volta = '';
    if (!(this.regras.ativa && this.regras.modo === 'trocar') && voltar && voltar.slug) {
      const wc = this.webContents;
      const r = wc ? await this.foraDoUltra(wc, () => comLimite(wc.executeJavaScript(scriptIrParaHunt(voltar), true), 100_000, 'a volta para a hunt demorou demais')).catch((e) => ({ ok: false, motivo: e.message })) : null;
      volta = r && r.ok ? ` Voltou para ${voltar.nome || voltar.slug}.` : ` Não consegui voltar para a hunt: ${(r && r.motivo) || 'conta fechada'}.`;
    } else if (!(this.regras.ativa && this.regras.modo === 'trocar')) {
      volta = ' Não guardei a hunt de antes: leve a conta de volta para a hunt.';
    }
    this.torreDia.voltar = null;
    this.gravarTorre();
    this.registrar(`a torre terminou${maior ? ` no andar ${maior}` : ''}`);
    this.avisar(this, 'Torre terminou', `${maior ? `Chegou ao andar ${maior}.` : 'A subida de hoje acabou.'}${volta}`, { notificar: true });
  }

  async verificarTorre(leitura) {
    const agora = Date.now();
    this.torreDia = estadoDoDia(this.torreDia, agora);
    if (!deveSubirTorre({ regras: this.torre, estado: this.torreDia, agora, jogando: leitura.estado === 'jogando', ocupadaComOutraCoisa: this.pausada || this.naTorre })) return;
    const wc = this.webContents;
    if (!wc) return;
    this.torreDia.tentativas += 1;
    this.torreDia.ultimaEm = agora;
    const r = await this.foraDoUltra(wc, () => comLimite(wc.executeJavaScript(scriptSubirTorre(this.torre.alvo), true), 90_000, 'a torre demorou demais')).catch((e) => ({ ok: false, motivo: e.message }));
    if (r && r.voltar && !this.torreDia.voltar) this.torreDia.voltar = r.voltar;
    const res = resultadoDaTorre(r);
    this.torreDia.feito = res.feito;
    this.torreDia.motivo = res.motivo;
    this.gravarTorre();
    if (res.motivo === 'subindo') {
      this.naTorre = true;
      this.torreAgora = { andar: 1, alvo: this.torre.alvo, maior: 1 };
      this.registrar(`subindo a torre até ${this.torre.alvo}`);
      this.avisar(this, 'Subindo a torre', `Foi até ${nomeDoAlvo(this.torre.alvo)}. Volta para a hunt quando terminar.`, { notificar: true });
    } else if (res.motivo === 'usada') {
      this.registrar('torre: a entrada de hoje já foi usada');
    } else if (res.aviso) {
      this.registrar(`torre: ${res.motivo}`);
      this.avisar(this, res.aviso[0], res.aviso[1], { notificar: true });
    } else {
      this.registrar(`torre: não subi (${res.motivo})`);
      if (this.torreDia.tentativas >= TENTATIVAS_POR_DIA) this.avisar(this, 'Não consegui subir a torre', `${res.motivo}. Tento de novo amanhã.`, { notificar: true });
    }
  }

  get webContents() {
    return this.view && !this.view.webContents.isDestroyed() ? this.view.webContents : null;
  }

  registrar(msg) {
    const linha = `${new Date().toLocaleString('pt-BR')} · ${msg}`;
    this.eventos.unshift(linha);
    this.eventos = this.eventos.slice(0, 30);
    console.log(`[${this.id}] ${msg}`);
  }

  // Cria a área da conta dentro da janela. Cada conta tem a sua sessão (cookies, login, cache) separada.
  // `extensoes`: pastas de extensões (ex.: a /hunt) carregadas na sessão da conta antes de abrir o jogo.
  async iniciar(janela, zoom = 1, extensoes = []) {
    const ses = session.fromPartition(`persist:conta-${this.id}`);
    // Mais leve: sem corretor ortográfico (o dicionário fica na memória) e sem os rastreadores de anúncio do site.
    if (!ses.__stonksLeve) {
      ses.__stonksLeve = true;
      try {
        ses.setSpellCheckerEnabled(false);
      } catch {}
      ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (det, responder) => responder({ cancel: bloquearRastreador(det.url) }));
    }
    const api =ses.extensions || ses; // Electron 36+: session.extensions
    for (const pasta of extensoes) {
      if (!fs.existsSync(path.join(pasta, 'manifest.json'))) {
        this.registrar(`extensão não encontrada: ${path.basename(pasta)}`);
        continue;
      }
      try {
        let ext = (api.getAllExtensions ? api.getAllExtensions() : []).find((e) => path.resolve(e.path) === path.resolve(pasta));
        if (!ext) {
          ext = await api.loadExtension(pasta);
          this.registrar(`extensão carregada: ${ext.name} ${ext.version}`);
        }
        this.extensoes[path.basename(pasta)] = ext.id;
      } catch (erro) {
        this.registrar(`não consegui carregar a extensão ${path.basename(pasta)}: ${erro.message || erro}`);
      }
    }
    this.view = new WebContentsView({
      webPreferences: {
        session: ses,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false, // o jogo só caça enquanto a página estiver viva
        spellcheck: false,
        enableWebSQL: false,
      },
    });
    const wc = this.view.webContents;

    // Janelas novas (ex.: login com o Google) abrem na mesma sessão da conta. Só http(s).
    // (Só https e no máximo 3 ao mesmo tempo: um anúncio não abre janelas sem fim.)
    let janelasAbertas = 0;
    wc.setWindowOpenHandler(({ url }) => (/^https:\/\//.test(url) && janelasAbertas < 3 ? { action: 'allow' } : { action: 'deny' }));
    wc.on('did-create-window', (w) => {
      janelasAbertas += 1;
      w.once('closed', () => (janelasAbertas -= 1));
    });

    // Página que cai em loop: até 5 recargas em 10 min, depois para e avisa uma vez.
    const quedas = [];
    wc.on('render-process-gone', (_e, detalhes) => {
      this.reinicios += 1;
      const agora = Date.now();
      while (quedas.length && agora - quedas[0] > 10 * 60_000) quedas.shift();
      quedas.push(agora);
      if (quedas.length > 5) {
        if (quedas.length === 6) {
          this.registrar('a página caiu 6 vezes em 10 min; parei de recarregar sozinho');
          this.avisar(this, 'Conta travada', 'A página caiu várias vezes seguidas. Use "Recarregar" quando quiser tentar de novo.', { notificar: true });
        }
        return;
      }
      this.registrar(`a página caiu (${detalhes.reason}); recarregando`);
      this.avisar(this, 'Conta travou', `A página caiu (${detalhes.reason}). Recarregando sozinho.`, { notificar: quedas.length === 1 });
      setTimeout(() => this.recarregar('página caiu').catch(() => {}), 3_000 * quedas.length);
    });
    wc.on('unresponsive', () => this.registrar('a página parou de responder'));
    wc.on('responsive', () => this.registrar('a página voltou a responder'));
    wc.on('did-finish-load', () => {
      wc.setZoomFactor(this.zoom);
      if (this.fpsAlvo) this.aplicarFps(this.fpsAlvo, true); // página nova: limite de FPS de novo
    });
    // Última vez que a pessoa mexeu nesta conta (a recarga automática pula a conta em uso).
    wc.on('before-input-event', () => (this.ultimoToque = Date.now()));

    janela.contentView.addChildView(this.view);
    this.zoom = zoom;
    wc.loadURL(this.jogo.url).catch((erro) => {
      this.ultimoErro = String(erro.message || erro);
      this.registrar(`não consegui abrir: ${this.ultimoErro}`);
    });
    this.iniciadaEm = Date.now();
    this.registrar(`aberta (${this.jogo.nome})`);
  }

  setBounds(caixa) {
    if (this.view) this.view.setBounds(caixa);
  }

  // Conta de outro perfil (ou algo da página por cima): a tela some, mas o jogo continua rodando.
  setVisivel(sim) {
    if (!this.view || this.visivel === sim) return;
    this.view.setVisible(sim);
    this.visivel = sim;
  }

  // Limite de quadros por segundo da página do jogo (0 = sem limite). Só desenha menos; o jogo segue igual.
  aplicarFps(alvo, forcar = false) {
    const wc = this.webContents;
    if (!forcar && this.fpsAlvo === alvo) return;
    this.fpsAlvo = alvo;
    if (wc) wc.executeJavaScript(scriptLimitarFps(alvo), true).catch(() => {});
  }

  // Cantos arredondados da tela da conta (vem da skin).
  setCantos(raio) {
    if (this.view && typeof this.view.setBorderRadius === 'function' && this.cantos !== raio) {
      this.view.setBorderRadius(raio);
      this.cantos = raio;
    }
  }

  async recarregar(motivo) {
    const wc = this.webContents;
    if (!wc) throw new Error('a conta não está aberta');
    if (this.naTorre && motivo !== 'pedido pelo usuário') {
      this.registrar(`não recarreguei (${motivo}): a conta está subindo a torre`);
      return;
    }
    this.registrar(`recarregando (${motivo})`);
    wc.reload();
  }

  async clicarBotao(texto) {
    const wc = this.webContents;
    if (!wc) return false;
    return comLimite(wc.executeJavaScript(scriptClicarBotao(texto), true), ESPERA_LEITURA_MS, 'o clique demorou demais');
  }

  mudarZoom(delta) {
    this.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((this.zoom + delta) * 10) / 10));
    const wc = this.webContents;
    if (wc) wc.setZoomFactor(this.zoom);
    return this.zoom;
  }

  // Limpa só o cache: cookies e login continuam, a conta não sai.
  async limparCache() {
    const wc = this.webContents;
    if (!wc) throw new Error('a conta não está aberta');
    await wc.session.clearCache();
    await wc.session.clearStorageData({ storages: ['shadercache', 'cachestorage', 'serviceworkers'] });
    this.registrar('cache limpo');
    wc.reload();
  }

  // Ações que o launcher, o painel e o app do celular podem pedir.
  async acao(nome) {
    switch (nome) {
      case 'recarregar':
        await this.recarregar('pedido pelo usuário');
        return 'recarregada';
      case 'jogar-aqui': {
        // "Voltar ao launcher"
        this.pausada = false;
        const clicou = await this.clicarBotao('Jogar aqui');
        this.registrar(clicou ? 'conta de volta ao launcher ("Jogar aqui")' : 'não havia botão "Jogar aqui"');
        return clicou ? 'conta de volta ao launcher' : 'não havia botão "Jogar aqui"';
      }
      case 'pausar':
        // "Deixar onde está"
        this.pausada = true;
        this.registrar('vigia pausada (conta deixada onde está)');
        return 'o launcher parou de vigiar esta conta';
      case 'retomar':
        this.pausada = false;
        this.registrar('vigia retomado');
        return 'o launcher voltou a vigiar esta conta';
      case 'limpar-cache':
        await this.limparCache();
        return 'cache limpo';
      default:
        throw new Error(`ação desconhecida: ${nome}`);
    }
  }

  // Prey: a cada 5 minutos (e logo depois de cada passo), lê as cartelas e faz um passo por vez: a roletada grátis,
  // as pagas dentro do teto do dia e a escolha da melhor opção. Na torre não mexe.
  async verificarPrey(leitura) {
    const r = this.regras;
    if (!r.preyLigado || leitura.estado !== 'jogando' || this.naTorre) return;
    if (Date.now() - this.preyEm < (this.preyPendente ? 20_000 : 5 * 60_000)) return;
    const wc = this.webContents;
    if (!wc) return;
    this.preyEm = Date.now();
    this.preyPendente = false;
    const lido = await comLimite(wc.executeJavaScript(scriptLerPrey(true, r.preyObjetivo), true), 60_000, 'a leitura do Prey demorou demais');
    if (!lido || !lido.ok) {
      this.preyEstado = { em: Date.now(), motivo: (lido && lido.motivo) || 'sem resposta do jogo' };
      return;
    }
    const livro = livroDoDia(this.preyLivro, lido.dia);
    const passo = decidirPrey(lido, r, livro);
    this.preyEstado = { em: Date.now(), motivo: passo.motivo, gastoHoje: livro.gasto, roletadasHoje: livro.roletadas, cartelas: lido.cartelas.filter((c) => !c.bloqueada).map((c) => ({ pk: c.pk, nome: c.pk != null && c.analise ? (c.analise.opcoes.find((o) => o.pokeId === c.pk) || {}).nome || null : null, bonus: c.bonus, est: c.est })) };
    if (passo.tipo === 'nada') return;
    if (passo.tipo === 'roletar') {
      // Anota o gasto antes de clicar: se a resposta se perder, o teto conta a mais, nunca a menos.
      this.preyLivro = { dia: lido.dia, gasto: livro.gasto + passo.custo, roletadas: livro.roletadas + 1 };
      fs.writeFileSync(this.arquivoPrey, JSON.stringify(this.preyLivro));
    }
    const feito = await this.foraDoUltra(wc, () => comLimite(wc.executeJavaScript(scriptAgirPrey(passo), true), 60_000, 'o Prey demorou demais')).catch((e) => ({ ok: false, motivo: e.message }));
    if (feito && feito.ok) {
      this.registrar(`Prey: ${passo.motivo}`);
      this.preyPendente = true; // o próximo passo vem logo
      if (passo.tipo === 'escolher') this.rankingEm = 0; // o ranking das hunts passa a contar o Prey novo
    } else {
      if (passo.tipo === 'roletar' && feito && /preço mudou|não está livre|não pediu/.test(feito.motivo || '')) {
        this.preyLivro = { ...this.preyLivro, gasto: livro.gasto, roletadas: livro.roletadas };
        fs.writeFileSync(this.arquivoPrey, JSON.stringify(this.preyLivro));
      }
      this.preyEstado.motivo = `não deu: ${(feito && feito.motivo) || 'sem resposta'} (${passo.motivo})`;
      this.registrar(`Prey: ${this.preyEstado.motivo}`);
    }
  }

  // Venda dos drops (pedido do dono): a cada N minutos lê inventário e Mercado e faz no máximo um anúncio. Na torre não mexe.
  async verificarVenda(leitura) {
    const r = this.regras;
    if (!r.vendaLigada || leitura.estado !== 'jogando' || this.naTorre) return;
    if (Date.now() - this.vendaEm < r.vendaACadaMinutos * 60_000) return;
    this.vendaEm = Date.now();
    if (!this.temSniper) {
      this.vendaEstado = { em: Date.now(), motivo: 'a Rotom Sniper não está ligada nesta conta (Extensões)' };
      return;
    }
    const wc = this.webContents;
    if (!wc) return;
    const ids = ITENS_VENDA.map((i) => i.id).filter((id) => r.vendaItens[id] && r.vendaItens[id].ativo);
    if (!ids.length) {
      this.vendaEstado = { em: Date.now(), motivo: 'nenhum item marcado para vender' };
      return;
    }
    const lido = await comLimite(wc.executeJavaScript(scriptLerVenda(ids), true), 60_000, 'a leitura do Mercado demorou demais');
    if (!lido || !lido.ok) {
      this.vendaEstado = { em: Date.now(), motivo: (lido && lido.motivo) || 'sem resposta do jogo' };
      return;
    }
    const passo = decidirVenda(lido, r);
    const anterior = this.vendaEstado || {};
    this.vendaEstado = { em: Date.now(), motivo: passo.motivo, inventario: lido.inventario, anunciosAbertos: lido.meus.length, ultimaVenda: anterior.ultimaVenda || null };
    if (passo.tipo !== 'anunciar') return;
    const feito = await comLimite(wc.executeJavaScript(scriptAnunciar(passo), true), 30_000, 'o anúncio demorou demais').catch((e) => ({ ok: false, motivo: e.message }));
    if (feito && feito.ok) {
      this.vendaEstado.motivo = `anunciou ${passo.motivo}`;
      this.vendaEstado.ultimaVenda = { em: Date.now(), itemId: passo.itemId, nome: passo.nome, qtd: passo.qtd, preco: passo.preco };
      this.registrar(`venda: anunciou ${passo.motivo}`);
      this.avisar(this, 'Drop à venda', `${passo.qtd}× ${passo.nome} a ${passo.preco} Gemas cada (o mais barato estava ${passo.menorDosOutros}).`, { notificar: true });
    } else {
      const motivo = (feito && feito.motivo) || 'sem resposta';
      this.vendaEstado.motivo = `não deu: ${motivo} (${passo.motivo})`;
      this.registrar(`venda: ${this.vendaEstado.motivo}`);
      this.avisar(this, 'Não consegui anunciar', `${passo.nome}: ${motivo}`, { notificar: true });
      this.vendaEm = Date.now() + 20 * 60_000; // espera mais antes de tentar de novo
    }
  }

  // Uma rodada do vigia: lê a tela e corrige o que dá para corrigir sozinho.
  async verificar() {
    if (this.ocupada || this.pausada || !this.jogo.automacao) return;
    const wc = this.webContents;
    if (!wc || wc.isLoading()) return;
    this.ocupada = true;
    try {
      const nomesDosDrops = Object.keys({ ...PRECOS_PADRAO_GEMAS, ...(this.config.precosEmGemas || {}) });
      const leitura = await comLimite(
        wc.executeJavaScript(scriptLeitor(nomesDosDrops), true),
        ESPERA_LEITURA_MS,
        'a leitura da tela demorou demais'
      );
      this.estimarOuroPorHora(leitura);
      this.ultimaLeitura = leitura;
      this.ultimoErro = null;
      if (leitura.estado === 'jogando') {
        this.bonusJogo = await comLimite(wc.executeJavaScript(scriptBonusJogo(), true), ESPERA_LEITURA_MS, 'a leitura dos bônus demorou demais').catch((erro) => ({ ok: false, motivo: String(erro.message || erro) }));
        // Shiny novo na conta (só observa o estado que a /hunt já remonta).
        const shinys = lerShinys(await comLimite(wc.executeJavaScript(scriptVigiaShiny(), true), ESPERA_LEITURA_MS, 'a leitura de shiny demorou demais').catch(() => null));
        for (const pk of shinys) this.avisar(this, `Shiny novo: ${pk.nome} ✦`, textoShiny(pk), { notificar: true });
        await this.lerTorre();
        await this.aplicarModoJogo(wc);
      }
      await this.reagir(leitura);
      await this.verificarTorre(leitura).catch((erro) => this.registrar(`torre: ${String(erro.message || erro).slice(0, 200)}`));
      await this.verificarPrey(leitura).catch((erro) => {
        this.preyEstado = { em: Date.now(), motivo: `erro: ${String(erro.message || erro).slice(0, 200)}` };
      });
      await this.verificarVenda(leitura).catch((erro) => {
        this.vendaEstado = { em: Date.now(), motivo: `erro: ${String(erro.message || erro).slice(0, 200)}` };
      });
      this.gravarHistoricoSePreciso(leitura);
      await this.verificarDropsDia(leitura).catch((erro) => this.registrar(`drops do dia: ${String(erro.message || erro).slice(0, 200)}`));
      await this.verificarSniper().catch((erro) => {
        this.sniper.erro = String(erro.message || erro).slice(0, 200);
      });
    } catch (erro) {
      this.ultimoErro = String(erro && erro.message ? erro.message : erro).slice(0, 300);
      this.registrar(`erro ao ler a tela: ${this.ultimoErro}`);
    } finally {
      this.ocupada = false;
    }
  }

  async reagir(leitura) {
    const agora = Date.now();
    const mudou = leitura.estado !== this.estadoAnterior;
    this.estadoAnterior = leitura.estado;

    if (mudou && AVISOS[leitura.estado]) {
      const [titulo, mensagem] = AVISOS[leitura.estado];
      this.registrar(titulo);
      this.avisar(this, titulo, mensagem, { notificar: true, estado: leitura.estado });
    }

    // Aberta em outro lugar: depois de N minutos (Ajustes), clica "Jogar aqui" e a conta volta para cá. Se for tomada
    // de novo 3 vezes em 1 hora (outro aparelho jogando de verdade, ou outro launcher também voltando sozinho), para
    // e deixa a escolha com o jogador.
    if (leitura.estado === 'outra-sessao') {
      if (!this.outraDesde) this.outraDesde = agora;
      const min = typeof this.voltarSozinhoMin === 'function' ? Number(this.voltarSozinhoMin()) || 0 : 0;
      this.voltasSozinho = (this.voltasSozinho || []).filter((t) => agora - t < 3_600_000);
      if (this.voltasSozinho.length < 3) this.avisouVoltas = false;
      if (min > 0 && agora - this.outraDesde >= min * 60_000) {
        if (this.voltasSozinho.length >= 3) {
          if (!this.avisouVoltas) {
            this.avisouVoltas = true;
            this.registrar('parei de voltar sozinho: a conta foi tomada 3 vezes em 1 hora');
            this.avisar(this, 'Parei de voltar sozinho', 'A conta foi aberta em outro lugar 3 vezes em 1 hora. Escolha no painel: voltar ao launcher ou deixar onde está.', { notificar: true });
          }
        } else if (await this.clicarBotao('Jogar aqui')) {
          this.voltasSozinho.push(agora);
          this.outraDesde = null;
          this.registrar(`voltei sozinho para o launcher ("Jogar aqui") depois de ${min} min`);
          this.avisar(this, 'Conta de volta', `Estava aberta em outro lugar; depois de ${min} min, voltou para este launcher.`, { notificar: true });
        }
      }
    } else {
      this.outraDesde = null;
    }

    // Desconectado: clica "Recarregar agora" e só avisa se não voltar em N minutos.
    if (leitura.estado === 'desconectado') {
      if (!this.desconectadaDesde) this.desconectadaDesde = agora;
      if (await this.clicarBotao('Recarregar agora')) this.registrar('desconectou: cliquei em "Recarregar agora"');
      const limite = (this.config.avisarDesconectadoAposMinutos || 5) * 60_000;
      if (!this.avisouDesconectada && agora - this.desconectadaDesde > limite) {
        this.avisouDesconectada = true;
        this.avisar(this, 'Conta desconectada', 'A conta saiu do login e não voltou sozinha.', { notificar: true });
      }
    } else {
      this.desconectadaDesde = null;
      this.avisouDesconectada = false;
    }

    // Sinais do jogo que viram aviso quando aparecem (uma vez por vez que aparecem).
    for (const [campo, titulo, mensagem] of [
      ['votoLiberado', 'Voto liberado', 'O voto no IdleHub está liberado. Abra o jogo e vote (o captcha é com você).'],
      ['premioDoPasse', 'Prêmio do dia', 'O Passe de Batalha tem prêmio de login para resgatar.'],
    ]) {
      if (leitura[campo] && !(this.ultimaReacao && this.ultimaReacao[campo])) this.avisar(this, titulo, mensagem, { notificar: true });
    }
    this.ultimaReacao = leitura;

    // Estoque baixo de poções e revives (lido do painel de automações do jogo).
    if (leitura.estado === 'jogando' && leitura.estoque) {
      const novo = avaliarEstoque(leitura.estoque, minimosEstoque(this.config.estoqueMinimo), this.estoque);
      if (novoEstoqueBaixo(this.estoque, novo)) {
        this.registrar(`estoque baixo: ${novo.resumo}`);
        this.avisar(this, 'Estoque baixo', novo.resumo, { notificar: true, estado: 'estoque-baixo' });
      }
      this.estoque = novo;
    }

    // Parada: "jogando", mas o ouro não sobe há N minutos (ouro da Sessão nos modos economia; senão, o do treinador).
    const ouroAgora = leitura.ouro && leitura.ouro.total != null ? leitura.ouro.total : leitura.treinador && leitura.treinador.ouro;
    // Na torre o ouro não conta como na hunt, e recarregar encerraria a entrada do dia.
    if (leitura.estado === 'jogando' && ouroAgora != null && !this.naTorre) {
      if (ouroAgora !== this.ouroVisto.total) {
        this.ouroVisto = { total: ouroAgora, em: agora };
        this.parada = false;
      } else if (!this.parada && agora - this.ouroVisto.em > (this.config.paradaAposMinutos || 10) * 60_000) {
        this.parada = true;
        this.avisar(this, 'Conta parou', 'O ouro não sobe há alguns minutos. Recarregando a página.', { notificar: true });
        await this.recarregar('ouro parado');
        return;
      }
    }

    // Durante a torre a automação não troca a hunt (sair da torre encerra a entrada do dia).
    if (this.naTorre) return this.contarUso(leitura);
    await this.automatizar(leitura);
  }

  // No modo Normal o jogo não mostra o ouro da sessão: o launcher mede quanto o ouro do treinador subiu desde que
  // começou a olhar. Se o ouro cair (compra), recomeça a conta dali. Só mostra depois de 5 minutos de medida.
  estimarOuroPorHora(leitura) {
    if (!leitura || leitura.estado !== 'jogando' || (leitura.ouro && leitura.ouro.porHora != null)) return;
    const ouro = leitura.treinador && leitura.treinador.ouro;
    if (ouro == null) return;
    const agora = Date.now();
    if (!this.ouroBase || ouro < this.ouroBase.ouro) this.ouroBase = { ouro, em: agora };
    const horas = (agora - this.ouroBase.em) / 3_600_000;
    if (horas < 5 / 60) return;
    leitura.ouro = { total: (leitura.ouro && leitura.ouro.total) ?? null, porHora: Math.round((ouro - this.ouroBase.ouro) / horas), medido: true };
  }

  gravarHistoricoSePreciso(leitura) {
    const intervalo = (this.config.gravarHistoricoACadaMinutos || 5) * 60_000;
    if (leitura.estado !== 'jogando' || Date.now() - this.ultimoHistorico < intervalo) return;
    this.ultimoHistorico = Date.now();
    fs.appendFile(this.arquivoHistorico, JSON.stringify({ conta: this.id, ...leitura }) + '\n', () => {});
  }

  estado() {
    if (!this.webContents) return 'fechado';
    if (this.pausada) return 'pausada';
    if (this.parada) return 'parada';
    return (this.ultimaLeitura && this.ultimaLeitura.estado) || 'desconhecido';
  }

  resumo() {
    // Preços do config.json; sem eles (config antigo), os de referência do config.example.json.
    const precos = { ...PRECOS_PADRAO_GEMAS, ...(this.config.precosEmGemas || {}) };
    const drops = (this.ultimaLeitura && this.ultimaLeitura.drops) || {};
    const valorDrops = Object.entries(drops).reduce((soma, [nome, qtd]) => soma + (precos[nome] || 0) * qtd, 0);
    return {
      id: this.id,
      nome: this.nome,
      jogo: { id: this.jogo.id, nome: this.jogo.nome },
      estado: this.estado(),
      pausada: this.pausada,
      zoom: this.zoom,
      iniciadaEm: this.iniciadaEm,
      reinicios: this.reinicios,
      leitura: this.ultimaLeitura,
      estoque: this.estoque,
      valorDropsEmGemas: valorDrops,
      dropsPorDia: (this.carregarDropsDia(), diasParaPainel(this.dropsDia, 30)),
      ultimoErro: this.ultimoErro,
      eventos: this.eventos.slice(0, 8),
      automacao: {
        regras: this.regras,
        decisao: this.decisao,
        objetivoAtual: this.objetivoAtual,
        uso: { upar: Math.round(this.uso.upar), farm: Math.round(this.uso.farm), ouro: Math.round(this.uso.ouro), shiny: Math.round(this.uso.shiny || 0) },
        bonus: this.bonusJogo && this.bonusJogo.ok
          ? { shiny: this.bonusJogo.shiny, captura: this.bonusJogo.captura, xpLives: this.bonusJogo.xpLives, atrasados: this.bonusJogo.atrasados || null }
          : null,
        ranking: this.ranking
          ? { em: this.rankingEm, pokemon: this.ranking.pokemon, bonusXp: this.ranking.bonusXp, melhores: this.ranking.melhores }
          : null,
        rankingErro: this.ranking ? null : this.rankingErro || null,
        prey: this.preyEstado,
        venda: this.vendaEstado,
      },
      sniper: this.temSniper || this.temRadar
        ? {
            orcamento: this.sniper.orcamento,
            gastoHoje: this.sniper.livro ? this.sniper.livro.gasto : { coins: 0, gemas: 0 },
            comprasHoje: this.sniper.livro ? this.sniper.livro.compras.slice(0, 10) : [],
            estado: this.sniper.estado,
            desligouPor: this.sniper.desligouPor,
            erro: this.sniper.erro,
          }
        : null,
      radar: this.temRadar ? { escolha: this.radar.escolha, estado: this.radar.estado, erro: this.radar.erro } : null,
      torre: { regras: this.torre, hoje: { feito: this.torreDia.feito, motivo: this.torreDia.motivo, tentativas: this.torreDia.tentativas }, naTorre: this.naTorre, agora: this.torreAgora },
    };
  }

  fechar() {
    if (this.ponteRotom) this.ponteRotom.fechar();
    if (this.ponteRadar) this.ponteRadar.fechar();
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close();
    this.view = null;
  }
}
