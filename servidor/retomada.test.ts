import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { Conta } from '../compartilhado/tipos.ts';
import { escreverSessao, linhasDe, pastaTemp, sessaoSintetica, UUID_A } from '../testes/apoio.ts';
import { continuarEmOutraConta } from './acoes/continuar.ts';
import { criarApp } from './app.ts';
import { lerConfig } from './config.ts';
import { Estado } from './estado.ts';
import { nomeDaPastaDeProjeto, pastaDeRetomada } from './retomada.ts';
import { aplicarLinha, novoResumo } from './transcricao.ts';

test('o resumo guarda a pasta em que a sessão nasceu, além da última', () => {
  const s = sessaoSintetica({ cwd: '/repo' });
  const linhas: object[] = [s.usuario('comece')];
  s.ctx.cwd = '/repo/packages/api';
  linhas.push(s.assistente({ texto: 'Entrei na pasta da API.' }));
  const r = novoResumo({ arquivo: `/c/projects/-repo/${s.id}.jsonl`, sessionId: s.id, contaId: 'app', pastaProjeto: '-repo' });
  for (const l of linhasDe(linhas)) aplicarLinha(r, l);
  expect([r.cwdInicial, r.cwd]).toEqual(['/repo', '/repo/packages/api']);
  expect(pastaDeRetomada(r)).toBe('/repo');
});

test('pastaDeRetomada: a pasta cujo nome codificado é o da pasta de projeto da transcrição', () => {
  const r = (cwd: string | null, cwdInicial: string | null, pastaProjeto: string) => ({ cwd, cwdInicial, pastaProjeto });
  expect(nomeDaPastaDeProjeto('/Users/x/meu projeto/.claude/worktrees/fase_1')).toBe('-Users-x-meu-projeto--claude-worktrees-fase-1');
  expect(pastaDeRetomada(r('/repo', '/repo', '-repo'))).toBe('/repo');
  expect(pastaDeRetomada(r('/repo/packages/api', '/repo', '-repo'))).toBe('/repo'); // terminou numa subpasta
  expect(pastaDeRetomada(r('/repo/.claude/worktrees/x', '/repo', '-repo--claude-worktrees-x'))).toBe('/repo/.claude/worktrees/x'); // a última já é a do projeto
  expect(pastaDeRetomada(r('/outra', '/mais/uma', '-repo'))).toBe('/outra'); // nenhuma bate: fica a última, como antes
  expect(pastaDeRetomada(r(null, '/repo', '-repo'))).toBe('/repo');
  expect(pastaDeRetomada(r(null, null, '-repo'))).toBeNull();
});

/** Sessão que nasceu em `<base>/repo` e terminou em `<base>/repo/packages/api`; a transcrição fica na pasta de projeto da primeira. */
async function sessaoQueMudouDePasta() {
  const base = await pastaTemp();
  const nascida = path.join(base, 'repo');
  const ultima = path.join(nascida, 'packages', 'api');
  await fs.mkdir(ultima, { recursive: true });
  return { base, nascida, ultima, sub: nomeDaPastaDeProjeto(nascida) };
}

test('"Continuar em outra conta" copia para a pasta do projeto e retoma na pasta em que a sessão nasceu', async () => {
  const { base, nascida, ultima, sub } = await sessaoQueMudouDePasta();
  const conta = (id: string): Conta => ({ id, nome: `Conta ${id}`, sigla: id, cor: 'azul', pasta: path.join(base, `conta-${id.toLowerCase()}`), app: false });
  const sessao = { ...novoResumo({ arquivo: path.join(base, 'conta-a', 'projects', sub, `${UUID_A}.jsonl`), sessionId: UUID_A, contaId: 'A', pastaProjeto: sub }), cwd: ultima, cwdInicial: nascida };
  const r = await continuarEmOutraConta(
    { simular: true, estado: await Estado.abrir(path.join(base, 'dados', 'estado.json')), registrar: async () => {}, abrir: async (comando) => ({ simulado: true, comando }) },
    { assuntoId: UUID_A, sessao, contaOrigem: conta('A'), destino: conta('B'), emUso: { emUso: false, motivo: null } },
  );
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(r.comando).toBe(`cd '${nascida}' && CLAUDE_CONFIG_DIR='${path.join(base, 'conta-b')}' claude --resume ${UUID_A}`);
  expect(r.passos[0]).toContain(path.join(base, 'conta-b', 'projects', sub));
});

test('"Abrir no terminal" retoma na pasta em que a sessão nasceu', async () => {
  const { base, nascida, ultima, sub } = await sessaoQueMudouDePasta();
  const pastaApp = path.join(base, '.claude');
  const isessions = path.join(base, 'iSessions');
  await fs.mkdir(isessions, { recursive: true });
  await fs.writeFile(path.join(isessions, 'accounts.json'), '[]');
  const s = sessaoSintetica({ cwd: nascida, entrypoint: 'cli' });
  const linhas: object[] = [s.usuario('entre na pasta da API', { origem: 'terminal' })];
  s.ctx.cwd = ultima;
  linhas.push(s.assistente({ texto: 'Entrei.' }));
  await escreverSessao(pastaApp, { sub, id: s.id, linhas });
  const cfg = lerConfig({ QUADRO_PASTA_APP: pastaApp, QUADRO_ISESSIONS: isessions, QUADRO_DADOS: path.join(base, 'dados'), QUADRO_SIMULAR: '1' }, base);
  const app = await criarApp(cfg, { rodar: async (cmd) => (cmd === 'ps' ? { codigo: 0, saida: '', erro: '' } : { codigo: 128, saida: '', erro: 'fatal: não é um repositório git' }), home: base });
  try {
    await app.ciclo();
    const r = await app.abrirNoTerminal(s.id);
    expect(r).toMatchObject({ ok: true, simulado: true });
    expect(r.comando).toBe(`cd '${nascida}' && env -u CLAUDE_CONFIG_DIR claude --setting-sources user --strict-mcp-config --resume ${s.id}`);
    expect((await app.detalhe(s.id))!.acoes).toMatchObject({ podeRetomar: true, motivoRetomar: null });
    // Se a pasta em que nasceu some, não dá para retomar, mesmo com a última pasta ainda lá? Não: a última continua existindo dentro dela.
    await fs.rm(nascida, { recursive: true, force: true });
    expect((await app.detalhe(s.id))!.acoes).toMatchObject({ podeRetomar: false, motivoRetomar: `a pasta ${nascida} não existe mais` });
  } finally {
    await app.parar();
  }
});
