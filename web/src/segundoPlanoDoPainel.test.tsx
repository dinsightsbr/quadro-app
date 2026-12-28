// @vitest-environment jsdom
// O que roda em segundo plano, no painel: a faixa clicável, a lista e o "Não precisa mais" (o parar pelo SDK, com
// confirmação, e o pedido à sessão por mensagem quando o SDK não para). A API é de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mensagemNaoPrecisaMais, type TarefaEmAndamento } from '../../compartilhado/segundoPlano.ts';
import { EmSegundoPlano, itensDoSegundoPlano } from './painel/SegundoPlano.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HA_6_MIN = new Date(Date.now() - 6 * 60_000 - 5000).toISOString();
const TESTES: TarefaEmAndamento = { id: 'b1', descricao: 'npm run test:e2e', desde: HA_6_MIN, tipo: 'comando' };
const REVISAO: TarefaEmAndamento = { id: 'a1', descricao: 'Revisar o PR 12', desde: new Date().toISOString(), tipo: 'agente', pedido: 'Leia o diff do PR 12 e <b>aponte</b> os riscos.', resumo: 'Lendo servidor/http.ts', ferramenta: 'Read', usos: 7 };

let posts: { url: string; corpo: unknown }[] = [];
let respostas: Record<string, unknown> = {};
const avisos: string[] = [];
const montadas: (() => void)[] = [];

beforeEach(() => {
  posts = [];
  respostas = {};
  avisos.length = 0;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    posts.push({ url, corpo: JSON.parse(String(init?.body ?? '{}')) });
    const dados = Object.entries(respostas).find(([fim]) => url.endsWith(fim))?.[1] ?? { ok: true, simulado: false, mensagem: 'Pedido de parar enviado.', passos: [] };
    return new Response(JSON.stringify(dados), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const esperar = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function montar(el: ReactElement): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  return div;
}
const nada = () => {};
const faixa = (extra: Partial<Parameters<typeof EmSegundoPlano>[0]> = {}) => <EmSegundoPlano id="pai" tarefas={[TESTES, REVISAO]} avisar={(t) => avisos.push(t)} avisarAcao={(r) => avisos.push(r.mensagem)} recarregar={nada} {...extra} />;
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto);
const clicar = async (el: Element | undefined | null) => {
  expect(el).toBeTruthy();
  await act(async () => void (el as HTMLElement).click());
  await esperar();
};
const textoDe = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

test('sem tarefa em segundo plano não há faixa; com elas, a faixa diz quantas, qual é a mais antiga e há quanto tempo', async () => {
  let tela = await montar(faixa({ tarefas: [] }));
  expect(tela.querySelector('.spl')).toBeNull();
  tela = await montar(faixa());
  const f = tela.querySelector<HTMLButtonElement>('.spl-faixa')!;
  expect(textoDe(f)).toBe('2 tarefas em segundo planonpm run test:e2e e mais 1 · há 6 min');
  expect(f.getAttribute('aria-expanded')).toBe('false');
  expect(tela.querySelector('.spl-lista')).toBeNull();
});

test('clicar abre a lista: o tipo, a descrição, há quanto tempo roda e o andamento que a sessão informou, tudo como texto', async () => {
  const tela = await montar(faixa());
  await clicar(tela.querySelector('.spl-faixa'));
  expect(tela.querySelector('.spl-faixa')?.getAttribute('aria-expanded')).toBe('true');
  const itens = [...tela.querySelectorAll('.sp-item')];
  expect(itens.map((i) => textoDe(i.querySelector('.sp-cab')))).toEqual(['Comandonpm run test:e2e', 'SubagenteRevisar o PR 12']);
  expect(textoDe(itens[0]!.querySelector('.sp-meta'))).toBe('Rodando há 6 min');
  expect(textoDe(itens[1]!.querySelector('.sp-meta'))).toBe('Rodando há menos de 1 minúltima ferramenta: Read · 7 usos de ferramenta');
  expect(textoDe(itens[1]!.querySelector('.sp-resumo'))).toBe('Lendo servidor/http.ts');
  // O pedido é texto do modelo: aparece como texto, sem virar HTML.
  const pedido = itens[1]!.querySelector('.sp-pedido pre')!;
  expect(pedido.textContent).toBe('Leia o diff do PR 12 e <b>aponte</b> os riscos.');
  expect(pedido.children.length).toBe(0);
  expect(posts).toEqual([]);
});

test('"Não precisa mais" só para com a confirmação: aí pede ao Claude Code da sessão (o stopTask do SDK) pela rota da tarefa', async () => {
  const tela = await montar(faixa());
  await clicar(tela.querySelector('.spl-faixa'));
  const item = tela.querySelector('.sp-item')!;
  await clicar(botao(item, 'Não precisa mais'));
  expect(posts).toEqual([]);
  expect(textoDe(item.querySelector('.sp-nota'))).toContain('Parar esta tarefa?');
  // Cancelar não manda nada.
  await clicar(botao(item, 'Cancelar'));
  expect(posts).toEqual([]);
  await clicar(botao(item, 'Não precisa mais'));
  await clicar(botao(item, 'Parar a tarefa'));
  expect(posts).toEqual([{ url: '/api/assuntos/pai/tarefas-em-segundo-plano/b1/parar', corpo: {} }]);
  expect(avisos).toEqual(['Pedido de parar enviado.']);
});

test('o SDK não parou: o erro aparece na tarefa, e sobra pedir à sessão por uma mensagem comum da pessoa', async () => {
  respostas = { '/parar': { ok: false, simulado: false, mensagem: 'O Claude Code não parou a tarefa: recusado. Dá para pedir à sessão, por mensagem, que a encerre.', passos: [] } };
  const tela = await montar(faixa());
  await clicar(tela.querySelector('.spl-faixa'));
  const item = tela.querySelector('.sp-item')!;
  await clicar(botao(item, 'Não precisa mais'));
  await clicar(botao(item, 'Parar a tarefa'));
  expect(textoDe(item.querySelector('.sp-erro'))).toContain('O Claude Code não parou a tarefa');
  expect(botao(item, 'Parar a tarefa')).toBeUndefined();
  respostas = { '/mensagem': { ok: true, simulado: false, mensagem: 'Mensagem enviada.', passos: [] } };
  await clicar(botao(item, 'Pedir à sessão que encerre'));
  expect(posts.at(-1)).toEqual({ url: '/api/assuntos/pai/mensagem', corpo: { texto: mensagemNaoPrecisaMais(TESTES) } });
  expect(mensagemNaoPrecisaMais(TESTES)).toBe('Não preciso mais da tarefa em segundo plano «npm run test:e2e». Encerre essa tarefa agora e siga sem o resultado dela.');
  expect(textoDe(item.querySelector('.sp-acoes'))).toBe('Pedido mandado à sessão.');
});

test('o Quadro de versão anterior (outra máquina) só dá o resumo: a lista mostra a tarefa mais antiga, e parar é pedir à sessão', async () => {
  const resumo = { n: 2, descricao: 'Vigia do CI', desde: HA_6_MIN };
  expect(itensDoSegundoPlano(undefined, resumo)).toEqual([{ id: null, descricao: 'Vigia do CI', desde: HA_6_MIN, tipo: 'outro' }]);
  expect(itensDoSegundoPlano(undefined, undefined)).toEqual([]);
  const tela = await montar(faixa({ id: 'servidor:pai', tarefas: undefined, resumo }));
  expect(textoDe(tela.querySelector('.spl-faixa'))).toBe('2 tarefas em segundo planoVigia do CI e mais 1 · há 6 min');
  await clicar(tela.querySelector('.spl-faixa'));
  const item = tela.querySelector('.sp-item')!;
  await clicar(botao(item, 'Não precisa mais'));
  expect(botao(item, 'Parar a tarefa')).toBeUndefined();
  await clicar(botao(item, 'Pedir à sessão que encerre'));
  expect(posts.map((p) => p.url)).toEqual(['/api/m/servidor/assuntos/pai/mensagem']);
  // Com o terminal conduzindo a conversa, nada é pedido à sessão por aqui.
  const outra = await montar(faixa({ tarefas: undefined, resumo, bloqueio: 'O terminal conduz a conversa.' }));
  await clicar(outra.querySelector('.spl-faixa'));
  await clicar(botao(outra, 'Não precisa mais'));
  expect((botao(outra, 'Pedir à sessão que encerre') as HTMLButtonElement).disabled).toBe(true);
});
