import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../../testes/apoio.ts';
import { lerUltimasAmostras, type AmostraUso } from '../limites.ts';
import { amostraDoEvento, gravarAmostra } from './usoPorEvento.ts';

const AGORA = Date.parse('2026-12-01T17:10:00Z');
const ZERA_5H = 1796164800;
const ZERA_7D = 1796270400;
const iso = (s: number) => new Date(s * 1000).toISOString();

/** O formato real do evento, com valores de exemplo. */
const EVENTO = {
  type: 'rate_limit_event',
  rate_limit_info: {
    status: 'allowed',
    resetsAt: ZERA_5H,
    rateLimitType: 'five_hour',
    unifiedWindows: {
      five_hour: { utilization: 0, resetsAt: ZERA_5H, status: 'allowed' },
      seven_day: { utilization: 0.7, resetsAt: ZERA_7D, status: 'allowed' },
      seven_day_overage_included: { utilization: 0.58, resetsAt: ZERA_7D, status: 'allowed' },
    },
  },
};

test('o evento vira uma linha no formato do history.jsonl, com o id da conta', () => {
  expect(amostraDoEvento(EVENTO, 'trabalho', AGORA)).toEqual({
    accountId: 'trabalho',
    fetchedAt: '2026-12-01T17:10:00.000Z',
    windows: [
      { id: '5h', label: 'Sessão (5h)', utilization: 0, resetsAt: iso(ZERA_5H) },
      { id: '7d', label: 'Semanal · todos os modelos', utilization: 70, resetsAt: iso(ZERA_7D) },
    ],
  });
});

test('janela semanal de um modelo entra com o id do iSessions; o que não é evento de limite fica de fora', () => {
  const comModelo = { type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { seven_day: { utilization: 0.2, resetsAt: ZERA_7D }, seven_day_opus: { utilization: 0.456, resetsAt: ZERA_7D } } } };
  expect(amostraDoEvento(comModelo, 'pessoal', AGORA)!.windows.map((w) => [w.id, w.utilization])).toEqual([
    ['7d', 20],
    ['7d_opus', 45.6],
  ]);
  expect(amostraDoEvento({ type: 'result' }, 'pessoal', AGORA)).toBeNull();
  expect(amostraDoEvento(null, 'pessoal', AGORA)).toBeNull();
  expect(amostraDoEvento({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } }, 'pessoal', AGORA)).toBeNull();
  const ruim = { type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 7 }, seven_day: { utilization: 'x' } } } };
  expect(amostraDoEvento(ruim, 'pessoal', AGORA)).toBeNull();
});

test('gravar acrescenta uma linha por amostra, com permissão 0600, e o leitor do Quadro acha a mais nova', async () => {
  const arquivo = path.join(await pastaTemp(), 'dados', 'uso.jsonl');
  const a = amostraDoEvento(EVENTO, 'trabalho', AGORA)!;
  await gravarAmostra(arquivo, a);
  await gravarAmostra(arquivo, { ...a, fetchedAt: '2026-12-01T17:20:00.000Z' });
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
  expect((await fs.readFile(arquivo, 'utf8')).trim().split('\n')).toHaveLength(2);
  expect((await lerUltimasAmostras(arquivo, ['trabalho'])).get('trabalho')!.fetchedAt).toBe('2026-12-01T17:20:00.000Z');
});

test('o arquivo grande é podado e só o fim fica, em linhas inteiras', async () => {
  const arquivo = path.join(await pastaTemp(), 'uso.jsonl');
  const a = amostraDoEvento(EVENTO, 'trabalho', AGORA)!;
  for (let i = 0; i < 40; i += 1) await gravarAmostra(arquivo, { ...a, fetchedAt: new Date(AGORA + i * 60_000).toISOString() }, { maxBytes: 4000, manterBytes: 1000 });
  const linhas = (await fs.readFile(arquivo, 'utf8')).trim().split('\n');
  expect((await fs.stat(arquivo)).size).toBeLessThanOrEqual(4000 + 400);
  for (const l of linhas) expect((JSON.parse(l) as AmostraUso).accountId).toBe('trabalho');
  expect((JSON.parse(linhas.at(-1)!) as AmostraUso).fetchedAt).toBe(new Date(AGORA + 39 * 60_000).toISOString());
});
