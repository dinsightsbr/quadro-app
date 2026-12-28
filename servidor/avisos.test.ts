// Os avisos: o que passou a precisar da pessoa vira um aviso, uma vez, no arquivo e no evento.

import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { Assunto, Aviso, Quadro } from '../compartilhado/tipos.ts';
import { pastaTemp } from '../testes/apoio.ts';
import { CaixaDeAvisos, avisosRecebidos, pendenciasDoQuadro } from './avisos.ts';

const assunto = (id: string, estado: Assunto['estado'], extra: Partial<Assunto> = {}): Assunto => ({ id, titulo: `Assunto ${id}`, estado, aprovacoes: 0, ...extra }) as unknown as Assunto;
const quadro = (assuntos: Assunto[]): Quadro => ({ assuntos, varredura: { concluida: true } }) as unknown as Quadro;

async function abrir(max?: number) {
  const pasta = await pastaTemp();
  const arquivo = path.join(pasta, 'avisos.jsonl');
  const emitidos: Aviso[] = [];
  let agora = Date.parse('2026-12-02T12:00:00Z');
  const caixa = await CaixaDeAvisos.abrir({ arquivo, maquina: 'Servidor', agora: () => (agora += 1000), emitir: (a) => emitidos.push(a), ...(max ? { max } : {}) });
  return { caixa, arquivo, emitidos };
}

test('assunto que passa a esperar a pessoa vira aviso; o que já esperava na primeira leitura, não', async () => {
  const { caixa, emitidos } = await abrir();
  expect(caixa.observar('assuntos', pendenciasDoQuadro(quadro([assunto('a', 'esperando'), assunto('b', 'trabalhando')])))).toEqual([]);
  const novos = caixa.observar('assuntos', pendenciasDoQuadro(quadro([assunto('a', 'esperando'), assunto('b', 'esperando')])));
  expect(novos).toHaveLength(1);
  expect(novos[0]).toMatchObject({ seq: 1, tipo: 'assunto-esperando', maquina: 'Servidor', chave: 'assunto:b', assuntoId: 'b', texto: 'Assunto b' });
  expect(emitidos).toEqual(novos);
  // Continua esperando: não repete.
  expect(caixa.observar('assuntos', pendenciasDoQuadro(quadro([assunto('a', 'esperando'), assunto('b', 'esperando')])))).toEqual([]);
  // Voltou a trabalhar e esperou de novo: avisa de novo.
  caixa.observar('assuntos', pendenciasDoQuadro(quadro([assunto('b', 'trabalhando')])));
  expect(caixa.observar('assuntos', pendenciasDoQuadro(quadro([assunto('b', 'esperando')])))).toHaveLength(1);
  await caixa.gravado();
});

test('só o "Precisa de você" avisa: o turno que acabou sem pergunta, não; o motivo vai no texto', async () => {
  const { caixa } = await abrir();
  caixa.observar('assuntos', pendenciasDoQuadro(quadro([])));
  expect(caixa.observar('assuntos', pendenciasDoQuadro(quadro([assunto('a', 'aguardando-mensagem')])))).toEqual([]);
  const novos = caixa.observar('assuntos', pendenciasDoQuadro(quadro([assunto('a', 'aguardando-mensagem'), assunto('b', 'esperando', { precisa: [{ tipo: 'pergunta', texto: 'Sigo com a opção A?', desde: null }] })])));
  expect(novos).toHaveLength(1);
  expect(novos[0]).toMatchObject({ chave: 'assunto:b', titulo: 'Precisa de você', texto: 'Assunto b: Sigo com a opção A?' });
  await caixa.gravado();
});

test('pedido de permissão conta como esperar a pessoa; parado e aguardando, não', () => {
  const p = pendenciasDoQuadro(quadro([assunto('a', 'trabalhando', { aprovacoes: 1 }), assunto('b', 'parada'), assunto('c', 'aguardando')]));
  expect(p.map((x) => x.chave)).toEqual(['assunto:a']);
  expect(p[0]!.titulo).toMatch(/permissão/);
});

test('o arquivo avisos.jsonl tem uma linha por aviso, 0600, e o seq continua depois de reabrir', async () => {
  const { caixa, arquivo } = await abrir();
  caixa.observar('assuntos', []);
  caixa.observar('assuntos', pendenciasDoQuadro(quadro([assunto('a', 'esperando')])));
  await caixa.gravado();
  const linhas = (await fs.readFile(arquivo, 'utf8')).trim().split('\n');
  expect(linhas).toHaveLength(1);
  expect(JSON.parse(linhas[0]!)).toMatchObject({ seq: 1, chave: 'assunto:a' });
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
  const outra = await CaixaDeAvisos.abrir({ arquivo, maquina: 'Servidor', agora: Date.now, emitir: () => {} });
  expect(outra.desde(0)).toMatchObject({ seq: 1, avisos: [{ seq: 1 }] });
  outra.observar('assuntos', []);
  expect(outra.observar('assuntos', pendenciasDoQuadro(quadro([assunto('b', 'esperando')])))[0]!.seq).toBe(2);
});

test('desde: só os avisos depois do seq pedido; o arquivo fica curto', async () => {
  const { caixa, arquivo } = await abrir(4);
  caixa.observar('assuntos', []);
  for (let i = 0; i < 10; i += 1) {
    caixa.observar('assuntos', pendenciasDoQuadro(quadro([assunto(`x${i}`, 'esperando')])));
  }
  await caixa.gravado();
  const lista = caixa.desde(8);
  expect(lista.seq).toBe(10);
  expect(lista.avisos.map((a) => a.seq)).toEqual([9, 10]);
  expect(caixa.desde(0).avisos.length).toBeLessThanOrEqual(4);
  const linhas = (await fs.readFile(arquivo, 'utf8')).trim().split('\n');
  expect(linhas.length).toBeLessThanOrEqual(8);
  expect(JSON.parse(linhas.at(-1)!).seq).toBe(10);
});

test('avisos de uma máquina pareada: a primeira leitura só marca o ponto; depois entram com o nome e o id dela', async () => {
  const { caixa, emitidos } = await abrir();
  const deLa = (seq: number, extra: Partial<Aviso> = {}): Aviso => ({ seq, em: '2026-12-02T12:00:00Z', tipo: 'assunto-esperando', maquina: 'Servidor', chave: `assunto:a${seq}`, titulo: 'Precisa de você', texto: `P${seq}`, ...extra });
  expect(caixa.receber('servidor', { seq: 5, avisos: [deLa(4), deLa(5)] })).toEqual([]);
  const novos = caixa.receber('servidor', { seq: 7, avisos: [deLa(5), deLa(6), deLa(7, { tipo: 'assunto-esperando', chave: 'assunto:s1', assuntoId: 's1' })] });
  expect(novos.map((a) => a.texto)).toEqual(['P6', 'P7']);
  expect(novos[1]).toMatchObject({ maquinaId: 'servidor', maquina: 'Servidor', assuntoId: 's1', seq: 2 });
  expect(emitidos).toHaveLength(2);
  // A máquina de lá recomeçou a contar (arquivo apagado): volta a marcar o ponto, sem repetir.
  expect(caixa.receber('servidor', { seq: 1, avisos: [deLa(1)] })).toEqual([]);
  expect(caixa.receber('servidor', { seq: 2, avisos: [deLa(1), deLa(2)] }).map((a) => a.texto)).toEqual(['P2']);
  // Para o par vão só os avisos desta máquina.
  expect(caixa.desde(0, { soDestaMaquina: true }).avisos).toEqual([]);
  await caixa.gravado();
});

test('o que chega do par é conferido: aviso torto fica de fora, e texto longo é cortado', () => {
  const tortos = avisosRecebidos({ seq: 3, avisos: [{ seq: 1 }, null, { seq: 2, em: 'x', tipo: 'outro', maquina: 'G', chave: 'c', titulo: 't', texto: 'x' }, { seq: 3, em: 'x', tipo: 'conta-api', maquina: 'G', chave: 'freio:parado', titulo: 't', texto: 'y'.repeat(5000) }] });
  expect(tortos?.avisos).toHaveLength(1);
  expect(tortos!.avisos[0]!.texto.length).toBeLessThanOrEqual(500);
  expect(avisosRecebidos({ avisos: 'x' })).toBeNull();
});
