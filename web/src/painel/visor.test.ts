import { expect, test } from 'vitest';
import { podeSerTexto, textoDosBytes, tipoLegivel, vizinho } from './visor.ts';

const utf8 = (t: string) => new TextEncoder().encode(t);

test('o tipo como a pessoa lê: a imagem pelo formato, o PDF e o arquivo pela extensão do nome', () => {
  expect(tipoLegivel({ nome: 'tela.png', classe: 'imagem', tipo: 'image/png' })).toBe('Imagem PNG');
  expect(tipoLegivel({ nome: 'foto', classe: 'imagem', tipo: 'image/x-novo' })).toBe('Imagem');
  expect(tipoLegivel({ nome: 'contrato.pdf', classe: 'pdf', tipo: 'application/pdf' })).toBe('PDF');
  expect(tipoLegivel({ nome: 'vendas.CSV', classe: 'arquivo', tipo: 'application/octet-stream' })).toBe('Arquivo .csv');
  expect(tipoLegivel({ nome: 'Dockerfile', classe: 'arquivo', tipo: 'application/octet-stream' })).toBe('Arquivo');
});

test('só o arquivo comum que não tem extensão de binário é lido para aparecer como texto', () => {
  expect(podeSerTexto({ nome: 'vendas.csv', classe: 'arquivo' })).toBe(true);
  expect(podeSerTexto({ nome: 'Dockerfile', classe: 'arquivo' })).toBe(true);
  expect(podeSerTexto({ nome: 'pagina.html', classe: 'arquivo' })).toBe(true);
  expect(podeSerTexto({ nome: 'pacote.zip', classe: 'arquivo' })).toBe(false);
  expect(podeSerTexto({ nome: 'planilha.xlsx', classe: 'arquivo' })).toBe(false);
  expect(podeSerTexto({ nome: 'contrato.pdf', classe: 'pdf' })).toBe(false);
  expect(podeSerTexto({ nome: 'tela.png', classe: 'imagem' })).toBe(false);
});

test('os bytes viram texto só quando são texto: UTF-8, sem byte nulo; o arquivo grande é cortado', () => {
  expect(textoDosBytes(utf8('mês;total\ndez;10\n'))).toEqual({ texto: 'mês;total\ndez;10\n', cortado: false });
  expect(textoDosBytes(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('com BOM')]))).toEqual({ texto: 'com BOM', cortado: false });
  expect(textoDosBytes(new Uint8Array(0))).toEqual({ texto: '', cortado: false });
  // Binário: byte nulo, ou bytes que não são UTF-8.
  expect(textoDosBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]))).toBeNull();
  expect(textoDosBytes(new Uint8Array(400).fill(0xff))).toBeNull();
  // Cortado no meio de um caractere: continua texto, e diz que cortou.
  const longo = textoDosBytes(utf8('ação '.repeat(100)), 7);
  expect(longo?.cortado).toBe(true);
  expect(longo?.texto.startsWith('ação')).toBe(true);
});

test('as setas andam pela lista da mensagem sem dar a volta', () => {
  expect([vizinho(0, -1, 3), vizinho(0, 1, 3), vizinho(2, 1, 3), vizinho(0, 1, 1)]).toEqual([0, 1, 2, 0]);
});
