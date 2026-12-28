import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { varrerLinhas, type Linha } from './linhas.ts';

async function arquivoCom(conteudo: string | Buffer): Promise<string> {
  const dir = await pastaTemp();
  const arq = path.join(dir, 'a.jsonl');
  await fs.writeFile(arq, conteudo);
  return arq;
}

type Lida = { inicio: number; fim: number; tamanho: number; texto: string | null; prefixo: string; cabeca: string; cauda: string };

async function ler(arq: string, opts: Parameters<typeof varrerLinhas>[1] = {}) {
  const linhas: Lida[] = [];
  const consumido = await varrerLinhas(arq, { bloco: 16, ...opts }, (l: Linha) => {
    linhas.push({
      inicio: l.inicio,
      fim: l.fim,
      tamanho: l.tamanho,
      texto: l.texto(),
      prefixo: l.prefixo,
      cabeca: l.cabeca(),
      cauda: l.cauda(),
    });
  });
  return { linhas, consumido };
}

test('entrega cada linha com os deslocamentos certos', async () => {
  const { linhas, consumido } = await ler(await arquivoCom('a\nbb\nccc\n'));
  expect(linhas.map((l) => [l.texto, l.inicio, l.fim, l.tamanho])).toEqual([
    ['a', 0, 2, 1],
    ['bb', 2, 5, 2],
    ['ccc', 5, 9, 3],
  ]);
  expect(consumido).toBe(9);
});

test('linha maior que o bloco é montada inteira', async () => {
  const longa = 'x'.repeat(100);
  const { linhas, consumido } = await ler(await arquivoCom(`curta\n${longa}\nfim\n`));
  expect(linhas.map((l) => l.texto)).toEqual(['curta', longa, 'fim']);
  expect(linhas[1]!.prefixo).toBe('x'.repeat(96));
  expect(consumido).toBe(6 + 101 + 4);
});

test('não entrega a última linha se ela ainda não terminou', async () => {
  const { linhas, consumido } = await ler(await arquivoCom('a\nbb'));
  expect(linhas.map((l) => l.texto)).toEqual(['a']);
  expect(consumido).toBe(2);
});

test('linha incompleta maior que o bloco também fica para depois', async () => {
  const { linhas, consumido } = await ler(await arquivoCom(`a\n${'y'.repeat(50)}`));
  expect(linhas.map((l) => l.texto)).toEqual(['a']);
  expect(consumido).toBe(2);
});

test('retoma do deslocamento pedido', async () => {
  const { linhas, consumido } = await ler(await arquivoCom('a\nbb\nccc\n'), { inicio: 2 });
  expect(linhas.map((l) => [l.texto, l.inicio])).toEqual([
    ['bb', 2],
    ['ccc', 5],
  ]);
  expect(consumido).toBe(9);
});

test('para no fim pedido', async () => {
  const { linhas, consumido } = await ler(await arquivoCom('a\nbb\nccc\n'), { fim: 5 });
  expect(linhas.map((l) => l.texto)).toEqual(['a', 'bb']);
  expect(consumido).toBe(5);
});

test('com alinhar, descarta o pedaço de linha em que o começo caiu', async () => {
  const { linhas } = await ler(await arquivoCom('primeira\nsegunda\nterceira\n'), { inicio: 3, alinhar: true });
  expect(linhas.map((l) => [l.texto, l.inicio])).toEqual([
    ['segunda', 9],
    ['terceira', 17],
  ]);
});

test('linha maior que o limite não é decodificada, mas tem cabeça, cauda e tamanho', async () => {
  const miolo = 'z'.repeat(5000 - 19);
  const gigante = `{"type":"x","m":"${miolo}"}`; // 5.000 bytes
  expect(Buffer.byteLength(gigante)).toBe(5000);
  for (const bloco of [16, 1 << 20]) {
    const { linhas, consumido } = await ler(await arquivoCom(`${gigante}\n{"depois":1}\n`), { limite: 1000, bloco });
    expect(linhas[0]!.texto).toBeNull();
    expect(linhas[0]!.tamanho).toBe(5000);
    expect(linhas[0]!.prefixo.startsWith('{"type":"x"')).toBe(true);
    expect(linhas[0]!.cabeca.startsWith('{"type":"x","m":"zzz')).toBe(true);
    expect(linhas[0]!.cauda.endsWith('zzz"}')).toBe(true);
    expect(linhas[0]!.cabeca.length).toBeLessThanOrEqual(2048);
    expect(linhas[0]!.cauda.length).toBeLessThanOrEqual(4096);
    expect(linhas[1]!.texto).toBe('{"depois":1}');
    expect(consumido).toBe(5001 + 13);
  }
});

test('cabeça e cauda de uma linha pequena são a própria linha', async () => {
  const { linhas } = await ler(await arquivoCom('{"a":1}\n'));
  expect(linhas[0]!.cabeca).toBe('{"a":1}');
  expect(linhas[0]!.cauda).toBe('{"a":1}');
});

test('acento partido entre dois blocos é decodificado inteiro', async () => {
  const { linhas } = await ler(await arquivoCom('ação\ncoração\n'), { bloco: 3 });
  expect(linhas.map((l) => l.texto)).toEqual(['ação', 'coração']);
});

test('ignora linhas vazias e o \\r do fim', async () => {
  const { linhas, consumido } = await ler(await arquivoCom('a\n\n\r\nb\r\n'));
  expect(linhas.map((l) => l.texto)).toEqual(['a', 'b']);
  expect(consumido).toBe(8);
});

test('aceita um bloco de leitura reaproveitado entre arquivos', async () => {
  const buffer = Buffer.alloc(8);
  const lidas: string[] = [];
  for (const conteudo of ['um arquivo\ncom duas linhas\n', 'outro\n']) {
    await varrerLinhas(await arquivoCom(conteudo), { buffer }, (l) => lidas.push(l.texto()!));
  }
  expect(lidas).toEqual(['um arquivo', 'com duas linhas', 'outro']);
  expect(buffer.some((b) => b !== 0)).toBe(true); // a leitura passou mesmo pelo bloco dado
});

test('arquivo vazio ou começo depois do fim não entrega nada', async () => {
  expect((await ler(await arquivoCom(''))).consumido).toBe(0);
  const r = await ler(await arquivoCom('a\n'), { inicio: 10 });
  expect(r.linhas).toEqual([]);
  expect(r.consumido).toBe(10);
});
