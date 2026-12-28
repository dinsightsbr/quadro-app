// "Promover a escrever", na ação: a filha de leitura ganha worktree e branch a partir do commit atual da
// branch do pai, e a conversa é copiada para a pasta de projeto do worktree novo, na mesma conta. Tudo em
// repositórios git e pastas de conta temporários.

import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import type { Conta } from '../../compartilhado/tipos.ts';
import { escreverSessao, pastaTemp, repoGit, sessaoSintetica, UUID_A, UUID_B } from '../../testes/apoio.ts';
import { Estado } from '../estado.ts';
import { rodar } from '../exec.ts';
import { LIMITE_NOME_DE_PROJETO, nomeDaPastaDeProjeto } from '../retomada.ts';
import { copiarSessaoNova, planejarPromocao, promoverFilha, type DepsPromover, type FilhaParaPromover } from './promover.ts';
import type { EntradaRegistro } from './registro.ts';

const git = (cwd: string, ...args: string[]) => rodar('git', ['-C', cwd, ...args]);
const linha = async (cwd: string, ...args: string[]) => (await git(cwd, ...args)).saida.trim();

/** Tudo o que há numa pasta (arquivos e pastas), com o tamanho e a data dos arquivos. */
async function retrato(pasta: string): Promise<Record<string, string>> {
  const r: Record<string, string> = {};
  for (const nome of (await fs.readdir(pasta, { recursive: true })).sort()) {
    const info = await fs.lstat(path.join(pasta, nome));
    r[nome] = info.isFile() ? `${info.size}:${Math.round(info.mtimeMs)}` : 'pasta';
  }
  return r;
}

async function preparar(o: { alteracoesNoPai?: boolean; worktreeinclude?: boolean; nomeRepo?: string } = {}) {
  const repo = await repoGit({ nome: o.nomeRepo ?? 'loja' });
  const raiz = await fs.realpath(repo.raiz);
  if (o.worktreeinclude) {
    await fs.writeFile(path.join(raiz, '.gitignore'), '.env\n');
    await fs.writeFile(path.join(raiz, '.worktreeinclude'), '.env\n');
    await repo.git('add', '.');
    await repo.git('commit', '-q', '-m', 'lista');
    await fs.writeFile(path.join(raiz, '.env'), 'CHAVE=1\n');
  }
  const pai = path.join(raiz, '.claude', 'worktrees', 'assunto-pai');
  await repo.git('worktree', 'add', '-q', '-b', 'assunto/pai', pai);
  // O pai já andou: a filha nasce do commit dele, não da principal.
  await fs.writeFile(path.join(pai, 'pai.txt'), 'do pai\n');
  await git(pai, 'add', 'pai.txt');
  await rodar('git', ['-C', pai, '-c', 'user.name=Teste', '-c', 'user.email=teste@exemplo.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'trabalho do pai']);
  if (o.alteracoesNoPai) {
    await fs.writeFile(path.join(pai, 'rascunho.txt'), 'não commitado\n');
    await fs.writeFile(path.join(pai, 'LEIA.md'), 'mexido\n');
  }
  const base = await pastaTemp();
  const conta: Conta = { id: 'A1', nome: 'Pessoal', sigla: 'Pe', cor: 'azul', pasta: path.join(base, 'conta-a'), app: false };
  const outra = path.join(base, 'conta-b');
  await fs.mkdir(path.join(outra, 'projects'), { recursive: true });
  const sub = nomeDaPastaDeProjeto(pai);
  const s = sessaoSintetica({ id: UUID_A, cwd: pai, branch: 'assunto/pai', entrypoint: 'sdk-ts' });
  const arquivo = await escreverSessao(conta.pasta, { sub, id: UUID_A, mtime: new Date('2026-11-27T09:00:00Z'), linhas: [s.usuario('Investigue os testes lentos', { origem: 'sdk' }), s.assistente({ texto: 'Olhando.' })] });
  const irma = path.join(conta.pasta, 'projects', sub, UUID_A, 'subagents');
  await fs.mkdir(irma, { recursive: true });
  await fs.writeFile(path.join(irma, 'agent-1.jsonl'), '{}\n');
  const estado = await Estado.abrir(path.join(base, 'dados', 'estado.json'));
  await estado.criarSessao(
    UUID_A,
    { pai: UUID_B, pendente: { cwd: pai, repo: 'acme/loja', branch: 'assunto/pai', contaId: 'A1', criadoEm: '2026-11-27T08:00:00.000Z' }, sdk: { cwd: pai, modo: 'default', leitura: true, iniciada: true } },
    new Date('2026-11-27T08:00:00Z'),
  );
  const registros: EntradaRegistro[] = [];
  const d: DepsPromover = { simular: false, rodar, git: 'git', estado, registrar: async (r) => void registros.push(r), agora: () => new Date('2026-11-27T10:00:00Z') };
  const filha = (): FilhaParaPromover => ({
    id: UUID_A,
    titulo: 'Investigue os testes lentos',
    sdk: estado.obter(UUID_A).sdk ?? null,
    temPai: true,
    trabalhando: false,
    travada: null,
    transcricao: { arquivo, pastaProjeto: sub, contaId: 'A1' },
    conta,
    raiz,
    promovendo: estado.obter(UUID_A).promovendo ?? null,
  });
  const chamadas: string[] = [];
  const ganchos = {
    encerrar: async () => (chamadas.push('encerrar'), true),
    outroProcesso: async () => (chamadas.push('outroProcesso'), null),
    reler: async () => filha(),
  };
  const novo = path.join(raiz, '.claude', 'worktrees', `assunto-investigue-os-testes-lentos-${UUID_A.slice(0, 4)}`);
  const branch = `assunto/investigue-os-testes-lentos-${UUID_A.slice(0, 4)}`;
  const destino = path.join(conta.pasta, 'projects', nomeDaPastaDeProjeto(novo));
  return { repo, raiz, pai, conta, outra, sub, arquivo, estado, registros, d, filha, ganchos, chamadas, novo, branch, destino };
}

type Preparo = Awaited<ReturnType<typeof preparar>>;

/** Confirma como o painel: com a assinatura do plano que a pessoa viu. */
async function confirmar(d: DepsPromover, f: FilhaParaPromover, g: Parameters<typeof promoverFilha>[2]) {
  return promoverFilha(d, f, g, (await planejarPromocao(d, f)).assinatura ?? '');
}

async function commitEm(pasta: string, nome: string) {
  await fs.writeFile(path.join(pasta, nome), `${nome}\n`);
  await git(pasta, 'add', nome);
  await rodar('git', ['-C', pasta, '-c', 'user.name=Teste', '-c', 'user.email=teste@exemplo.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', nome]);
}
const commitNoPai = (p: Preparo, nome: string) => commitEm(p.pai, nome);

/** O que uma promoção que o servidor derrubou no meio deixa: a marca, a branch, o worktree, a cópia e um temporário. */
async function promocaoInterrompida(p: Preparo) {
  const commit = await linha(p.pai, 'rev-parse', 'HEAD');
  await p.estado.marcarPromovendo(UUID_A, { em: '2026-11-27T09:30:00.000Z', branch: p.branch, caminho: p.novo, commit, raiz: p.raiz, pai: p.pai, destinoPasta: p.destino, destinoExistia: false });
  await git(p.raiz, 'branch', '--no-track', p.branch, commit);
  await git(p.raiz, 'worktree', 'add', '-q', p.novo, p.branch);
  await copiarSessaoNova({ origem: p.arquivo, destinoPasta: p.destino });
  await fs.writeFile(path.join(p.destino, `${UUID_A}.jsonl.quadro-tmp-1-abcd1234`), 'pela metade');
}

/** Nada da promoção ficou: nem worktree, nem branch, nem cópia; a filha continua só lendo, na pasta do pai. */
async function nadaMudou(p: Preparo, antes: { conta: Record<string, string>; outra: Record<string, string> }) {
  await expect(fs.lstat(p.novo)).rejects.toThrow();
  expect((await git(p.raiz, 'rev-parse', '--verify', '--quiet', `refs/heads/${p.branch}`)).codigo).not.toBe(0);
  expect(await linha(p.raiz, 'worktree', 'list', '--porcelain')).not.toContain(p.novo);
  expect(await retrato(p.conta.pasta)).toEqual(antes.conta);
  expect(await retrato(p.outra)).toEqual(antes.outra);
  expect(p.estado.obter(UUID_A).sdk).toMatchObject({ cwd: p.pai, leitura: true });
  expect(p.estado.obter(UUID_A).promocao).toBeUndefined();
}

const retratos = async (p: Preparo) => ({ conta: await retrato(p.conta.pasta), outra: await retrato(p.outra) });

test('promover: worktree e branch a partir do commit do pai, conversa copiada na mesma conta, e a filha passa a escrever', async () => {
  const p = await preparar({ worktreeinclude: true });
  const antes = await retratos(p);
  const commitDoPai = await linha(p.pai, 'rev-parse', 'HEAD');

  const plano = await planejarPromocao(p.d, p.filha());
  expect(plano).toMatchObject({ pode: true, motivo: null, branch: p.branch, worktree: p.novo, base: { branch: 'assunto/pai', commit: commitDoPai.slice(0, 7) }, alteracoesDoPai: 0, simulado: false });
  expect(plano.passos.join('\n')).toMatch(/alterações não commitadas do pai ficam no pai/);
  expect(p.chamadas).toEqual([]);

  const r = await confirmar(p.d, p.filha(), p.ganchos);
  expect(r).toMatchObject({ ok: true, simulado: false });
  expect(r.mensagem).toContain(p.branch);
  // A mensagem diz de que commit a branch nasceu.
  expect(r.mensagem).toContain(`commit ${commitDoPai.slice(0, 7)} da branch assunto/pai`);
  expect(p.chamadas).toEqual(['encerrar', 'outroProcesso']);

  // Worktree e branch novos, no commit em que o pai estava.
  expect(await linha(p.novo, 'rev-parse', 'HEAD')).toBe(commitDoPai);
  expect(await linha(p.novo, 'symbolic-ref', '--short', 'HEAD')).toBe(p.branch);
  expect(await fs.readFile(path.join(p.novo, 'pai.txt'), 'utf8')).toBe('do pai\n');
  expect(await fs.readFile(path.join(p.novo, '.env'), 'utf8')).toBe('CHAVE=1\n');
  // A cópia é a mesma conversa, na pasta de projeto do worktree novo, na mesma conta; a original fica onde estava.
  expect(await fs.readFile(path.join(p.destino, `${UUID_A}.jsonl`), 'utf8')).toBe(await fs.readFile(p.arquivo, 'utf8'));
  expect(await fs.readFile(path.join(p.destino, UUID_A, 'subagents', 'agent-1.jsonl'), 'utf8')).toBe('{}\n');
  const depois = await retrato(p.conta.pasta);
  for (const [nome, valor] of Object.entries(antes.conta)) expect(depois[nome]).toBe(valor);
  const novos = Object.keys(depois).filter((n) => !(n in antes.conta));
  const pastaNova = path.join('projects', nomeDaPastaDeProjeto(p.novo));
  expect(novos.sort()).toEqual(
    [pastaNova, `${pastaNova}/${UUID_A}`, `${pastaNova}/${UUID_A}.jsonl`, `${pastaNova}/${UUID_A}/subagents`, `${pastaNova}/${UUID_A}/subagents/agent-1.jsonl`].sort(),
  );
  expect(await retrato(p.outra)).toEqual(antes.outra);

  const s = p.estado.obter(UUID_A);
  expect(s.sdk).toMatchObject({ cwd: p.novo, proprio: true, iniciada: true, avisoPromocao: { pasta: p.pai, branch: p.branch } });
  expect(s.sdk?.leitura).toBeUndefined();
  expect(s.pendente).toMatchObject({ cwd: p.novo, branch: p.branch });
  expect(s.promocao).toEqual({ em: '2026-11-27T10:00:00.000Z', branch: p.branch, cwd: p.novo, de: { cwd: p.pai, branch: 'assunto/pai', commit: commitDoPai } });
  expect(p.registros).toEqual([expect.objectContaining({ acao: 'promover', alvo: UUID_A, resultado: 'feito', simulado: false })]);
  // O registro não leva o conteúdo da conversa, só o que foi feito.
  expect(JSON.stringify(p.registros)).not.toContain('Olhando');
});

test('a confirmação de um plano que mudou (o pai fez commit) não faz nada e devolve o plano novo para confirmar de novo', async () => {
  const p = await preparar();
  const visto = await planejarPromocao(p.d, p.filha());
  expect(visto.assinatura).toMatch(/^[0-9a-f]{24}$/);
  // O pai faz um commit entre a confirmação abrir e o clique.
  await commitNoPai(p, 'outro.txt');
  const agora = await linha(p.pai, 'rev-parse', 'HEAD');
  const antes = await retratos(p);
  const r = await promoverFilha(p.d, p.filha(), p.ganchos, visto.assinatura!);
  expect(r).toMatchObject({ ok: false, mensagem: expect.stringMatching(/mudou/), plano: { pode: true, base: { commit: agora.slice(0, 7) } } });
  expect(r.plano!.assinatura).not.toBe(visto.assinatura);
  expect(p.chamadas).toEqual([]);
  expect(p.registros).toEqual([]);
  await nadaMudou(p, antes);
  // Com a assinatura do plano novo, promove, e a branch nasce do commit que a pessoa viu.
  expect(await promoverFilha(p.d, p.filha(), p.ganchos, r.plano!.assinatura!)).toMatchObject({ ok: true });
  expect(await linha(p.novo, 'rev-parse', 'HEAD')).toBe(agora);
});

test('o pai que faz commit enquanto a sessão encerra: nada é criado e volta o plano novo', async () => {
  const p = await preparar();
  const antes = await retratos(p);
  const visto = await planejarPromocao(p.d, p.filha());
  const ganchos = { ...p.ganchos, reler: async () => (await commitNoPai(p, 'no-meio.txt'), p.filha()) };
  const r = await promoverFilha(p.d, p.filha(), ganchos, visto.assinatura!);
  expect(r).toMatchObject({ ok: false, plano: { pode: true } });
  expect(r.plano!.base!.commit).not.toBe(visto.base!.commit);
  expect(r.mensagem).toMatch(/Nada foi criado nem copiado/);
  expect(p.chamadas).toEqual(['encerrar', 'outroProcesso']);
  await nadaMudou(p, antes);
});

test('a filha que lia numa subpasta do pai continua na mesma subpasta, agora no worktree novo', async () => {
  const p = await preparar();
  // A sessão do pai, aberta por fora do Quadro, rodava em packages/api; a filha de leitura nasceu lá.
  const sub = path.join(p.pai, 'packages', 'api');
  await fs.mkdir(sub, { recursive: true });
  await commitNoPai(p, path.join('packages', 'api', 'index.js'));
  await p.estado.atualizarSessao(UUID_A, { cwd: sub });
  const pastaSub = nomeDaPastaDeProjeto(sub);
  const s = sessaoSintetica({ id: UUID_A, cwd: sub, branch: 'assunto/pai', entrypoint: 'sdk-ts' });
  const arquivo = await escreverSessao(p.conta.pasta, { sub: pastaSub, id: UUID_A, mtime: new Date('2026-11-27T09:00:00Z'), linhas: [s.usuario('Leia a API', { origem: 'sdk' }), s.assistente({ texto: 'Lendo.' })] });
  const filha = (): FilhaParaPromover => ({ ...p.filha(), transcricao: { arquivo, pastaProjeto: pastaSub, contaId: 'A1' } });
  const cwdNovo = path.join(p.novo, 'packages', 'api');

  expect(await planejarPromocao(p.d, filha())).toMatchObject({ pode: true, worktree: p.novo, subpasta: 'packages/api' });
  expect(await confirmar(p.d, filha(), { ...p.ganchos, reler: async () => filha() })).toMatchObject({ ok: true });
  const salvo = p.estado.obter(UUID_A);
  expect(salvo.sdk).toMatchObject({ cwd: cwdNovo, avisoPromocao: { pasta: sub } });
  expect(salvo.promocao).toMatchObject({ cwd: cwdNovo, de: { cwd: sub } });
  // A cópia vai para a pasta de projeto da subpasta: é lá que o resume procura a conversa.
  expect(await fs.readFile(path.join(p.conta.pasta, 'projects', nomeDaPastaDeProjeto(cwdNovo), `${UUID_A}.jsonl`), 'utf8')).toBe(await fs.readFile(arquivo, 'utf8'));
});

test('recusa a subpasta que não está no commit do pai: o worktree novo não a teria', async () => {
  const p = await preparar();
  const solta = path.join(p.pai, 'rascunhos');
  await fs.mkdir(solta);
  await p.estado.atualizarSessao(UUID_A, { cwd: solta });
  const antes = await retratos(p);
  const plano = await planejarPromocao(p.d, p.filha());
  expect(plano.pode).toBe(false);
  expect(plano.motivo).toMatch(/rascunhos/);
  expect(plano.motivo).toMatch(/não está no commit/);
  await nadaMudou({ ...p, pai: solta }, antes);
});

test('as alterações não commitadas do pai ficam no pai, e o plano avisa quantas são', async () => {
  const p = await preparar({ alteracoesNoPai: true });
  const plano = await planejarPromocao(p.d, p.filha());
  expect(plano.alteracoesDoPai).toBe(2);
  expect((await confirmar(p.d, p.filha(), p.ganchos)).ok).toBe(true);
  await expect(fs.lstat(path.join(p.novo, 'rascunho.txt'))).rejects.toThrow();
  expect(await fs.readFile(path.join(p.novo, 'LEIA.md'), 'utf8')).toBe('início\n');
  expect(await fs.readFile(path.join(p.pai, 'rascunho.txt'), 'utf8')).toBe('não commitado\n');
  expect(await fs.readFile(path.join(p.pai, 'LEIA.md'), 'utf8')).toBe('mexido\n');
});

test('recusas: nada é encerrado, criado nem copiado', async () => {
  const p = await preparar();
  const antes = await retratos(p);
  const base = p.filha();
  const sdk = base.sdk!;
  const casos: [string, FilhaParaPromover, RegExp][] = [
    ['de fora do Quadro', { ...base, sdk: null }, /aberta por fora do Quadro/],
    ['já escreve', { ...base, sdk: { ...sdk, leitura: undefined, proprio: true } }, /já escreve/],
    ['sem pai', { ...base, temPai: false }, /Só filha/],
    ['trabalhando', { ...base, trabalhando: true }, /trabalhando/],
    ['passagem', { ...base, travada: 'Este assunto continuou na máquina Servidor: aqui ele é só para leitura.' }, /máquina Servidor/],
    ['sem transcrição', { ...base, transcricao: null }, /ainda não gravou a conversa/],
    ['sem conta', { ...base, conta: null }, /conta/],
    ['cópia mais nova em outra conta', { ...base, transcricao: { ...base.transcricao!, contaId: 'B2' } }, /outra conta/],
    ['transcrição fora da conta', { ...base, transcricao: { ...base.transcricao!, arquivo: path.join(p.outra, 'projects', p.sub, `${UUID_A}.jsonl`) } }, /não reconhece/],
    ['pasta de projeto estranha', { ...base, transcricao: { ...base.transcricao!, pastaProjeto: '..' } }, /não reconhece/],
    ['pasta do pai sumiu', { ...base, sdk: { ...sdk, cwd: path.join(p.raiz, 'sumiu') } }, /não existe mais/],
    ['fora de repositório git', { ...base, raiz: null }, /repositório git/],
  ];
  for (const [nome, filha, motivo] of casos) {
    const plano = await planejarPromocao(p.d, filha);
    expect(plano.pode, nome).toBe(false);
    expect(plano.motivo, nome).toMatch(motivo);
    const r = await confirmar(p.d, filha, p.ganchos);
    expect(r, nome).toMatchObject({ ok: false, simulado: false });
    expect(r.mensagem, nome).toMatch(motivo);
  }
  expect(p.chamadas).toEqual([]);
  expect(p.registros).toEqual([]);
  await nadaMudou(p, antes);
});

test('recusas que dependem do git: pai sem branch, worktree ou branch novos que já existem', async () => {
  const p = await preparar();
  await git(p.pai, 'checkout', '-q', '--detach');
  expect((await planejarPromocao(p.d, p.filha())).motivo).toMatch(/sem branch/);
  await git(p.pai, 'checkout', '-q', 'assunto/pai');

  await git(p.raiz, 'branch', p.branch, 'main');
  expect((await planejarPromocao(p.d, p.filha())).motivo).toMatch(/já existe/);
  await git(p.raiz, 'branch', '-d', p.branch);

  await fs.mkdir(p.novo, { recursive: true });
  expect((await planejarPromocao(p.d, p.filha())).motivo).toMatch(/já existe/);
  await fs.rmdir(p.novo);
  expect((await planejarPromocao(p.d, p.filha())).pode).toBe(true);
});

test('recusa o worktree novo de caminho longo demais: o Claude Code abreviaria a pasta de projeto e não acharia a conversa', async () => {
  const p = await preparar({ nomeRepo: `loja-${'x'.repeat(140)}` });
  expect(nomeDaPastaDeProjeto(p.novo).length).toBeGreaterThan(LIMITE_NOME_DE_PROJETO);
  const antes = await retratos(p);
  expect((await planejarPromocao(p.d, p.filha())).motivo).toMatch(/longo demais/);
  expect(await confirmar(p.d, p.filha(), p.ganchos)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/longo demais/) });
  expect(p.chamadas).toEqual([]);
  await nadaMudou(p, antes);
});

test('recusa o pai cuja branch ainda não tem commit', async () => {
  const p = await preparar();
  const vazio = path.join(await pastaTemp(), 'vazio');
  await fs.mkdir(vazio);
  await rodar('git', ['-C', vazio, 'init', '-q', '-b', 'main']);
  const base = p.filha();
  const filha = { ...base, sdk: { ...base.sdk!, cwd: vazio }, raiz: vazio };
  expect((await planejarPromocao(p.d, filha)).motivo).toMatch(/main do pai ainda não tem commit/);
  expect(await confirmar(p.d, filha, p.ganchos)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/ainda não tem commit/) });
  expect(p.chamadas).toEqual([]);
});

test('recusa quando o worktree novo cairia na mesma pasta de projeto em que a conversa já está', async () => {
  const p = await preparar();
  const antes = await retratos(p);
  const base = p.filha();
  const filha = { ...base, transcricao: { ...base.transcricao!, arquivo: path.join(p.destino, `${UUID_A}.jsonl`), pastaProjeto: path.basename(p.destino) } };
  expect((await planejarPromocao(p.d, filha)).motivo).toMatch(/mesma pasta de projeto/);
  expect(await confirmar(p.d, filha, p.ganchos)).toMatchObject({ ok: false, mensagem: expect.stringMatching(/mesma pasta de projeto/) });
  expect(p.chamadas).toEqual([]);
  await nadaMudou(p, antes);
});

test('a pasta de projeto do worktree novo que já tem a conversa recusa sem sobrescrever nada', async () => {
  const p = await preparar();
  await fs.mkdir(p.destino, { recursive: true });
  await fs.writeFile(path.join(p.destino, `${UUID_A}.jsonl`), 'outra versão\n');
  const antes = await retratos(p);
  const r = await confirmar(p.d, p.filha(), p.ganchos);
  expect(r).toMatchObject({ ok: false, mensagem: expect.stringMatching(/já tem esta conversa/) });
  expect(await fs.readFile(path.join(p.destino, `${UUID_A}.jsonl`), 'utf8')).toBe('outra versão\n');
  await nadaMudou(p, antes);
});

test('processo que não sai ou outro processo com a sessão: a promoção para antes de criar qualquer coisa', async () => {
  const p = await preparar();
  const antes = await retratos(p);
  const naoSai = await confirmar(p.d, p.filha(), { ...p.ganchos, encerrar: async () => false });
  expect(naoSai).toMatchObject({ ok: false, mensagem: expect.stringMatching(/não saiu/) });
  const outro = await confirmar(p.d, p.filha(), { ...p.ganchos, outroProcesso: async () => 'O processo 42 do Claude Code está com esta sessão aberta.' });
  expect(outro).toMatchObject({ ok: false, mensagem: expect.stringMatching(/processo 42/) });
  expect(p.registros.map((r) => r.resultado)).toEqual(['falhou', 'falhou']);
  await nadaMudou(p, antes);
});

test('falha ao gravar o estado desfaz a cópia, o worktree e a branch; a filha continua só lendo', async () => {
  const p = await preparar({ worktreeinclude: true });
  const antes = await retratos(p);
  p.estado.promover = async () => {
    throw new Error('disco cheio');
  };
  const r = await confirmar(p.d, p.filha(), p.ganchos);
  expect(r).toMatchObject({ ok: false, simulado: false });
  expect(r.mensagem).toMatch(/disco cheio/);
  expect(r.mensagem).toMatch(/continua só lendo/);
  await nadaMudou(p, antes);
  expect(p.registros).toEqual([expect.objectContaining({ acao: 'promover', resultado: 'falhou' })]);
  // A original continua lá, inteira.
  expect(await fs.readFile(p.arquivo, 'utf8')).toContain('Investigue os testes lentos');
});

test('a cópia que falha no meio da pasta irmã desfaz a cópia, o worktree e a branch', async () => {
  const p = await preparar();
  // Um arquivo que não dá para ler na pasta irmã: a cópia falha depois de criar a pasta de projeto, a pasta irmã
  // e o que veio antes dele ("subagents" vem antes de "z" na ordem da cópia).
  const trancado = path.join(path.dirname(p.arquivo), UUID_A, 'z.jsonl');
  await fs.writeFile(trancado, 'z\n');
  await fs.chmod(trancado, 0o000);
  const antes = await retratos(p);
  try {
    const r = await confirmar(p.d, p.filha(), p.ganchos);
    expect(r).toMatchObject({ ok: false });
    expect(r.mensagem).toMatch(/EACCES|permission/i);
    expect(r.mensagem).toMatch(/continua só lendo/);
  } finally {
    await fs.chmod(trancado, 0o600);
  }
  await nadaMudou(p, antes);
});

test('falha na cópia (a pasta de projetos não aceita pasta nova) desfaz o worktree e a branch', async () => {
  const p = await preparar();
  const antes = await retratos(p);
  // A pasta de projetos da conta não aceita pasta nova: a cópia falha depois de o worktree existir.
  await fs.chmod(path.join(p.conta.pasta, 'projects'), 0o500);
  try {
    const r = await confirmar(p.d, p.filha(), p.ganchos);
    expect(r).toMatchObject({ ok: false });
    expect(r.mensagem).toMatch(/continua só lendo/);
  } finally {
    await fs.chmod(path.join(p.conta.pasta, 'projects'), 0o700);
  }
  await nadaMudou(p, antes);
});

test('a branch que não sai com git branch -d fica, e a mensagem diz isso', async () => {
  const p = await preparar();
  p.estado.promover = async () => {
    // Um commit novo na branch da filha antes de a promoção terminar: a branch não pode sair sem -D.
    await fs.writeFile(path.join(p.novo, 'novo.txt'), 'novo\n');
    await git(p.novo, 'add', 'novo.txt');
    await rodar('git', ['-C', p.novo, '-c', 'user.name=Teste', '-c', 'user.email=teste@exemplo.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'commit novo']);
    throw new Error('falhou de propósito');
  };
  const r = await confirmar(p.d, p.filha(), p.ganchos);
  expect(r.ok).toBe(false);
  expect(r.mensagem).toContain(p.branch);
  expect(r.mensagem).toMatch(/ficou/);
  // Nada foi forçado: a branch com o commit novo continua lá.
  expect((await git(p.raiz, 'rev-parse', '--verify', '--quiet', `refs/heads/${p.branch}`)).codigo).toBe(0);
  expect(p.estado.obter(UUID_A).sdk).toMatchObject({ cwd: p.pai, leitura: true });
});

test('o desfazer só tira o que a promoção criou: a branch ou a pasta que outro criou no meio ficam', async () => {
  // Outro processo cria a branch logo antes de a promoção criá-la: a promoção para e não apaga a branch dele.
  const p = await preparar();
  const commitDoPai = await linha(p.pai, 'rev-parse', 'HEAD');
  const rodarComBranchAlheia: typeof rodar = async (cmd, args, o) => {
    if (args.includes('branch') && args.includes(p.branch) && !args.includes('-d')) await git(p.raiz, 'branch', p.branch, commitDoPai);
    return rodar(cmd, args, o);
  };
  const r1 = await confirmar({ ...p.d, rodar: rodarComBranchAlheia }, p.filha(), p.ganchos);
  expect(r1).toMatchObject({ ok: false, mensagem: expect.stringContaining(p.branch) });
  expect((await git(p.raiz, 'rev-parse', '--verify', '--quiet', `refs/heads/${p.branch}`)).codigo).toBe(0);
  expect(p.estado.obter(UUID_A).sdk).toMatchObject({ cwd: p.pai, leitura: true });

  // Outro processo cria a pasta do worktree logo antes: o worktree não nasce, a branch que a promoção criou sai,
  // e a pasta dele fica como estava.
  const q = await preparar();
  const rodarComPastaAlheia: typeof rodar = async (cmd, args, o) => {
    if (args.includes('worktree') && args.includes('add')) {
      await fs.mkdir(q.novo, { recursive: true });
      await fs.writeFile(path.join(q.novo, 'de-outro.txt'), 'não é da promoção\n');
    }
    return rodar(cmd, args, o);
  };
  const r2 = await confirmar({ ...q.d, rodar: rodarComPastaAlheia }, q.filha(), q.ganchos);
  expect(r2).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Não consegui criar o worktree/) });
  expect(await fs.readFile(path.join(q.novo, 'de-outro.txt'), 'utf8')).toBe('não é da promoção\n');
  expect((await git(q.raiz, 'rev-parse', '--verify', '--quiet', `refs/heads/${q.branch}`)).codigo).not.toBe(0);
  expect(q.estado.obter(UUID_A).sdk).toMatchObject({ cwd: q.pai, leitura: true });
});

test('o worktree que o git cria e depois sai com erro (hook post-checkout) também sai, e a mensagem diz a causa', async () => {
  const p = await preparar();
  const antes = await retratos(p);
  // Como o hook do Git LFS sem o git-lfs no PATH: sai com 2 depois do checkout, e o git mantém o worktree.
  const hooks = path.join(await pastaTemp(), 'hooks');
  await fs.mkdir(hooks);
  await fs.writeFile(path.join(hooks, 'post-checkout'), '#!/bin/sh\nprintf >&2 "\\n%s\\n\\n" "Este repositorio usa Git LFS, mas o git-lfs nao esta no PATH."\nexit 2\n', { mode: 0o755 });
  await git(p.raiz, 'config', 'core.hooksPath', hooks);
  const r = await confirmar(p.d, p.filha(), p.ganchos);
  expect(r).toMatchObject({ ok: false });
  expect(r.mensagem).toMatch(/git-lfs nao esta no PATH/);
  expect(r.mensagem).toMatch(/Nada ficou/);
  await nadaMudou(p, antes);
  // Sem o hook, a nova tentativa não para em "a pasta já existe".
  await git(p.raiz, 'config', '--unset', 'core.hooksPath');
  expect(await confirmar(p.d, p.filha(), p.ganchos)).toMatchObject({ ok: true });
});

test('a marca de promoção em andamento é gravada antes de criar qualquer coisa e sai quando a promoção termina', async () => {
  const p = await preparar();
  let naHora: unknown = 'não viu';
  const rodarEspiando: typeof rodar = async (cmd, args, o) => {
    if (args.includes('branch') && args.includes('--no-track')) naHora = p.estado.obter(UUID_A).promovendo;
    return rodar(cmd, args, o);
  };
  expect(await confirmar({ ...p.d, rodar: rodarEspiando }, p.filha(), p.ganchos)).toMatchObject({ ok: true });
  expect(naHora).toMatchObject({ branch: p.branch, caminho: p.novo, destinoPasta: p.destino, destinoExistia: false, raiz: p.raiz, pai: p.pai });
  expect(p.estado.obter(UUID_A).promovendo).toBeUndefined();
  // Na falha desfeita por inteiro, a marca também sai.
  const q = await preparar();
  q.estado.promover = async () => {
    throw new Error('disco cheio');
  };
  expect(await confirmar(q.d, q.filha(), q.ganchos)).toMatchObject({ ok: false });
  expect(q.estado.obter(UUID_A).promovendo).toBeUndefined();
});

test('o servidor que cai no meio da promoção: o plano acha o que ela deixou, e a confirmação tira isso antes de promover', async () => {
  const p = await preparar();
  await promocaoInterrompida(p);
  const plano = await planejarPromocao(p.d, p.filha());
  expect(plano).toMatchObject({ pode: true, branch: p.branch, worktree: p.novo });
  expect(plano.sobras.join('\n')).toContain(p.branch);
  expect(plano.sobras.join('\n')).toContain(p.novo);
  expect(plano.sobras.join('\n')).toContain(p.destino);
  expect(plano.passos[0]).toMatch(/interrompida/);
  const r = await confirmar(p.d, p.filha(), p.ganchos);
  expect(r).toMatchObject({ ok: true });
  expect(p.estado.obter(UUID_A).promovendo).toBeUndefined();
  expect(p.estado.obter(UUID_A).sdk).toMatchObject({ cwd: p.novo, proprio: true });
  // O temporário saiu, e a cópia é a da promoção nova, igual à original.
  expect((await fs.readdir(p.destino)).sort()).toEqual([UUID_A, `${UUID_A}.jsonl`].sort());
  expect(await fs.readFile(path.join(p.destino, `${UUID_A}.jsonl`), 'utf8')).toBe(await fs.readFile(p.arquivo, 'utf8'));
});

test('o que a promoção interrompida deixou e não é só dela fica, e o plano diz por quê', async () => {
  // A cópia ganhou conteúdo que a original não tem (a sessão rodou lá à mão depois da queda): não sai.
  const p = await preparar();
  await promocaoInterrompida(p);
  await fs.appendFile(path.join(p.destino, `${UUID_A}.jsonl`), '{"depois":true}\n');
  const plano = await planejarPromocao(p.d, p.filha());
  expect(plano.pode).toBe(false);
  expect(plano.motivo).toMatch(/conteúdo que a original não tem/);
  // A branch que ganhou commit novo não sai sem -D.
  const q = await preparar();
  await promocaoInterrompida(q);
  await commitEm(q.novo, 'novo.txt');
  const outro = await planejarPromocao(q.d, q.filha());
  expect(outro.pode).toBe(false);
  expect(outro.motivo).toMatch(/commit novo/);
  expect((await git(q.raiz, 'rev-parse', '--verify', '--quiet', `refs/heads/${q.branch}`)).codigo).toBe(0);
});

test('em modo simular só descreve: nada é encerrado, criado nem copiado', async () => {
  const p = await preparar();
  const antes = await retratos(p);
  const d = { ...p.d, simular: true };
  expect((await planejarPromocao(d, p.filha())).simulado).toBe(true);
  const r = await confirmar(d, p.filha(), p.ganchos);
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.passos.join('\n')).toContain(p.branch);
  expect(r.passos.join('\n')).toContain('resume');
  expect(p.chamadas).toEqual([]);
  expect(p.registros).toEqual([expect.objectContaining({ acao: 'promover', resultado: 'simulado', simulado: true })]);
  await nadaMudou(p, antes);
});

/** Uma conversa sintética numa pasta de projeto de uma conta temporária, com a pasta irmã. */
async function conversaSintetica() {
  const base = await pastaTemp();
  const projetos = path.join(base, 'conta', 'projects');
  const origem = path.join(projetos, '-a', `${UUID_A}.jsonl`);
  await fs.mkdir(path.join(path.dirname(origem), UUID_A, 'subagents'), { recursive: true });
  await fs.writeFile(origem, 'conversa\n');
  await fs.writeFile(path.join(path.dirname(origem), UUID_A, 'subagents', 'a.jsonl'), 'a\n');
  return { projetos, origem };
}

test('copiarSessaoNova que falha no meio da pasta irmã tira só o que criou, e o que já estava no destino fica', async () => {
  const { projetos, origem } = await conversaSintetica();
  const trancado = path.join(path.dirname(origem), UUID_A, 'z.jsonl');
  await fs.writeFile(trancado, 'z\n');
  await fs.chmod(trancado, 0o000);
  // Uma pasta de projeto que a cópia cria e outra que já existia, com outra conversa dentro.
  const nova = path.join(projetos, '-b');
  const existente = path.join(projetos, '-c');
  await fs.mkdir(existente);
  await fs.writeFile(path.join(existente, 'outra.jsonl'), 'outra\n');
  const antes = (await fs.readdir(projetos, { recursive: true })).sort();
  try {
    await expect(copiarSessaoNova({ origem, destinoPasta: nova })).rejects.toThrow(/EACCES|permission/i);
    await expect(copiarSessaoNova({ origem, destinoPasta: existente })).rejects.toThrow(/EACCES|permission/i);
  } finally {
    await fs.chmod(trancado, 0o600);
  }
  // Saíram a pasta irmã copiada pela metade e a pasta de projeto nova; a que existia ficou, com a outra conversa.
  expect((await fs.readdir(projetos, { recursive: true })).sort()).toEqual(antes);
  expect(await fs.readFile(path.join(existente, 'outra.jsonl'), 'utf8')).toBe('outra\n');
  expect(await fs.readFile(origem, 'utf8')).toBe('conversa\n');
});

test('copiarSessaoNova que falha ao pôr a transcrição no lugar não deixa temporário nem a pasta irmã', async () => {
  const { projetos, origem } = await conversaSintetica();
  const destino = path.join(projetos, '-b');
  const antes = (await fs.readdir(projetos, { recursive: true })).sort();
  // O `link` do temporário para o nome final falha: o temporário já existe e a pasta irmã já foi copiada.
  const espiao = vi.spyOn(fs, 'link').mockRejectedValueOnce(Object.assign(new Error('EIO: falha de disco'), { code: 'EIO' }));
  try {
    await expect(copiarSessaoNova({ origem, destinoPasta: destino })).rejects.toThrow(/EIO/);
    expect(espiao).toHaveBeenCalledTimes(1);
  } finally {
    espiao.mockRestore();
  }
  expect((await fs.readdir(projetos, { recursive: true })).sort()).toEqual(antes);
  expect(await fs.readFile(origem, 'utf8')).toBe('conversa\n');
});

test('copiarSessaoNova nunca sobrescreve e não segue link', async () => {
  const base = await pastaTemp();
  const origem = path.join(base, 'conta', 'projects', '-a', `${UUID_A}.jsonl`);
  await fs.mkdir(path.join(path.dirname(origem), UUID_A), { recursive: true });
  await fs.writeFile(origem, 'conversa\n');
  await fs.writeFile(path.join(path.dirname(origem), UUID_A, 'x.txt'), 'x\n');
  await fs.symlink('/etc/hosts', path.join(path.dirname(origem), UUID_A, 'link'));
  const destino = path.join(base, 'conta', 'projects', '-b');

  // Mesma pasta: recusa.
  await expect(copiarSessaoNova({ origem, destinoPasta: path.dirname(origem) })).rejects.toThrow(/mesma pasta/);
  // Destino com a pasta irmã: recusa sem tocar nela.
  await fs.mkdir(path.join(destino, UUID_A), { recursive: true });
  await fs.writeFile(path.join(destino, UUID_A, 'y.txt'), 'y\n');
  await expect(copiarSessaoNova({ origem, destinoPasta: destino })).rejects.toThrow(/já tem/);
  expect(await fs.readdir(destino, { recursive: true })).toEqual([UUID_A, `${UUID_A}/y.txt`]);
  await fs.rm(path.join(destino, UUID_A), { recursive: true });

  const r = await copiarSessaoNova({ origem, destinoPasta: destino });
  expect(r.criados.sort()).toEqual([path.join(destino, UUID_A), path.join(destino, `${UUID_A}.jsonl`)].sort());
  expect(r.pulados).toEqual([path.join(destino, UUID_A, 'link')]);
  expect((await fs.readdir(destino, { recursive: true })).sort()).toEqual([UUID_A, `${UUID_A}.jsonl`, `${UUID_A}/x.txt`].sort());
  expect((await fs.stat(path.join(destino, `${UUID_A}.jsonl`))).mtimeMs).toBeCloseTo((await fs.stat(origem)).mtimeMs, -1);
  // De novo: o destino já tem a conversa, e nada muda.
  await expect(copiarSessaoNova({ origem, destinoPasta: destino })).rejects.toThrow(/já tem/);
  expect(await fs.readFile(origem, 'utf8')).toBe('conversa\n');
});
