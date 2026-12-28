// A chave da API de uma conta API: onde fica, as conferências e que o valor não sai em erro nenhum.
// Tudo em pastas temporárias, com uma chave sintética.

import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../../testes/apoio.ts';
import { ambienteDaConta } from './ambiente.ts';
import { apagarChave, arquivoDaChave, ErroDaChave, esconderChave, estadoDaChave, gravarChave, lerChave } from './chaveApi.ts';

const CHAVE = 'sk-ant-api03-CHAVE-DE-TESTE-nao-e-de-verdade-0123456789';
const OUTRA = 'sk-ant-api03-OUTRA-CHAVE-DE-TESTE-9876543210-abcdefgh';
const ID = 'api-1a2b3c4d';
const modo = (p: string) => fs.lstatSync(p).mode & 0o777;

async function ambiente() {
  const base = await pastaTemp();
  const tokens = path.join(base, 'tokens');
  return { base, tokens, env: { HOME: base, QUADRO_CHAVES: tokens } as NodeJS.ProcessEnv, arquivo: path.join(tokens, `${ID}.chave`) };
}
/** A mensagem do erro que `f` lança (ou falha o teste). */
function erroDe(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    expect(e).toBeInstanceOf(ErroDaChave);
    return (e as Error).message;
  }
  throw new Error('não lançou');
}

test('gravar: cria a pasta 0700 e o arquivo 0600, com a chave e mais nada', async () => {
  const a = await ambiente();
  expect(estadoDaChave(ID, a.env)).toEqual({ configurada: false, motivo: null });
  gravarChave(ID, CHAVE, a.env);
  expect(arquivoDaChave(ID, a.env)).toBe(a.arquivo);
  expect(modo(a.tokens)).toBe(0o700);
  expect(modo(a.arquivo)).toBe(0o600);
  expect(fs.readFileSync(a.arquivo, 'utf8')).toBe(`${CHAVE}\n`);
  expect(fs.readdirSync(a.tokens)).toEqual([`${ID}.chave`]);
  expect(estadoDaChave(ID, a.env)).toEqual({ configurada: true, motivo: null });
  const lida = lerChave(ID, a.env);
  expect(lida.estado === 'ok' && lida.valor).toBe(CHAVE);
});

test('gravar de novo troca a chave inteira, e o temporário não fica', async () => {
  const a = await ambiente();
  gravarChave(ID, CHAVE, a.env);
  gravarChave(ID, OUTRA, a.env);
  expect(fs.readFileSync(a.arquivo, 'utf8')).toBe(`${OUTRA}\n`);
  expect(fs.readdirSync(a.tokens)).toEqual([`${ID}.chave`]);
  expect(modo(a.arquivo)).toBe(0o600);
});

test('um link no lugar do arquivo nunca é seguido: ler recusa, gravar troca o link e o alvo fica como estava', async () => {
  const a = await ambiente();
  fs.mkdirSync(a.tokens, { mode: 0o700 });
  const alvo = path.join(a.base, 'alvo');
  fs.writeFileSync(alvo, `${CHAVE}\n`, { mode: 0o600 });
  fs.symlinkSync(alvo, a.arquivo);
  const e = estadoDaChave(ID, a.env);
  expect(e.configurada).toBe(false);
  expect(e.motivo).toContain('é um link');
  expect(lerChave(ID, a.env).estado).toBe('recusado');
  gravarChave(ID, OUTRA, a.env);
  expect(fs.lstatSync(a.arquivo).isSymbolicLink()).toBe(false);
  expect(fs.readFileSync(alvo, 'utf8')).toBe(`${CHAVE}\n`);
  // Apagar um link tira o link, não o alvo.
  fs.rmSync(a.arquivo);
  fs.symlinkSync(alvo, a.arquivo);
  expect(apagarChave(ID, a.env)).toBe(true);
  expect(fs.existsSync(alvo)).toBe(true);
  expect(fs.existsSync(a.arquivo)).toBe(false);
});

test('arquivo aberto além de 0600 ou pasta além de 0700: a chave não vale, e o motivo não traz o valor', async () => {
  const a = await ambiente();
  gravarChave(ID, CHAVE, a.env);
  fs.chmodSync(a.arquivo, 0o644);
  const aberto = estadoDaChave(ID, a.env);
  expect(aberto).toMatchObject({ configurada: false });
  expect(aberto.motivo).toContain('além de 0600 (644)');
  expect(lerChave(ID, a.env).estado).toBe('recusado');
  fs.chmodSync(a.arquivo, 0o600);
  fs.chmodSync(a.tokens, 0o755);
  const pasta = estadoDaChave(ID, a.env);
  expect(pasta.motivo).toContain('além de 0700 (755)');
  // Pasta fora das regras não é consertada por quem grava: recusa, e nada novo entra nela.
  const motivo = erroDe(() => gravarChave(ID, OUTRA, a.env));
  expect(motivo).toContain('0700');
  expect(fs.readFileSync(a.arquivo, 'utf8')).toBe(`${CHAVE}\n`);
  for (const texto of [JSON.stringify(aberto), JSON.stringify(pasta), motivo]) expect(texto).not.toContain('CHAVE-DE-TESTE');
});

test('a pasta de chaves que é um link é recusada', async () => {
  const a = await ambiente();
  const outra = path.join(a.base, 'outra');
  fs.mkdirSync(outra, { mode: 0o700 });
  fs.symlinkSync(outra, a.tokens);
  expect(erroDe(() => gravarChave(ID, CHAVE, a.env))).toContain('não é uma pasta');
  expect(fs.readdirSync(outra)).toEqual([]);
});

test('o conteúdo que não é chave da API é recusado, sem o conteúdo no motivo', async () => {
  const a = await ambiente();
  fs.mkdirSync(a.tokens, { mode: 0o700 });
  fs.writeFileSync(a.arquivo, 'sk-ant-oat01-token-de-assinatura-0123456789\n', { mode: 0o600 });
  const r = lerChave(ID, a.env);
  expect(r.estado).toBe('recusado');
  expect(JSON.stringify(r)).not.toContain('token-de-assinatura');
  fs.writeFileSync(a.arquivo, '', { mode: 0o600 });
  expect(estadoDaChave(ID, a.env).motivo).toContain('vazio');
});

test('só id de conta API tem chave: o de uma conta de assinatura não grava, não lê e não apaga nada', async () => {
  const a = await ambiente();
  for (const id of ['A1', 'api-', '../api-1a2b', 'api-1a2b/../../x']) {
    expect(arquivoDaChave(id, a.env)).toBeNull();
    expect(erroDe(() => gravarChave(id, CHAVE, a.env))).not.toContain('CHAVE-DE-TESTE');
    expect(lerChave(id, a.env).estado).toBe('nenhum');
    expect(apagarChave(id, a.env)).toBe(false);
  }
  expect(fs.existsSync(a.tokens)).toBe(false);
});

test('a forma é conferida antes de gravar, e o erro não repete o que veio', async () => {
  const a = await ambiente();
  for (const ruim of ['', 'nao-e-chave-0123456789-abcdef', `${CHAVE} ${CHAVE}`, 'sk-ant-oat01-token-de-assinatura-0123456789']) {
    const m = erroDe(() => gravarChave(ID, ruim, a.env));
    if (ruim) expect(m).not.toContain(ruim.slice(0, 14));
  }
  expect(fs.existsSync(a.tokens)).toBe(false);
});

test('sem pasta de chaves (QUADRO_CHAVES=0), não há onde guardar', async () => {
  const a = await ambiente();
  const env = { HOME: a.base, QUADRO_CHAVES: '0' };
  expect(erroDe(() => gravarChave(ID, CHAVE, env))).toContain('desligada');
  expect(estadoDaChave(ID, env).configurada).toBe(false);
  expect(apagarChave(ID, env)).toBe(false);
});

test('apagar: tira o arquivo e diz se havia', async () => {
  const a = await ambiente();
  expect(apagarChave(ID, a.env)).toBe(false);
  gravarChave(ID, CHAVE, a.env);
  expect(apagarChave(ID, a.env)).toBe(true);
  expect(fs.existsSync(a.arquivo)).toBe(false);
  expect(apagarChave(ID, a.env)).toBe(false);
});

test('o ambiente da sessão da conta API: a chave, a pasta própria e a limpeza dos subprocessos, e mais nada do Claude', async () => {
  const a = await ambiente();
  gravarChave(ID, CHAVE, a.env);
  const pasta = path.join(a.base, 'dados', 'contas-api', ID);
  const base = { ...a.env, PATH: '/usr/bin', ANTHROPIC_API_KEY: 'sk-ant-api03-do-servidor-nao-pode-passar-000', ANTHROPIC_BASE_URL: 'http://outro', CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-do-servidor', CLAUDE_CONFIG_DIR: '/outra' };
  const env = ambienteDaConta({ id: ID, pasta, api: true }, base);
  const doClaude = Object.keys(env).filter((k) => /^(ANTHROPIC_|CLAUDE)/.test(k)).sort();
  expect(doClaude).toEqual(['ANTHROPIC_API_KEY', 'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB', 'CLAUDE_CONFIG_DIR']);
  expect(env.ANTHROPIC_API_KEY).toBe(CHAVE);
  expect(env.CLAUDE_CONFIG_DIR).toBe(pasta);
  expect(env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB).toBe('1');
});

test('conta API sem chave boa não abre: lança, sem o valor, e nunca cai no login de outra pasta', async () => {
  const a = await ambiente();
  const conta = { id: ID, pasta: path.join(a.base, 'cfg'), api: true };
  expect(() => ambienteDaConta(conta, a.env)).toThrow(/sem chave/);
  gravarChave(ID, CHAVE, a.env);
  fs.chmodSync(a.arquivo, 0o640);
  let mensagem = '';
  try {
    ambienteDaConta(conta, a.env);
  } catch (e) {
    mensagem = (e as Error).message;
  }
  expect(mensagem).toContain('além de 0600');
  expect(mensagem).not.toContain('CHAVE-DE-TESTE');
});

test('a conta de assinatura vale pelo login da pasta: nunca leva a chave nem credencial do servidor', async () => {
  const a = await ambiente();
  gravarChave(ID, CHAVE, a.env);
  const base = { ...a.env, ANTHROPIC_API_KEY: OUTRA, CLAUDE_CODE_OAUTH_TOKEN: 'token-do-servidor', CLAUDE_CONFIG_DIR: '/outra' };
  // Uma conta de assinatura com o mesmo id (o cadastro recusa, mas nem assim).
  const env = ambienteDaConta({ id: ID, pasta: '/x' }, base);
  expect(Object.keys(env).filter((k) => /^(ANTHROPIC_|CLAUDE)/.test(k))).toEqual(['CLAUDE_CONFIG_DIR']);
  expect(env.CLAUDE_CONFIG_DIR).toBe('/x');
  // A pasta do app: nem a variável.
  expect(Object.keys(ambienteDaConta(null, base)).filter((k) => /^(ANTHROPIC_|CLAUDE)/.test(k))).toEqual([]);
});

test('esconderChave tira o valor de um texto', () => {
  expect(esconderChave(`erro: 401 com ${CHAVE} no meio e ${CHAVE} no fim`, CHAVE)).toBe('erro: 401 com [chave] no meio e [chave] no fim');
  expect(esconderChave('sem nada', null)).toBe('sem nada');
});
