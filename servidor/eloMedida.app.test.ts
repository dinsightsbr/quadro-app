// O elo assunto ↔ issue e a medida da execução de ponta a ponta na aplicação. O SDK é de mentira
// (testes/sdkFalso.ts) e o git roda de verdade num repositório temporário; o `gh` é de mentira.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { confiarEm, escreverSessao, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';

const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.parar();
});

const passo = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  if (cmd === 'ps') return { codigo: 0, saida: '', erro: '' };
  if (cmd === 'gh' && args[0] === 'api' && args[1] === 'user') return { codigo: 0, saida: '{"login":"ana"}', erro: '' };
  if (cmd === 'gh' && args[0] === 'issue' && args[1] === 'view') {
    return args[2] === '12' ? { codigo: 0, saida: JSON.stringify({ number: 12, title: 'Tela de login some no Safari', body: 'Some mesmo.', state: 'OPEN', author: { login: 'fulana' } }), erro: '' } : { codigo: 1, saida: '', erro: 'Could not resolve to an issue' };
  }
  if (cmd === 'gh' && args[0] === 'issue' && args[1] === 'list') {
    return { codigo: 0, saida: JSON.stringify([{ number: 12, title: 'Tela de login some no Safari', url: 'https://github.com/acme/loja/issues/12', createdAt: '2026-12-01T10:00:00Z', labels: [{ name: 'bug' }] }]), erro: '' };
  }
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};

async function subir() {
  const base = await pastaTemp();
  const conta = path.join(base, 'conta-a');
  const isessions = path.join(base, 'iSessions');
  const dados = path.join(base, 'dados');
  for (const p of [path.join(base, '.claude', 'projects'), path.join(conta, 'projects'), isessions, dados]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(path.join(isessions, 'accounts.json'), JSON.stringify([{ id: 'A1', name: 'Pessoal', source: { local: { configDir: conta } } }]));
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  const fora = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(conta, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('oi', { origem: 'terminal' }), fora.assistente({ texto: 'Oi.' })] });
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_ISESSIONS: isessions, QUADRO_DADOS: dados, QUADRO_OCIOSA_MIN: '0' }, base);
  const app = await criarApp(cfg, { rodar, home: base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH } });
  apps.push(app);
  await app.ciclo();
  const cartao = (id: string) => app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === id);
  return { app, sdk, cartao, dados, repo };
}

test('o turno medido vai para o arquivo do assunto e o total aparece no cartão', async () => {
  const { app, sdk, cartao, dados } = await subir();
  const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'A1' });
  const id = r.assuntoId!;
  const c = sdk.consultas[0]!;
  c.emitir(inicio('claude-opus-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Vou olhar.' }]));
  c.emitir(resultado({ total_cost_usd: 0.12, modelUsage: { 'claude-opus-5-5': { inputTokens: 300, outputTokens: 40, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } } }));
  await passo();
  const medida = cartao(id)!.medida!;
  expect(medida).toMatchObject({ turnos: 1, custoUsd: 0.12, semCusto: 0, tokens: { entrada: 300, saida: 40 } });
  const arquivo = path.join(dados, 'medidas', `${id}.jsonl`);
  await passo();
  const linhas = (await fs.readFile(arquivo, 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as { tipo: string; conta: string; modelo: string });
  expect(linhas).toEqual([expect.objectContaining({ tipo: 'turno', conta: 'A1', modelo: 'claude-opus-5-5' })]);
  // Nada da medida vai para o estado.json.
  expect(await fs.readFile(path.join(dados, 'estado.json'), 'utf8')).not.toContain('custo');
});

test('campo "Issue": à mão; texto que não se lê é recusado; e volta ao automático', async () => {
  const { app, sdk, cartao } = await subir();
  const id = (await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'A1' })).assuntoId!;
  sdk.consultas[0]!.emitir(resultado());
  await passo();
  expect(cartao(id)!.issue ?? null).toBeNull();
  await app.definirIssue(id, '#12');
  expect(cartao(id)!.issue).toEqual({
    repo: 'acme/loja',
    numero: 12,
    url: 'https://github.com/acme/loja/issues/12',
    fonte: 'manual',
  });
  await expect(app.definirIssue(id, 'issue doze')).rejects.toThrow(/Não entendi a issue/);
  await app.definirIssue(id, undefined);
  expect(cartao(id)!.issue ?? null).toBeNull();
});

test('"Novo assunto" com uma issue do repositório: branch tipo/<n>-nome e o assunto já ligado a ela', async () => {
  const { app, cartao, repo } = await subir();
  // O primeiro pedido busca de fundo; a lista chega no seguinte.
  app.opcoesNovoAssunto();
  await expect.poll(() => app.opcoesNovoAssunto().issues?.['acme/loja']?.length).toBe(1);
  const opcoes = app.opcoesNovoAssunto();
  expect(opcoes.issues?.['acme/loja']?.map((i) => i.numero)).toEqual([12]);
  const r = await app.criarAssunto({ objetivo: 'Arrumar o login no Safari', repo: 'acme/loja', contaId: 'A1', issue: 12 });
  expect(r.ok).toBe(true);
  expect((await repo.git('branch', '--list', '--format=%(refname:short)', 'feat/12-*')).trim()).toBe('feat/12-tela-de-login-some-no-safari');
  expect(cartao(r.assuntoId!)!.issue).toMatchObject({ numero: 12, fonte: 'origem' });
  // Número que o Quadro não conhece: nada é criado.
  expect(await app.criarAssunto({ objetivo: 'x', repo: 'acme/loja', contaId: 'A1', issue: 404 })).toMatchObject({ ok: false });
});
