// O que "Passar para outra máquina" levaria ao remoto: os commits que ele ainda não tem e o trabalho em andamento, que
// vira mais um commit. A pessoa vê esta lista inteira, e a assinatura dela amarra o que foi visto ao que sai: o commit
// da ponta, a base, cada arquivo e o conteúdo do que ainda não foi commitado.

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ArquivoDaPassagem, OQueVai } from '../../compartilhado/tipos.ts';
import type { ResultadoComando } from '../exec.ts';
import { temCaraDeSegredo } from './segredos.ts';

/** O git na pasta do assunto, sem os objetos trocados por `git replace`: o push leva os de verdade. */
type Git = (...args: string[]) => Promise<ResultadoComando>;

/** Acima disto a tela não mostraria tudo, e o que não aparece não vai. */
const MAX_ARQUIVOS = 5000;
const MAX_COMMITS = 1000;
/** Do arquivo maior que isto, a assinatura leva o tamanho e a data, não o conteúdo. */
const MAX_CONTEUDO = 100 * 1024 * 1024;

export type Leitura = { ok: true; vai: OQueVai; ponta: string; /** Há o que commitar. */ mudancas: boolean } | { ok: false; mensagem: string };

const nao = (mensagem: string): Leitura => ({ ok: false, mensagem });

/** O estado de cada arquivo com mudança, comparado com o último commit, pela saída de `git status --porcelain -z --no-renames`. */
export function mudancasDoStatus(saida: string): { arquivos: Map<string, { noCommit: boolean; naPasta: boolean | null }>; conflito: boolean } {
  const porArquivo = new Map<string, string[]>();
  for (const p of saida.split('\0')) if (p.length > 3) porArquivo.set(p.slice(3), [...(porArquivo.get(p.slice(3)) ?? []), p.slice(0, 2)]);
  const arquivos = new Map<string, { noCommit: boolean; naPasta: boolean | null }>();
  let conflito = false;
  for (const [arquivo, marcas] of porArquivo) {
    if (marcas.some((m) => m.includes('U') || m === 'AA' || m === 'DD')) conflito = true;
    const solto = marcas.includes('??');
    // `A` é novo no índice, e ` A` (o `git add -N`) também não está no commit.
    const noCommit = marcas.some((m) => m !== '??' && m[0] !== 'A' && m !== ' A');
    // Tirado do índice e ausente dos novos: o commit o apaga, mesmo que o arquivo continue no disco (ignorado).
    arquivos.set(arquivo, { noCommit, naPasta: solto ? true : marcas.some((m) => m[0] === 'D' || m[1] === 'D') ? false : null });
  }
  return { arquivos, conflito };
}

/** Os commits e, de cada arquivo, as letras do `--name-status` em todos eles, pela saída de `git log -z` com o cabeçalho `\x01<commit>\t<título>`. */
export function lerHistoria(saida: string): { commits: OQueVai['commits']; arquivos: Map<string, string> } {
  const commits: OQueVai['commits'] = [];
  const arquivos = new Map<string, string>();
  const partes = saida.split('\0');
  for (let i = 0; i < partes.length; i += 1) {
    const p = partes[i]!;
    if (p.startsWith('\u0001')) {
      const corte = p.indexOf('\t');
      commits.push({ commit: p.slice(1, corte), titulo: p.slice(corte + 1) });
      continue;
    }
    const letras = p.replace(/^\n/, '');
    if (!letras) continue;
    const arquivo = partes[(i += 1)] ?? '';
    arquivos.set(arquivo, (arquivos.get(arquivo) ?? '') + letras);
  }
  return { commits, arquivos };
}

/** Por que estes arquivos não podem ir, ou null. `emCommit`: já estão na história da branch, e tirá-los da pasta não basta. */
export function recusaDosSegredos(arquivos: readonly { caminho: string; emCommit: boolean }[]): string | null {
  const segredos = arquivos.filter((a) => temCaraDeSegredo(a.caminho));
  if (!segredos.length) return null;
  const um = segredos.length === 1;
  const lista = segredos.slice(0, 5).map((a) => a.caminho).join(', ') + (segredos.length > 5 ? ` e mais ${segredos.length - 5}` : '');
  const naPasta = segredos.some((a) => !a.emCommit) ? ` Tire da pasta o que ainda não foi commitado, ou ponha no .gitignore.` : '';
  const noCommit = segredos.some((a) => a.emCommit) ? ` O que já está num commit da branch iria junto mesmo apagado depois: tire-o da história (git rebase -i) antes.` : '';
  return `A passagem levaria ${um ? 'um arquivo com nome de segredo' : 'arquivos com nome de segredo'}: ${lista}. O push leva os commits da branch e tudo o que está na pasta, e o segredo ficaria no remoto.${naPasta}${noCommit}`;
}

async function marcaDoConteudo(git: Git, pasta: string, caminho: string): Promise<string | null> {
  const arquivo = path.join(pasta, caminho);
  const info = await fs.lstat(arquivo).catch(() => null);
  if (!info) return null;
  if (info.isSymbolicLink()) return `link ${await fs.readlink(arquivo)}`;
  // Um submódulo: o que vai é o commit em que ele está.
  if (!info.isFile()) return `pasta ${(await git('-C', caminho, 'rev-parse', 'HEAD')).saida.trim()}`;
  const executa = info.mode & 0o111 ? 'x' : '-';
  if (info.size > MAX_CONTEUDO) return `${executa} ${info.size} ${info.mtimeMs}`;
  const h = createHash('sha256');
  for await (const pedaco of createReadStream(arquivo)) h.update(pedaco as Buffer);
  return `${executa} ${h.digest('hex')}`;
}

/** Até onde o remoto já conhece esta branch: a dela lá ou, sem ela, onde ela saiu da principal. null: nada conhecido. */
async function baseNoRemoto(git: Git, branch: string): Promise<string | null> {
  const dela = await git('rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}^{commit}`);
  if (dela.codigo === 0) return dela.saida.trim();
  for (const ref of ['refs/remotes/origin/HEAD', 'refs/remotes/origin/main', 'refs/remotes/origin/master']) {
    const comum = await git('merge-base', 'HEAD', ref);
    if (comum.codigo === 0 && comum.saida.trim()) return comum.saida.trim().split('\n')[0]!;
  }
  return null;
}

/** Só lê: o que sairia desta pasta se a passagem fosse agora, ou por que ela não pode sair. */
export async function lerOQueVai(git: Git, pasta: string, branch: string): Promise<Leitura> {
  const falhou = nao('Não consegui conferir o que a passagem levaria (o git não respondeu).');
  const cabeca = await git('rev-parse', '--verify', '--quiet', 'HEAD^{commit}');
  const ponta = cabeca.saida.trim();
  if (cabeca.codigo !== 0 || !ponta) return nao('A branch do assunto ainda não tem commit.');
  // Com um merge aberto, o commit da passagem traria a outra branch inteira.
  if ((await git('rev-parse', '--verify', '--quiet', 'MERGE_HEAD')).codigo === 0) return nao('Há um merge parado no meio na pasta do assunto. Termine-o ou desfaça-o antes de passar.');
  const status = await git('status', '--porcelain', '-z', '--untracked-files=all', '--no-renames', '--ignore-submodules=dirty');
  if (status.codigo !== 0) return nao('Não consegui conferir as alterações da pasta (o git status falhou).');
  const daPasta = mudancasDoStatus(status.saida);
  if (daPasta.conflito) return nao('Há arquivos em conflito na pasta do assunto. Resolva-os antes de passar.');

  // `-c`: no commit de merge, os arquivos que não são iguais aos de nenhum dos lados.
  const log = await git('-c', 'log.showRoot=true', 'log', '-z', '--format=%x01%H%x09%s', '--no-show-signature', '--name-status', '--no-renames', '--no-ext-diff', '--ignore-submodules=none', '-c', 'HEAD', '--not', '--remotes=origin');
  if (log.codigo !== 0) return falhou;
  const historia = lerHistoria(log.saida);
  const base = await baseNoRemoto(git, branch);
  const vazia = base ?? (await git('hash-object', '-t', 'tree', '/dev/null')).saida.trim();
  const diff = await git('diff', '--name-status', '-z', '--no-renames', '--no-ext-diff', '--ignore-submodules=none', vazia, 'HEAD');
  if (diff.codigo !== 0 || !vazia) return falhou;
  const contraBase = new Map<string, string>();
  const partes = diff.saida.split('\0');
  for (let i = 0; i + 1 < partes.length; i += 2) contraBase.set(partes[i + 1]!, partes[i]!);

  const arquivos: ArquivoDaPassagem[] = [];
  const doTrabalho: [string, string | null][] = [];
  const candidatos: { caminho: string; emCommit: boolean }[] = [];
  for (const caminho of [...new Set([...contraBase.keys(), ...daPasta.arquivos.keys(), ...historia.arquivos.keys()])].sort()) {
    const mudou = daPasta.arquivos.get(caminho);
    const letra = contraBase.get(caminho);
    const conteudo = mudou ? await marcaDoConteudo(git, pasta, caminho) : null;
    const fica = mudou ? (mudou.naPasta ?? conteudo !== null) : letra !== undefined && letra !== 'D';
    const havia = letra !== undefined ? letra !== 'A' : mudou !== undefined && mudou.noCommit;
    // Entrou no índice e saiu da pasta: o commit nem o teria.
    if (mudou && !mudou.noCommit && !fica && !letra && !historia.arquivos.has(caminho)) continue;
    if (mudou) doTrabalho.push([caminho, fica ? conteudo : null]);
    const nosCommits = historia.arquivos.get(caminho);
    if (!letra && !mudou && !nosCommits) continue;
    arquivos.push({ caminho, situacao: (letra || mudou) && (havia || fica) ? (!havia ? 'novo' : fica ? 'mudou' : 'apagado') : 'passou' });
    // Só apagar não põe conteúdo no remoto; todo o resto põe, também o que um commit seguinte tirou.
    const emCommit = nosCommits !== undefined && /[^D]/.test(nosCommits);
    if (emCommit || (mudou && fica)) candidatos.push({ caminho, emCommit });
  }
  const segredo = recusaDosSegredos(candidatos);
  if (segredo) return nao(segredo);
  if (arquivos.length > MAX_ARQUIVOS || historia.commits.length > MAX_COMMITS) {
    return nao(`A passagem levaria ${historia.commits.length} commits e ${arquivos.length} arquivos, mais do que o Quadro consegue mostrar para você conferir. Rode git fetch na pasta do assunto, para o Quadro saber o que o remoto já tem, ou envie a branch você mesmo antes.`);
  }
  const assinatura = createHash('sha256').update(JSON.stringify([branch, ponta, base, historia.commits.map((c) => c.commit), arquivos, doTrabalho])).digest('hex').slice(0, 32);
  return {
    ok: true,
    ponta,
    mudancas: daPasta.arquivos.size > 0,
    vai: { arquivos, commits: historia.commits.map((c) => ({ commit: c.commit, titulo: c.titulo.slice(0, 200) })), ...(base ? {} : { semBase: true }), assinatura },
  };
}

/** O que outra máquina diz que levaria, conferido antes de ir para a tela. null: é de uma versão que não diz tudo. */
export function lerOQueVaiDeFora(v: unknown): OQueVai | null {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof OQueVai, unknown>>;
  if (typeof o.assinatura !== 'string' || !/^[0-9a-f]{32}$/.test(o.assinatura) || !Array.isArray(o.arquivos) || !Array.isArray(o.commits)) return null;
  if (o.arquivos.length > MAX_ARQUIVOS || o.commits.length > MAX_COMMITS) return null;
  const arquivos = o.arquivos.filter((a: Partial<ArquivoDaPassagem>): a is ArquivoDaPassagem => typeof a?.caminho === 'string' && ['novo', 'mudou', 'apagado', 'passou'].includes(a.situacao as string));
  const commits = o.commits.filter((c: Partial<OQueVai['commits'][number]>): c is OQueVai['commits'][number] => typeof c?.commit === 'string' && typeof c.titulo === 'string');
  if (arquivos.length !== o.arquivos.length || commits.length !== o.commits.length) return null;
  return { arquivos: arquivos.map(({ caminho, situacao }) => ({ caminho, situacao })), commits: commits.map(({ commit, titulo }) => ({ commit, titulo })), ...(o.semBase === true ? { semBase: true } : {}), assinatura: o.assinatura };
}
