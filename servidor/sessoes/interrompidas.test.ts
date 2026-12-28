import { expect, test } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Estado } from '../estado.ts';
import type { UltimoEvento } from '../transcricao.ts';
import { avisoDasInterrompidas, interrompidasNaPartida, MOTIVO_REINICIO, prefixoDasInterrompidas, registrarInterrompidas, retomadaPorFora } from './interrompidas.ts';

const ID = 'aaaaaaaa-0000-4000-8000-000000000001';

async function estadoCom(segundoPlano?: { id: string; descricao: string; desde: string }[]) {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'q-interrompidas-'));
  const arquivo = path.join(pasta, 'estado.json');
  await fs.writeFile(arquivo, JSON.stringify({ v: 1, assuntos: { [ID]: { sdk: { cwd: '/r/loja', iniciada: true, ...(segundoPlano ? { segundoPlano } : {}) } } } }));
  return { estado: await Estado.abrir(arquivo), pasta };
}

test('o texto do aviso, com uma e com várias tarefas', () => {
  expect(avisoDasInterrompidas(MOTIVO_REINICIO, ['Vigia'])).toBe('o Quadro reiniciou; a tarefa em segundo plano «Vigia» foi interrompida; confira o que ela deixou (logs, PRs) antes de seguir.');
  expect(avisoDasInterrompidas(MOTIVO_REINICIO, ['Loja', 'Painel', 'Frete'])).toBe(
    'o Quadro reiniciou; as tarefas em segundo plano «Loja», «Painel» e «Frete» foram interrompidas; confira o que elas deixaram (logs, PRs) antes de seguir.',
  );
  expect(prefixoDasInterrompidas(undefined)).toBe('');
  expect(prefixoDasInterrompidas({ motivo: MOTIVO_REINICIO, tarefas: ['Vigia'] })).toBe(`Aviso do Quadro: ${avisoDasInterrompidas(MOTIVO_REINICIO, ['Vigia'])}\n\n`);
});

test('na partida, a sessão que tinha tarefa viva ganha a nota no fio e o aviso da próxima mensagem', async () => {
  const { estado, pasta } = await estadoCom([{ id: 'b1', descricao: 'Testes da loja', desde: '2026-12-03T20:00:00.000Z' }]);
  const feitas = await interrompidasNaPartida(estado, '2026-12-04T09:00:00.000Z');
  expect(feitas).toEqual([{ id: ID, nota: { em: '2026-12-04T09:00:00.000Z', txt: 'O Quadro reiniciou; a tarefa em segundo plano «Testes da loja» foi interrompida; confira o que ela deixou (logs, PRs) antes de seguir.' } }]);
  const s = estado.obter(ID);
  expect(s.notas).toEqual([feitas[0]!.nota]);
  expect(s.sdk?.segundoPlano).toBeUndefined();
  expect(s.sdk?.avisoInterrompidas).toEqual({ motivo: MOTIVO_REINICIO, tarefas: ['Testes da loja'], em: '2026-12-04T09:00:00.000Z' });
  // Uma segunda partida não repete nada.
  expect(await interrompidasNaPartida(estado, '2026-12-04T10:00:00.000Z')).toEqual([]);
  await fs.rm(pasta, { recursive: true, force: true });
});

test('o aviso que ainda não foi junta as tarefas; sem tarefa, só tira a lista', async () => {
  const { estado, pasta } = await estadoCom([{ id: 'b1', descricao: 'A', desde: '2026-12-03T20:00:00.000Z' }]);
  await registrarInterrompidas(estado, ID, { motivo: 'a sessão foi encerrada', tarefas: ['A'], em: '2026-12-04T08:00:00.000Z' });
  const nota = await registrarInterrompidas(estado, ID, { motivo: 'outro', tarefas: ['B', 'A'], em: '2026-12-04T09:00:00.000Z', notaDoFio: 'Texto do teto.' });
  expect(nota).toEqual({ em: '2026-12-04T09:00:00.000Z', txt: 'Texto do teto.' });
  expect(estado.obter(ID).sdk?.avisoInterrompidas?.tarefas).toEqual(['A', 'B']);
  expect(estado.obter(ID).notas).toHaveLength(2);
  await estado.atualizarSessao(ID, { segundoPlano: [{ id: 'c', descricao: 'C', desde: '2026-12-04T09:00:00.000Z' }] });
  expect(await registrarInterrompidas(estado, ID, { motivo: 'x', tarefas: [], em: '2026-12-04T10:00:00.000Z' })).toBeNull();
  expect(estado.obter(ID).sdk?.segundoPlano).toBeUndefined();
  await fs.rm(pasta, { recursive: true, force: true });
});

test('a sessão retomada por fora do Quadro: só um turno terminado depois do aviso o resolve; na dúvida, ele fica', () => {
  const aviso = { em: '2026-12-04T21:16:56.145Z' };
  const fim = (em: string | null, stop: string | null = 'end_turn'): UltimoEvento => ({ tipo: 'claude', texto: 'Pronto.', em, stop });
  // Retomada com `claude -p --resume`, terminou um turno depois do aviso.
  expect(retomadaPorFora(aviso, [fim('2026-12-05T21:43:38.988Z')])).toBe(true);
  // O Esc também fecha a vez; e basta uma das cópias da transcrição (outra conta, por exemplo).
  expect(retomadaPorFora(aviso, [fim('2026-12-04T20:00:00.000Z'), { tipo: 'usuario', texto: 'x', em: '2026-12-05T10:00:00.000Z', stop: 'interrompido' }])).toBe(true);
  // Nenhum turno depois: o último fechou antes (ou na mesma hora) do aviso, ou o turno de depois ainda está aberto.
  expect(retomadaPorFora(aviso, [fim('2026-12-04T21:00:00.000Z')])).toBe(false);
  expect(retomadaPorFora(aviso, [fim(aviso.em)])).toBe(false);
  expect(retomadaPorFora(aviso, [{ tipo: 'usuario', texto: 'siga', em: '2026-12-05T10:00:00.000Z', stop: null }])).toBe(false);
  expect(retomadaPorFora(aviso, [fim('2026-12-05T10:00:00.000Z', 'tool_use')])).toBe(false);
  // Ilegível: sem transcrição, sem data, data que não se lê (dela ou do aviso).
  expect(retomadaPorFora(aviso, [])).toBe(false);
  expect(retomadaPorFora(aviso, [fim(null)])).toBe(false);
  expect(retomadaPorFora(aviso, [{ tipo: null, texto: '', em: null, stop: null }])).toBe(false);
  expect(retomadaPorFora(aviso, [fim('ontem à noite')])).toBe(false);
  expect(retomadaPorFora({ em: 'lixo' }, [fim('2026-12-05T21:43:38.988Z')])).toBe(false);
  expect(retomadaPorFora(undefined, [fim('2026-12-05T21:43:38.988Z')])).toBe(false);
});
