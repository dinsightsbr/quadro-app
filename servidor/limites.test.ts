import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import type { UsoConta } from '../compartilhado/tipos.ts';
import { pastaTemp } from '../testes/apoio.ts';
import { criarLeitorDeAmostras, criarLeitorDeUso, LEITURA_MAXIMA, lerUltimasAmostras, usoDaConta, type AmostraUso } from './limites.ts';

const AGORA = Date.parse('2026-11-25T19:00:00Z');

function amostra(accountId: string, h5: number, semana: number, o: { em?: string; zera5h?: string; fable?: number } = {}): AmostraUso {
  return {
    accountId,
    fetchedAt: o.em ?? '2026-11-25T18:56:12Z',
    windows: [
      { id: '5h', label: 'Sessão (5h)', utilization: h5, resetsAt: o.zera5h ?? '2026-11-25T21:10:00Z' },
      { id: '7d', label: 'Semanal · todos os modelos', utilization: semana, resetsAt: '2026-11-27T14:00:00Z' },
      ...(o.fable === undefined ? [] : [{ id: '7d_fable', label: 'Semanal · Fable', utilization: o.fable, resetsAt: '2026-11-27T14:00:00Z' }]),
    ],
  };
}

async function historico(linhas: (object | string)[]): Promise<string> {
  const arq = path.join(await pastaTemp(), 'history.jsonl');
  await fs.writeFile(arq, linhas.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n');
  return arq;
}

test('conta sem nenhuma amostra não faz ler o arquivo inteiro', async () => {
  const linhas: object[] = [];
  for (let i = 0; i < 60_000; i += 1) linhas.push(amostra('A', i % 100, (i * 7) % 100));
  const arq = await historico(linhas);
  expect((await fs.stat(arq)).size).toBeGreaterThan(2 * LEITURA_MAXIMA);
  const r = await lerUltimasAmostras(arq, ['A', 'conta-sem-amostra']);
  expect(r.get('A')!.windows[0]!.utilization).toBe(59_999 % 100);
  expect(r.has('conta-sem-amostra')).toBe(false);
  expect(r.leituraBytes).toBeGreaterThan(1_000_000); // procurou para trás…
  expect(r.leituraBytes).toBeLessThanOrEqual(LEITURA_MAXIMA); // …mas só até o limite
});

test('o leitor com memória só relê o arquivo quando ele muda ou a lista de contas muda', async () => {
  const arq = await historico([amostra('A', 10, 20), amostra('B', 30, 40)]);
  const ler = criarLeitorDeAmostras(arq);
  expect((await ler(['A', 'B'])).leituraBytes).toBeGreaterThan(0);
  const deNovo = await ler(['B', 'A']);
  expect(deNovo.leituraBytes).toBe(0);
  expect(deNovo.get('A')!.windows[0]!.utilization).toBe(10);
  await fs.appendFile(arq, `${JSON.stringify(amostra('A', 55, 20))}\n`);
  const depois = await ler(['A', 'B']);
  expect(depois.leituraBytes).toBeGreaterThan(0);
  expect(depois.get('A')!.windows[0]!.utilization).toBe(55);
  expect((await ler(['A', 'B', 'C'])).leituraBytes).toBeGreaterThan(0); // conta nova na lista
  expect((await criarLeitorDeAmostras(path.join(path.dirname(arq), 'nao-existe.jsonl'))(['A'])).size).toBe(0);
});

test('o history.jsonl que encolhe entre o stat e a leitura: só vale o que o read leu', async () => {
  // O iSessions pode podar o arquivo entre o stat e o read. O fim do buffer não lido não pode virar linha: aqui ele é
  // preenchido com uma amostra velha, que passaria por "a mais nova".
  const arq = await historico([amostra('A', 10, 20)]);
  const real = (await fs.stat(arq)).size;
  const abrir = fs.open.bind(fs);
  const velha = `\n${JSON.stringify(amostra('A', 99, 99))}\n`;
  const espiaAbrir = vi.spyOn(fs, 'open').mockImplementation(async (...args: Parameters<typeof fs.open>) => {
    const fh = await abrir(...args);
    const stat = fh.stat.bind(fh);
    return Object.assign(fh, { stat: async () => ({ ...(await stat()), size: real + 4000 }) }) as typeof fh;
  });
  const alocar = Buffer.allocUnsafe.bind(Buffer);
  const espiaAlocar = vi.spyOn(Buffer, 'allocUnsafe').mockImplementation((n: number) => (n > 1000 ? Buffer.alloc(n, velha) : alocar(n)));
  try {
    const r = await lerUltimasAmostras(arq, ['A']);
    expect(r.get('A')!.windows[0]!.utilization).toBe(10);
  } finally {
    espiaAbrir.mockRestore();
    espiaAlocar.mockRestore();
  }
});

test('pega a última amostra de cada conta sem ler o arquivo inteiro', async () => {
  const linhas: object[] = [];
  for (let i = 0; i < 6000; i += 1) linhas.push(amostra(i % 2 ? 'A' : 'B', i % 100, (i * 7) % 100));
  linhas.push(amostra('A', 41, 64), amostra('B', 12, 58));
  const arq = await historico(linhas);
  expect((await fs.stat(arq)).size).toBeGreaterThan(1_000_000);
  const r = await lerUltimasAmostras(arq, ['A', 'B']);
  expect(r.get('A')!.windows[0]!.utilization).toBe(41);
  expect(r.get('B')!.windows[1]!.utilization).toBe(58);
  expect(r.leituraBytes).toBeLessThan(200_000);
});

test('conta que só aparece no começo do arquivo ainda é achada', async () => {
  const linhas: object[] = [amostra('RARA', 5, 6)];
  for (let i = 0; i < 2000; i += 1) linhas.push(amostra('A', 10, 20));
  const r = await lerUltimasAmostras(await historico(linhas), ['A', 'RARA']);
  expect(r.get('RARA')!.windows[0]!.utilization).toBe(5);
});

test('linha quebrada no meio do arquivo e arquivo que não existe não derrubam a leitura', async () => {
  const r = await lerUltimasAmostras(await historico([amostra('A', 1, 2), '{ quebrada', 'null', '[]', amostra('A', 30, 40)]), ['A']);
  expect(r.get('A')!.windows[0]!.utilization).toBe(30);
  expect((await lerUltimasAmostras('/caminho/que/nao/existe.jsonl', ['A'])).size).toBe(0);
});

test('usoDaConta lê 5 h, semana e as janelas por modelo; com a janela ou a semana cheia, não há folga', () => {
  const u = usoDaConta('A', amostra('A', 41.4, 64, { fable: 100 }), AGORA);
  expect(u).toEqual<UsoConta>({
    contaId: 'A',
    lidoEm: '2026-11-25T18:56:12Z',
    h5: 41,
    semana: 64,
    h5ZeraEm: '2026-11-25T21:10:00Z',
    semanaZeraEm: '2026-11-27T14:00:00Z',
    outras: [{ rotulo: 'Semanal · Fable', uso: 100 }],
  });
});

test('o leitor de uso junta o history.jsonl do iSessions e o uso.jsonl do Quadro e fica com a amostra mais nova', async () => {
  const historia = await historico([amostra('A', 10, 20, { em: '2026-11-25T18:00:00Z' }), amostra('B', 30, 40, { em: '2026-11-25T18:50:00Z' })]);
  const uso = path.join(path.dirname(historia), 'uso.jsonl');
  await fs.writeFile(uso, `${JSON.stringify(amostra('A', 11, 21, { em: '2026-11-25T18:30:00Z' }))}\n${JSON.stringify(amostra('B', 31, 41, { em: '2026-11-25T18:10:00Z' }))}\n`);
  const ler = criarLeitorDeUso([historia, uso]);
  const r = await ler(['A', 'B', 'C']);
  expect(r.temFonte).toBe(true);
  expect(r.get('A')!.windows[0]!.utilization).toBe(11);
  expect(r.get('B')!.windows[0]!.utilization).toBe(30);
  expect(r.has('C')).toBe(false);
  // Só o uso.jsonl (máquina sem iSessions): ainda há fonte.
  const soQuadro = await criarLeitorDeUso([path.join(path.dirname(historia), 'nao-existe.jsonl'), uso])(['A']);
  expect(soQuadro.temFonte).toBe(true);
  expect((await criarLeitorDeUso([path.join(path.dirname(historia), 'x.jsonl'), path.join(path.dirname(historia), 'y.jsonl')])(['A'])).temFonte).toBe(false);
});

test('conta sem amostra fica com uso nulo', () => {
  const u = usoDaConta('A', undefined, AGORA);
  expect(u).toMatchObject({ contaId: 'A', lidoEm: null, h5: null, semana: null, outras: [] });
});

test('janela que já zerou conta como 0', () => {
  const u = usoDaConta('A', amostra('A', 100, 47, { zera5h: '2026-11-25T18:30:00Z' }), AGORA);
  expect(u.h5).toBe(0);
  expect(u.semana).toBe(47);
});
