import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { criarWorktree, pastaTemp, repoGit } from '../testes/apoio.ts';
import { rodar, type Rodar } from './exec.ts';
import { analisarRemoto, raizPorCaminho, Repositorios } from './repositorio.ts';

function contando(): { rodar: Rodar; chamadas: string[][] } {
  const chamadas: string[][] = [];
  return {
    chamadas,
    rodar: (cmd, args, o) => {
      chamadas.push([cmd, ...args]);
      return rodar(cmd, args, o);
    },
  };
}

test('analisarRemoto entende https, ssh e scp', () => {
  const esperado = { dono: 'acme', nome: 'loja' };
  expect(analisarRemoto('https://github.com/acme/loja.git')).toEqual(esperado);
  expect(analisarRemoto('https://github.com/acme/loja')).toEqual(esperado);
  expect(analisarRemoto('https://usuario@github.com/acme/loja/')).toEqual(esperado);
  expect(analisarRemoto('git@github.com:acme/loja.git')).toEqual(esperado);
  expect(analisarRemoto('ssh://git@github.com/acme/loja.git')).toEqual(esperado);
  expect(analisarRemoto('ssh://git@github.com:22/acme/loja')).toEqual(esperado);
  expect(analisarRemoto('https://github.com/acme/.github')).toEqual({ dono: 'acme', nome: '.github' });
  expect(analisarRemoto('/caminho/local/repo')).toBeNull();
  expect(analisarRemoto('')).toBeNull();
});

test('raizPorCaminho', () => {
  expect(raizPorCaminho('/x/repo/.claude/worktrees/y/sub')).toBe('/x/repo');
  expect(raizPorCaminho('/x/repo/.claude/worktrees/y')).toBe('/x/repo');
  expect(raizPorCaminho('/x/repo')).toBeNull();
  expect(raizPorCaminho('/.claude/worktrees/y')).toBeNull();
});

test('repositório com remoto vira dono/nome', async () => {
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git' });
  const r = await new Repositorios(rodar).detectar(repo.raiz);
  expect(r).toEqual({ chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: repo.raiz, topo: repo.raiz, ehWorktree: false });
});

test('worktree em .claude/worktrees aponta para o repositório principal', async () => {
  const repo = await repoGit({ remoto: 'git@github.com:acme/loja.git' });
  const wt = await criarWorktree(repo, 'fase-1');
  const w = await new Repositorios(rodar).detectar(wt);
  expect(w).toEqual({ chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: repo.raiz, topo: wt, ehWorktree: true });
});

test('cwd em subpasta resolve o mesmo repositório', async () => {
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git' });
  const sub = path.join(repo.raiz, 'src', 'telas');
  await fs.mkdir(sub, { recursive: true });
  const r = await new Repositorios(rodar).detectar(sub);
  expect(r.chave).toBe('acme/loja');
  expect(r.topo).toBe(repo.raiz);
  expect(r.ehWorktree).toBe(false);
});

test('worktree apagado ainda cai no repositório pelo caminho', async () => {
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git' });
  const apagado = path.join(repo.raiz, '.claude', 'worktrees', 'ja-removido');
  const r = await new Repositorios(rodar).detectar(apagado);
  expect(r).toEqual({ chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: repo.raiz, topo: null, ehWorktree: true });
});

test('repositório sem remoto usa o nome da pasta', async () => {
  const repo = await repoGit({ nome: 'rascunhos' });
  const r = await new Repositorios(rodar).detectar(repo.raiz);
  expect(r).toEqual({ chave: `local:${repo.raiz}`, nome: 'rascunhos', dono: null, raiz: repo.raiz, topo: repo.raiz, ehWorktree: false });
});

test('pasta fora do git, pasta que não existe e cwd nulo', async () => {
  const dir = await pastaTemp();
  const fora = path.join(dir, 'planilhas');
  await fs.mkdir(fora);
  const repos = new Repositorios(rodar);
  expect(await repos.detectar(fora)).toEqual({ chave: `pasta:${fora}`, nome: 'planilhas', dono: null, raiz: null, topo: null, ehWorktree: false });
  expect((await repos.detectar(path.join(dir, 'sumiu'))).chave).toBe(`pasta:${path.join(dir, 'sumiu')}`);
  expect(await repos.detectar(null)).toEqual({ chave: 'sem-pasta', nome: 'Sem pasta', dono: null, raiz: null, topo: null, ehWorktree: false });
});

test('a segunda consulta do mesmo cwd não chama o git, e emCache devolve na hora', async () => {
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git' });
  const c = contando();
  const repos = new Repositorios(c.rodar);
  expect(repos.emCache(repo.raiz)).toBeUndefined();
  await repos.detectar(repo.raiz);
  const depoisDaPrimeira = c.chamadas.length;
  expect(depoisDaPrimeira).toBeGreaterThan(0);
  await repos.detectar(repo.raiz);
  expect(c.chamadas.length).toBe(depoisDaPrimeira);
  expect(repos.emCache(repo.raiz)?.chave).toBe('acme/loja');
});

test('consultas simultâneas do mesmo cwd dividem a mesma chamada', async () => {
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git' });
  const c = contando();
  const repos = new Repositorios(c.rodar);
  const [a, b] = await Promise.all([repos.detectar(repo.raiz), repos.detectar(repo.raiz)]);
  expect(a).toEqual(b);
  expect(c.chamadas.filter((x) => x.includes('--show-toplevel'))).toHaveLength(1);
});

test('o cache vence depois do prazo', async () => {
  const repo = await repoGit();
  const c = contando();
  let agora = 0;
  const repos = new Repositorios(c.rodar, 'git', 1000, () => agora);
  await repos.detectar(repo.raiz);
  const n = c.chamadas.length;
  agora = 2000;
  await repos.detectar(repo.raiz);
  expect(c.chamadas.length).toBeGreaterThan(n);
});

test('checkouts devolve os checkouts principais conhecidos de um repositório', async () => {
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git' });
  const wt = await criarWorktree(repo, 'x');
  const repos = new Repositorios(rodar);
  await repos.detectarVarios([wt, repo.raiz, null]);
  expect(repos.checkouts('acme/loja')).toEqual([repo.raiz]);
  expect(repos.checkouts('acme/outro')).toEqual([]);
});
