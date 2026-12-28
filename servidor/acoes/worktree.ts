// Worktree e branch de um assunto, no checkout local do repositório. A branch nova nasce da principal
// do remoto, como o repositório local a conhece (sem rede), e nunca do que estiver no checkout. O worktree
// novo recebe do checkout principal os arquivos ignorados que o `.worktreeinclude` pede, como no Claude Code.

import fs from 'node:fs/promises';
import path from 'node:path';
import { existe } from '../arquivos.ts';
import type { Rodar } from '../exec.ts';

export type Git = (...args: string[]) => ReturnType<Rodar>;

/** Acima disto o `.worktreeinclude` pede uma pasta inteira de dependências, e nada dele é copiado. */
const MAX_INCLUIDOS = 2000;

export type CopiaInclude = { copiados: string[]; pulados: { arquivo: string; motivo: string }[] };

const dentroOuIgual = (pasta: string, alvo: string) => {
  const rel = path.relative(pasta, alvo);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/**
 * A pasta `pasta`, que pode ainda não existir, fica dentro de `raizReal` sem passar por link para fora? O trecho
 * que já existe é conferido pelo caminho real (link quebrado não serve); o resto o `mkdir` cria como pasta nova.
 */
async function pastaDentro(raizReal: string, pasta: string): Promise<boolean> {
  for (let p = pasta; ; p = path.dirname(p)) {
    if (await fs.lstat(p).then(() => true, () => false)) {
      const real = await fs.realpath(p).catch(() => null);
      return real !== null && dentroOuIgual(raizReal, real);
    }
    if (path.dirname(p) === p) return false;
  }
}

/**
 * Copia de `raiz` (o checkout principal) para `destino` os arquivos que batem com o `.worktreeinclude` da raiz e
 * que o git ignora (o que não é ignorado já vem pelo git ou não é do repositório). Só arquivo comum: link não é
 * seguido, nem do lado da raiz nem do lado do destino (o worktree novo está em outro commit, e uma pasta que lá é
 * link versionado levaria o arquivo para fora dele). Nunca sobrescreve (`COPYFILE_EXCL`). Nada aqui falha a criação
 * do worktree: o que não foi, fica em `pulados`.
 */
export async function copiarWorktreeInclude(git: Git, o: { raiz: string; destino: string }): Promise<CopiaInclude> {
  const r: CopiaInclude = { copiados: [], pulados: [] };
  const lista = path.join(o.raiz, '.worktreeinclude');
  if (!(await fs.lstat(lista).catch(() => null))?.isFile()) return r;
  const pedidos = await git('ls-files', '-z', '--others', '--ignored', `--exclude-from=${lista}`);
  const ignorados = await git('ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory');
  if (pedidos.codigo !== 0 || ignorados.codigo !== 0) {
    r.pulados.push({ arquivo: '.worktreeinclude', motivo: 'o git não listou os arquivos' });
    return r;
  }
  const nomes = (s: string) => s.split('\0').filter(Boolean);
  const ignoradosLista = nomes(ignorados.saida);
  const pastas = ignoradosLista.filter((n) => n.endsWith('/'));
  const arquivos = new Set(ignoradosLista);
  const candidatos = nomes(pedidos.saida).filter((n) => arquivos.has(n) || pastas.some((p) => n.startsWith(p)));
  if (candidatos.length > MAX_INCLUIDOS) {
    r.pulados.push({ arquivo: '.worktreeinclude', motivo: `pede ${candidatos.length} arquivos, mais que ${MAX_INCLUIDOS}: nada foi copiado` });
    return r;
  }
  const raizReal = await fs.realpath(o.raiz);
  const destinoReal = await fs.realpath(o.destino);
  for (const rel of candidatos.sort()) {
    const de = path.join(o.raiz, rel);
    const para = path.join(o.destino, rel);
    if (path.isAbsolute(rel) || rel.split('/').includes('..')) {
      r.pulados.push({ arquivo: rel, motivo: 'caminho fora do repositório' });
      continue;
    }
    const info = await fs.lstat(de).catch(() => null);
    // Pasta do meio que é link também não é seguida: o caminho real tem de continuar dentro da raiz.
    const real = info?.isFile() ? await fs.realpath(de).catch(() => null) : null;
    if (!info?.isFile() || !real || path.relative(raizReal, real).startsWith('..')) {
      r.pulados.push({ arquivo: rel, motivo: 'não é arquivo comum (link ou especial)' });
      continue;
    }
    // Antes de criar a pasta (o mkdir -p atravessaria o link) e de novo antes de copiar.
    const fora = async () => !(await pastaDentro(destinoReal, path.dirname(para)));
    if (await fora()) {
      r.pulados.push({ arquivo: rel, motivo: 'no worktree novo, a pasta é link para fora dele' });
      continue;
    }
    try {
      await fs.mkdir(path.dirname(para), { recursive: true });
      if (await fora()) {
        r.pulados.push({ arquivo: rel, motivo: 'no worktree novo, a pasta é link para fora dele' });
        continue;
      }
      await fs.copyFile(de, para, fs.constants.COPYFILE_EXCL);
      r.copiados.push(rel);
    } catch (e) {
      const codigo = (e as NodeJS.ErrnoException).code;
      r.pulados.push({ arquivo: rel, motivo: codigo === 'EEXIST' ? 'já existe no worktree novo' : `não copiou (${codigo ?? 'erro'})` });
    }
  }
  return r;
}

/**
 * A pasta de que `git` trata (o `-C` dele; nos chamadores, o checkout principal), para a cópia do `.worktreeinclude`.
 * É a mesma pasta a que o `ls-files` refere os caminhos que devolve.
 */
async function raizDoGit(git: Git): Promise<string | null> {
  const r = await git('rev-parse', '--show-toplevel');
  return r.codigo === 0 && r.saida.trim() ? r.saida.trim() : null;
}

/** De onde a branch nasce: a principal do remoto (`origin/HEAD`, `origin/main`…) ou, sem remoto, a principal local. */
async function baseDaBranch(git: Git): Promise<string | null> {
  const cabeca = await git('symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD');
  const candidatas = [cabeca.codigo === 0 ? cabeca.saida.trim() : '', 'origin/main', 'origin/master', 'main', 'master'];
  for (const ref of candidatas) {
    if (ref && (await git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`)).codigo === 0) return ref;
  }
  return null;
}

/** `caminho` é um worktree deste repositório na branch `branch`? Sem resposta do git, não é. */
export async function ehWorktreeDaBranch(git: Git, caminho: string, branch: string): Promise<boolean> {
  const real = await fs.realpath(caminho).catch(() => caminho);
  const lista = await git('worktree', 'list', '--porcelain');
  if (lista.codigo !== 0) return false;
  return lista.saida
    .split('\n\n')
    .map((b) => b.split('\n'))
    .some((b) => b.includes(`worktree ${real}`) && b.includes(`branch refs/heads/${branch}`));
}

/** Garante o worktree `caminho` na branch `branch`. Devolve null ou o motivo de não ter conseguido. */
export async function garantirWorktree(git: Git, o: { caminho: string; branch: string }): Promise<string | null> {
  if (await existe(o.caminho)) {
    // Pasta que já está lá só serve se for o worktree desta branch neste repositório.
    if (await ehWorktreeDaBranch(git, o.caminho, o.branch)) return null;
    return `A pasta ${o.caminho} já existe e não é o worktree da branch ${o.branch}. Nada foi feito: mova ou apague a pasta e tente de novo.`;
  }
  let r: Awaited<ReturnType<Rodar>>;
  if ((await git('rev-parse', '--verify', '--quiet', `refs/heads/${o.branch}`)).codigo === 0) r = await git('worktree', 'add', o.caminho, o.branch);
  else {
    // A branch nova nasce da principal do remoto, e não do HEAD do checkout principal, que pode estar numa branch de
    // trabalho da pessoa.
    const base = await baseDaBranch(git);
    if (!base) return `Não achei a branch principal do repositório (origin/main, origin/master, main ou master) para criar a ${o.branch} a partir dela. Num repositório novo, faça o primeiro commit antes.`;
    r = await git('worktree', 'add', '--no-track', '-b', o.branch, o.caminho, base);
  }
  if (r.codigo !== 0) return `Não consegui criar o worktree: ${(r.erro || r.saida).trim().split('\n')[0] ?? ''}`;
  const raiz = await raizDoGit(git);
  if (raiz) await copiarWorktreeInclude(git, { raiz, destino: o.caminho }).catch(() => null);
  return null;
}
