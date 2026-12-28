// "Fechar assunto": primeiro a simulação (o que sairia e por quê), depois a execução, só com a confirmação da pessoa.
// Regras: só worktree limpo, `git worktree remove` sem `--force`, `git branch -d` (nunca `-D`), branch remota só com PR
// mergeado, nunca o checkout principal nem worktree com processo do Claude Code dentro. Cada ação vai para o acoes.log.
// Na dúvida, fica: sem leitura confiável dos processos, da pasta ou do GitHub, nada sai, e nenhuma branch sai se a
// ponta dela não ficar guardada (na branch principal, num PR mergeado ou no remoto).

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ItemFechamento, PlanoFechamento, ResultadoFechamento, StatusPr } from '../../compartilhado/tipos.ts';
import { existe } from '../arquivos.ts';
import type { Rodar } from '../exec.ts';
import type { Gh } from '../gh.ts';
import { processosDentro, type ProcessoClaude } from '../processos.ts';
import { analisarRemoto, raizPorCaminho } from '../repositorio.ts';
import type { Registrar } from './registro.ts';

export type SessaoFechar = {
  sessionId: string;
  cwd: string | null;
  gitBranch: string | null;
  /** Por que a sessão parece em uso (id num processo, transcrição recém-gravada…). Vazio quando está livre. */
  emUso?: string | null;
  /** A sessão roda na pasta de outro assunto (filha de leitura): a pasta e a branch não são dela e não entram no plano. */
  emprestada?: boolean;
};
/** Assunto aberto, de fora da família que está fechando: o worktree e a branch que ele usa ficam. */
export type VizinhoFechar = { titulo: string; cwd: string | null; gitBranch: string | null };
export type EntradaFechar = { assuntoId: string; sessoes: SessaoFechar[]; prs: StatusPr[]; vizinhos?: VizinhoFechar[] };
export type DepsSimular = {
  rodar: Rodar;
  git: string;
  gh: Gh;
  processos: ProcessoClaude[];
  /** false quando o `ps` ou o `lsof` falhou: sem saber dos processos, nenhum worktree sai. */
  processosConfiaveis: boolean;
  simular?: boolean;
  /** A pessoa confia no repositório? Sem confiança o git só lê: worktree e branch ficam. Ausente: a conferência não é daqui. */
  confia?: (pasta: string) => Promise<boolean>;
};
export type DepsFechar = DepsSimular & { simular: boolean; registrar: Registrar };

type Exec = { via: 'git' | 'gh'; args: string[] };
type ItemInterno = ItemFechamento & { exec: Exec | null };
type Git = (dir: string, ...args: string[]) => ReturnType<Rodar>;
/** A branch no GitHub: existe (com a ponta), já não existe, ou o gh não respondeu. */
type Remota = { estado: 'existe'; sha: string } | { estado: 'sumiu' } | { estado: 'nao-sei' };

const SEM_CONFIANCA = 'você não marcou confiança neste repositório: nele o Quadro só lê';
const PRINCIPAIS = new Set(['main', 'master']);
const ABERTOS = new Set(['aberto', 'rascunho', 'aprovado']);
/** Arquivos da pasta do git que marcam uma operação parada no meio. */
const EM_ANDAMENTO: [arquivo: string, nome: string][] = [
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
  ['BISECT_LOG', 'bisect'],
];

const quantos = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const dentroDe = (caminho: string, base: string) => caminho === base || caminho.startsWith(`${base.replace(/\/+$/, '')}/`);

/** O caminho com os links resolvidos, como o git mostra; pasta que não existe mais é resolvida pelo ancestral que existe. */
async function caminhoReal(p: string): Promise<string> {
  let resto = '';
  for (let atual = p; ; ) {
    try {
      return path.join(await fs.realpath(atual), resto);
    } catch {
      // sobe até uma pasta que exista
    }
    const pai = path.dirname(atual);
    if (pai === atual) return p;
    resto = path.join(path.basename(atual), resto);
    atual = pai;
  }
}

function analisarWorktrees(saida: string): { caminho: string; branch: string | null }[] {
  const lista: { caminho: string; branch: string | null }[] = [];
  for (const linha of saida.split('\n')) {
    if (linha.startsWith('worktree ')) lista.push({ caminho: linha.slice('worktree '.length), branch: null });
    else if (linha.startsWith('branch refs/heads/') && lista.length) lista[lista.length - 1]!.branch = linha.slice('branch refs/heads/'.length);
  }
  return lista;
}

/** Onde fica o repositório de uma pasta: o topo do worktree (null se a pasta sumiu) e o checkout principal. */
async function localizar(git: Git, cwd: string): Promise<{ topo: string | null; principal: string } | null> {
  const pastaExiste = await existe(cwd);
  const onde = pastaExiste ? cwd : raizPorCaminho(cwd);
  if (!onde || !(await existe(onde))) return null;
  const r = await git(onde, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir');
  const [topo, comum] = r.saida.trim().split('\n');
  if (r.codigo !== 0 || !topo || !comum || path.basename(comum) !== '.git') return null;
  return { topo: pastaExiste ? topo : null, principal: path.dirname(comum) };
}

/** Operação do git parada no meio daquele worktree: o nome dela, null se não há, undefined se não deu para saber. */
async function operacaoEmAndamento(git: Git, topo: string): Promise<string | null | undefined> {
  const r = await git(topo, 'rev-parse', '--path-format=absolute', ...EM_ANDAMENTO.flatMap(([arquivo]) => ['--git-path', arquivo]));
  const caminhos = r.saida.split('\n').filter(Boolean);
  if (r.codigo !== 0 || caminhos.length !== EM_ANDAMENTO.length) return undefined;
  for (const [i, [, nome]] of EM_ANDAMENTO.entries()) {
    if (await existe(path.resolve(topo, caminhos[i]!))) return nome;
  }
  return null;
}

/** A ponta da branch no GitHub. Só um 404 conta como "já não existe"; qualquer outra falha é "não sei". */
async function lerRemota(gh: Gh, repo: string, ref: string): Promise<Remota> {
  const r = await gh.rodar(['api', `repos/${repo}/git/ref/heads/${ref}`]);
  if (r.codigo !== 0) return /HTTP 404|Not Found/i.test(`${r.erro}\n${r.saida}`) ? { estado: 'sumiu' } : { estado: 'nao-sei' };
  try {
    const sha: unknown = (JSON.parse(r.saida) as { object?: { sha?: unknown } } | null)?.object?.sha;
    if (typeof sha === 'string' && /^[0-9a-f]{40,64}$/.test(sha)) return { estado: 'existe', sha };
  } catch {
    // resposta que não é JSON: fica como "não sei"
  }
  return { estado: 'nao-sei' };
}

async function planejar(d: DepsSimular, e: EntradaFechar): Promise<{ itens: ItemInterno[]; avisos: string[] }> {
  const git: Git = (dir, ...args) => d.rodar(d.git, ['-C', dir, ...args], { timeoutMs: 20_000 });
  const avisos: string[] = [];
  const repos = new Map<string, { topos: Set<string>; branches: Set<string> }>();
  const vizinhos: { titulo: string; gitBranch: string | null; real: string }[] = [];
  for (const v of e.vizinhos ?? []) if (v.cwd) vizinhos.push({ titulo: v.titulo, gitBranch: v.gitBranch, real: await caminhoReal(v.cwd) });
  for (const s of e.sessoes) {
    if (!s.cwd || s.emprestada) continue;
    const loc = await localizar(git, s.cwd);
    if (!loc) {
      avisos.push(`${s.cwd} não existe mais ou não está num repositório git: nada a limpar ali.`);
      continue;
    }
    const r = repos.get(loc.principal) ?? { topos: new Set<string>(), branches: new Set<string>() };
    repos.set(loc.principal, r);
    if (loc.topo) r.topos.add(loc.topo);
    else avisos.push(`A pasta ${s.cwd} não existe mais: não há worktree para remover ali.`);
    if (s.gitBranch) r.branches.add(s.gitBranch);
  }

  const worktrees: ItemInterno[] = [];
  const locais: ItemInterno[] = [];
  const remotas: ItemInterno[] = [];
  const manter = (base: Pick<ItemFechamento, 'tipo' | 'alvo' | 'repo'>, motivo: string): ItemInterno => ({
    ...base,
    acao: 'manter',
    motivo,
    comando: null,
    exec: null,
  });

  for (const [principal, r] of [...repos].sort(([a], [b]) => a.localeCompare(b))) {
    const lista = analisarWorktrees((await git(principal, 'worktree', 'list', '--porcelain')).saida);
    const branchPrincipal = lista.find((w) => w.caminho === principal)?.branch ?? null;
    const remoto = analisarRemoto((await git(principal, 'remote', 'get-url', 'origin')).saida.trim());
    const repo = remoto ? `${remoto.dono}/${remoto.nome}` : path.basename(principal);
    const saem = new Set<string>();
    const soLe = d.confia ? !(await d.confia(principal)) : false;
    // Os vizinhos deste repositório, cada um com o worktree em que está (o mais específico que contém a pasta dele).
    const doRepo = vizinhos.flatMap((v) => {
      const wt = lista.filter((w) => dentroDe(v.real, w.caminho)).sort((a, b) => b.caminho.length - a.caminho.length)[0];
      return wt ? [{ ...v, worktree: wt.caminho }] : [];
    });

    for (const topo of [...r.topos].sort()) {
      const base = { tipo: 'worktree' as const, alvo: topo, repo };
      const wt = lista.find((w) => w.caminho === topo);
      if (wt?.branch) r.branches.add(wt.branch);
      if (topo === principal) {
        worktrees.push(manter(base, 'é o checkout principal do repositório'));
        continue;
      }
      if (!wt) {
        worktrees.push(manter(base, 'não aparece na lista de worktrees do repositório'));
        continue;
      }
      // O mesmo que o `git worktree remove` olha, mais o que ele apagaria calado: arquivo não rastreado
      // (mesmo com status.showUntrackedFiles=no) segura o worktree; arquivo ignorado entra no aviso.
      const estado = await git(topo, '--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal', '--ignored');
      const linhas = estado.saida.split('\n').filter(Boolean);
      const ignorados = linhas.filter((l) => l.startsWith('!! ')).map((l) => l.slice(3));
      const alteracoes = linhas.length - ignorados.length;
      const dentro = processosDentro(d.processos, topo);
      const emUso = e.sessoes.find((s) => s.emUso && s.cwd && dentroDe(s.cwd, topo));
      const vizinho = doRepo.find((v) => v.worktree === topo);
      if (soLe) worktrees.push(manter(base, SEM_CONFIANCA));
      else if (estado.codigo !== 0) worktrees.push(manter(base, 'não consegui ler o estado do worktree'));
      else if (alteracoes > 0) {
        worktrees.push(manter(base, quantos(alteracoes, 'alteração não commitada', 'alterações não commitadas')));
        avisos.push(`Há trabalho não commitado em ${topo}. O worktree fica como está.`);
      } else if (!d.processosConfiaveis) {
        worktrees.push(manter(base, 'não consegui conferir os processos do Claude Code (o ps ou o lsof não respondeu)'));
      } else if (dentro.length) {
        worktrees.push(manter(base, `há um processo do Claude Code rodando dentro (pid ${dentro.map((p) => p.pid).join(', ')})`));
      } else if (emUso) {
        worktrees.push(manter(base, `a sessão ${emUso.sessionId.slice(0, 8)} parece em uso: ${emUso.emUso}`));
      } else if (vizinho) {
        // O assunto de fora continua no quadro: sem a pasta, a próxima mensagem dele não teria onde rodar.
        worktrees.push(manter(base, `o assunto "${vizinho.titulo}" usa esta pasta`));
      } else {
        const operacao = await operacaoEmAndamento(git, topo);
        // Sem branch, só uma referência que contenha o HEAD guarda os commits feitos ali.
        const solto = !wt.branch && operacao === null && !(await git(topo, 'for-each-ref', '--contains', 'HEAD', '--count=1', '--format=%(refname)')).saida.trim();
        if (operacao === undefined) worktrees.push(manter(base, 'não consegui conferir se há rebase ou merge em andamento'));
        else if (operacao) worktrees.push(manter(base, `há um ${operacao} em andamento`));
        else if (solto) worktrees.push(manter(base, 'está em HEAD destacado com commits que não estão em nenhuma branch'));
        else {
          saem.add(topo);
          const exemplos = `${ignorados.slice(0, 3).join(', ')}${ignorados.length > 3 ? ', …' : ''}`;
          if (ignorados.length) {
            avisos.push(`Em ${topo} há ${quantos(ignorados.length, 'item ignorado pelo git', 'itens ignorados pelo git')} (${exemplos}), que o git apaga junto com o worktree. Copie antes o que quiser guardar.`);
          }
          worktrees.push({
            ...base,
            acao: 'remover',
            motivo: `worktree limpo, sem processo dentro${ignorados.length ? `; ${quantos(ignorados.length, 'item ignorado pelo git sai junto', 'itens ignorados pelo git saem junto')} (${exemplos})` : ''}`,
            comando: `git -C ${principal} worktree remove ${topo}`,
            exec: { via: 'git', args: ['-C', principal, 'worktree', 'remove', topo] },
          });
        }
      }
    }

    // Referências que o Quadro nunca apaga: commit contido numa delas está guardado.
    const guardas = new Set(['refs/heads/main', 'refs/heads/master', 'refs/remotes/origin/main', 'refs/remotes/origin/master']);
    if (branchPrincipal) guardas.add(`refs/heads/${branchPrincipal}`).add(`refs/remotes/origin/${branchPrincipal}`);
    const ondeEstaGuardado = async (commit: string): Promise<string | null> => {
      const achadas = await git(principal, 'for-each-ref', '--contains', commit, '--format=%(refname:short)', ...guardas);
      return achadas.codigo === 0 ? (achadas.saida.split('\n').filter(Boolean)[0] ?? null) : null;
    };
    const contido = async (commit: string, em: string) => commit === em || (await git(principal, 'merge-base', '--is-ancestor', commit, em)).codigo === 0;

    for (const b of [...r.branches].sort()) {
      const ponta = await git(principal, 'rev-parse', '--verify', '--quiet', `refs/heads/${b}^{commit}`);
      const sha = ponta.saida.trim();
      if (ponta.codigo !== 0 || !sha) continue;
      const base = { tipo: 'branch-local' as const, alvo: b, repo };
      const protegida = PRINCIPAIS.has(b) || b === branchPrincipal;
      const onde = lista.filter((w) => w.branch === b && !saem.has(w.caminho));
      const naBranch = doRepo.find((v) => v.gitBranch === b);
      const prs = remoto ? e.prs.filter((p) => p.branch === b && p.repo.toLowerCase() === repo.toLowerCase()) : [];
      const mergeados = prs.filter((p) => p.situacao === 'mergeado' && !p.deFork);
      const ref = b.split('/').map(encodeURIComponent).join('/');
      let lida: Remota | null = null;
      const remota = async (): Promise<Remota> => (lida ??= await lerRemota(d.gh, repo, ref));

      // Primeiro a remota: o destino da local depende de ela ficar ou sair.
      let itemRemota: ItemInterno | null = null;
      if (remoto && !protegida && prs.length) {
        const baseRemota = { tipo: 'branch-remota' as const, alvo: b, repo };
        const aberto = prs.find((p) => !p.deFork && ABERTOS.has(p.situacao));
        const incerto = prs.find((p) => !p.deFork && p.situacao === 'desconhecido');
        if (aberto) itemRemota = manter(baseRemota, `o PR #${aberto.numero} ainda está aberto nesta branch`);
        else if (incerto) itemRemota = manter(baseRemota, `não consegui consultar o PR #${incerto.numero} no GitHub`);
        else if (!mergeados.length) {
          itemRemota = manter(baseRemota, prs.some((p) => p.deFork) ? 'o PR veio de um fork: a branch não é deste repositório' : `o PR #${prs[0]!.numero} não foi mergeado`);
        } else if (onde.length) itemRemota = manter(baseRemota, 'o worktree dela fica');
        else if (naBranch) itemRemota = manter(baseRemota, `o assunto "${naBranch.titulo}" está nesta branch`);
        else {
          const rem = await remota();
          const ultimo = mergeados.at(-1)!;
          const doMerge = rem.estado === 'existe' ? mergeados.find((p) => p.ponta === rem.sha) : undefined;
          if (rem.estado === 'sumiu') itemRemota = manter(baseRemota, 'já não existe no GitHub');
          else if (rem.estado === 'nao-sei') itemRemota = manter(baseRemota, 'o gh não respondeu: não consegui conferir a branch no GitHub');
          else if (!doMerge) {
            const motivo = mergeados.every((p) => !p.ponta)
              ? `não sei qual era a ponta do PR #${ultimo.numero} quando ele foi mergeado`
              : `tem commits depois do merge do PR #${ultimo.numero}: a ponta no GitHub (${rem.sha.slice(0, 7)}) não é a que foi mergeada`;
            itemRemota = manter(baseRemota, motivo);
          } else {
            // Um PR aberto depois da última consulta fecharia junto com a branch: confere agora, direto no GitHub.
            const abertos = await d.gh.json<{ number?: unknown }[]>(['pr', 'list', '--head', b, '--repo', repo, '--state', 'open', '--json', 'number']);
            if (!abertos.ok || !Array.isArray(abertos.dados)) itemRemota = manter(baseRemota, 'não consegui conferir no GitHub se há PR aberto nesta branch');
            else if (abertos.dados.length) itemRemota = manter(baseRemota, `o PR #${String(abertos.dados[0]?.number ?? '?')} está aberto nesta branch`);
            else {
              const args = ['api', '-X', 'DELETE', `repos/${repo}/git/refs/heads/${ref}`];
              itemRemota = {
                ...baseRemota,
                acao: 'remover',
                motivo: `o PR #${doMerge.numero} foi mergeado e a ponta da branch no GitHub é a dele`,
                comando: `gh ${args.join(' ')}`,
                exec: { via: 'gh', args },
              };
            }
          }
        }
      }

      const remover = (motivo: string): ItemInterno => ({
        ...base,
        acao: 'remover',
        motivo,
        comando: `git -C ${principal} branch -d ${b}`,
        exec: { via: 'git', args: ['-C', principal, 'branch', '-d', b] },
      });
      if (PRINCIPAIS.has(b)) locais.push(manter(base, 'é a branch principal'));
      else if (b === branchPrincipal) locais.push(manter(base, 'é a branch do checkout principal'));
      else if (soLe) locais.push(manter(base, SEM_CONFIANCA));
      else if (onde.length) locais.push(manter(base, `o worktree dela fica (${onde[0]!.caminho})`));
      else if (naBranch) locais.push(manter(base, `o assunto "${naBranch.titulo}" está nesta branch`));
      else {
        const up = await git(principal, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', `${b}@{upstream}`);
        const upstream = up.codigo === 0 && up.saida.trim() ? up.saida.trim() : null;
        // O que o `git branch -d` exige: a ponta no upstream ou, sem upstream, no HEAD do checkout principal.
        const gitAceita = (await git(principal, 'merge-base', '--is-ancestor', sha, upstream ?? 'HEAD')).codigo === 0;
        const guardada = gitAceita ? await ondeEstaGuardado(sha) : null;
        if (!gitAceita) locais.push(manter(base, `não integrada em ${upstream ?? branchPrincipal ?? 'HEAD'}: o git branch -d recusaria`));
        else if (guardada) locais.push(remover(`integrada em ${guardada}`));
        else if (!upstream) locais.push(manter(base, 'os commits dela não estão em nenhuma branch principal'));
        else if (!remoto || upstream !== `origin/${b}`) locais.push(remover(`integrada em ${upstream}`));
        else {
          // Só a branch remota guarda estes commits: a local só sai se eles continuarem guardados depois do fechamento.
          const rem = await remota();
          if (rem.estado === 'nao-sei') {
            locais.push(manter(base, 'não consegui conferir a branch no GitHub: sem isso não sei se os commits dela ficam guardados'));
          } else if (rem.estado === 'sumiu' || itemRemota?.acao === 'remover') {
            let noPr: StatusPr | null = null;
            for (const p of mergeados) if (!noPr && p.ponta && (await contido(sha, p.ponta))) noPr = p;
            const destino = rem.estado === 'sumiu' ? 'já não existe no GitHub' : 'sai neste fechamento';
            if (noPr) locais.push(remover(`os commits dela estão no PR #${noPr.numero}, já mergeado`));
            else locais.push(manter(base, `tem commits que não estão na branch principal nem no PR mergeado, e a branch remota ${destino}`));
          } else if (await contido(sha, rem.sha)) locais.push(remover(`integrada em ${upstream}, que continua no GitHub`));
          else locais.push(manter(base, `a ponta dela não está em ${upstream} no GitHub (rode git fetch para conferir)`));
        }
      }
      if (itemRemota) remotas.push(itemRemota);
    }
  }
  return { itens: [...worktrees, ...locais, ...remotas], avisos };
}

function publico(i: ItemInterno): ItemFechamento {
  return { tipo: i.tipo, alvo: i.alvo, repo: i.repo, acao: i.acao, motivo: i.motivo, comando: i.comando };
}

function montarPlano(d: DepsSimular, e: EntradaFechar, p: { itens: ItemInterno[]; avisos: string[] }): PlanoFechamento {
  const itens = p.itens.map(publico);
  const assinatura = createHash('sha256').update(JSON.stringify(itens)).digest('hex').slice(0, 24);
  return { assuntoId: e.assuntoId, itens, avisos: p.avisos, assinatura, simular: Boolean(d.simular) };
}

/** A lista do que sairia e do que fica, com o motivo de cada item. Não altera nada. */
export async function simularFechamento(d: DepsSimular, e: EntradaFechar): Promise<PlanoFechamento> {
  return montarPlano(d, e, await planejar(d, e));
}

/**
 * Executa o plano que a pessoa confirmou. A simulação é refeita antes: se a situação mudou (a assinatura não bate),
 * nada é feito e o plano novo volta para ser confirmado de novo.
 */
export async function executarFechamento(d: DepsFechar, e: EntradaFechar, assinatura: string): Promise<ResultadoFechamento> {
  const interno = await planejar(d, e);
  const plano = montarPlano(d, e, interno);
  if (plano.assinatura !== assinatura) return { simulado: d.simular, executado: false, itens: [], arquivado: false, plano };

  const itens: ResultadoFechamento['itens'] = [];
  for (const item of interno.itens) {
    const base = publico(item);
    if (item.acao === 'manter' || !item.exec) {
      itens.push({ ...base, resultado: 'mantido' });
      continue;
    }
    const alvo = `${item.tipo} ${item.alvo}`;
    const detalhe = { assuntoId: e.assuntoId, repo: item.repo, comando: item.comando };
    if (d.simular) {
      await d.registrar({ acao: 'fechar', alvo, resultado: 'simulado', simulado: true, detalhe });
      itens.push({ ...base, resultado: 'simulado' });
      continue;
    }
    const r = item.exec.via === 'git' ? await d.rodar(d.git, item.exec.args, { timeoutMs: 60_000 }) : await d.gh.rodar(item.exec.args);
    if (r.codigo === 0) {
      await d.registrar({ acao: 'fechar', alvo, resultado: 'feito', simulado: false, detalhe });
      itens.push({ ...base, resultado: 'feito' });
    } else {
      const erro = (r.erro || r.saida).trim().split('\n')[0] || `o comando saiu com o código ${r.codigo}`;
      await d.registrar({ acao: 'fechar', alvo, resultado: 'falhou', simulado: false, detalhe: { ...detalhe, erro } });
      itens.push({ ...base, resultado: 'falhou', erro });
    }
  }
  return { simulado: d.simular, executado: true, itens, arquivado: false };
}
