// PC de mentira para testar o hub local: painel real (dados falsos) + cliente do hub real.
// Uso: node test/pc-falso.mjs <código-de-vínculo>   (o hub local precisa estar no ar: npm run dev)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { iniciarPainel } from '../../app/src/painel.js';
import { Hub, novoSegredoInterno } from '../../app/src/hub.js';

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-falso-'));
const segredoInterno = novoSegredoInterno();
const atividade = [{ em: new Date().toISOString(), conta: 'c1', titulo: 'Launcher iniciado', texto: '1 conta aberta (PC de teste).' }];
const conta = {
  id: 'c1', nome: 'Conta de teste', jogo: { id: 'pokeidle', nome: 'PokeIdle' }, estado: 'jogando', pausada: false, zoom: 1,
  iniciadaEm: new Date(Date.now() - 3600_000).toISOString(), reinicios: 0, leitura: { ouroTotal: 1234567 }, estoque: null,
  valorDropsEmGemas: 0, ultimoErro: null, eventos: [], automacao: { regras: null, decisao: null, objetivoAtual: null, uso: { upar: 0, farm: 0, ouro: 0, shiny: 0 }, bonus: null, ranking: null, rankingErro: null }, sniper: null, lives: null,
};
let acoes = 0;
iniciarPainel({
  config: { painel: { host: '127.0.0.1', porta: 8797, senha: novoSegredoInterno() } },
  pastaDados: pasta,
  pastaPublica: path.resolve('../app/public'),
  estadoGeral: () => ({ agora: new Date().toISOString(), ui: { modo: 'grid', ordem: ['c1'], foco: null }, contas: [conta], atividade, precos: {} }),
  executarAcao: async (id, nome) => {
    acoes++;
    atividade.unshift({ em: new Date().toISOString(), conta: id, titulo: `Ação ${nome}`, texto: `recebida pelo hub (${acoes})` });
    return { ok: true };
  },
  salvarRegras: () => ({}), listarAreas: async () => [], sniper: {}, acaoLives: async () => ({}),
  push: { chavePublica: null, resumo: () => ({}), inscrever() {}, sair() {}, enviar: async () => 0 },
  segredoInterno,
});
const hub = new Hub({ url: 'http://127.0.0.1:8790', pastaDados: pasta, portaPainel: 8797, segredoInterno, registrar: (m) => console.log('[hub]', m) });
const r = await hub.vincular(process.argv[2], 'PC de teste');
console.log('LINK ' + r.link);
