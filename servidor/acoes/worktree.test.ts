// Worktree novo e o `.worktreeinclude`: os arquivos que o git ignora e que a lista pede vão do checkout
// principal para o worktree novo, sem seguir link e sem sobrescrever nada. Repositórios git temporários.

import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { repoGit } from '../../testes/apoio.ts';
import { rodar } from '../exec.ts';
import { copiarWorktreeInclude, garantirWorktree } from './worktree.ts';

async function preparar() {
  const repo = await repoGit();
  const raiz = await fs.realpath(repo.raiz);
  const git = (...args: string[]) => rodar('git', ['-C', raiz, ...args]);
  await fs.writeFile(path.join(raiz, '.gitignore'), '.env\nconfig/local.json\nnode_modules/\nsegredos/\n');
  await fs.writeFile(path.join(raiz, '.worktreeinclude'), '.env\nconfig/local.json\nsolto.txt\nsegredos/\n');
  await repo.git('add', '.gitignore', '.worktreeinclude');
  await repo.git('commit', '-q', '-m', 'ignorados');
  await fs.mkdir(path.join(raiz, 'config'), { recursive: true });
  await fs.mkdir(path.join(raiz, 'node_modules', 'pacote'), { recursive: true });
  await fs.mkdir(path.join(raiz, 'segredos'), { recursive: true });
  await fs.writeFile(path.join(raiz, '.env'), 'CHAVE=1\n');
  await fs.writeFile(path.join(raiz, 'config', 'local.json'), '{}\n');
  // Pedido na lista, mas o git não ignora: não vai (o que não é ignorado ou é do repositório ou fica de fora).
  await fs.writeFile(path.join(raiz, 'solto.txt'), 'solto\n');
  // Ignorado, mas a lista não pede: não vai.
  await fs.writeFile(path.join(raiz, 'node_modules', 'pacote', 'index.js'), '//\n');
  await fs.writeFile(path.join(raiz, 'segredos', 'a.txt'), 'a\n');
  // Link dentro de uma pasta pedida: nunca é seguido.
  await fs.symlink('/etc/hosts', path.join(raiz, 'segredos', 'link'));
  return { repo, raiz, git };
}

const lerOuNada = (p: string) => fs.readFile(p, 'utf8').catch(() => null);

test('o worktree novo recebe do checkout principal os arquivos ignorados que o .worktreeinclude pede', async () => {
  const { raiz, git } = await preparar();
  const caminho = path.join(raiz, '.claude', 'worktrees', 'assunto-x');
  expect(await garantirWorktree(git, { caminho, branch: 'assunto/x' })).toBeNull();
  expect(await lerOuNada(path.join(caminho, '.env'))).toBe('CHAVE=1\n');
  expect(await lerOuNada(path.join(caminho, 'config', 'local.json'))).toBe('{}\n');
  expect(await lerOuNada(path.join(caminho, 'segredos', 'a.txt'))).toBe('a\n');
  expect(await lerOuNada(path.join(caminho, 'solto.txt'))).toBeNull();
  expect(await lerOuNada(path.join(caminho, 'node_modules', 'pacote', 'index.js'))).toBeNull();
  expect(await fs.lstat(path.join(caminho, 'segredos', 'link')).catch(() => null)).toBeNull();
  // Os arquivos copiados são ignorados: o worktree continua limpo para o git.
  expect((await rodar('git', ['-C', caminho, 'status', '--porcelain'])).saida).toBe('');
});

test('a cópia do .worktreeinclude nunca sobrescreve e diz o que pulou', async () => {
  const { raiz, git } = await preparar();
  const destino = path.join(raiz, '..', 'destino');
  await fs.mkdir(destino, { recursive: true });
  await fs.writeFile(path.join(destino, '.env'), 'JA=ESTAVA\n');
  const r = await copiarWorktreeInclude(git, { raiz, destino });
  expect(r.copiados.sort()).toEqual(['config/local.json', 'segredos/a.txt']);
  expect(r.pulados.map((p) => p.arquivo).sort()).toEqual(['.env', 'segredos/link']);
  expect(await lerOuNada(path.join(destino, '.env'))).toBe('JA=ESTAVA\n');
});

test('a cópia do .worktreeinclude não segue link do lado do worktree novo', async () => {
  const { raiz, git } = await preparar();
  await fs.mkdir(path.join(raiz, 'segredos', 'sub'), { recursive: true });
  await fs.writeFile(path.join(raiz, 'segredos', 'sub', 'b.txt'), 'b\n');
  const base = path.dirname(raiz);
  const destino = path.join(base, 'destino-com-links');
  const fora = path.join(base, 'fora');
  await fs.mkdir(destino, { recursive: true });
  await fs.mkdir(path.join(fora, 'config'), { recursive: true });
  await fs.mkdir(path.join(fora, 'segredos'), { recursive: true });
  // No commit do worktree novo, `config` e `segredos` são links versionados para fora dele; no checkout principal,
  // são pastas com arquivos ignorados que a lista pede. Nada pode ser criado lá fora, nem pasta.
  await fs.symlink(path.join(fora, 'config'), path.join(destino, 'config'));
  await fs.symlink(path.join(fora, 'segredos'), path.join(destino, 'segredos'));
  const r = await copiarWorktreeInclude(git, { raiz, destino });
  expect(await fs.readdir(fora, { recursive: true })).toEqual(['config', 'segredos'].sort());
  expect(r.copiados).toEqual(['.env']);
  expect(r.pulados.map((p) => p.arquivo).sort()).toEqual(['config/local.json', 'segredos/a.txt', 'segredos/link', 'segredos/sub/b.txt']);
  expect(r.pulados.find((p) => p.arquivo === 'config/local.json')?.motivo).toMatch(/link/);
});

test('sem .worktreeinclude nada é copiado', async () => {
  const { raiz, git, repo } = await preparar();
  await repo.git('rm', '-q', '.worktreeinclude');
  await repo.git('commit', '-q', '-m', 'sem lista');
  const caminho = path.join(raiz, '.claude', 'worktrees', 'assunto-y');
  expect(await garantirWorktree(git, { caminho, branch: 'assunto/y' })).toBeNull();
  expect(await lerOuNada(path.join(caminho, '.env'))).toBeNull();
  expect(await copiarWorktreeInclude(git, { raiz, destino: caminho })).toEqual({ copiados: [], pulados: [] });
});
