// @vitest-environment jsdom
// Os custos: o livro de custos da máquina escolhida (o desta em /api/custos e o do Servidor pelo repasse,
// em /api/m/servidor/custos), a semana contra a anterior, por papel e modelo, os mais caros com link, o desconhecido como
// desconhecido e o "Exportar CSV", que mostra o caminho gravado na máquina. DOM simulado e API de mentira.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { LinhaDeCusto, LivroDeCustos, SomaDeCusto } from '../../compartilhado/tipos.ts';
import { Custos } from './custos/Custos.tsx';
import { custoDaSoma, diaCurto, mediaPorExecucao, tokens, variacaoDaSemana } from './custos/formatos.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const T0 = { entrada: 0, saida: 0, cacheLida: 0, cacheCriada: 0 };
const soma = (chave: string, rotulo: string, custoUsd: number | null, execucoes = 1, semCusto = 0, link: string | null = null): SomaDeCusto => ({ chave, rotulo, link, execucoes, custoUsd, semCusto, tokens: { ...T0, entrada: 1500 }, tempoMs: 60_000 });
const linha = (mais: Partial<LinhaDeCusto>): LinhaDeCusto => ({
  fonte: 'sessao',
  em: '2026-12-01T13:00:00.000Z',
  maquina: 'Servidor',
  conta: 'Trabalho',
  modelo: 'opus',
  esforco: null,
  papel: 'sessao',
  issue: null,
  assunto: null,
  execucao: 'x',
  titulo: 'loja#12 Livro de custos',
  custoUsd: 3.5,
  tokens: null,
  tempoMs: 2_800_000,
  ok: true,
  ...mais,
});

function livro(maquina: string, mais: Partial<LivroDeCustos> = {}): LivroDeCustos {
  return {
    versao: 1,
    maquina,
    geradoEm: '2026-12-02T15:00:00.000Z',
    fuso: 'America/Sao_Paulo',
    fontes: [
      { fonte: 'sessao', estado: 'lida', linhas: 3, origem: '/d/medidas' },
      { fonte: 'pergunta', estado: 'ausente', linhas: 0, origem: '/d/perguntas' },
    ],
    total: soma('total', 'Total', 20.65, 10, 3),
    semana: { inicio: '2026-11-30', inicioAnterior: '2026-11-23', atual: soma('2026-11-30', 'Esta semana', 5.15, 7, 3), anterior: soma('2026-11-23', 'Semana anterior', 15.5, 3), anteriorAteAgora: soma('2026-11-23', 'até', 4, 2) },
    porIssue: [soma('loja#12', 'loja#12 Livro de custos', 5.15, 6, 2, 'https://github.com/exemplo/loja/issues/12'), soma('', '(sem issue)', 13.5, 3, 1)],
    porConta: [soma('Trabalho', 'Trabalho', 3.55, 3, 1), soma('', '(conta desconhecida)', null, 1, 1)],
    porModelo: [soma('Fable 5.2', 'Fable 5.2', 12.5)],
    porPapelEModelo: [soma('sessao|Fable 5.2|', 'Sessão do Quadro · Fable 5.2 · esforço ?', 12.5), soma('sessao|Opus|high', 'Sessão do Quadro · Opus · esforço high', 5.5, 2), soma('filha|Opus|', 'Filha · Opus · esforço ?', null, 1, 1)],
    porDia: [soma('2026-12-01', '2026-12-01', 5.15, 6, 2), soma('2026-12-02', '2026-12-02', null, 1, 1)],
    porSemana: [soma('2026-11-23', 'semana', 15.5, 3), soma('2026-11-30', 'semana', 5.15, 7, 3)],
    maisCaros: [soma('assunto:a1', 'Arrumar o login', 12.5), soma('issue:loja#12', 'loja#12 Livro de custos', 5.15, 6, 2, 'https://github.com/exemplo/loja/issues/12')],
    linhas: [linha({ custoUsd: null, papel: 'filha', ok: null }), linha({ issue: { repo: 'exemplo/loja', numero: 12, url: 'https://github.com/exemplo/loja/issues/12' } })],
    totalDeLinhas: 10,
    ...mais,
  };
}

const MAQUINAS = [
  { id: 'local', nome: 'Notebook' },
  { id: 'servidor', nome: 'Servidor' },
];
let respostas: Record<string, () => Response>;
let pedidos: { url: string; metodo: string }[];
const json = (status: number, corpo: unknown) => () => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  pedidos = [];
  respostas = {
    'GET /api/custos': json(200, livro('Notebook')),
    'GET /api/m/servidor/custos': json(200, livro('Servidor')),
    'POST /api/m/servidor/custos/exportar': json(200, { maquina: 'Servidor', arquivo: '/home/ana/.local/share/quadro-app/custos/custos-2026-12-02-120000.csv', linhas: 10 }),
    'POST /api/custos/exportar': json(404, { erro: 'rota não encontrada' }),
  };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? 'GET';
    pedidos.push({ url, metodo });
    const r = respostas[`${metodo} ${url}`];
    if (!r) throw new TypeError('Failed to fetch');
    return r();
  });
});

const montadas: (() => void)[] = [];
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  vi.unstubAllGlobals();
});

const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

async function montar(visivel = true): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => (raiz.unmount(), div.remove()));
  await act(async () => raiz.render(<Custos maquinas={MAQUINAS} visivel={visivel} />));
  await esperar();
  return div;
}

const texto = (div: HTMLElement, sel: string) => div.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const clicar = (el: Element | null | undefined) => act(async () => void (el as HTMLElement).click());

test('a semana contra a anterior, as fontes, por papel e modelo e os mais caros com link; o desconhecido nunca é zero', async () => {
  const div = await montar();
  expect(pedidos[0]).toEqual({ url: '/api/custos', metodo: 'GET' });
  expect(texto(div, '[data-semana]')).toContain('Esta semana, desde seg 30/11');
  expect(texto(div, '[data-semana] [data-valor]')).toBe('US$ 5,15 + 3 sem custo');
  expect(texto(div, '[data-variacao]')).toBe('+29%');
  expect(texto(div, '[data-fontes]')).toContain('Perguntas ao lado: nada nesta máquina');
  expect(div.querySelector('[data-eixo="epico"]')).toBeNull();
  expect(texto(div, '[data-papel] [data-chave="filha|Opus|"]')).toContain('desconhecido');
  expect(texto(div, '[data-papel] [data-chave="filha|Opus|"]')).not.toContain('US$ 0,00');
  expect(texto(div, '[data-papel] [data-chave="sessao|Opus|high"]')).toContain('US$ 2,75');
  const caros = [...div.querySelectorAll('[data-mais-caros] li')];
  expect(caros).toHaveLength(2);
  expect(caros[1]!.querySelector('a')?.getAttribute('href')).toBe('https://github.com/exemplo/loja/issues/12');
  expect(texto(div, '[data-eixo="conta"] [data-chave=""]')).toContain('desconhecido');
  expect(texto(div, '[data-eixo="dia"] [data-chave="2026-12-02"]')).toContain('desconhecido');
  expect(texto(div, '[data-linhas]')).toContain('2 de 10');
  expect([...div.querySelectorAll('[data-linhas] tbody tr')][0]!.textContent).toContain('desconhecido');
});

test('o seletor de máquina lê o Servidor pelo repasse, e Exportar CSV mostra o caminho gravado lá', async () => {
  const div = await montar();
  await clicar([...div.querySelectorAll('[aria-label="Máquina"] button')].find((b) => b.textContent?.startsWith('Servidor')));
  await esperar();
  expect(pedidos.some((p) => p.url === '/api/m/servidor/custos')).toBe(true);
  await clicar(div.querySelector('[data-exportar]'));
  await esperar();
  expect(pedidos.at(-1)).toEqual({ url: '/api/m/servidor/custos/exportar', metodo: 'POST' });
  expect(texto(div, '[data-csv]')).toBe('CSV com 10 linhas gravado no Servidor: /home/ana/.local/share/quadro-app/custos/custos-2026-12-02-120000.csv');
});

test('Quadro de outra versão (404) e máquina sem resposta: o aviso diz o que é e a última leitura fica', async () => {
  const div = await montar();
  await clicar(div.querySelector('[data-exportar]'));
  await esperar();
  expect(texto(div, '[role="alert"]')).toContain('O CSV não foi gravado');
  respostas['GET /api/m/servidor/custos'] = json(404, { erro: 'rota não encontrada' });
  await clicar([...div.querySelectorAll('[aria-label="Máquina"] button')].find((b) => b.textContent?.startsWith('Servidor')));
  await esperar();
  expect(texto(div, '.caixa.ruim:last-of-type')).toContain('não tem o livro de custos');
});

test('com a aba fechada, nada é lido', async () => {
  await montar(false);
  expect(pedidos).toEqual([]);
});

test('formatos: desconhecido, média só do que tem custo, tokens, variação e o dia curto', () => {
  expect(custoDaSoma(soma('a', 'a', null, 2, 2))).toBe('desconhecido');
  expect(custoDaSoma(soma('a', 'a', null, 0, 0))).toBe('—');
  expect(custoDaSoma(soma('a', 'a', 1.5, 3, 1))).toBe('US$ 1,50 + 1 sem custo');
  expect(mediaPorExecucao(soma('a', 'a', 3, 3, 1))).toBe(1.5);
  expect(mediaPorExecucao(soma('a', 'a', null, 1, 1))).toBeNull();
  expect(tokens({ entrada: 1_200_000, saida: 300_000, cacheLida: 0, cacheCriada: 0 })).toBe('1,5 mi');
  expect(tokens(null)).toBe('—');
  expect(variacaoDaSemana(livro('Notebook'))).toBe('+29%');
  expect(variacaoDaSemana(livro('Notebook', { semana: { ...livro('Notebook').semana, anteriorAteAgora: soma('x', 'x', null, 0) } }))).toBeNull();
  expect(diaCurto('2026-11-30')).toBe('seg 30/11');
});
