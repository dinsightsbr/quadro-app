// @vitest-environment jsdom
// A tela "Contas": as contas desta máquina e das pareadas, do quadro que a tela já tem, com o uso das duas janelas e
// quando cada uma zera; a conta API fica na seção dela, e nada aqui sugere, bloqueia nem prefere conta. DOM simulado.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ContaComUso, UsoConta } from '../../compartilhado/tipos.ts';
import { Contas } from './contas/Contas.tsx';
import { faltam, idadeDaLeitura } from './contas/formatos.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const daqui = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const uso = (contaId: string, mais: Partial<UsoConta> = {}): UsoConta => ({ contaId, lidoEm: daqui(-3), h5: 40, semana: 70, h5ZeraEm: daqui(95), semanaZeraEm: daqui(3 * 24 * 60 + 30), outras: [], ...mais });
const conta = (id: string, nome: string, mais: Partial<ContaComUso> = {}): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2), cor: 'azul', pasta: `/contas/${id}`, app: false, uso: uso(id), ...mais });

let pedidos: string[];
const montadas: (() => void)[] = [];
beforeEach(() => {
  pedidos = [];
  vi.stubGlobal('fetch', async (url: string) => {
    pedidos.push(url);
    return new Response('{"erro":"não há"}', { status: 404 });
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

async function montar(contas: ContaComUso[], visivel = true): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(<Contas contas={contas} visivel={visivel} cabecalho="fora" />));
  return div;
}
const linha = (div: HTMLElement, id: string) => div.querySelector(`[data-conta="${id}"]`)!;

test('cada conta mostra o uso das duas janelas e quando cada uma zera, na ordem em que o quadro as traz', async () => {
  const div = await montar([
    conta('trabalho', 'Trabalho', { uso: uso('trabalho', { h5: 97, outras: [{ rotulo: 'Semanal · Fable', uso: 20 }] }) }),
    conta('pessoal', 'Pessoal'),
    conta('servidor:pessoal', 'Pessoal · Servidor'),
  ]);
  expect([...div.querySelectorAll('.cnt-nome')].map((n) => n.textContent)).toEqual(['Trabalho', 'Pessoal', 'Pessoal · Servidor']);
  const t = linha(div, 'trabalho');
  expect(t.querySelector('[data-janela5h]')?.textContent).toMatch(/^97%zera .+ · faltam 1 h$/);
  expect(t.querySelector('[data-janela5h] i')?.className).toBe('cheia');
  expect(t.querySelector('[data-semana]')?.textContent).toMatch(/^70%zera .+ · faltam 3 d 0 hSemanal · Fable 20%$/);
  expect(t.querySelector('[data-leitura]')?.textContent).toBe('há 3 min');
  // A conta cheia não vira sugestão de outra, e nada nesta tela escolhe conta.
  expect(div.textContent).not.toMatch(/folga|sugerida|próxima tarefa|[Bb]loquear|[Pp]refer/);
  expect(div.querySelectorAll('button')).toHaveLength(0);
});

test('sem leitura de uso, a conta diz isso, sem número; a janela que já passou da hora diz que zerou', async () => {
  const div = await montar([conta('nova', 'Nova', { uso: null }), conta('pessoal', 'Pessoal', { uso: uso('pessoal', { h5ZeraEm: daqui(-5), semanaZeraEm: null }) })]);
  expect(linha(div, 'nova').textContent).not.toMatch(/\d%/);
  expect(linha(div, 'nova').querySelector('[data-leitura]')?.textContent).toBe('sem leitura');
  expect(linha(div, 'pessoal').querySelector('[data-janela5h]')?.textContent).toContain('já zerou');
  expect(linha(div, 'pessoal').querySelector('[data-semana]')?.textContent).toContain('sem hora de zerar');
});

test('sem conta nenhuma, a tela diz o que fazer; a conta API não entra na tabela', async () => {
  const div = await montar([conta('api-1', 'API', { api: true, uso: null })]);
  expect(div.querySelector('[data-sem-contas]')?.textContent).toContain('Nenhuma conta do Claude Code');
  expect(div.querySelector('table')).toBeNull();
});

test('com a tela fechada, nada é lido; aberta, só as contas API desta máquina', async () => {
  await montar([conta('pessoal', 'Pessoal')], false);
  expect(pedidos).toEqual([]);
  await montar([conta('pessoal', 'Pessoal')]);
  expect(pedidos).toEqual(['/api/contas-api']);
});

test('formatos: quanto falta e a idade da leitura', () => {
  const agora = Date.parse('2026-12-10T12:00:00.000Z');
  expect(faltam('2026-12-10T12:30:00.000Z', agora)).toBe('30 min');
  expect(faltam('2026-12-11T23:00:00.000Z', agora)).toBe('35 h');
  expect(faltam('2026-12-15T06:00:00.000Z', agora)).toBe('4 d 18 h');
  expect(faltam('2026-12-10T11:00:00.000Z', agora)).toBe('já passou');
  expect(faltam(null, agora)).toBe('');
  expect(idadeDaLeitura('2026-12-10T11:59:40.000Z', agora)).toBe('agora');
  expect(idadeDaLeitura('2026-12-10T11:15:00.000Z', agora)).toBe('há 45 min');
  expect(idadeDaLeitura('2026-12-10T02:00:00.000Z', agora)).toBe('há 10 h');
  expect(idadeDaLeitura('2026-12-01T12:00:00.000Z', agora)).toBe('há 9 d');
  expect(idadeDaLeitura(null, agora)).toBeNull();
});
