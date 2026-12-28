import { expect, test } from 'vitest';
import { limitador, type Rodar } from './exec.ts';
import { criarGh } from './gh.ts';

const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

test('o limitador deixa as tarefas de fundo para depois das outras, sem interromper a que já roda', async () => {
  const limitar = limitador(1);
  const ordem: string[] = [];
  const tarefa = (nome: string) => async () => {
    ordem.push(nome);
    await pausa(5);
  };
  await Promise.all([
    limitar(tarefa('fundo-1'), { fundo: true }),
    limitar(tarefa('fundo-2'), { fundo: true }),
    limitar(tarefa('pedida-1')),
    limitar(tarefa('fundo-3'), { fundo: true }),
    limitar(tarefa('pedida-2')),
  ]);
  expect(ordem).toEqual(['fundo-1', 'pedida-1', 'pedida-2', 'fundo-2', 'fundo-3']);
});

test('gh: chamada de fundo espera atrás das que a pessoa pediu', async () => {
  const ordem: string[] = [];
  const rodar: Rodar = async (_cmd, args) => {
    ordem.push(args[0]!);
    await pausa(5);
    return { codigo: 0, saida: '{}', erro: '' };
  };
  const gh = criarGh(rodar, 'gh', 1);
  await Promise.all([gh.rodar(['status-1'], { fundo: true }), gh.json(['status-2'], { fundo: true }), gh.json(['issues']), gh.rodar(['orgs'])]);
  expect(ordem).toEqual(['status-1', 'issues', 'orgs', 'status-2']);
});

test('gh: cada chamada pode pedir outro tempo limite; sem pedir, vale o de 30 s', async () => {
  const tempos: (number | undefined)[] = [];
  const rodar: Rodar = async (_cmd, _args, o) => {
    tempos.push(o?.timeoutMs);
    return { codigo: 0, saida: '[]', erro: '' };
  };
  const gh = criarGh(rodar, 'gh', 1);
  await gh.json(['issue', 'list']);
  await gh.json(['project', 'item-list'], { timeoutMs: 180_000 });
  expect(tempos).toEqual([30_000, 180_000]);
});

test('gh: estourar o tempo vira erro claro, com o tempo', async () => {
  const rodar: Rodar = async () => ({ codigo: 124, saida: '', erro: 'spawn gh ETIMEDOUT' });
  const gh = criarGh(rodar, 'gh', 1);
  const r = await gh.json(['pr', 'list'], { timeoutMs: 5_000 });
  expect(r).toEqual({ ok: false, erro: 'o gh passou de 5 s sem responder' });
});
