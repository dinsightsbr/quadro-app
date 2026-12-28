import { expect, test } from 'vitest';
import type { Gh } from './gh.ts';
import { agregarIssues, issuesParaNovoAssunto, diasDesde, faixaDeIdade, Issues, type ItemBruto } from './issues.ts';

const AGORA = Date.parse('2026-11-25T12:00:00.000Z');
const ha = (dias: number) => new Date(AGORA - dias * 86_400_000).toISOString();
const item = (tipo: 'issue' | 'pr', repo: string, numero: number, dias: number, rascunho = false): ItemBruto => ({
  tipo,
  numero,
  titulo: `${tipo} ${numero}`,
  url: `https://github.com/${repo}/${tipo === 'pr' ? 'pull' : 'issues'}/${numero}`,
  criadoEm: ha(dias),
  repo,
  rascunho,
});

test('faixas de idade', () => {
  expect([0, 7, 8, 30, 31, 90, 91, 400].map(faixaDeIdade)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
});

test('diasDesde conta dias inteiros', () => {
  expect(diasDesde(ha(0), AGORA)).toBe(0);
  expect(diasDesde(new Date(AGORA - 86_400_000 + 1000).toISOString(), AGORA)).toBe(0);
  expect(diasDesde(ha(1), AGORA)).toBe(1);
  expect(diasDesde(ha(45), AGORA)).toBe(45);
  expect(diasDesde(new Date(AGORA + 5000).toISOString(), AGORA)).toBe(0);
  expect(diasDesde('data ruim', AGORA)).toBe(0);
});

const BRUTOS = [
  item('issue', 'acme/loja', 1, 100),
  item('issue', 'acme/loja', 2, 3),
  item('issue', 'acme/loja', 3, 20),
  item('pr', 'acme/loja', 10, 40, true),
  item('issue', 'dono/notas', 5, 8),
  item('pr', 'dono/notas', 6, 200),
  item('pr', 'acme/api', 9, 1),
];

test('agrega por repositório: contagens, faixas, mais antigos e itens do mais velho para o mais novo', () => {
  const { repos } = agregarIssues(BRUTOS, AGORA, 'Dono');
  expect(repos.map((r) => r.nomeCompleto)).toEqual(['acme/loja', 'dono/notas', 'acme/api']);
  const loja = repos[0]!;
  expect(loja).toMatchObject({ nome: 'loja', dono: 'acme', pessoal: false, issues: 3, prs: 1, issueMaisAntiga: 100, prMaisAntigo: 40, temCheckout: false });
  expect(loja.faixasIssues).toEqual([1, 1, 0, 1]);
  expect(loja.faixasPrs).toEqual([0, 0, 1, 0]);
  expect(loja.itens.map((i) => i.numero)).toEqual([1, 10, 3, 2]);
  expect(loja.itens[1]).toMatchObject({ tipo: 'pr', rascunho: true, dias: 40 });
  expect(repos[1]).toMatchObject({ pessoal: true, issues: 1, prs: 1, issueMaisAntiga: 8, prMaisAntigo: 200 });
  expect(repos[2]).toMatchObject({ issues: 0, prs: 1, issueMaisAntiga: null, prMaisAntigo: 1 });
});

test('totais: abertos, repositórios, mais de 30 dias e o mais antigo de cada tipo', () => {
  const { totais } = agregarIssues(BRUTOS, AGORA, 'dono');
  expect(totais).toMatchObject({ issues: 4, prs: 3, issues30: 1, prs30: 2 });
  expect(totais.issueMaisAntiga).toMatchObject({ numero: 1, repo: 'acme/loja', dias: 100 });
  expect(totais.prMaisAntigo).toMatchObject({ numero: 6, repo: 'dono/notas', dias: 200 });
  expect(agregarIssues([], AGORA, 'dono').totais).toMatchObject({ issues: 0, prs: 0, issueMaisAntiga: null, prMaisAntigo: null });
});

function ghFalso(responder: (args: string[]) => unknown) {
  const chamadas: string[][] = [];
  const gh: Gh = {
    rodar: async () => ({ codigo: 1, saida: '', erro: 'não usado' }),
    json: async <T>(args: string[]) => {
      chamadas.push(args);
      const r = responder(args);
      return r instanceof Error ? { ok: false as const, erro: r.message } : { ok: true as const, dados: r as T };
    },
  };
  return { gh, chamadas };
}

const daLista = (repo: string, tipo: 'issues' | 'pull', numero: number, dias: number, extra = {}) => ({ number: numero, title: `item ${numero}`, url: `https://github.com/${repo}/${tipo}/${numero}`, createdAt: ha(dias), labels: [], ...extra });

function respostasPadrao(args: string[]): unknown {
  const chave = args.slice(0, 2).join(' ');
  if (chave === 'api user') return { login: 'dono' };
  const repo = args[args.indexOf('--repo') + 1];
  if (chave === 'issue list') return repo === 'acme/loja' ? [daLista('acme/loja', 'issues', 1, 50, { labels: [{ name: 'bug' }] }), daLista('acme/loja', 'issues', 2, 2)] : [daLista('dono/notas', 'issues', 5, 10)];
  if (chave === 'pr list') return repo === 'acme/loja' ? [daLista('acme/loja', 'pull', 7, 5, { isDraft: true })] : [];
  return new Error(`chamada inesperada: ${args.join(' ')}`);
}
const REPOS = ['dono/notas', 'acme/loja'];

test('busca só os repositórios com checkout nesta máquina, com cache de 5 minutos', async () => {
  const { gh, chamadas } = ghFalso(respostasPadrao);
  let agora = AGORA;
  let repos = REPOS;
  const issues = new Issues({ gh, agora: () => agora, repos: () => repos });
  const p = await issues.obter();
  expect(p.erro).toBeNull();
  expect(p.totais).toMatchObject({ issues: 3, prs: 1 });
  expect(p.repos.map((r) => [r.nomeCompleto, r.pessoal])).toEqual([['acme/loja', false], ['dono/notas', true]]);
  const loja = p.repos[0]!.itens;
  expect(loja.find((i) => i.tipo === 'pr')).toMatchObject({ numero: 7, rascunho: true });
  expect(loja.find((i) => i.numero === 1)!.rotulos).toEqual(['bug']);
  expect(loja.find((i) => i.numero === 2)!.rotulos).toBeUndefined();
  // Nada de busca por dono nem por organização: só os repositórios conhecidos.
  expect(chamadas).toEqual([
    ['api', 'user'],
    ['issue', 'list', '--repo', 'acme/loja', '--state', 'open', '--limit', '1000', '--json', 'number,title,createdAt,url,labels'],
    ['pr', 'list', '--repo', 'acme/loja', '--state', 'open', '--limit', '1000', '--json', 'number,title,createdAt,url,labels,isDraft'],
    ['issue', 'list', '--repo', 'dono/notas', '--state', 'open', '--limit', '1000', '--json', 'number,title,createdAt,url,labels'],
    ['pr', 'list', '--repo', 'dono/notas', '--state', 'open', '--limit', '1000', '--json', 'number,title,createdAt,url,labels,isDraft'],
  ]);
  agora += 4 * 60_000;
  await issues.obter();
  expect(chamadas).toHaveLength(5);
  agora += 2 * 60_000;
  await issues.obter();
  expect(chamadas).toHaveLength(10);
  await issues.obter(true);
  expect(chamadas).toHaveLength(15);
  // Um checkout que sai (ou entra) vale na hora, sem esperar o cache.
  repos = ['dono/notas'];
  expect((await issues.obter()).repos.map((r) => r.nomeCompleto)).toEqual(['dono/notas']);
});

test('sem repositório conhecido, o painel vem vazio e o gh não é chamado; nome que não é dono/nome fica de fora', async () => {
  const { gh, chamadas } = ghFalso(respostasPadrao);
  const p = await new Issues({ gh, agora: () => AGORA, repos: () => ['local:/tmp/x', '--flag/x', 'a/../b'] }).obter();
  expect(p).toMatchObject({ erro: null, repos: [] });
  expect(chamadas).toEqual([]);
});

test('duas consultas ao mesmo tempo fazem uma busca só', async () => {
  const { gh, chamadas } = ghFalso(respostasPadrao);
  const issues = new Issues({ gh, agora: () => AGORA, repos: () => REPOS });
  const [a, b] = await Promise.all([issues.obter(), issues.obter()]);
  expect(a).toBe(b);
  expect(chamadas).toHaveLength(5);
});

test('gh falhando devolve o painel com erro; um repositório que não se lê não apaga os outros', async () => {
  const semLogin = ghFalso(() => new Error('gh: To get started with GitHub CLI, please run: gh auth login'));
  const p = await new Issues({ gh: semLogin.gh, agora: () => AGORA, repos: () => REPOS }).obter();
  expect(p.erro).toMatch(/gh auth login/);
  expect(p.repos).toEqual([]);
  expect(p.totais.issues).toBe(0);

  // Falha depois de uma busca boa: os dados antigos continuam, com o erro.
  let falhar = false;
  const { gh } = ghFalso((args) => (falhar && args[1] === 'list' ? new Error('HTTP 403: API rate limit exceeded') : respostasPadrao(args)));
  const issues = new Issues({ gh, agora: () => AGORA, repos: () => REPOS });
  await issues.obter();
  falhar = true;
  const depois = await issues.obter(true);
  expect(depois.erro).toMatch(/rate limit/);
  expect(depois.totais.issues).toBe(3);

  // Só um deles: o outro aparece, e o erro diz qual. Issues desligadas no repositório não são erro.
  const parcial = ghFalso((args) => (args.includes('acme/loja') ? new Error('GraphQL: Could not resolve to a Repository') : respostasPadrao(args)));
  const meio = await new Issues({ gh: parcial.gh, agora: () => AGORA, repos: () => REPOS }).obter();
  expect(meio.erro).toMatch(/Não li acme\/loja/);
  expect(meio.repos.map((r) => r.nomeCompleto)).toEqual(['dono/notas']);
  const semIssues = ghFalso((args) => (args[0] === 'issue' ? new Error("the 'acme/loja' repository has disabled issues") : respostasPadrao(args)));
  expect(await new Issues({ gh: semIssues.gh, agora: () => AGORA, repos: () => REPOS }).obter()).toMatchObject({ erro: null, totais: { issues: 0, prs: 1 } });
});

test('as issues de "Novo assunto": só as abertas daquele repositório, da mais nova para a mais velha', async () => {
  const { gh } = ghFalso(respostasPadrao);
  const issues = new Issues({ gh, agora: () => AGORA, repos: () => REPOS });
  expect(issuesParaNovoAssunto(issues.atual(), 'acme/loja')).toEqual([]);
  await issues.obter();
  expect(issuesParaNovoAssunto(issues.atual(), 'Acme/Loja')).toEqual([{ numero: 2, titulo: 'item 2' }, { numero: 1, titulo: 'item 1' }]);
});
