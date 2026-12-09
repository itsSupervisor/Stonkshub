import fs from 'node:fs';
import path from 'node:path';

// Termos de Uso do PokeIdle: até 4 contas por pessoa, por rede e por aparelho.
// Passar disso bane TODAS as contas da pessoa, então a trava fica no código.
export const MAX_CONTAS = 4;

export function validarConfig(config) {
  if (!config || typeof config !== 'object') throw new Error('config.json inválido.');

  const jogos = Array.isArray(config.jogos) ? config.jogos : [];
  if (jogos.length === 0) throw new Error('config.json: a lista "jogos" está vazia.');
  for (const j of jogos) {
    if (!j.id || !/^https:\/\//.test(j.url || '')) throw new Error(`config.json: jogo "${j.id}" precisa de id e url https.`);
    if (j.extensoes != null && (!Array.isArray(j.extensoes) || !j.extensoes.every((e) => /^[a-z0-9_-]{1,40}$/i.test(e)))) {
      throw new Error(`config.json: "extensoes" do jogo "${j.id}" deve ser uma lista de nomes de pastas em extensoes/.`);
    }
  }

  const contas = Array.isArray(config.contas) ? config.contas : [];
  if (contas.length > MAX_CONTAS) {
    throw new Error(`config.json: no máximo ${MAX_CONTAS} contas. Os Termos do PokeIdle banem quem passa disso.`);
  }
  const ids = contas.map((c) => c.id);
  if (new Set(ids).size !== ids.length) throw new Error('config.json: há contas com o mesmo id.');
  for (const c of contas) {
    if (!/^[a-z0-9_-]{1,32}$/i.test(c.id || '')) {
      throw new Error(`config.json: id de conta inválido "${c.id}" (use letras, números, - ou _).`);
    }
    if (!jogos.some((j) => j.id === c.jogo)) throw new Error(`config.json: a conta "${c.id}" aponta para um jogo que não existe.`);
  }

  const senha = config.painel && config.painel.senha;
  if (!senha || senha === 'TROQUE-ESTA-SENHA' || String(senha).length < 12) {
    throw new Error('config.json: defina "painel.senha" com pelo menos 12 caracteres (e diferente do exemplo).');
  }
  return config;
}

export const arquivoConfig = (raiz) => path.join(raiz, 'config.json');

// Grava o config inteiro de uma vez (arquivo temporário e troca), para um desligamento no meio não deixar meio arquivo.
export function salvarConfig(raiz, config) {
  const arquivo = arquivoConfig(raiz);
  const tmp = arquivo + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
  fs.renameSync(tmp, arquivo);
}

export function carregarConfig(raiz) {
  const arquivo = path.join(raiz, 'config.json');
  if (!fs.existsSync(arquivo)) {
    throw new Error(`Não achei o config.json em ${raiz}. Copie o config.example.json para config.json e troque a senha do painel.`);
  }
  return validarConfig(JSON.parse(fs.readFileSync(arquivo, 'utf8')));
}

// Instalado pelo instalador do Windows, o launcher não pode gravar ao lado do código: o config.json fica na pasta
// do usuário (%APPDATA%\StonksHUB). Na primeira abertura ele nasce do config.example.json com uma senha do painel
// aleatória (o painel local pede essa senha; no celular, o login é pelo e-mail no stonkshub.com.br).
export function criarConfigInicial(pasta, exemplo, gerarSenha) {
  const arquivo = path.join(pasta, 'config.json');
  if (fs.existsSync(arquivo)) return false;
  const base = JSON.parse(fs.readFileSync(exemplo, 'utf8'));
  base.painel = { ...base.painel, senha: gerarSenha() };
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(arquivo, JSON.stringify(base, null, 2), { flag: 'wx' });
  return true;
}
