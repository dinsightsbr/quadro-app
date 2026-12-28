// @vitest-environment jsdom
// "Passar para outra máquina": os commits e os arquivos que vão aparecem antes, e só o segundo clique passa.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, OQueVai, ResultadoAcao } from '../../compartilhado/tipos.ts';
import { Passar } from './painel/Passar.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ASSUNTO = { id: 'a1', repo: { chave: 'acme/loja' }, branch: 'assunto/login' } as unknown as Assunto;
const MAQUINAS = [{ id: 'local', nome: 'notebook', local: true, estado: 'ligada' }, { id: 'servidor', nome: 'servidor', local: false, estado: 'ligada' }];
const OPCOES = { repos: [{ chave: 'acme/loja', nome: 'loja', raiz: '/r/loja' }], contas: [{ id: 'padrao', nome: 'Padrão', sigla: 'Pa', cor: 'azul', pasta: '/c', app: true, uso: null }], modos: ['default'] };

let pedidos: unknown[];
let respostas: ResultadoAcao[];
let desmontar: (() => void) | null = null;
beforeEach(() => {
  pedidos = [];
  vi.stubGlobal('fetch', async (url: string, o?: { body?: string }) => {
    let corpo: unknown = OPCOES;
    if (url === '/api/maquinas') corpo = MAQUINAS;
    if (url === '/api/passar') {
      pedidos.push(JSON.parse(o!.body!));
      corpo = respostas.shift();
    }
    if (url === '/api/confianca') corpo = { ok: true, simulado: false, mensagem: 'Você confia' };
    return new Response(JSON.stringify(corpo), { status: 200 });
  });
});
afterEach(() => {
  if (desmontar) act(desmontar);
  desmontar = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const esperar = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

const base = { simulado: false, passos: [] };
const VAI: OQueVai = {
  arquivos: [{ caminho: 'config.json', situacao: 'mudou' }, { caminho: 'notas/pla\u202eno.md', situacao: 'novo' }, { caminho: 'saiu.txt', situacao: 'passou' }],
  commits: [{ commit: 'a'.repeat(40), titulo: '<b>notas</b>' }],
  assinatura: '1'.repeat(32),
};
async function abrir() {
  const avisos: string[] = [];
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  desmontar = () => raiz.unmount();
  await act(async () => raiz.render(<Passar id="a1" assunto={ASSUNTO} avisar={(t) => void avisos.push(t)} avisarAcao={(r) => void avisos.push(r.mensagem)} recarregar={() => {}} />));
  await esperar();
  const clicar = async (t: string) => {
    const botao = [...div.querySelectorAll('button')].find((b) => b.textContent?.trim() === t);
    expect(botao, t).toBeTruthy();
    await act(async () => botao!.click());
    await esperar();
  };
  await clicar('Passar para outra máquina');
  await act(async () => {
    const s = div.querySelector<HTMLSelectElement>('select[aria-label="Máquina de destino"]')!;
    s.value = 'servidor';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await esperar();
  return { div, avisos, clicar, linhas: (o: string) => [...div.querySelectorAll(`[data-${o}] li`)].map((l) => l.textContent) };
}
const PEDIDO = { id: 'a1', de: 'local', para: 'servidor', contaDestino: 'padrao' };

test('a primeira resposta vira a lista inteira, como texto; cancelar não manda nada, e confirmar manda a assinatura do que foi visto', async () => {
  const lista = { ...base, ok: false, mensagem: 'Confira', confirmar: true, passagem: VAI };
  respostas = [lista, lista, { ...base, ok: true, mensagem: 'Foi.' }];
  const t = await abrir();
  await t.clicar('Passar');
  expect(t.div.querySelector('[data-passar-lista]')!.textContent).toContain('1 commit que ele ainda não tem e 3 arquivos');
  expect(t.linhas('commits')).toEqual(['aaaaaaa <b>notas</b>']);
  expect(t.linhas('arquivos')).toEqual(['config.json mudou', 'notas/pla⟨U+202E⟩no.md novo', 'saiu.txt entrou e saiu, mas fica na história']);
  expect(t.avisos).toEqual([]);
  await t.clicar('Cancelar');
  expect(t.div.querySelector('[data-passar-lista]')).toBeNull();
  await t.clicar('Passar');
  await t.clicar('Levar isto e passar');
  expect(pedidos).toEqual([PEDIDO, PEDIDO, { ...PEDIDO, visto: VAI.assinatura }]);
  expect(t.avisos).toEqual(['Foi.']);
});

test('mudou entre ver e confirmar: nada passa, o aviso diz, e a lista nova fica no lugar', async () => {
  const nova = { ...VAI, commits: [], assinatura: '2'.repeat(32) };
  respostas = [{ ...base, ok: false, mensagem: 'Confira', confirmar: true, passagem: VAI }, { ...base, ok: false, mensagem: 'Mudou', confirmar: true, passagem: nova }, { ...base, ok: true, mensagem: 'Foi.' }];
  const t = await abrir();
  await t.clicar('Passar');
  await t.clicar('Levar isto e passar');
  expect(t.avisos).toEqual(['Mudou']);
  expect(t.linhas('commits')).toEqual([]);
  await t.clicar('Levar isto e passar');
  expect(pedidos.at(-1)).toEqual({ ...PEDIDO, visto: nova.assinatura });
});

test('sem confiança no repositório daqui, a caixa pergunta, e só há a resposta "Confiar"', async () => {
  respostas = [{ ...base, ok: false, mensagem: 'x', confianca: { pasta: '/r/loja', repo: '/r/loja', itens: [], mais: 0, versao: 'v', soConfiando: true } }, { ...base, ok: true, mensagem: 'Foi.' }];
  const t = await abrir();
  await t.clicar('Passar');
  expect(t.div.querySelector('[data-confianca]')!.textContent).not.toContain('Abrir sem a configuração');
  await t.clicar('Confiar');
  expect(pedidos).toEqual([PEDIDO, PEDIDO]);
  expect(t.div.querySelector('[data-confianca]')).toBeNull();
});
