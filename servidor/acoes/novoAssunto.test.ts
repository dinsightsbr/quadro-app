import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { ContaComUso } from '../../compartilhado/tipos.ts';
import { pastaTemp, repoGit, UUID_A, UUID_B } from '../../testes/apoio.ts';
import { existe } from '../arquivos.ts';
import { Estado } from '../estado.ts';
import { rodar } from '../exec.ts';
import { criarAssunto, criarFilha, nomeDoAssunto, type DepsNovoAssunto } from './novoAssunto.ts';

const CONTA: ContaComUso = { id: 'A1', nome: 'Pessoal', sigla: 'Pe', cor: 'azul', pasta: '/contas/a', app: false, uso: null };
const AGORA = new Date('2026-11-25T10:00:00.000Z');

async function montar(simular = false, id = UUID_A) {
  const repo = await repoGit();
  const estado = await Estado.abrir(path.join(await pastaTemp(), 'estado.json'));
  const abertas: { id: string; mensagem: string }[] = [];
  const registros: { acao: string; resultado: string }[] = [];
  const d: DepsNovoAssunto = {
    simular,
    rodar,
    git: 'git',
    estado,
    registrar: async (r) => void registros.push({ acao: r.acao, resultado: r.resultado }),
    uuid: () => id,
    agora: () => AGORA,
    abrirSessao: (i, mensagem) => void abertas.push({ id: i, mensagem }),
  };
  const local = { chave: 'acme/loja', nome: 'loja', raiz: await fs.realpath(repo.raiz) };
  return { repo, estado, abertas, registros, d, local };
}

test('o nome sai do objetivo: sem acento, até cinco palavras, com o começo do id', () => {
  expect(nomeDoAssunto('Arrumar o login do app: não aceita ç e ã!', UUID_A)).toBe('arrumar-o-login-do-app-1111');
  expect(nomeDoAssunto('???', UUID_B)).toBe('assunto-2222');
  expect(nomeDoAssunto('a'.repeat(80), UUID_A)).toBe(`${'a'.repeat(40)}-1111`);
});

test('cria a branch assunto/<nome> a partir da principal, o worktree e o assunto, e abre a sessão com o objetivo', async () => {
  const { repo, estado, abertas, registros, d, local } = await montar();
  const r = await criarAssunto(d, { pedido: { objetivo: '  Arrumar o login  ', repo: 'acme/loja', contaId: 'A1', modelo: 'haiku', modo: 'acceptEdits' }, repo: local, conta: CONTA });
  expect(r).toMatchObject({ ok: true, simulado: false, assuntoId: UUID_A });
  const caminho = path.join(local.raiz, '.claude', 'worktrees', 'assunto-arrumar-o-login-1111');
  expect(await existe(caminho)).toBe(true);
  expect((await repo.git('rev-parse', 'assunto/arrumar-o-login-1111')).trim()).toBe((await repo.git('rev-parse', 'main')).trim());
  expect(estado.obter(UUID_A)).toMatchObject({
    objetivo: 'Arrumar o login',
    contaAtual: 'A1',
    pendente: { cwd: caminho, repo: 'acme/loja', branch: 'assunto/arrumar-o-login-1111', contaId: 'A1' },
    sdk: { cwd: caminho, modelo: 'haiku', modo: 'acceptEdits' },
  });
  expect(abertas).toEqual([{ id: UUID_A, mensagem: 'Arrumar o login' }]);
  expect(registros).toEqual([{ acao: 'novo-assunto', resultado: 'feito' }]);
});

test('sem modo no pedido, o assunto novo nasce pedindo permissão', async () => {
  const { estado, d, local } = await montar();
  const r = await criarAssunto(d, { pedido: { objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'A1' }, repo: local, conta: CONTA });
  expect(r).toMatchObject({ ok: true });
  expect(estado.obter(UUID_A)!.sdk).toMatchObject({ modo: 'default' });
  expect(r.passos.join('\n')).toMatch(/pedindo permissão para comandos e escritas/);
});

test('o esforço escolhido fica gravado no assunto e aparece nos passos; sem escolha, o assunto nasce sem ele', async () => {
  const { estado, d, local } = await montar();
  const r = await criarAssunto(d, { pedido: { objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'A1', modelo: 'haiku', esforco: 'xhigh' }, repo: local, conta: CONTA });
  expect(r).toMatchObject({ ok: true, assuntoId: UUID_A });
  expect(estado.obter(UUID_A)!.sdk).toMatchObject({ modelo: 'haiku', esforco: 'xhigh' });
  expect(r.passos.join('\n')).toContain('com o modelo haiku, esforço muito alto,');
  const semEsforco = await montar(false, UUID_B);
  const s = await criarAssunto(semEsforco.d, { pedido: { objetivo: 'Outro', repo: 'acme/loja', contaId: 'A1', esforco: null }, repo: semEsforco.local, conta: CONTA });
  expect(s).toMatchObject({ ok: true });
  expect('esforco' in semEsforco.estado.obter(UUID_B)!.sdk!).toBe(false);
  expect(s.passos.join('\n')).toContain('com o modelo padrão da conta, esforço padrão da conta,');
});

test('esforço fora da lista do SDK é recusado e nada é criado', async () => {
  const { repo, estado, abertas, d, local } = await montar();
  for (const ruim of ['ultra', 'HIGH', '', 3, ['high']]) {
    const r = await criarAssunto(d, { pedido: { objetivo: 'Arrumar', repo: 'acme/loja', contaId: 'A1', esforco: ruim as never }, repo: local, conta: CONTA });
    expect(r).toMatchObject({ ok: false, mensagem: expect.stringMatching(/[Ee]sforço/) });
  }
  expect(abertas).toEqual([]);
  expect(estado.todos()).toEqual({});
  expect((await repo.git('branch', '--list', 'assunto/*')).trim()).toBe('');
});

test('com uma issue escolhida, a branch é tipo/<n>-nome e o assunto nasce ligado a ela', async () => {
  const { repo, estado, abertas, d, local } = await montar();
  const issue = { numero: 12, titulo: 'Tela de login some no Safari' };
  const r = await criarAssunto(d, { pedido: { objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'A1', issue: 12 }, repo: local, conta: CONTA, issue });
  expect(r).toMatchObject({ ok: true, assuntoId: UUID_A });
  const branch = 'feat/12-tela-de-login-some-no-safari';
  const caminho = path.join(local.raiz, '.claude', 'worktrees', 'feat-12-tela-de-login-some-no-safari');
  expect(await existe(caminho)).toBe(true);
  expect((await repo.git('rev-parse', branch)).trim()).toBe((await repo.git('rev-parse', 'main')).trim());
  expect(estado.obter(UUID_A)).toMatchObject({
    origem: { tipo: 'issue', repo: 'acme/loja', numero: 12, url: 'https://github.com/acme/loja/issues/12' },
    pendente: { cwd: caminho, branch },
  });
  expect(abertas).toEqual([{ id: UUID_A, mensagem: 'Arrumar o login' }]);
});

test('com issue em simulação: só descreve a branch tipo/<n>-nome', async () => {
  const { repo, d, local } = await montar(true);
  const r = await criarAssunto(d, { pedido: { objetivo: 'Exportar', repo: 'acme/loja', contaId: 'A1', issue: 7 }, repo: local, conta: CONTA, issue: { numero: 7, titulo: 'Exportar CSV' } });
  expect(r.passos.join('\n')).toContain('feat/7-exportar-csv');
  expect(r.passos.join('\n')).toContain('issue #7');
  expect((await repo.git('branch', '--list', 'feat/*')).trim()).toBe('');
});

test('issue pedida que o Quadro não conhece é recusada', async () => {
  const { d, local } = await montar();
  expect(await criarAssunto(d, { pedido: { objetivo: 'x', repo: 'acme/loja', contaId: 'A1', issue: 99 }, repo: local, conta: CONTA, issue: null })).toMatchObject({ ok: false });
});

test('em modo simular nada é criado: só a descrição do que seria feito', async () => {
  const { repo, estado, abertas, d, local } = await montar(true);
  const r = await criarAssunto(d, { pedido: { objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'A1' }, repo: local, conta: CONTA });
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.assuntoId).toBeUndefined();
  expect(r.passos.join('\n')).toContain('assunto/arrumar-o-login-1111');
  expect(r.passos.join('\n')).toContain('Claude Agent SDK');
  expect(abertas).toEqual([]);
  expect(estado.todos()).toEqual({});
  expect((await repo.git('branch', '--list', 'assunto/*')).trim()).toBe('');
});

test('recusa objetivo vazio, repositório sem checkout, conta desconhecida e modo inválido', async () => {
  const { abertas, d, local } = await montar();
  const pedido = { objetivo: 'Arrumar', repo: 'acme/loja', contaId: 'A1' };
  for (const e of [
    { pedido: { ...pedido, objetivo: '   ' }, repo: local, conta: CONTA },
    { pedido, repo: null, conta: CONTA },
    { pedido, repo: local, conta: null },
    { pedido: { ...pedido, modo: 'bypassPermissions' as never }, repo: local, conta: CONTA },
    { pedido: { ...pedido, modo: 'dontAsk' as never }, repo: local, conta: CONTA },
  ]) {
    expect(await criarAssunto(d, e)).toMatchObject({ ok: false });
  }
  expect(abertas).toEqual([]);
});

test('se a sessão não abre, o assunto fica criado e o erro aparece', async () => {
  const { estado, d, local } = await montar();
  d.abrirSessao = () => {
    throw new Error('binário não encontrado');
  };
  const r = await criarAssunto(d, { pedido: { objetivo: 'Arrumar', repo: 'acme/loja', contaId: 'A1' }, repo: local, conta: CONTA });
  expect(r).toMatchObject({ ok: false, assuntoId: UUID_A });
  expect(r.mensagem).toContain('binário não encontrado');
  expect(estado.obter(UUID_A).sdk).toBeDefined();
});

test('filha que só lê roda na pasta do pai, bifurcando a sessão dele, sem objetivo próprio', async () => {
  const { estado, abertas, d, local } = await montar(false, UUID_B);
  const pai = { id: UUID_A, cwd: local.raiz, contaId: 'A1', repoChave: 'acme/loja', branch: 'main', raiz: local.raiz, modelo: 'claude-haiku-5-5', esforco: 'high' as const };
  const r = await criarFilha(d, { pai, conta: CONTA, pedido: { mensagem: 'Investigue os testes lentos', escreve: false } });
  expect(r).toMatchObject({ ok: true, assuntoId: UUID_B });
  const salvo = estado.obter(UUID_B);
  // A filha continua com o modelo e com o esforço do pai.
  expect(salvo).toMatchObject({ pai: UUID_A, contaAtual: 'A1', pendente: { cwd: local.raiz, branch: 'main' }, sdk: { cwd: local.raiz, bifurcarDe: UUID_A, modelo: 'claude-haiku-5-5', esforco: 'high', modo: 'default' } });
  expect(salvo.objetivo).toBeUndefined();
  expect(abertas).toEqual([{ id: UUID_B, mensagem: 'Investigue os testes lentos' }]);
});

test('filha que vai escrever ganha branch e worktree próprios', async () => {
  const { repo, estado, d, local } = await montar(false, UUID_B);
  const pai = { id: UUID_A, cwd: local.raiz, contaId: 'A1', repoChave: 'acme/loja', branch: 'main', raiz: local.raiz };
  const r = await criarFilha(d, { pai, conta: CONTA, pedido: { mensagem: 'Corrija o teste lento', escreve: true } });
  expect(r).toMatchObject({ ok: true, assuntoId: UUID_B });
  const caminho = path.join(local.raiz, '.claude', 'worktrees', 'assunto-corrija-o-teste-lento-2222');
  expect(await existe(caminho)).toBe(true);
  expect((await repo.git('branch', '--list', 'assunto/*')).trim()).toContain('assunto/corrija-o-teste-lento-2222');
  expect(estado.obter(UUID_B)).toMatchObject({ pai: UUID_A, pendente: { cwd: caminho, branch: 'assunto/corrija-o-teste-lento-2222' }, sdk: { cwd: caminho, bifurcarDe: UUID_A, proprio: true } });
  // Pai sem esforço escolhido: a filha também nasce sem (vale o da conta).
  expect('esforco' in estado.obter(UUID_B)!.sdk!).toBe(false);
  expect(await criarFilha(d, { pai: { ...pai, raiz: null }, conta: CONTA, pedido: { mensagem: 'x', escreve: true } })).toMatchObject({ ok: false });
  expect(await criarFilha(d, { pai, conta: CONTA, pedido: { mensagem: '  ', escreve: false } })).toMatchObject({ ok: false });
});
