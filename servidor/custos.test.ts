import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { nomeDoModelo } from '../compartilhado/custos.ts';
import type { LinhaDeCusto, SomaDeCusto } from '../compartilhado/tipos.ts';
import { pastaTemp, UUID_A, UUID_B, UUID_C } from '../testes/apoio.ts';
import { exportarCsv, LeitorDeCustos, montarLivro, paraCsv, type ContextoDeCusto } from './custos.ts';

// Quarta, 2 de dezembro de 2026, meio-dia no fuso dos testes: a semana começa na segunda, 30/11; a anterior, em 23/11.
const AGORA = Date.parse('2026-12-02T15:00:00.000Z');
const SEGREDO = 'CONTEUDO-DA-CONVERSA-QUE-NUNCA-SAI';
const NOMES: Record<string, string> = { pessoal: 'Pessoal', trabalho: 'Trabalho' };
const ctx = (): ContextoDeCusto => ({
  maquina: 'Servidor',
  agora: AGORA,
  nomeDaConta: (id) => NOMES[id] ?? id,
  assunto: (id) =>
    id === UUID_A
      ? { titulo: 'Livro de custos', pai: null, issue: { repo: 'exemplo/loja', numero: 12, url: 'https://github.com/exemplo/loja/issues/12' } }
      : id === UUID_B
        ? { titulo: '=HYPERLINK("x")', pai: UUID_A, issue: null }
        : null,
});

const jsonl = (linhas: unknown[]) => `${linhas.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')}\n`;

const turno = (assunto: string, fim: string, custoUsd: number | null, conta: string, modelo: string, extra: object = {}) => ({
  v: 1,
  tipo: 'turno',
  assunto,
  inicio: new Date(Date.parse(fim) - 60_000).toISOString(),
  fim,
  ativoMs: 50_000,
  esperandoMs: 10_000,
  custoUsd,
  acumuladoUsd: custoUsd,
  tokens: custoUsd === null ? null : { entrada: 100, saida: 20, cacheLida: 1000, cacheCriada: 0 },
  tokensAcumulados: null,
  base: custoUsd === null ? null : 'zero',
  modelo,
  conta,
  ok: custoUsd !== null,
  ...extra,
});
const pergunta = (assunto: unknown, em: string, custoUsd: number | null, extra: object = {}) => ({ v: 1, tipo: 'pergunta-ao-lado', em, assunto, conta: 'pessoal', modelo: 'claude-opus-5-5', custoUsd, tokens: { entrada: 40, saida: 120, cacheLida: 0, cacheCriada: 0 }, tempoMs: 5000, ok: custoUsd !== null, pergunta: SEGREDO, ...extra });

/** As duas fontes sintéticas numa pasta temporária: as medidas das sessões e o livro das perguntas ao lado. */
async function fontes(): Promise<string> {
  const dados = path.join(await pastaTemp(), 'dados');
  await fs.mkdir(path.join(dados, 'medidas'), { recursive: true });
  await fs.mkdir(path.join(dados, 'perguntas-ao-lado'), { recursive: true });
  await fs.writeFile(
    path.join(dados, 'medidas', `${UUID_A}.jsonl`),
    jsonl([
      turno(UUID_A, '2026-12-01T13:00:00.000Z', 0.4, 'pessoal', 'claude-opus-5-5', { esforco: 'high' }),
      { v: 1, tipo: 'espera', assunto: UUID_A, inicio: '2026-12-01T13:00:00.000Z', fim: '2026-12-01T14:00:00.000Z', esperandoMs: 3_600_000, ate: 'mensagem' },
      turno(UUID_A, '2026-12-02T10:00:00.000Z', null, 'pessoal', 'claude-opus-5-5', { motivo: 'sessao-encerrada' }),
      '{"v":1,"tipo":"turno","assunto":"pela metade',
    ]),
  );
  await fs.writeFile(
    path.join(dados, 'medidas', `${UUID_B}.jsonl`),
    jsonl([turno(UUID_B, '2026-11-24T12:00:00.000Z', 1, 'trabalho', 'claude-sonnet-5-5'), turno(UUID_B, '2026-11-26T12:00:00.000Z', 2, 'trabalho', 'claude-sonnet-5-5')]),
  );
  await fs.writeFile(
    path.join(dados, 'perguntas-ao-lado', 'livro.jsonl'),
    jsonl([pergunta(UUID_A, '2026-12-01T15:00:00.000Z', 0.018), pergunta('../fora', '2026-12-01T15:00:00.000Z', 9), pergunta(UUID_A, 'sem data', 9), { em: '2026-12-01T15:00:00.000Z', custoUsd: 9 }]),
  );
  return dados;
}

const de = (somas: SomaDeCusto[], chave: string) => somas.find((s) => s.chave === chave);

test('uma linha por turno e por pergunta ao lado, sem o conteúdo das conversas; linha torta fica de fora', async () => {
  const { linhas, fontes: lidas } = await new LeitorDeCustos({ pastaDados: await fontes() }).ler(ctx());
  expect(lidas.map((f) => [f.fonte, f.estado, f.linhas])).toEqual([
    ['sessao', 'lida', 4],
    ['pergunta', 'lida', 1],
  ]);
  expect(linhas.map((l) => [l.papel, l.conta, l.custoUsd, l.esforco])).toEqual(
    expect.arrayContaining([
      ['sessao', 'Pessoal', 0.4, 'high'],
      ['sessao', 'Pessoal', null, null],
      ['filha', 'Trabalho', 1, null],
      ['pergunta', 'Pessoal', 0.018, null],
    ]),
  );
  expect(linhas.find((l) => l.papel === 'pergunta')).toMatchObject({ assunto: UUID_A, titulo: 'Pergunta ao lado: Livro de custos', issue: { repo: 'exemplo/loja', numero: 12 } });
  expect(JSON.stringify(linhas)).not.toContain(SEGREDO);
});

test('a soma por issue, conta, modelo, papel e modelo, dia e semana; desconhecido nunca vira 0', async () => {
  const c = ctx();
  const { linhas, fontes: lidas } = await new LeitorDeCustos({ pastaDados: await fontes() }).ler(c);
  const l = montarLivro(linhas, lidas, c);

  expect(l.total).toMatchObject({ execucoes: 5, custoUsd: 3.418, semCusto: 1 });
  expect(de(l.porIssue, 'exemplo/loja#12')).toMatchObject({ execucoes: 3, custoUsd: 0.418, semCusto: 1, link: 'https://github.com/exemplo/loja/issues/12', rotulo: 'loja#12' });
  expect(de(l.porIssue, '')).toMatchObject({ rotulo: '(sem issue)', execucoes: 2, custoUsd: 3 });
  expect(de(l.porConta, 'Pessoal')).toMatchObject({ execucoes: 3, custoUsd: 0.418, semCusto: 1 });
  expect(de(l.porConta, 'Trabalho')).toMatchObject({ custoUsd: 3, semCusto: 0 });
  expect(de(l.porModelo, 'Opus 5.5')).toMatchObject({ custoUsd: 0.418, semCusto: 1 });
  expect(de(l.porModelo, 'Sonnet 5.5')).toMatchObject({ custoUsd: 3 });
  expect(de(l.porPapelEModelo, 'sessao|Opus 5.5|high')).toMatchObject({ rotulo: 'Sessão do Quadro · Opus 5.5 · esforço high', custoUsd: 0.4 });
  // Um grupo só com custo desconhecido fica desconhecido, nunca 0.
  expect(de(l.porPapelEModelo, 'sessao|Opus 5.5|')).toMatchObject({ rotulo: 'Sessão do Quadro · Opus 5.5 · esforço ?', custoUsd: null, semCusto: 1 });

  // A semana (de segunda a domingo) contra a anterior, inteira e até o mesmo ponto.
  expect(l.semana).toMatchObject({ inicio: '2026-11-30', inicioAnterior: '2026-11-23' });
  expect(l.semana.atual).toMatchObject({ execucoes: 3, custoUsd: 0.418, semCusto: 1 });
  expect(l.semana.anterior).toMatchObject({ execucoes: 2, custoUsd: 3, semCusto: 0 });
  expect(l.semana.anteriorAteAgora).toMatchObject({ execucoes: 1, custoUsd: 1 });

  expect(l.porDia).toHaveLength(14);
  expect(l.porDia.at(-1)).toMatchObject({ chave: '2026-12-02', custoUsd: null, semCusto: 1 });
  expect(de(l.porDia, '2026-12-01')).toMatchObject({ custoUsd: 0.418, semCusto: 0 });
  expect(de(l.porDia, '2026-11-20')).toMatchObject({ execucoes: 0, custoUsd: null, semCusto: 0 });
  expect(l.porSemana).toHaveLength(8);
  expect(l.porSemana.at(-1)).toMatchObject({ chave: '2026-11-30', custoUsd: 0.418 });

  expect(l.maisCaros.map((s) => [s.rotulo, s.custoUsd, s.link])).toEqual([
    ['=HYPERLINK("x")', 3, null],
    ['loja#12', 0.418, 'https://github.com/exemplo/loja/issues/12'],
  ]);
  expect(l.linhas[0]!.em).toBe('2026-12-02T10:00:00.000Z');
  expect(l).toMatchObject({ versao: 1, maquina: 'Servidor', fuso: 'America/Sao_Paulo', totalDeLinhas: 5 });
});

test('issues de mesmo número em repositórios de mesmo nome, de donos diferentes, não se somam', () => {
  const linha = (repo: string): LinhaDeCusto => ({ fonte: 'sessao', em: '2026-12-01T12:00:00.000Z', maquina: 'x', conta: null, modelo: null, esforco: null, papel: 'sessao', issue: { repo, numero: 7, url: null }, assunto: null, execucao: null, titulo: 't', custoUsd: 1, tokens: null, tempoMs: null, ok: true });
  expect(montarLivro([linha('ana/loja'), linha('bia/loja')], [], ctx()).porIssue.map((s) => s.chave).sort()).toEqual(['ana/loja#7', 'bia/loja#7']);
});

test('sem a pasta das medidas, a fonte diz ausente, e o livro vazio não inventa custo', async () => {
  const nada = await new LeitorDeCustos({ pastaDados: await pastaTemp() }).ler(ctx());
  expect(nada.fontes.map((f) => [f.fonte, f.estado])).toEqual([['sessao', 'ausente']]);
  const zero = montarLivro([], nada.fontes, ctx());
  expect(zero.total).toMatchObject({ execucoes: 0, custoUsd: null, semCusto: 0 });
  expect(zero.maisCaros).toEqual([]);
});

test('o leitor lê do livro das perguntas só o que entrou depois da leitura anterior (arquivo só de acréscimo)', async () => {
  const dados = await fontes();
  const arquivo = path.join(dados, 'perguntas-ao-lado', 'livro.jsonl');
  const leitor = new LeitorDeCustos({ pastaDados: dados });
  const quantas = async () => (await leitor.ler(ctx())).linhas.filter((l) => l.papel === 'pergunta').length;
  expect(await quantas()).toBe(1);
  // A linha pela metade espera a quebra de linha; completa, entra.
  const nova = JSON.stringify(pergunta(UUID_A, '2026-12-02T12:00:00.000Z', 0.02));
  await fs.appendFile(arquivo, nova.slice(0, 40));
  expect(await quantas()).toBe(1);
  await fs.appendFile(arquivo, `${nova.slice(40)}\n`);
  expect(await quantas()).toBe(2);
  // Arquivo trocado por um menor: vale o de agora.
  await fs.writeFile(arquivo, `${nova}\n`);
  expect(await quantas()).toBe(1);
});

test('o CSV leva todas as linhas, o desconhecido em branco, e protege a planilha de fórmula', async () => {
  const { linhas } = await new LeitorDeCustos({ pastaDados: await fontes() }).ler(ctx());
  const csv = paraCsv(linhas);
  const [cabeca, ...corpo] = csv.trimEnd().split('\n');
  expect(cabeca).toBe('data,maquina,fonte,conta,modelo,esforco,papel,repo,issue,assunto,execucao,titulo,custo_usd,tokens_entrada,tokens_saida,tokens_cache_lida,tokens_cache_criada,tempo_s,ok');
  expect(corpo).toHaveLength(5);
  expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  const semCusto = corpo.find((l) => l.startsWith('2026-12-02T10'))!;
  expect(semCusto.split(',')[12]).toBe('');
  expect(csv).not.toContain(SEGREDO);
});

test('exportarCsv grava na pasta de dados (0600, pasta 0700) e nunca sobrescreve', async () => {
  const dados = await pastaTemp();
  const a = await exportarCsv(dados, [], AGORA);
  const b = await exportarCsv(dados, [], AGORA);
  expect(path.dirname(a)).toBe(path.join(dados, 'custos'));
  expect(path.basename(a)).toBe('custos-2026-12-02-120000.csv');
  expect(b).not.toBe(a);
  expect((await fs.stat(a)).mode & 0o777).toBe(0o600);
  expect((await fs.stat(path.join(dados, 'custos'))).mode & 0o777).toBe(0o700);
  expect(await fs.readFile(a, 'utf8')).toMatch(/^data,maquina,/);
});

test('nomeDoModelo junta os nomes do mesmo modelo', () => {
  expect(nomeDoModelo('claude-opus-5-5')).toBe('Opus 5.5');
  expect(nomeDoModelo('claude-opus-5-5-20261001')).toBe('Opus 5.5');
  expect(nomeDoModelo('claude-sonnet-5-5[1m]')).toBe('Sonnet 5.5');
  expect(nomeDoModelo('opus')).toBe('Opus');
  expect(nomeDoModelo('algum-outro')).toBe('algum-outro');
  expect(nomeDoModelo(null)).toBeNull();
});

// O `livroMontado` guarda o livro até uma fonte mudar (marca do arquivo) ou o contexto mudar (contas, assuntos, o dia). O
// resultado tem de ser o mesmo, em JSON, que montar do zero com um leitor novo.
test('livroMontado devolve o mesmo livro que montar do zero, também depois de cada fonte mudar', async () => {
  const dados = await fontes();
  const leitor = new LeitorDeCustos({ pastaDados: dados });
  let assuntoA = 'Livro de custos';
  let nomes: Record<string, string> = { ...NOMES };
  let agora = AGORA;
  const c = (): ContextoDeCusto => {
    const base = ctx();
    return {
      ...base,
      agora,
      nomeDaConta: (id) => nomes[id] ?? id,
      assunto: (id) => {
        const a = base.assunto(id);
        return a && id === UUID_A ? { ...a, titulo: assuntoA } : a;
      },
    };
  };
  const confere = async () => {
    const k = c();
    const zero = await new LeitorDeCustos({ pastaDados: dados }).ler(k);
    expect(JSON.stringify(await leitor.livroMontado(k))).toBe(JSON.stringify(montarLivro(zero.linhas, zero.fontes, k)));
    const { linhas, fontes: lidas } = await leitor.linhasGuardadas(k);
    expect(JSON.stringify({ linhas, fontes: lidas })).toBe(JSON.stringify(zero));
  };

  await confere();
  const m0 = leitor.montagens;
  await confere();
  expect(leitor.montagens).toBe(m0); // nada mudou: não monta de novo

  // O relógio anda no mesmo dia: só a hora do livro e a "semana anterior até este ponto" mudam, sem montar de novo.
  agora += 3 * 3_600_000;
  await confere();
  expect(leitor.montagens).toBe(m0);
  // Virou o dia: monta de novo.
  agora += 24 * 3_600_000;
  await confere();
  expect(leitor.montagens).toBe(m0 + 1);

  const livro = path.join(dados, 'perguntas-ao-lado', 'livro.jsonl');
  const mudancas: [string, () => Promise<unknown>][] = [
    ['um turno novo nas medidas', () => fs.appendFile(path.join(dados, 'medidas', `${UUID_B}.jsonl`), jsonl([turno(UUID_B, '2026-12-02T11:00:00.000Z', 0.25, 'trabalho', 'claude-haiku-5-5')]))],
    ['um assunto novo nas medidas', () => fs.writeFile(path.join(dados, 'medidas', `${UUID_C}.jsonl`), jsonl([turno(UUID_C, '2026-12-02T12:00:00.000Z', 0.5, 'pessoal', 'claude-opus-5-5')]))],
    ['um assunto que sai das medidas', () => fs.rm(path.join(dados, 'medidas', `${UUID_C}.jsonl`))],
    ['uma pergunta nova', () => fs.appendFile(livro, jsonl([pergunta(UUID_B, '2026-12-02T12:30:00.000Z', 0.03)]))],
    ['o livro das perguntas trocado por um menor', () => fs.writeFile(livro, jsonl([pergunta(UUID_A, '2026-12-02T12:30:00.000Z', 0.01)]))],
    ['sem livro das perguntas', () => fs.rm(livro)],
    ['o título de um assunto', async () => void (assuntoA = 'Título novo')],
    ['o nome de uma conta', async () => void (nomes = { ...nomes, pessoal: 'Pessoal nova' })],
  ];
  for (const [nome, mudar] of mudancas) {
    const antes = leitor.montagens;
    await mudar();
    // A marca é a data e o tamanho: a data anda para o arquivo regravado no mesmo milissegundo não passar despercebido.
    await new Promise((r) => setTimeout(r, 5));
    await confere().catch((e) => {
      throw new Error(`${nome}: ${(e as Error).message}`);
    });
    expect(leitor.montagens, nome).toBe(antes + 1);
    await confere();
    expect(leitor.montagens, `${nome} (de novo)`).toBe(antes + 1);
  }
});
