import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { SituacaoPr, StatusPr } from '../../compartilhado/tipos.ts';
import { criarWorktree, repoGit, UUID_A, type RepoTeste } from '../../testes/apoio.ts';
import { existe } from '../arquivos.ts';
import { rodar, type Rodar } from '../exec.ts';
import type { Gh } from '../gh.ts';
import type { ProcessoClaude } from '../processos.ts';
import { executarFechamento, simularFechamento, type DepsFechar, type SessaoFechar } from './fechar.ts';
import type { EntradaRegistro } from './registro.ts';

/** Ponta de mentira que o GitHub e o PR mergeado têm em comum nos casos em que a branch já está na main. */
const PONTA = 'a'.repeat(40);

async function cenario(simular = false) {
  const repo = await repoGit({ remoto: 'git@github.com:acme/loja.git', nome: 'loja' });
  const comandos: string[][] = [];
  const chamadasGh: string[][] = [];
  const registros: EntradaRegistro[] = [];
  // O GitHub de mentira: a ponta da branch remota (null: já não existe; 'erro': o gh não respondeu)
  // e os PRs abertos a partir dela (null: a consulta falhou).
  const github: { ponta: string | null | 'erro'; abertos: number[] | null } = { ponta: PONTA, abertos: [] };
  const anotando: Rodar = (cmd, args, o) => {
    comandos.push([cmd, ...args]);
    return rodar(cmd, args, o);
  };
  const gh: Gh = {
    json: async <T>(args: string[]) => {
      chamadasGh.push(args);
      if (args[0] === 'pr' && args[1] === 'list' && github.abertos) return { ok: true as const, dados: github.abertos.map((number) => ({ number })) as T };
      return { ok: false as const, erro: 'sem rede' };
    },
    rodar: async (args) => {
      chamadasGh.push(args);
      if (args.includes('DELETE')) return { codigo: 0, saida: '', erro: '' };
      if (github.ponta === 'erro') return { codigo: 1, saida: '', erro: 'error connecting to api.github.com' };
      if (github.ponta === null) return { codigo: 1, saida: '{"message":"Not Found","status":"404"}', erro: 'gh: Not Found (HTTP 404)' };
      return { codigo: 0, saida: JSON.stringify({ ref: 'refs/heads/x', object: { sha: github.ponta } }), erro: '' };
    },
  };
  const d: DepsFechar = {
    rodar: anotando,
    git: 'git',
    gh,
    processos: [] as ProcessoClaude[],
    processosConfiaveis: true,
    simular,
    registrar: async (e) => {
      registros.push(e);
    },
  };
  return { repo, comandos, chamadasGh, registros, d, github };
}

/** Imita o `git push`: `origin/<branch>` passa a apontar para a ponta local e vira o upstream dela. Devolve a ponta. */
async function empurrar(repo: RepoTeste, branch: string): Promise<string> {
  const sha = (await repo.git('rev-parse', `refs/heads/${branch}`)).trim();
  await repo.git('update-ref', `refs/remotes/origin/${branch}`, sha);
  await repo.git('branch', '-q', `--set-upstream-to=origin/${branch}`, branch);
  return sha;
}

const sessao = (cwd: string, gitBranch: string | null): SessaoFechar => ({ sessionId: UUID_A, cwd, gitBranch });
const pr = (branch: string, situacao: SituacaoPr = 'mergeado', extra: Partial<StatusPr> = {}): StatusPr => ({
  numero: 7,
  repo: 'acme/loja',
  url: 'https://github.com/acme/loja/pull/7',
  titulo: 'PR',
  situacao,
  checks: 'sem',
  rotulo: situacao,
  tom: 'neutro',
  branch,
  deFork: false,
  ponta: PONTA,
  sessoes: [],
  ...extra,
});

async function commitar(repo: Awaited<ReturnType<typeof repoGit>>, wt: string, arquivo = 'trabalho.txt') {
  await fs.writeFile(path.join(wt, arquivo), 'trabalho\n');
  await repo.git('-C', wt, 'add', '.');
  await repo.git('-C', wt, 'commit', '-q', '-m', 'trabalho');
}

const resumo = (itens: { tipo: string; alvo: string; acao: string }[]) => itens.map((i) => `${i.tipo} ${path.basename(i.alvo)} ${i.acao}`);

test('worktree limpo com branch integrada: o worktree e a branch saem', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'feito', 'feat/feito');
  const e = { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/feito')], prs: [] };
  const plano = await simularFechamento(c.d, e);
  expect(resumo(plano.itens)).toEqual(['worktree feito remover', 'branch-local feito remover']);
  expect(plano.itens[0]!.comando).toBe(`git -C ${c.repo.raiz} worktree remove ${wt}`);
  expect(plano.itens[1]!.comando).toBe(`git -C ${c.repo.raiz} branch -d feat/feito`);
  expect(await existe(wt)).toBe(true); // a simulação não mexe em nada

  const r = await executarFechamento(c.d, e, plano.assinatura);
  expect(r.executado).toBe(true);
  expect(r.itens.map((i) => i.resultado)).toEqual(['feito', 'feito']);
  expect(await existe(wt)).toBe(false);
  expect(await c.repo.git('branch', '--list', 'feat/feito')).toBe('');
});

test('worktree sujo fica, com o motivo, e nada dele é apagado', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'sujo', 'feat/sujo');
  await fs.writeFile(path.join(wt, 'novo.txt'), 'ainda não commitado');
  await fs.writeFile(path.join(wt, 'LEIA.md'), 'editado\n');
  const e = { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/sujo')], prs: [pr('feat/sujo')] };
  const plano = await simularFechamento(c.d, e);
  expect(resumo(plano.itens)).toEqual(['worktree sujo manter', 'branch-local sujo manter', 'branch-remota sujo manter']);
  expect(plano.itens[0]!.motivo).toMatch(/2 alterações não commitadas/);
  expect(plano.itens[1]!.motivo).toMatch(/worktree dela fica/);
  expect(plano.avisos.join(' ')).toMatch(/trabalho não commitado/);

  const r = await executarFechamento(c.d, e, plano.assinatura);
  expect(r.itens.map((i) => i.resultado)).toEqual(['mantido', 'mantido', 'mantido']);
  expect(await fs.readFile(path.join(wt, 'novo.txt'), 'utf8')).toBe('ainda não commitado');
  expect(await c.repo.git('branch', '--list', 'feat/sujo')).toContain('feat/sujo');
  expect(c.chamadasGh.filter((a) => a.includes('DELETE'))).toEqual([]);
});

test('branch não integrada fica mesmo com o worktree limpo', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'x', 'feat/x');
  await commitar(c.repo, wt);
  const e = { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/x')], prs: [] };
  const plano = await simularFechamento(c.d, e);
  expect(resumo(plano.itens)).toEqual(['worktree x remover', 'branch-local x manter']);
  expect(plano.itens[1]!.motivo).toMatch(/não integrada em main/);
  await executarFechamento(c.d, e, plano.assinatura);
  expect(await existe(wt)).toBe(false);
  expect(await c.repo.git('branch', '--list', 'feat/x')).toContain('feat/x');
});

test('nunca mexe no checkout principal', async () => {
  const c = await cenario();
  const e = { assuntoId: UUID_A, sessoes: [sessao(path.join(c.repo.raiz), 'main')], prs: [pr('main')] };
  const plano = await simularFechamento(c.d, e);
  expect(resumo(plano.itens)).toEqual(['worktree loja manter', 'branch-local main manter']);
  expect(plano.itens[0]!.motivo).toMatch(/checkout principal/);
  const r = await executarFechamento(c.d, e, plano.assinatura);
  expect(r.itens.every((i) => i.resultado === 'mantido')).toBe(true);
  expect(c.comandos.some((cmd) => cmd.includes('remove') || cmd.includes('-d'))).toBe(false);
  expect(await existe(path.join(c.repo.raiz, 'LEIA.md'))).toBe(true);
});

test('a branch em que o checkout principal está nunca sai, mesmo sem ser main', async () => {
  const c = await cenario();
  await c.repo.git('checkout', '-q', '-b', 'trabalho-de-hoje');
  const plano = await simularFechamento(c.d, { assuntoId: UUID_A, sessoes: [sessao(c.repo.raiz, 'trabalho-de-hoje')], prs: [pr('trabalho-de-hoje')] });
  expect(resumo(plano.itens)).toEqual(['worktree loja manter', 'branch-local trabalho-de-hoje manter']);
  expect(plano.itens[1]!.motivo).toMatch(/checkout principal/);
});

test('worktree com processo claude dentro fica', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'ocupado', 'feat/ocupado');
  c.d.processos = [{ pid: 4321, sessionId: null, cwd: path.join(wt, 'src'), headless: false }];
  const plano = await simularFechamento(c.d, { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/ocupado')], prs: [] });
  expect(resumo(plano.itens)).toEqual(['worktree ocupado manter', 'branch-local ocupado manter']);
  expect(plano.itens[0]!.motivo).toMatch(/processo do Claude Code rodando dentro \(pid 4321\)/);
});

test('branch remota só sai com PR mergeado', async () => {
  const apagar = ['api', '-X', 'DELETE', 'repos/acme/loja/git/refs/heads/feat/feito'];
  for (const caso of [
    { prs: [pr('feat/feito', 'mergeado')], acao: 'remover', motivo: /PR #7 foi mergeado/, apaga: true },
    { prs: [pr('feat/feito', 'aberto')], acao: 'manter', motivo: /PR #7 ainda está aberto/, apaga: false },
    { prs: [pr('feat/feito', 'fechado')], acao: 'manter', motivo: /PR #7 não foi mergeado/, apaga: false },
    { prs: [pr('feat/feito', 'desconhecido')], acao: 'manter', motivo: /não consegui consultar o PR #7/, apaga: false },
    { prs: [pr('feat/feito', 'mergeado', { deFork: true })], acao: 'manter', motivo: /fork/, apaga: false },
    { prs: [pr('feat/feito', 'mergeado', { repo: 'outro/repo' })], acao: null, motivo: null, apaga: false },
  ]) {
    const c = await cenario();
    const wt = await criarWorktree(c.repo, 'feito', 'feat/feito');
    const e = { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/feito')], prs: caso.prs };
    const plano = await simularFechamento(c.d, e);
    const remota = plano.itens.find((i) => i.tipo === 'branch-remota');
    expect(remota?.acao ?? null).toBe(caso.acao);
    if (caso.motivo) expect(remota!.motivo).toMatch(caso.motivo);
    await executarFechamento(c.d, e, plano.assinatura);
    expect(c.chamadasGh.some((a) => a.join(' ') === apagar.join(' '))).toBe(caso.apaga);
  }
});

test('nenhum comando usa --force nem -D', async () => {
  const c = await cenario();
  const limpo = await criarWorktree(c.repo, 'feito', 'feat/feito');
  const sujo = await criarWorktree(c.repo, 'sujo', 'feat/sujo');
  await fs.writeFile(path.join(sujo, 'novo.txt'), 'x');
  const naoIntegrada = await criarWorktree(c.repo, 'x', 'feat/x');
  await commitar(c.repo, naoIntegrada);
  const e = {
    assuntoId: UUID_A,
    sessoes: [sessao(limpo, 'feat/feito'), sessao(sujo, 'feat/sujo'), sessao(naoIntegrada, 'feat/x'), sessao(c.repo.raiz, 'main')],
    prs: [pr('feat/feito'), pr('feat/x', 'aberto', { numero: 8 })],
  };
  const plano = await simularFechamento(c.d, e);
  await executarFechamento(c.d, e, plano.assinatura);
  const todos = [...c.comandos, ...c.chamadasGh].flat();
  for (const proibido of ['--force', '-f', '-D', '--delete', 'push', 'reset', 'clean']) expect(todos).not.toContain(proibido);
  expect(await existe(sujo)).toBe(true);
  expect(await c.repo.git('branch', '--list', 'feat/x')).toContain('feat/x');
});

test('em modo simular nada é removido e o log marca simulado', async () => {
  const c = await cenario(true);
  const wt = await criarWorktree(c.repo, 'feito', 'feat/feito');
  const e = { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/feito')], prs: [pr('feat/feito')] };
  const plano = await simularFechamento(c.d, e);
  expect(plano.simular).toBe(true);
  const r = await executarFechamento(c.d, e, plano.assinatura);
  expect(r.simulado).toBe(true);
  expect(r.itens.map((i) => i.resultado)).toEqual(['simulado', 'simulado', 'simulado']);
  expect(await existe(wt)).toBe(true);
  expect(await c.repo.git('branch', '--list', 'feat/feito')).toContain('feat/feito');
  expect(c.chamadasGh.filter((a) => a.includes('DELETE'))).toEqual([]);
  expect(c.comandos.some((cmd) => cmd.includes('remove') || cmd.includes('-d'))).toBe(false);
  expect(c.registros.map((x) => [x.resultado, x.simulado])).toEqual([['simulado', true], ['simulado', true], ['simulado', true]]);
});

test('se algo mudou depois da simulação, a confirmação não age', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'feito', 'feat/feito');
  const e = { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/feito')], prs: [] };
  const plano = await simularFechamento(c.d, e);
  await fs.writeFile(path.join(wt, 'chegou-depois.txt'), 'trabalho novo');
  const r = await executarFechamento(c.d, e, plano.assinatura);
  expect(r.executado).toBe(false);
  expect(r.itens).toEqual([]);
  expect(r.plano!.assinatura).not.toBe(plano.assinatura);
  expect(r.plano!.itens[0]!.motivo).toMatch(/1 alteração não commitada/);
  expect(await fs.readFile(path.join(wt, 'chegou-depois.txt'), 'utf8')).toBe('trabalho novo');
  expect(c.registros).toEqual([]);
});

test('cada ação executada vai para o acoes.log', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'feito', 'feat/feito');
  const e = { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/feito')], prs: [pr('feat/feito')] };
  const plano = await simularFechamento(c.d, e);
  await executarFechamento(c.d, e, plano.assinatura);
  expect(c.registros.map((x) => [x.acao, x.alvo, x.resultado, x.simulado])).toEqual([
    ['fechar', `worktree ${wt}`, 'feito', false],
    ['fechar', 'branch-local feat/feito', 'feito', false],
    ['fechar', 'branch-remota feat/feito', 'feito', false],
  ]);
  expect(c.registros[0]!.detalhe).toMatchObject({ assuntoId: UUID_A, repo: 'acme/loja' });
});

test('worktree que já foi apagado: avisa e ainda cuida da branch', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'sumiu', 'feat/sumiu');
  await c.repo.git('worktree', 'remove', wt);
  const e = { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/sumiu'), sessao('/caminho/que/nunca/existiu', 'x')], prs: [] };
  const plano = await simularFechamento(c.d, e);
  expect(resumo(plano.itens)).toEqual(['branch-local sumiu remover']);
  expect(plano.avisos).toHaveLength(2);
  expect(plano.avisos.join(' ')).toMatch(/não existe mais/);
});

test('falha de um item não derruba os outros e fica registrada', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'feito', 'feat/feito');
  const e = { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/feito')], prs: [pr('feat/feito')] };
  const plano = await simularFechamento(c.d, e);
  const real = c.d.rodar;
  c.d.rodar = (cmd, args, o) => (args.includes('remove') ? Promise.resolve({ codigo: 1, saida: '', erro: 'fatal: não deu\n' }) : real(cmd, args, o));
  const r = await executarFechamento(c.d, e, plano.assinatura);
  expect(r.itens.map((i) => i.resultado)).toEqual(['falhou', 'falhou', 'feito']);
  expect(r.itens[0]!.erro).toBe('fatal: não deu');
  expect(await existe(wt)).toBe(true);
  expect(await c.repo.git('branch', '--list', 'feat/feito')).toContain('feat/feito');
  expect(c.registros.map((x) => x.resultado)).toEqual(['falhou', 'falhou', 'feito']);
});

// ---------- branch com commits que não estão guardados em outro lugar ----------

/** Worktree `feat` com um commit já "no remoto" (o PR #7 mergeou essa ponta com squash: ela não está na main). */
async function comPrMergeado() {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'feat', 'feat');
  await commitar(c.repo, wt);
  const mergeada = await empurrar(c.repo, 'feat');
  c.github.ponta = mergeada;
  const entrada = (prs: StatusPr[]) => ({ assuntoId: UUID_A, sessoes: [sessao(wt, 'feat')], prs });
  return { c, wt, mergeada, entrada, apagou: () => c.chamadasGh.some((a) => a.includes('DELETE')) };
}

test('PR mergeado com squash e nada depois: worktree, branch local e branch remota saem', async () => {
  const { c, wt, mergeada, entrada, apagou } = await comPrMergeado();
  const e = entrada([pr('feat', 'mergeado', { ponta: mergeada })]);
  const plano = await simularFechamento(c.d, e);
  expect(resumo(plano.itens)).toEqual(['worktree feat remover', 'branch-local feat remover', 'branch-remota feat remover']);
  expect(plano.itens[1]!.motivo).toMatch(/estão no PR #7, já mergeado/);
  expect(plano.itens[2]!.motivo).toMatch(/PR #7 foi mergeado e a ponta da branch no GitHub é a dele/);
  const r = await executarFechamento(c.d, e, plano.assinatura);
  expect(r.itens.map((i) => i.resultado)).toEqual(['feito', 'feito', 'feito']);
  expect(await existe(wt)).toBe(false);
  expect(await c.repo.git('branch', '--list', 'feat')).toBe('');
  expect(apagou()).toBe(true);
});

test('commit feito depois do merge e já no remoto, sem PR novo: a branch remota fica com ele', async () => {
  const { c, wt, mergeada, entrada, apagou } = await comPrMergeado();
  await commitar(c.repo, wt, 'depois.txt');
  const nova = await empurrar(c.repo, 'feat');
  c.github.ponta = nova;
  const e = entrada([pr('feat', 'mergeado', { ponta: mergeada })]);
  const plano = await simularFechamento(c.d, e);
  expect(resumo(plano.itens)).toEqual(['worktree feat remover', 'branch-local feat remover', 'branch-remota feat manter']);
  expect(plano.itens[1]!.motivo).toMatch(/integrada em origin\/feat, que continua no GitHub/);
  expect(plano.itens[2]!.motivo).toMatch(/commits depois do merge do PR #7/);
  await executarFechamento(c.d, e, plano.assinatura);
  expect(apagou()).toBe(false);
});

test('commit depois do merge que só existe aqui: a branch local também fica', async () => {
  const { c, wt, mergeada, entrada, apagou } = await comPrMergeado();
  await commitar(c.repo, wt, 'depois.txt'); // sem push: a ponta local passou do origin/feat
  const local = (await c.repo.git('rev-parse', 'refs/heads/feat')).trim();
  const e = entrada([pr('feat', 'mergeado', { ponta: mergeada })]);
  const plano = await simularFechamento(c.d, e);
  expect(resumo(plano.itens)).toEqual(['worktree feat remover', 'branch-local feat manter', 'branch-remota feat remover']);
  expect(plano.itens[1]!.motivo).toMatch(/não integrada em origin\/feat/);
  await executarFechamento(c.d, e, plano.assinatura);
  expect((await c.repo.git('rev-parse', 'refs/heads/feat')).trim()).toBe(local);
  expect(apagou()).toBe(true); // a remota era só a ponta mergeada
});

test('outro PR aberto na mesma branch segura a branch remota', async () => {
  const { c, wt, mergeada, entrada, apagou } = await comPrMergeado();
  await commitar(c.repo, wt, 'depois.txt');
  const nova = await empurrar(c.repo, 'feat');
  c.github.ponta = nova;
  const aberto = pr('feat', 'aberto', { numero: 8, url: 'https://github.com/acme/loja/pull/8', ponta: nova });
  const e = entrada([pr('feat', 'mergeado', { ponta: mergeada }), aberto]);
  const plano = await simularFechamento(c.d, e);
  expect(plano.itens.find((i) => i.tipo === 'branch-remota')).toMatchObject({ acao: 'manter', motivo: expect.stringMatching(/PR #8 ainda está aberto/) });
  await executarFechamento(c.d, e, plano.assinatura);
  expect(apagou()).toBe(false);
});

test('PR aberto que o Quadro ainda não conhecia: a conferência no GitHub segura a branch remota', async () => {
  const { c, mergeada, entrada } = await comPrMergeado();
  const e = entrada([pr('feat', 'mergeado', { ponta: mergeada })]);
  c.github.abertos = [9];
  const comAberto = (await simularFechamento(c.d, e)).itens;
  expect(comAberto.find((i) => i.tipo === 'branch-remota')).toMatchObject({ acao: 'manter', motivo: expect.stringMatching(/PR #9 está aberto/) });
  expect(comAberto.find((i) => i.tipo === 'branch-local')!.acao).toBe('remover'); // o remoto fica com os commits
  expect(c.chamadasGh).toContainEqual(['pr', 'list', '--head', 'feat', '--repo', 'acme/loja', '--state', 'open', '--json', 'number']);
  c.github.abertos = null;
  const semResposta = (await simularFechamento(c.d, e)).itens;
  expect(semResposta.find((i) => i.tipo === 'branch-remota')).toMatchObject({ acao: 'manter', motivo: expect.stringMatching(/não consegui conferir no GitHub se há PR aberto/) });
});

test('sem saber a ponta do PR mergeado, a branch remota fica', async () => {
  const { c, entrada } = await comPrMergeado();
  const itens = (await simularFechamento(c.d, entrada([pr('feat', 'mergeado', { ponta: null })]))).itens;
  expect(itens.find((i) => i.tipo === 'branch-remota')).toMatchObject({ acao: 'manter', motivo: expect.stringMatching(/não sei qual era a ponta do PR #7/) });
  expect(itens.find((i) => i.tipo === 'branch-local')).toMatchObject({ acao: 'remover', motivo: expect.stringMatching(/continua no GitHub/) });
});

test('branch remota que o GitHub já apagou: a local só sai se a ponta dela é a do PR mergeado', async () => {
  const { c, wt, mergeada, entrada } = await comPrMergeado();
  c.github.ponta = null;
  const e = entrada([pr('feat', 'mergeado', { ponta: mergeada })]);
  const antes = (await simularFechamento(c.d, e)).itens;
  expect(antes.find((i) => i.tipo === 'branch-local')).toMatchObject({ acao: 'remover', motivo: expect.stringMatching(/PR #7, já mergeado/) });
  expect(antes.find((i) => i.tipo === 'branch-remota')).toMatchObject({ acao: 'manter', motivo: expect.stringMatching(/já não existe no GitHub/) });

  await commitar(c.repo, wt, 'depois.txt');
  await empurrar(c.repo, 'feat'); // o origin/feat local é só uma lembrança: some no próximo fetch --prune
  const depois = (await simularFechamento(c.d, e)).itens;
  expect(depois.find((i) => i.tipo === 'branch-local')).toMatchObject({ acao: 'manter', motivo: expect.stringMatching(/não estão na branch principal nem no PR mergeado/) });
});

test('sem resposta do gh sobre a branch remota, nem a local nem a remota saem', async () => {
  const { c, mergeada, entrada, apagou } = await comPrMergeado();
  c.github.ponta = 'erro';
  const e = entrada([pr('feat', 'mergeado', { ponta: mergeada })]);
  const plano = await simularFechamento(c.d, e);
  expect(resumo(plano.itens)).toEqual(['worktree feat remover', 'branch-local feat manter', 'branch-remota feat manter']);
  expect(plano.itens[1]!.motivo).toMatch(/não consegui conferir a branch no GitHub/);
  expect(plano.itens[2]!.motivo).toMatch(/gh não respondeu/);
  await executarFechamento(c.d, e, plano.assinatura);
  expect(await c.repo.git('branch', '--list', 'feat')).toContain('feat');
  expect(apagou()).toBe(false);
});

// ---------- worktree: o que o `git worktree remove` apagaria sem avisar ----------

test('worktree em HEAD destacado só sai se os commits dele estão em alguma branch', async () => {
  const c = await cenario();
  const solto = path.join(c.repo.raiz, '.claude', 'worktrees', 'solto');
  await c.repo.git('worktree', 'add', '-q', '--detach', solto);
  const e = { assuntoId: UUID_A, sessoes: [sessao(solto, null)], prs: [] };
  expect(resumo((await simularFechamento(c.d, e)).itens)).toEqual(['worktree solto remover']); // ainda na ponta da main
  await commitar(c.repo, solto);
  const plano = await simularFechamento(c.d, e);
  expect(resumo(plano.itens)).toEqual(['worktree solto manter']);
  expect(plano.itens[0]!.motivo).toMatch(/HEAD destacado com commits que não estão em nenhuma branch/);
});

test('worktree com rebase em andamento fica', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'meio', 'feat/meio');
  await fs.mkdir((await c.repo.git('-C', wt, 'rev-parse', '--path-format=absolute', '--git-path', 'rebase-merge')).trim(), { recursive: true });
  const plano = await simularFechamento(c.d, { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/meio')], prs: [] });
  expect(resumo(plano.itens)).toEqual(['worktree meio manter', 'branch-local meio manter']);
  expect(plano.itens[0]!.motivo).toMatch(/rebase em andamento/);
});

test('arquivo ignorado pelo git não segura o worktree, mas o plano avisa que ele sai junto', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'env', 'feat/env');
  await fs.mkdir(path.join(c.repo.raiz, '.git', 'info'), { recursive: true });
  await fs.appendFile(path.join(c.repo.raiz, '.git', 'info', 'exclude'), '.env\n');
  await fs.writeFile(path.join(wt, '.env'), 'CHAVE=x\n');
  const plano = await simularFechamento(c.d, { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/env')], prs: [] });
  expect(resumo(plano.itens)).toEqual(['worktree env remover', 'branch-local env remover']);
  expect(plano.itens[0]!.motivo).toMatch(/1 item ignorado pelo git sai junto \(\.env\)/);
  expect(plano.avisos.join(' ')).toMatch(/1 item ignorado pelo git \(\.env\)/);
});

test('com status.showUntrackedFiles=no, arquivo não rastreado ainda segura o worktree', async () => {
  const c = await cenario();
  await c.repo.git('config', 'status.showUntrackedFiles', 'no');
  const wt = await criarWorktree(c.repo, 'novo', 'feat/novo');
  await fs.writeFile(path.join(wt, 'novo.txt'), 'x');
  const plano = await simularFechamento(c.d, { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/novo')], prs: [] });
  expect(plano.itens[0]).toMatchObject({ tipo: 'worktree', acao: 'manter', motivo: '1 alteração não commitada' });
});

// ---------- processos e sessões: sem certeza, o worktree fica ----------

test('sem leitura confiável dos processos, nenhum worktree sai', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'feito', 'feat/feito');
  c.d.processosConfiaveis = false;
  const plano = await simularFechamento(c.d, { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat/feito')], prs: [] });
  expect(resumo(plano.itens)).toEqual(['worktree feito manter', 'branch-local feito manter']);
  expect(plano.itens[0]!.motivo).toMatch(/não consegui conferir os processos do Claude Code/);
});

test('worktree de uma sessão que parece em uso fica', async () => {
  const c = await cenario();
  const wt = await criarWorktree(c.repo, 'viva', 'feat/viva');
  const emUso = { ...sessao(wt, 'feat/viva'), emUso: 'a transcrição foi gravada há menos de 2 minutos' };
  const plano = await simularFechamento(c.d, { assuntoId: UUID_A, sessoes: [emUso], prs: [] });
  expect(resumo(plano.itens)).toEqual(['worktree viva manter', 'branch-local viva manter']);
  expect(plano.itens[0]!.motivo).toBe('a sessão 11111111 parece em uso: a transcrição foi gravada há menos de 2 minutos');
});

// ---------- os vizinhos e o que pode mudar no meio ----------

test('worktree e branch usados por um assunto aberto de fora da família ficam, com o nome dele no motivo', async () => {
  const { repo, d } = await cenario();
  const wt = await criarWorktree(repo, 'feat');
  const base = { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat')], prs: [] };
  const livre = await simularFechamento(d, base);
  expect(livre.itens.find((i) => i.tipo === 'worktree')).toMatchObject({ acao: 'remover' });
  expect(livre.itens.find((i) => i.tipo === 'branch-local')).toMatchObject({ acao: 'remover' });

  const plano = await simularFechamento(d, { ...base, vizinhos: [{ titulo: 'Arrumar o login', cwd: path.join(wt, 'web'), gitBranch: 'feat' }] });
  expect(plano.itens.find((i) => i.tipo === 'worktree')).toMatchObject({ acao: 'manter', motivo: 'o assunto "Arrumar o login" usa esta pasta' });
  expect(plano.itens.find((i) => i.tipo === 'branch-local')).toMatchObject({ acao: 'manter' });

  // Vizinho na mesma branch, em outra pasta do repositório: a branch fica, mesmo com o worktree saindo.
  const soBranch = await simularFechamento(d, { ...base, vizinhos: [{ titulo: 'Outro', cwd: repo.raiz, gitBranch: 'feat' }] });
  expect(soBranch.itens.find((i) => i.tipo === 'worktree')).toMatchObject({ acao: 'remover' });
  expect(soBranch.itens.find((i) => i.tipo === 'branch-local')).toMatchObject({ acao: 'manter', motivo: 'o assunto "Outro" está nesta branch' });
  // Vizinho de outro repositório com uma branch de mesmo nome não segura nada.
  const fora = await simularFechamento(d, { ...base, vizinhos: [{ titulo: 'Longe', cwd: '/tmp/outro-repositorio', gitBranch: 'feat' }] });
  expect(fora.itens.find((i) => i.tipo === 'branch-local')).toMatchObject({ acao: 'remover' });
});

test('sessão que roda na pasta de outro assunto (filha de leitura) não leva a pasta nem a branch dele, mas em uso ainda segura', async () => {
  const { repo, d } = await cenario();
  const wt = await criarWorktree(repo, 'feat');
  const sozinha = await simularFechamento(d, { assuntoId: UUID_A, sessoes: [{ ...sessao(wt, 'feat'), emprestada: true }], prs: [] });
  expect(sozinha.itens).toEqual([]);
  const familia = await simularFechamento(d, { assuntoId: UUID_A, sessoes: [sessao(wt, 'feat'), { ...sessao(wt, 'feat'), emprestada: true, emUso: 'a sessão está viva no Quadro' }], prs: [] });
  expect(familia.itens.find((i) => i.tipo === 'worktree')).toMatchObject({ acao: 'manter', motivo: expect.stringContaining('viva no Quadro') });
});
