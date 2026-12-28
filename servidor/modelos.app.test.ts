// A lista de modelos que vem do Claude Code, de ponta a ponta na aplicação: a leitura de carona na sessão que a pessoa
// abriu, a guarda por conta e o arquivo, o que o "Novo assunto" e o detalhe levam, e a conferência do modelo pedido. O
// SDK é de mentira (testes/sdkFalso.ts) e a lista é sintética (testes/modelosDoSdk.ts).

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { confiarEm, escreverSessao, esperarAte, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { LISTA_COM_NOVO, LISTA_REAL } from '../testes/modelosDoSdk.ts';
import { sdkFalso, type LeituraFalsa } from '../testes/sdkFalso.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';

const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.parar();
});

const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};

type Base = { base: string; dados: string; arquivo: string };

async function preparar(): Promise<Base> {
  const base = await pastaTemp();
  const contaA = path.join(base, 'conta-a');
  const contaB = path.join(base, 'conta-b');
  const isessions = path.join(base, 'iSessions');
  for (const p of [path.join(base, '.claude', 'projects'), path.join(contaA, 'projects'), path.join(contaB, 'projects'), isessions]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(
    path.join(isessions, 'accounts.json'),
    JSON.stringify([
      { id: 'A1', name: 'Pessoal', source: { local: { configDir: contaA } } },
      { id: 'B2', name: 'Trabalho', source: { local: { configDir: contaB } } },
    ]),
  );
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  const fora = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(contaA, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  const dados = path.join(base, 'dados');
  return { base, dados, arquivo: path.join(dados, 'cache', 'modelos.json') };
}

async function subir(b: Base, o: { simular?: boolean; modelos?: LeituraFalsa | null } = {}) {
  const sdk = sdkFalso({ modelos: o.modelos ?? null });
  const cfg = lerConfig({ QUADRO_SIMULAR: o.simular ? '1' : '', QUADRO_ISESSIONS: path.join(b.base, 'iSessions'), QUADRO_DADOS: b.dados, QUADRO_OCIOSA_MIN: '0' }, b.base);
  const app = await criarApp(cfg, { rodar, home: b.base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH } });
  apps.push(app);
  await app.ciclo();
  return { app, sdk };
}

const ids = (m: { modelos: { id: string }[] } | undefined) => m?.modelos.map((x) => x.id);

test('sem leitura nenhuma a API não manda lista (a tela usa a reserva); a sessão que abre traz a da conta, sem mudar código', async () => {
  const b = await preparar();
  const { app, sdk } = await subir(b, { modelos: { modelos: LISTA_COM_NOVO, versao: '2.1.117' } });
  expect(app.opcoesNovoAssunto().modelos).toBeUndefined();
  expect(sdk.consultas).toHaveLength(0); // ler as opções não abre sessão para ler a lista

  const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2' });
  expect(r).toMatchObject({ ok: true, simulado: false });
  const m = await esperarAte(() => app.opcoesNovoAssunto().modelos, { descricao: 'a lista de modelos da conta chegar às opções' });
  // A conta que abriu a sessão tem a lista dela, com o modelo novo que nenhum código do Quadro conhece.
  expect(ids(m.B2)).toEqual(['claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-6', 'claude-fable-5-1', 'claude-haiku-4-5-20251001', 'claude-sonnet-5', 'claude-opus-5']);
  expect(m.B2).toMatchObject({ versao: '2.1.117', padrao: { id: 'claude-opus-5-5', nome: 'Opus 5.5' } });
  expect(m.B2!.deOutraConta).toBeUndefined();
  expect(Date.parse(m.B2!.lidoEm)).toBeGreaterThan(Date.now() - 60_000);
  // A outra conta ainda não abriu sessão: vale a leitura mais recente desta máquina, marcada.
  expect(m.A1).toMatchObject({ deOutraConta: true, versao: '2.1.117' });
  expect(ids(m.A1)).toEqual(ids(m.B2));
  // Uma leitura por sessão aberta, e só na sessão da pessoa.
  expect(sdk.consultas).toHaveLength(1);
  expect(sdk.consultas[0]!.leiturasDeModelos).toBe(1);
  // O detalhe do assunto leva a lista da conta dele.
  const d = (await app.detalhe(r.assuntoId!))!;
  expect(ids(d.sessao!.modelos)).toEqual(ids(m.B2));
  expect(d.sessao!.modelos!.deOutraConta).toBeUndefined();
});

test('a leitura fica no arquivo da pasta de dados (0600) e vale na partida seguinte; a que falha depois não a apaga', async () => {
  const b = await preparar();
  const um = await subir(b, { modelos: { modelos: LISTA_REAL, versao: '2.1.117' } });
  await um.app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2' });
  await esperarAte(() => um.app.opcoesNovoAssunto().modelos, { descricao: 'a lista chegar' });
  await um.app.parar();
  apps.length = 0;
  expect((await fs.stat(b.arquivo)).mode & 0o777).toBe(0o600);
  const gravado = JSON.parse(await fs.readFile(b.arquivo, 'utf8')) as { contas: Record<string, unknown> };
  expect(Object.keys(gravado.contas)).toEqual(['B2']);
  // Nada da conta além do id dela: nem pasta, nem nome, nem credencial.
  expect(await fs.readFile(b.arquivo, 'utf8')).not.toMatch(/conta-b|Trabalho|token|sk-ant/i);

  // Reiniciado, sem sessão aberta: a lista vem do arquivo. A sessão seguinte, cuja leitura falha, não a apaga.
  const dois = await subir(b, { modelos: null });
  expect(ids(dois.app.opcoesNovoAssunto().modelos?.B2)).toContain('claude-fable-5-2');
  const r = await dois.app.criarAssunto({ objetivo: 'Outro assunto', repo: 'acme/loja', contaId: 'B2' });
  expect(r.ok).toBe(true);
  await esperarAte(() => dois.sdk.consultas[0]?.leiturasDeModelos === 1, { descricao: 'a leitura ser tentada' });
  expect(dois.app.opcoesNovoAssunto().modelos?.B2).toMatchObject({ versao: '2.1.117' });
  expect(dois.sdk.consultas[0]!.enviadas).toEqual(['Outro assunto']);
});

test('arquivo ilegível vale como "sem leitura": o servidor sobe, e a tela fica com a reserva', async () => {
  const b = await preparar();
  await fs.mkdir(path.dirname(b.arquivo), { recursive: true });
  await fs.writeFile(b.arquivo, '{"contas": {"B2": {"modelos": [{"id": "claude-opus-5-5", "nome": "Opus 5.5"}], "lidoEm": ');
  const { app } = await subir(b);
  expect(app.opcoesNovoAssunto().modelos).toBeUndefined();
});

test('a lista ruim que o Claude Code mandar não entra, e a sessão abre do mesmo jeito', async () => {
  const b = await preparar();
  const { app, sdk } = await subir(b, { modelos: { modelos: [{ value: '$(curl x)', displayName: '<img src=x>' }, { value: 7 }], versao: '2.1.117' } });
  const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2' });
  expect(r.ok).toBe(true);
  await esperarAte(() => sdk.consultas[0]?.leiturasDeModelos === 1, { descricao: 'a leitura acontecer' });
  await new Promise((ok) => setTimeout(ok, 20));
  expect(app.opcoesNovoAssunto().modelos).toBeUndefined();
  expect((await app.detalhe(r.assuntoId!))!.sessao!.modelos).toBeUndefined();
});

test('em simular nada abre, nada é lido e nada é gravado', async () => {
  const b = await preparar();
  const { app, sdk } = await subir(b, { simular: true, modelos: { modelos: LISTA_REAL, versao: '2.1.117' } });
  const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2' });
  expect(r).toMatchObject({ ok: true, simulado: true });
  expect(sdk.consultas).toHaveLength(0);
  expect(app.opcoesNovoAssunto().modelos).toBeUndefined();
  await expect(fs.stat(b.arquivo)).rejects.toThrow();
});

test('a conferência do modelo pedido não afrouxou: só a forma de id de modelo de sempre vira modelo da sessão', async () => {
  const b = await preparar();
  const { app, sdk } = await subir(b, { modelos: { modelos: LISTA_COM_NOVO, versao: '2.1.117' } });
  for (const ruim of ['opus --dangerously-skip-permissions', 'claude-opus-5-6; rm -rf ~', '$(id)', 'a'.repeat(81), 'modelo\nnovo']) {
    const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2', modelo: ruim });
    expect(r, ruim).toMatchObject({ ok: false });
    expect(r.mensagem).toMatch(/modelo inválido/i);
  }
  expect(sdk.consultas).toHaveLength(0);
  // O id exato de um modelo da lista lida (o novo, que o código não conhece) vai como veio.
  const r = await app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'B2', modelo: 'claude-opus-5-6' });
  expect(r.ok).toBe(true);
  expect(sdk.consultas[0]!.opcoes.modelo).toBe('claude-opus-5-6');
  const id = r.assuntoId!;
  await expect(app.configurarSessao(id, { modelo: 'opus; rm' })).rejects.toThrow(/modelo inválido/);
  await app.configurarSessao(id, { modelo: 'claude-fable-5-1' });
  expect(sdk.consultas[0]!.modelos).toEqual(['claude-fable-5-1']);
  expect((await app.detalhe(id))!.sessao).toMatchObject({ modelo: 'claude-fable-5-1' });
});
