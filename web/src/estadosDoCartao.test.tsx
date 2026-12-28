// @vitest-environment jsdom
// Os estados de um assunto no cartão do Mapa: cada um dos cinco com ícone (a marca, por classe) e frase. "Trabalhando:
// turno vivo" só com prova de atividade (o servidor decide: `servidor/quadro.test.ts`); a espera por tarefa em segundo
// plano diz quantas e qual; "Precisa de você" diz o motivo, em âmbar; "Aguardando sua mensagem" é neutro; "Parada" diz
// que a próxima mensagem retoma.

import { ReactFlow } from '@xyflow/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto } from '../../compartilhado/tipos.ts';
import { resumoDoPrecisa, rotuloDoAssunto } from './comum/formatos.ts';
import { CartaoAssunto } from './quadro/nos.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function assunto(id: string, extra: Partial<Assunto> = {}): Assunto {
  return {
    id,
    sessionId: id,
    titulo: `Assunto ${id}`,
    tituloEditado: false,
    objetivo: null,
    objetivoEm: null,
    estado: 'parada',
    processo: false,
    contaId: 'A1',
    contas: ['A1'],
    repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' },
    cwd: '/r/loja',
    branch: 'feat/login',
    maquina: 'Notebook',
    pai: null,
    filhas: [],
    pos: null,
    agora: 'Abri o PR #12.',
    primeiraData: '2026-12-04T10:00:00.000Z',
    ultimaData: '2026-12-04T15:00:00.000Z',
    mensagens: 7,
    origem: 'interativa',
    prs: { total: 0, mergeados: 0 },
    artefatos: 0,
    antiga: false,
    quadro: true,
    aprovacoes: 0,
    cor: null,
    ...extra,
  };
}

// O id, o assunto, a frase inteira do estado (a Lista, o painel e a dica do cartão), a classe da marca e o rótulo curto
// do cartão do Mapa (sempre igual por estado, numa linha só).
const ESTADOS: [string, Partial<Assunto>, string, string, string][] = [
  ['trab', { estado: 'trabalhando', processo: true }, 'Trabalhando: turno vivo', 'run', 'Trabalhando'],
  ['fundo', { estado: 'trabalhando', processo: true, segundoPlano: { n: 1, descricao: 'npm run test:e2e', desde: '2026-12-04T15:54:00.000Z' } }, 'Esperando 1 tarefa em segundo plano', 'fundo', 'Em segundo plano'],
  ['voce', { estado: 'esperando', processo: true, aprovacoes: 1, precisa: [{ tipo: 'permissao', texto: 'aprovar 1 comando: Bash · npm test', desde: null }] }, 'Precisa de você: 1 aprovação', 'wait', 'Precisa de você'],
  ['msg', { estado: 'aguardando-mensagem', processo: true }, 'Aguardando sua mensagem', 'idle', 'Aguardando sua mensagem'],
  ['parada', { estado: 'parada' }, 'Parada: a próxima mensagem retoma', 'parada', 'Parada'],
];

let erros: unknown[][];
beforeEach(() => {
  erros = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => void erros.push(args));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  vi.useFakeTimers({ now: Date.parse('2026-12-04T16:00:00.000Z'), toFake: ['Date'] });
});
const montadas: (() => void)[] = [];
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function montarCartoes(assuntos: Assunto[]): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () =>
    raiz.render(
      <div style={{ width: 1600, height: 700 }}>
        <ReactFlow
          nodeTypes={{ assunto: CartaoAssunto }}
          nodes={assuntos.map((a, i) => ({ id: a.id, type: 'assunto', position: { x: 30 + i * 320, y: 58 }, width: 304, height: 252, data: { assunto: a, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha: false, selecionado: false, apagado: false, alvo: false } }))}
        />
      </div>,
    ),
  );
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  return div;
}

test('cada um dos cinco estados aparece no cartão, com a marca e a frase', async () => {
  const div = await montarCartoes(ESTADOS.map(([id, extra]) => assunto(id, extra)));
  for (const [id, , texto, classe, curto] of ESTADOS) {
    const st = div.querySelector(`.react-flow__node[data-id="${id}"] .st`);
    expect(st?.textContent, id).toBe(curto);
    expect(st?.getAttribute('title'), `${id}: a frase inteira na dica`).toBe(texto);
    expect(rotuloDoAssunto(assunto(id, ESTADOS.find((e) => e[0] === id)![1])).texto, `${id}: a frase inteira`).toBe(texto);
    expect(st?.classList.contains(classe), `${id}: classe ${classe}`).toBe(true);
    expect(st?.querySelector('i'), `${id}: a marca`).not.toBeNull();
  }
  // O segundo plano diz qual tarefa e há quanto tempo; o "precisa" diz o motivo inteiro embaixo.
  expect(div.querySelector('.react-flow__node[data-id="fundo"] .nnow')?.textContent).toBe('npm run test:e2e · há 6 min');
  expect(div.querySelector('.react-flow__node[data-id="voce"] .nnow')?.textContent).toBe('Aprovar 1 comando: Bash · npm test');
  // Só o cartão que precisa da pessoa leva o destaque âmbar (a classe `pede`).
  expect([...div.querySelectorAll('.node.pede')].map((n) => n.closest('.react-flow__node')?.getAttribute('data-id'))).toEqual(['voce']);
  expect(erros).toEqual([]);
});

test('"Trabalhando" só sai do estado trabalhando, nunca dos outros (nem com processo vivo)', () => {
  for (const [, extra] of ESTADOS.filter(([id]) => id !== 'trab')) expect(rotuloDoAssunto(assunto('x', { processo: true, ...extra })).texto).not.toMatch(/^Trabalhando/);
});

test('o motivo do "Precisa de você": aprovações, pergunta e terminal', () => {
  expect(resumoDoPrecisa([{ tipo: 'permissao', texto: 'aprovar 2 comandos', desde: null }], 2)).toBe('2 aprovações');
  expect(resumoDoPrecisa([{ tipo: 'pergunta', texto: 'Sigo com a A?', desde: null }], 0)).toBe('1 pergunta');
  expect(resumoDoPrecisa([{ tipo: 'permissao', texto: 'responder no terminal (parado há mais de 1 h; talvez um pedido de permissão)', desde: null }], 0)).toBe('responder no terminal');
  expect(resumoDoPrecisa([{ tipo: 'permissao', texto: 'x', desde: null }, { tipo: 'pergunta', texto: 'Qual das cinco?', desde: null }], 1)).toBe('1 aprovação e 1 pergunta');
  expect(resumoDoPrecisa(undefined, 0)).toBe('');
  expect(rotuloDoAssunto(assunto('v', { estado: 'esperando' })).texto).toBe('Precisa de você');
  expect(rotuloDoAssunto(assunto('v', { segundoPlano: { n: 3, descricao: 'x', desde: '' } })).texto).toBe('Esperando 3 tarefas em segundo plano');
});

// A sessão interrompida pelo reinício: o servidor a põe em "esperando", com o motivo `retomar`; o cartão diz
// "Interrompida: retome", em âmbar (depende da pessoa), e embaixo continua a frase do "agora".
const INTERROMPIDA: Partial<Assunto> = {
  estado: 'esperando',
  agora: 'O Quadro reiniciou: 1 tarefa em segundo plano foi interrompida. A próxima mensagem avisa a sessão.',
  interrompida: { motivo: 'reinicio', texto: 'o Quadro reiniciou', tarefas: ['Wait until both test runs finish'], em: '2026-12-04T17:52:00.000Z' },
  precisa: [{ tipo: 'retomar', texto: 'retomar a sessão: o Quadro reiniciou e a espera «Wait until both test runs finish» foi interrompida', desde: '2026-12-04T17:52:00.000Z' }],
};

test('a interrompida pelo reinício: "Interrompida", em âmbar, com a frase do agora embaixo', async () => {
  const div = await montarCartoes([assunto('int', INTERROMPIDA)]);
  const st = div.querySelector('.react-flow__node[data-id="int"] .st');
  expect(st?.textContent).toBe('Interrompida');
  expect(st?.getAttribute('title')).toBe('Interrompida: retome');
  expect(st?.classList.contains('wait')).toBe(true);
  expect(div.querySelector('.react-flow__node[data-id="int"] .node.pede')).not.toBeNull();
  expect(st?.querySelector('i')).not.toBeNull();
  expect(div.querySelector('.react-flow__node[data-id="int"] .nnow')?.textContent).toBe(INTERROMPIDA.agora);
  expect(rotuloDoAssunto(assunto('x', INTERROMPIDA)).texto).not.toMatch(/^Trabalhando/);
  // Com outro motivo junto (uma pergunta), vale o "Precisa de você" com os dois.
  expect(rotuloDoAssunto(assunto('x', { ...INTERROMPIDA, precisa: [...INTERROMPIDA.precisa!, { tipo: 'pergunta', texto: 'Sigo?', desde: null }] })).texto).toBe('Precisa de você: 1 pergunta e retomar a sessão');
  expect(erros).toEqual([]);
});
