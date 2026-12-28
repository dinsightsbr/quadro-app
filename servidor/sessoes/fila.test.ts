import { expect, test } from 'vitest';
import { criarFila } from './fila.ts';

test('a fila entrega na ordem e, depois de fechada, recusa o item novo em vez de descartar calada', async () => {
  const fila = criarFila<string>();
  expect(fila.por('a')).toBe(true);
  expect(fila.por('b')).toBe(true);
  fila.fechar();
  expect(fila.por('c')).toBe(false);
  const lidos: string[] = [];
  for await (const item of fila.itens) lidos.push(item);
  expect(lidos).toEqual(['a', 'b']);
});

test('quem espera a fila acorda quando chega item e quando ela fecha', async () => {
  const fila = criarFila<number>();
  const lidos: number[] = [];
  const leitura = (async () => {
    for await (const item of fila.itens) lidos.push(item);
  })();
  await new Promise((ok) => setTimeout(ok, 5));
  fila.por(1);
  await new Promise((ok) => setTimeout(ok, 5));
  expect(lidos).toEqual([1]);
  fila.fechar();
  await leitura;
  expect(lidos).toEqual([1]);
});
