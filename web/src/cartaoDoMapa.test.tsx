// @vitest-environment jsdom
// O cartão do Mapa: uma coisa só quando o título repete o objetivo, sem a caixa "Sem objetivo fixado", cada zona com
// lugar fixo (a zona do agora tem um número fixo de linhas, e os avisos não empurram o estado) e o destaque de quem
// precisa da pessoa, também no cartão leve (de longe).

import { ReactFlow } from '@xyflow/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto } from '../../compartilhado/tipos.ts';
import { ALTURA, LARGURA } from './quadro/layout.ts';
import { CartaoAssunto, type DadosCartao } from './quadro/nos.tsx';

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

let erros: unknown[][];
let zoom = 1;
beforeEach(() => {
  erros = [];
  zoom = 1;
  vi.spyOn(console, 'error').mockImplementation((...args) => void erros.push(args));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  vi.useFakeTimers({ now: Date.parse('2026-12-10T16:00:00.000Z'), toFake: ['Date'] });
});
const montadas: (() => void)[] = [];
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function montar(assuntos: Assunto[], dados: Partial<DadosCartao> = {}): Promise<{ div: HTMLElement; no: (id: string) => HTMLElement }> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () =>
    raiz.render(
      <div style={{ width: 1600, height: 700 }}>
        <ReactFlow
          nodeTypes={{ assunto: CartaoAssunto }}
          defaultViewport={{ x: 0, y: 0, zoom }}
          minZoom={0.05}
          nodes={assuntos.map((a, i) => ({
            id: a.id,
            type: 'assunto',
            position: { x: 30 + i * 340, y: 58 },
            width: a.pai ? LARGURA.filha : LARGURA.assunto,
            height: a.pai ? ALTURA.filha : ALTURA.assunto,
            data: { assunto: a, cor: 'var(--a-azul)', sigla: 'Tr', conta: 'Trabalho', filha: Boolean(a.pai), selecionado: false, apagado: false, alvo: false, ...dados },
          }))}
        />
      </div>,
    ),
  );
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  return { div, no: (id) => div.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"] .node`)! };
}

const OBJETIVO = 'A loja deu "pode subir" (12/05/2026) para as duas versões do PR #148, teste e produção';

test('o título que é só o começo do objetivo: o cartão mostra o objetivo, uma vez só', async () => {
  const { no } = await montar([assunto('dup', { titulo: 'A loja deu "pode subir" (12/05/2026) pa…', objetivo: OBJETIVO })]);
  const c = no('dup');
  expect(c.classList.contains('m-objetivo')).toBe(true);
  // Uma coisa só: a caixa do objetivo é o texto principal, e não há linha de título repetida.
  expect(c.querySelectorAll('.ntitle')).toHaveLength(1);
  expect(c.querySelector('.nprinc.ngoal .ntitle')?.textContent).toBe(OBJETIVO);
  expect(c.querySelector('.nprinc.ngoal .gl')?.textContent).toBe('Objetivo');
  expect(c.querySelector('.ngoal p')).toBeNull();
  expect(c.textContent?.split('A loja deu').length).toBe(2);
  expect(erros).toEqual([]);
});

test('o endereço no título e no objetivo: uma vez só, sem o esquema, com o endereço inteiro na dica', async () => {
  const url = 'https://claude.ai/code/cshk_01ABCDEF';
  const { no } = await montar([assunto('url', { titulo: url, objetivo: url })]);
  const principal = no('url').querySelector('.ntitle');
  expect(principal?.textContent).toBe('claude.ai/code/cshk_01ABCDEF');
  expect(principal?.getAttribute('title')).toBe(url);
  expect(no('url').querySelectorAll('.ntitle')).toHaveLength(1);
});

test('título de verdade sem objetivo: só o título, sem a caixa "Sem objetivo fixado"', async () => {
  const { no } = await montar([assunto('tit', { titulo: 'Cadastro com validação por SMS', tituloEditado: true })]);
  const c = no('tit');
  expect(c.classList.contains('m-titulo')).toBe(true);
  expect(c.querySelector('.ntitle')?.textContent).toBe('Cadastro com validação por SMS');
  expect(c.querySelector('.ngoal')).toBeNull();
  expect(c.textContent).not.toContain('Sem objetivo fixado');
  expect(c.textContent).not.toContain('Objetivo');
});

test('título e objetivo diferentes: o título em cima e o objetivo embaixo, como antes', async () => {
  const { no } = await montar([assunto('dois', { titulo: 'Arrumar o login', objetivo: 'Login sem erro 500' })]);
  const c = no('dois');
  expect(c.classList.contains('m-ambos')).toBe(true);
  expect(c.querySelector('.nprinc > .ntitle')?.textContent).toBe('Arrumar o login');
  expect(c.querySelector('.nprinc > .ngoal p')?.textContent).toBe('Login sem erro 500');
});

test('a zona do agora tem um número fixo de linhas: o que chega com a conversa não muda a classe de altura', async () => {
  const curto = assunto('z', { titulo: 'Arrumar o login', objetivo: 'Login sem erro 500', agora: 'ok' });
  const { no } = await montar([curto]);
  const classeDaZona = () => no('z').querySelector('.nagora')!.className;
  // Sem a linha das etiquetas: três linhas; a frase fica com todas.
  expect(classeDaZona()).toBe('nagora l3');
  expect(no('z').querySelector('.nagora > .nnow')?.className).toBe('nnow c3');
  expect(no('z').querySelector('.nagora > .nnow')?.getAttribute('title')).toBe('ok');
  expect(no('z').querySelector('.nelo')).toBeNull();
});

test('quem precisa da pessoa: destaque âmbar, "Precisa de você" e o motivo numa linha; a zona continua do mesmo tamanho', async () => {
  const medida = { ativoMs: 360_000, esperandoMs: 0, custoUsd: 1.05, turnos: 2, semCusto: 0, tokens: { entrada: 1, saida: 1, cacheLida: 0, cacheCriada: 0 } } as unknown as NonNullable<Assunto['medida']>;
  const base = { titulo: 'Arrumar o login', objetivo: 'Login sem erro 500', medida };
  const { no } = await montar([
    assunto('calmo', { ...base, estado: 'trabalhando', processo: true, agora: 'Bash: git status --short && git add' }),
    assunto('pede', { ...base, estado: 'esperando', agora: 'Qual das duas? Sigo com a A?', precisa: [{ tipo: 'pergunta', texto: 'Qual das duas?', desde: null }] }),
    assunto('dois', { ...base, estado: 'esperando', aprovacoes: 1, precisa: [{ tipo: 'permissao', texto: 'aprovar 1 comando: Bash · npm test', desde: null }, { tipo: 'pergunta', texto: 'Sigo com a A?', desde: null }, { tipo: 'pergunta', texto: 'E depois?', desde: null }] }),
  ]);
  // Os três têm a linha das etiquetas (a medida): a zona tem duas linhas em todos, com ou sem motivo.
  for (const id of ['calmo', 'pede', 'dois']) expect(no(id).querySelector('.nagora')?.className, id).toBe('nagora l2');
  expect(no('calmo').classList.contains('pede')).toBe(false);
  expect(no('calmo').querySelector('.nprecisa')).toBeNull();
  expect(no('calmo').querySelector('.nagora > .nnow')?.className).toBe('nnow c2');
  // Um motivo: a linha dele, em cima, e a frase do agora na linha que sobra.
  const pede = no('pede');
  expect(pede.classList.contains('pede')).toBe(true);
  expect(pede.querySelector('.st.wait')?.textContent).toBe('Precisa de você');
  expect(pede.querySelector('.st.wait')?.getAttribute('title')).toBe('Precisa de você: 1 pergunta');
  expect(pede.querySelector('.nprecisa')?.textContent).toBe('Pergunta: Qual das duas?');
  expect(pede.querySelector('.nprecisa .pm')?.getAttribute('title')).toBe('Precisa de você: Qual das duas?');
  expect(pede.querySelector('.nagora > .nnow.c1')?.textContent).toBe('Qual das duas? Sigo com a A?');
  // Três motivos: dois à vista, o terceiro contado na dica, e a frase do agora cede o lugar.
  const dois = no('dois');
  expect([...dois.querySelectorAll('.nprecisa .pm')].map((e) => e.textContent)).toEqual(['Aprovar 1 comando: Bash · npm test', 'Pergunta: Sigo com a A?']);
  expect(dois.querySelector('.nprecisa')?.getAttribute('title')).toContain('E mais 1');
  expect(dois.querySelectorAll('.nagora > .nnow')).toHaveLength(1);
  expect(erros).toEqual([]);
});

test('os avisos da cabeça ficam numa fileira à parte, do mais para o menos importante, e não dentro do estado', async () => {
  const a = assunto('av', { estado: 'esperando', aprovacoes: 2, arquivada: true });
  const { no } = await montar([a], { limite: { rotulo: 'Sem limite', texto: 'Sem limite na conta Trabalho até 14:20.' } });
  const cabeca = no('av').querySelector('.nh')!;
  expect([...cabeca.children].map((e) => e.className.split(' ')[0])).toEqual(['st', 'nchips', 'av']);
  expect([...cabeca.querySelector('.nchips')!.children].map((e) => e.className.split(' ')[0])).toEqual(['apv', 'nteto', 'narq']);
  // O estado não tem o aviso dentro: é só a marca e o rótulo curto.
  expect(cabeca.querySelector('.st')?.textContent).toBe('Precisa de você');
});

test('a filha: o título, a zona com duas linhas (uma com rodapé) e o destaque de quem precisa da pessoa', async () => {
  const { no } = await montar([
    assunto('f1', { pai: 'p', branch: null, titulo: 'Testes do login', estado: 'esperando', precisa: [{ tipo: 'pergunta', texto: 'Sigo?', desde: null }, { tipo: 'pergunta', texto: 'E depois?', desde: null }] }),
    assunto('f2', { pai: 'p', branch: 'assunto/testes', titulo: 'Testes do login', estado: 'esperando', precisa: [{ tipo: 'pergunta', texto: 'Sigo?', desde: null }, { tipo: 'pergunta', texto: 'E depois?', desde: null }] }),
  ]);
  expect(no('f1').querySelector('.nagora')?.className).toBe('nagora l2');
  expect(no('f1').querySelectorAll('.nprecisa .pm')).toHaveLength(2);
  // Com rodapé a zona tem uma linha: o primeiro motivo fica com ela, e nada empurra o rodapé.
  expect(no('f2').querySelector('.nagora')?.className).toBe('nagora l1');
  expect(no('f2').querySelectorAll('.nprecisa .pm')).toHaveLength(1);
  expect(no('f2').querySelector('.nfoot .nbr')?.textContent).toBe('assunto/testes');
  expect(no('f2').classList.contains('pede')).toBe(true);
  expect(no('f2').querySelector('.nprinc')).toBeNull();
});

test('de longe (o cartão leve): o texto principal é o objetivo quando o título o repete, e o destaque continua', async () => {
  zoom = 0.3;
  const { no } = await montar([
    assunto('dup', { titulo: 'A loja deu "pode subir" (12/05/2026) pa…', objetivo: OBJETIVO, estado: 'esperando', precisa: [{ tipo: 'pergunta', texto: 'Sigo?', desde: null }] }),
    assunto('longo', { titulo: 'x', objetivo: `x ${'palavra '.repeat(80)}` }),
  ]);
  const c = no('dup');
  expect(c.querySelector('.ntitle')?.textContent).toBe(OBJETIVO);
  expect(c.getAttribute('title')).toBe(OBJETIVO);
  expect(c.classList.contains('pede')).toBe(true);
  expect(c.querySelectorAll('.nprinc, .nagora, .nfoot, .nchips, .av')).toHaveLength(0);
  // O objetivo enorme não vai inteiro para as centenas de cartões leves.
  expect(no('longo').querySelector('.ntitle')!.textContent!.length).toBeLessThanOrEqual(220);
  expect(no('longo').querySelector('.ntitle')!.textContent!.endsWith('…')).toBe(true);
});
