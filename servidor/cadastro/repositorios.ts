// O clone de um repositório nesta máquina, pelo `gh repo clone <repo> <pasta>` (o login do gh desta máquina; nenhuma
// credencial passa pelo Quadro). Sem shell. O estado é só leitura (`git -C <pasta> remote get-url origin`). Clone que
// existe com outro origin, ou pasta que não é clone, não é tocado. Nunca apaga nem sobrescreve nada. Em simulação, só
// descreve.

import fs from 'node:fs/promises';
import path from 'node:path';
import type { RepositorioDoCadastro, ResultadoDoCloneUm } from '../../compartilhado/cadastro.ts';
import type { Rodar } from '../exec.ts';

/** Onde um repositório fica nesta máquina: `caminho` é sempre `~/<pasta dos clones>/<nome>`. */
export type LugarDoClone = { caminho: string; repo: string };

/** A pasta dos clones, dentro da pasta pessoal. */
const PASTA_DOS_CLONES = 'Code';
const DONO = /^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/;
const NOME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;

/** O lugar do repositório `dono/nome`; null: a chave não é de um repositório do GitHub (ou o nome sairia da pasta). */
export function lugarDoClone(chave: string): LugarDoClone | null {
  const [dono, nome, resto] = chave.trim().split('/');
  if (!dono || !nome || resto !== undefined || !DONO.test(dono) || !NOME.test(nome)) return null;
  return { caminho: `~/${PASTA_DOS_CLONES}/${nome}`, repo: `${dono}/${nome}` };
}

export const pastaDe = (home: string, caminho: string) => path.join(home, caminho.slice(2));

const confere = (url: string, repo: string) => {
  const u = url.trim().replace(/\.git$/, '');
  return [`https://github.com/${repo}`, `git@github.com:${repo}`, `ssh://git@github.com/${repo}`].some((c) => c.toLowerCase() === u.toLowerCase());
};

type DepsEstado = { rodar: Rodar; git: string; home: string };

/** O estado do repositório nesta máquina. Só lê. */
export async function estadoDoRepositorio(d: DepsEstado, e: LugarDoClone): Promise<RepositorioDoCadastro> {
  const pasta = pastaDe(d.home, e.caminho);
  const base = { caminho: e.caminho, repo: e.repo };
  const info = await fs.lstat(pasta).catch(() => null);
  if (!info) return { ...base, estado: 'falta', texto: 'não existe nesta máquina' };
  if (!info.isDirectory()) return { ...base, estado: 'outro', texto: 'existe e não é pasta: não é tocado' };
  const r = await d.rodar(d.git, ['-C', pasta, 'remote', 'get-url', 'origin'], { timeoutMs: 10_000 });
  if (r.codigo !== 0) return { ...base, estado: 'outro', texto: 'a pasta existe e não é clone com origin: não é tocada' };
  if (!confere(r.saida, e.repo)) return { ...base, estado: 'outro', texto: 'clone com outro origin: não é tocado' };
  return { ...base, estado: 'clonado', texto: 'clonado, com o origin certo' };
}

/** O erro do `gh repo clone` dito em português: sem login, sem rede, sem acesso, sem gh, prazo; senão, a primeira linha. */
function explicarErroDoClone(r: { codigo: number; saida: string; erro: string }): string {
  const tudo = `${r.erro}\n${r.saida}`;
  if (r.codigo === 127) return 'o gh não está instalado nessa máquina (ou não está no PATH do Quadro de lá)';
  if (r.codigo === 124) return 'o gh repo clone passou do prazo de 15 minutos; a pasta pode ter ficado pela metade: confira lá antes de tentar de novo';
  if (/gh auth login|not logged in|authentication required|To get started with GitHub CLI/i.test(tudo)) return 'o gh dessa máquina está sem login: rode "gh auth login" lá';
  if (/could not resolve host|error connecting to|internet connection|network is unreachable|connection (refused|timed out|reset)|i\/o timeout|no such host|TLS handshake/i.test(tudo)) return 'sem rede: o GitHub não respondeu dessa máquina';
  if (/Could not resolve to a Repository|repository not found|HTTP 404|not found/i.test(tudo)) return 'o repositório não existe ou o login do gh de lá não tem acesso a ele';
  const linha = tudo.split('\n').find((l) => l.trim())?.trim().slice(0, 200) ?? `código ${r.codigo}`;
  return `gh repo clone falhou: ${linha}`;
}

/**
 * Clona um repositório. Já clonado, nada roda; pasta que existe e não é o clone certo não é tocada. Em simulação, só
 * descreve.
 */
export async function clonarUm(d: DepsEstado & { gh: string; simular: boolean }, e: LugarDoClone): Promise<ResultadoDoCloneUm> {
  const pasta = pastaDe(d.home, e.caminho);
  const passos = [`gh repo clone ${e.repo} ${pasta}`];
  const antes = await estadoDoRepositorio(d, e);
  if (antes.estado === 'clonado') return { ok: true, simulado: d.simular, mensagem: `${e.repo} já está em ${e.caminho}, com o origin certo.`, passos: [], item: antes };
  if (antes.estado === 'outro') return { ok: false, simulado: d.simular, mensagem: `A pasta ${e.caminho} já existe com outro origin (ou não é clone): o Quadro não a toca. Arrume lá à mão.`, passos: [], item: antes };
  if (d.simular) return { ok: true, simulado: true, mensagem: `Simulação: ${e.repo} seria clonado em ${e.caminho}. Nada rodou.`, passos, item: antes };
  // O git cria as pastas do caminho; o gh usa o login desta máquina. Sem shell: os argumentos vão literais.
  const r = await d.rodar(d.gh, ['repo', 'clone', e.repo, pasta], { cwd: d.home, timeoutMs: 15 * 60_000 });
  if (r.codigo !== 0) {
    const texto = explicarErroDoClone(r);
    return { ok: false, simulado: false, mensagem: `Não clonou ${e.repo}: ${texto}.`, passos, item: { caminho: e.caminho, repo: e.repo, estado: 'erro', texto } };
  }
  const depois = await estadoDoRepositorio(d, e);
  if (depois.estado !== 'clonado') return { ok: false, simulado: false, mensagem: `O gh terminou, mas ${e.caminho} não ficou com o origin de ${e.repo}: ${depois.texto}.`, passos, item: depois };
  return { ok: true, simulado: false, mensagem: `${e.repo} clonado em ${e.caminho}.`, passos, item: depois };
}
