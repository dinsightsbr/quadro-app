// O apoio comum dos testes: esperar a condição (nunca o tempo) e a limpeza que aguenta quem ainda grava.

import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { apagarPasta, esperarAte, pastaTemp } from './apoio.ts';

test('esperarAte devolve o primeiro valor verdadeiro da condição', async () => {
  let n = 0;
  const v = await esperarAte(() => (++n >= 3 ? `pronto ${n}` : null), { intervaloMs: 1 });
  expect(v).toBe('pronto 3');
});

test('esperarAte aceita condição assíncrona', async () => {
  let n = 0;
  expect(await esperarAte(async () => ++n === 2, { intervaloMs: 1 })).toBe(true);
});

test('esperarAte falha com a descrição quando o prazo passa (nunca segue em silêncio)', async () => {
  await expect(esperarAte(() => false, { prazoMs: 30, intervaloMs: 5, descricao: 'a rodada terminar' })).rejects.toThrow(/a rodada terminar/);
});

test('esperarAte repassa o último erro da condição quando o prazo passa', async () => {
  await expect(
    esperarAte(
      () => {
        throw new Error('ainda não');
      },
      { prazoMs: 30, intervaloMs: 5 },
    ),
  ).rejects.toThrow(/ainda não/);
});

test('apagarPasta aguenta um arquivo que aparece no meio da limpeza', async () => {
  const base = await pastaTemp();
  const fundo = path.join(base, 'a', 'b');
  await fs.mkdir(fundo, { recursive: true });
  let vivo = true;
  // Quem grava em segundo plano (como uma rodada que ainda não terminou) cria arquivos durante a limpeza.
  const gravador = (async () => {
    for (let i = 0; vivo && i < 200; i++) {
      await fs.writeFile(path.join(fundo, `f${i}`), 'x').catch(() => {});
      await new Promise((r) => setImmediate(r));
    }
  })();
  setTimeout(() => (vivo = false), 20);
  await apagarPasta(base);
  vivo = false;
  await gravador;
  await apagarPasta(base);
  await expect(fs.stat(base)).rejects.toThrow();
});
