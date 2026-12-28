import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { criarLeitorDeAmostras, usoDaConta } from './limites.ts';

test('sem fonte de limites o uso fica "sem dados" e sem folga; com fonte e sem amostra é só "sem leitura"', async () => {
  const arquivo = path.join(await pastaTemp(), 'history.jsonl');
  const leitor = criarLeitorDeAmostras(arquivo);
  expect((await leitor(['A1'])).temFonte).toBe(false);
  expect((await leitor(['A1'])).temFonte).toBe(false);
  expect(usoDaConta('A1', undefined, 0, false)).toMatchObject({ semDados: true, h5: null, semana: null });
  expect(usoDaConta('A1', undefined, 0).semDados).toBe(false);

  await fs.writeFile(
    arquivo,
    `${JSON.stringify({ accountId: 'A1', fetchedAt: '2026-11-26T10:00:00.000Z', windows: [{ id: '5h', utilization: 10 }, { id: '7d', utilization: 20 }] })}\n`,
  );
  const lidas = await leitor(['A1', 'B2']);
  expect(lidas.temFonte).toBe(true);
  expect(usoDaConta('A1', lidas.get('A1'), 0, lidas.temFonte)).toMatchObject({ h5: 10 });
  expect(usoDaConta('B2', lidas.get('B2'), 0, lidas.temFonte).semDados).toBe(false);
});
