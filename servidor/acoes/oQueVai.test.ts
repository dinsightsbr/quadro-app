// A lista do que "Passar" leva ao remoto, com git de verdade num repositório temporário. O "remoto" é só a referência
// `refs/remotes/origin/*`: nada é enviado.

import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { criarWorktree, repoGit } from '../../testes/apoio.ts';
import { rodar } from '../exec.ts';
import { lerOQueVai, lerOQueVaiDeFora } from './oQueVai.ts';

async function assunto(o: { semRemoto?: boolean } = {}) {
  const repo = await repoGit();
  await fs.writeFile(path.join(repo.raiz, 'config.json'), '{}');
  await fs.writeFile(path.join(repo.raiz, '.gitignore'), '.claude/\n*.log\n');
  await repo.git('add', '-A');
  await repo.git('commit', '-q', '-m', 'dois');
  if (!o.semRemoto) await repo.git('update-ref', 'refs/remotes/origin/main', 'main');
  const cwd = await criarWorktree(repo, 'x', 'assunto/x');
  const env = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = async (...args: string[]) => {
    const r = await rodar('git', ['-C', cwd, ...args], { env });
    if (r.codigo !== 0) throw new Error(r.erro);
    return r.saida.trim();
  };
  const escrever = async (nome: string, texto: string) => {
    await fs.mkdir(path.dirname(path.join(cwd, nome)), { recursive: true });
    await fs.writeFile(path.join(cwd, nome), texto);
  };
  const commitar = async (titulo: string) => (await git('add', '-A'), await git('commit', '-q', '--allow-empty', '-m', titulo));
  const ler = () => lerOQueVai((...args) => rodar('git', ['-C', cwd, '--no-replace-objects', ...args], { env }), cwd, 'assunto/x');
  const lista = async () => {
    const r = await ler();
    if (!r.ok) throw new Error(r.mensagem);
    return { arquivos: r.vai.arquivos.map((a) => `${a.situacao} ${a.caminho}`), commits: r.vai.commits.map((c) => c.titulo), assinatura: r.vai.assinatura, semBase: r.vai.semBase === true };
  };
  return { repo, cwd, git, escrever, commitar, ler, lista };
}

test('commits, mudança em arquivo rastreado, novos, apagados e o que entrou e saiu no meio', async () => {
  const a = await assunto();
  expect(await a.lista()).toMatchObject({ arquivos: [], commits: [], semBase: false });
  await a.escrever('src/novo.ts', '1');
  await a.escrever('de-passagem.txt', '1');
  await a.commitar('primeiro');
  await fs.rm(path.join(a.cwd, 'de-passagem.txt'));
  await a.commitar('tira o que sobrou');
  await a.escrever('config.json', '{"apiKey":"x"}');
  await a.escrever('solto com\nquebra.txt', 'x');
  await a.escrever('ignorado.log', 'x');
  await fs.rm(path.join(a.cwd, 'LEIA.md'));
  expect(await a.lista()).toMatchObject({
    arquivos: ['apagado LEIA.md', 'mudou config.json', 'passou de-passagem.txt', 'novo solto com\nquebra.txt', 'novo src/novo.ts'],
    commits: ['tira o que sobrou', 'primeiro'],
  });
  // O que o remoto já tem desta branch deixa de contar.
  await a.git('update-ref', 'refs/remotes/origin/assunto/x', 'HEAD');
  expect(await a.lista()).toMatchObject({ arquivos: ['apagado LEIA.md', 'mudou config.json', 'novo solto com\nquebra.txt'], commits: [] });
});

test('a assinatura muda com o conteúdo, a permissão, o commit e a branch, e não muda com o `git add`', async () => {
  const a = await assunto();
  await a.escrever('config.json', '{"a":1}');
  await a.escrever('novo.sh', 'x');
  const vistas = [(await a.lista()).assinatura];
  const outra = async () => {
    const { assinatura } = await a.lista();
    expect(vistas).not.toContain(assinatura);
    vistas.push(assinatura);
  };
  await a.git('add', '-A');
  expect((await a.lista()).assinatura).toBe(vistas[0]);
  await a.git('reset', '-q');
  await a.escrever('config.json', '{"a":2}');
  await outra();
  await fs.chmod(path.join(a.cwd, 'novo.sh'), 0o755);
  await outra();
  await a.git('commit', '-q', '--allow-empty', '-m', 'vazio');
  await outra();
});

test('segredo num commit do meio, num merge ou na pasta recusa; só apagar o que o remoto já tem, não', async () => {
  const a = await assunto();
  await a.escrever('.env', 'S=1');
  expect(await a.ler()).toMatchObject({ ok: false, mensagem: expect.stringMatching(/\.env\..*\.gitignore/) });
  await a.commitar('sem querer');
  expect(await a.ler()).toMatchObject({ ok: false, mensagem: expect.stringMatching(/\.env\..*git rebase/) });
  await fs.rm(path.join(a.cwd, '.env'));
  await a.commitar('tira');
  expect(await a.ler()).toMatchObject({ ok: false, mensagem: expect.stringMatching(/\.env\..*git rebase/) });

  // O arquivo posto no próprio commit de merge não aparece num `git log` comum.
  const b = await assunto();
  await b.git('checkout', '-q', '-b', 'lado');
  await b.escrever('lado.ts', '1');
  await b.commitar('lado');
  await b.git('checkout', '-q', 'assunto/x');
  await b.git('merge', '-q', '--no-ff', '--no-commit', 'lado');
  expect(await b.ler()).toMatchObject({ ok: false, mensagem: expect.stringMatching(/merge parado no meio/) });
  await b.escrever('chaves/loja.pem', 'x');
  await b.commitar('junta');
  await b.git('rm', '-q', 'chaves/loja.pem');
  await b.commitar('tira');
  expect(await b.ler()).toMatchObject({ ok: false, mensagem: expect.stringContaining('chaves/loja.pem') });

  const c = await assunto();
  await c.escrever('.npmrc', 'x');
  await c.commitar('já está lá');
  await c.git('update-ref', 'refs/remotes/origin/assunto/x', 'HEAD');
  await c.git('rm', '-q', '--cached', '.npmrc');
  await fs.appendFile(path.join(c.cwd, '.gitignore'), '.npmrc\n');
  expect(await c.lista()).toMatchObject({ arquivos: ['mudou .gitignore', 'apagado .npmrc'] });
});

test('sem saber o que o remoto tem, tudo conta como novo; objeto trocado por `git replace` não esconde nada', async () => {
  const a = await assunto({ semRemoto: true });
  await a.commitar('meu');
  expect(await a.lista()).toEqual({ arquivos: ['novo .gitignore', 'novo LEIA.md', 'novo config.json'], commits: ['meu', 'dois', 'início'], assinatura: expect.any(String), semBase: true });

  const b = await assunto();
  const antes = await b.git('rev-parse', 'HEAD');
  await b.escrever('.env', 'S=1');
  await b.commitar('com segredo');
  const ruim = await b.git('rev-parse', 'HEAD');
  const limpo = await b.git('commit-tree', '-p', antes, '-m', 'nada demais', `${antes}^{tree}`);
  await b.git('replace', ruim, limpo);
  await b.git('reset', '-q', '--hard');
  expect(await b.ler()).toMatchObject({ ok: false, mensagem: expect.stringContaining('.env') });
});

test('o que vem de outra máquina só serve com a forma certa', () => {
  const bom = { arquivos: [{ caminho: 'a', situacao: 'novo', extra: 1 }], commits: [{ commit: 'c', titulo: 't' }], assinatura: 'a'.repeat(32) };
  expect(lerOQueVaiDeFora(bom)).toEqual({ arquivos: [{ caminho: 'a', situacao: 'novo' }], commits: [{ commit: 'c', titulo: 't' }], assinatura: 'a'.repeat(32) });
  for (const ruim of [undefined, null, {}, { ...bom, assinatura: 'x' }, { ...bom, arquivos: [{ caminho: 1, situacao: 'novo' }] }, { ...bom, arquivos: [{ caminho: 'a', situacao: 'outro' }] }, { ...bom, commits: null }]) expect(lerOQueVaiDeFora(ruim)).toBeNull();
});
