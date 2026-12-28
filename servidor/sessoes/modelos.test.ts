import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pastaTemp } from '../../testes/apoio.ts';
import { LISTA_COM_NOVO as NOVA, LISTA_REAL } from '../../testes/modelosDoSdk.ts';
import { criarGuardaDeModelos } from './modelos.ts';

const limpar: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of limpar.splice(0)) await f();
});

async function montar() {
  const base = await pastaTemp();
  const guardas: ReturnType<typeof criarGuardaDeModelos>[] = [];
  // `anotar` grava sem ninguém esperar: a pasta só sai depois da última gravação, que senão põe um arquivo nela no meio.
  limpar.push(async () => {
    await Promise.all(guardas.map((g) => g.gravado()));
    await fs.rm(base, { recursive: true, force: true });
  });
  const arquivo = path.join(base, 'cache', 'modelos.json');
  let agora = Date.parse('2026-12-23T13:00:00Z');
  const criar = () => {
    const g = criarGuardaDeModelos({ arquivo, agora: () => agora });
    guardas.push(g);
    return g;
  };
  return { arquivo, criar, andar: (ms: number) => (agora += ms) };
}

test('guarda a leitura boa por conta, com a hora e a versão, e grava o arquivo 0600', async () => {
  const { arquivo, criar } = await montar();
  const g = criar();
  await g.carregar();
  expect(g.daConta('trabalho')).toBeNull();
  expect(g.anotar('trabalho', { modelos: LISTA_REAL, versao: '2.1.117' })).toBe(true);
  expect(g.propria('trabalho')).toMatchObject({ lidoEm: '2026-12-23T13:00:00.000Z', versao: '2.1.117', padrao: { id: 'claude-opus-5-5', nome: 'Opus 5.5' } });
  expect(g.propria('trabalho')!.modelos.map((m) => m.id)).toContain('claude-fable-5-2');
  await g.gravado();
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
  expect((await fs.stat(path.dirname(arquivo))).mode & 0o777).toBe(0o700);
  // Do arquivo, só a lista conferida: nada do resto da resposta do Claude Code (descrição, capacidades).
  const gravado = await fs.readFile(arquivo, 'utf8');
  expect(gravado).not.toMatch(/description|Best for|supportedEffortLevels|default/i);
  // Outro servidor (a partida seguinte) lê a mesma coisa.
  const outro = criar();
  await outro.carregar();
  expect(outro.propria('trabalho')).toEqual(g.propria('trabalho'));
});

test('a leitura ruim não apaga a boa de antes, e conta de id estranho não entra', async () => {
  const { criar } = await montar();
  const g = criar();
  g.anotar('trabalho', { modelos: LISTA_REAL, versao: '2.1.117' });
  const antes = g.propria('trabalho');
  for (const ruim of [null, undefined, { modelos: [], versao: null }, { modelos: 'opus', versao: null }, { modelos: [{ value: 7 }], versao: '2.2.0' }]) expect(g.anotar('trabalho', ruim)).toBe(false);
  expect(g.propria('trabalho')).toEqual(antes);
  expect(g.anotar('../fora', { modelos: LISTA_REAL, versao: null })).toBe(false);
  // A versão estranha não entra; fica a que já se sabia.
  g.anotar('trabalho', { modelos: NOVA, versao: '<script>' });
  expect(g.propria('trabalho')!.versao).toBe('2.1.117');
  await g.gravado();
  expect(g.propria('trabalho')!.modelos.map((m) => m.id)).toContain('claude-opus-5-6');
});

test('sem leitura da conta vale a mais recente de outra conta desta máquina, marcada; a própria vence', async () => {
  const { criar, andar } = await montar();
  const g = criar();
  g.anotar('trabalho', { modelos: LISTA_REAL, versao: '2.1.117' });
  andar(60_000);
  g.anotar('extra', { modelos: NOVA, versao: '2.1.120' });
  expect(g.daConta('pessoal')).toMatchObject({ deOutraConta: true, versao: '2.1.120', lidoEm: '2026-12-23T13:01:00.000Z' });
  expect(g.daConta(null)).toMatchObject({ deOutraConta: true });
  expect(g.daConta('trabalho')).toEqual(g.propria('trabalho'));
  expect(g.daConta('trabalho')!.deOutraConta).toBeUndefined();
  expect(g.conhece('claude-opus-5-6')).toBe(true);
  expect(g.conhece('claude-opus-9-9')).toBe(false);
  // A gravação de fundo termina antes de a pasta temporária sair.
  await g.gravado();
});

test('a versão que o init informa completa a leitura que veio sem ela', async () => {
  const { criar } = await montar();
  const g = criar();
  g.anotarVersao('trabalho', '2.1.117'); // sem leitura, nada a completar
  expect(g.propria('trabalho')).toBeNull();
  g.anotar('trabalho', { modelos: LISTA_REAL, versao: null });
  expect(g.propria('trabalho')!.versao).toBeNull();
  g.anotarVersao('trabalho', '2.1.117');
  g.anotarVersao('trabalho', { v: 1 });
  g.anotarVersao('trabalho', 'x y');
  expect(g.propria('trabalho')!.versao).toBe('2.1.117');
  await g.gravado();
});

test('arquivo ilegível, de outra forma ou que não é arquivo comum vale como "sem leitura", e a leitura seguinte o refaz', async () => {
  const { arquivo, criar } = await montar();
  await fs.mkdir(path.dirname(arquivo), { recursive: true });
  for (const conteudo of ['{"contas": {"trabalho": {"modelos": [', '[]', '{"contas": {"trabalho": {"modelos": [{"id": "a b", "nome": "x"}], "lidoEm": "2026-12-23T13:00:00.000Z"}, "../x": {}}}', 'null']) {
    await fs.writeFile(arquivo, conteudo);
    const g = criar();
    await g.carregar();
    expect(g.daConta('trabalho'), conteudo).toBeNull();
  }
  await fs.rm(arquivo);
  await fs.mkdir(arquivo);
  const pasta = criar();
  await pasta.carregar();
  expect(pasta.daConta('trabalho')).toBeNull();
  await fs.rmdir(arquivo);
  await fs.writeFile(arquivo, 'lixo');
  const g = criar();
  await g.carregar();
  g.anotar('trabalho', { modelos: LISTA_REAL, versao: '2.1.117' });
  await g.gravado();
  expect(JSON.parse(await fs.readFile(arquivo, 'utf8')).contas.trabalho.modelos[0]).toEqual({ id: 'claude-opus-5-5', nome: 'Opus 5.5' });
});

test('o que a sessão desta partida já leu vale mais do que o arquivo', async () => {
  const { criar, andar } = await montar();
  const a = criar();
  a.anotar('trabalho', { modelos: LISTA_REAL, versao: '2.1.117' });
  await a.gravado();
  andar(5000);
  const b = criar();
  b.anotar('trabalho', { modelos: NOVA, versao: '2.1.120' });
  await b.carregar();
  expect(b.propria('trabalho')!.versao).toBe('2.1.120');
});
