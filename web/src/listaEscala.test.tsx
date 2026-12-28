// @vitest-environment jsdom
// Escala: a cada aviso do servidor (uma sessão mudou), a Lista recebia o quadro novo e refazia todas as linhas; com
// centenas de assuntos em quatro máquinas, cada atualização refazia centenas de linhas. O quadro novo reaproveita os
// assuntos que não mudaram (quadro/reaproveitar.ts), e a linha só é refeita quando o assunto dela muda.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, Quadro } from '../../compartilhado/tipos.ts';

const chamadas = vi.hoisted(() => ({ haQuanto: 0 }));
vi.mock('./comum/formatos.ts', async (original) => {
  const real = await original<typeof import('./comum/formatos.ts')>();
  return {
    ...real,
    haQuanto: (...args: Parameters<typeof real.haQuanto>) => {
      chamadas.haQuanto += 1;
      return real.haQuanto(...args);
    },
  };
});
const { ListaPorEstado } = await import('./saber/Lista.tsx');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let el: HTMLDivElement;
beforeEach(() => {
  // A Lista arredonda a hora para o minuto, e a virada do minuto refaz todas as linhas, como deve. Aqui a hora fica parada:
  // sem isso, o teste caía quando o minuto virava entre os dois desenhos.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-02T12:00:59.900Z') });
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  chamadas.haQuanto = 0;
});
afterEach(() => {
  act(() => raiz.unmount());
  el.remove();
  vi.useRealTimers();
});

const assunto = (n: number, mais: Partial<Assunto> = {}): Assunto =>
  ({ id: `a${n}`, titulo: `Assunto ${n}`, estado: n % 3 ? 'parada' : 'trabalhando', aprovacoes: 0, prs: { total: 0, mergeados: 0 }, contaId: 'trabalho', ultimaData: '2026-12-02T10:00:00Z', pai: null, maquinaId: 'local', ...mais }) as Assunto;

test('uma atualização com um assunto mudado refaz só a linha dele', () => {
  const contas = [{ id: 'trabalho', nome: 'Trabalho', sigla: 'Trabalho', cor: 'trabalho' }];
  const assuntos = Array.from({ length: 300 }, (_, n) => assunto(n));
  const quadro = { maquina: 'Notebook', maquinas: [], contas, assuntos } as unknown as Quadro;
  const abrir = () => {};
  act(() => raiz.render(<ListaPorEstado quadro={quadro} aoAbrir={abrir} />));
  expect(el.querySelectorAll('.le-r')).toHaveLength(300);
  expect(chamadas.haQuanto).toBe(300);

  chamadas.haQuanto = 0;
  // O quadro novo: os mesmos objetos, menos o assunto 7, que mudou de título.
  const novo = { ...quadro, assuntos: assuntos.map((a) => (a.id === 'a7' ? { ...a, titulo: 'Assunto 7 mudou' } : a)) } as Quadro;
  act(() => raiz.render(<ListaPorEstado quadro={novo} aoAbrir={abrir} />));
  expect(el.textContent).toContain('Assunto 7 mudou');
  expect(chamadas.haQuanto).toBe(1);
});
