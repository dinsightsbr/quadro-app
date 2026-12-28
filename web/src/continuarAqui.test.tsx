// @vitest-environment jsdom
// "Continuar aqui" no painel inteiro: na conversa aberta por fora do Quadro, a faixa fica no lugar do campo de mensagem;
// um clique e o detalhe volta com a sessão, o campo aparece e ganha o foco. A da pasta do app abre a lista de contas e
// segue na conta escolhida, e sem o campo `assumir` não há faixa nenhuma. A API é de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, Fio as DadosFio, ResultadoAcao, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { Painel } from './painel/Painel.tsx';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = 'de-fora';
const uso = (contaId: string) => ({ contaId, lidoEm: null, h5: 10, semana: 30, h5ZeraEm: null, semanaZeraEm: null, outras: [] });
const PESSOAL: ContaComUso = { id: 'B2', nome: 'Pessoal', sigla: 'Pe', cor: 'azul', pasta: '/contas/B2', app: false, uso: uso('B2') };
const ESTUDOS: ContaComUso = { id: 'K1', nome: 'Estudos', sigla: 'Estudos', cor: 'azul', pasta: '/contas/K1', app: false, uso: uso('K1') };
const APP = { id: 'padrao', nome: 'Padrão', sigla: 'Pa', cor: 'azul', pasta: '/home/.claude', app: true, uso: null } as unknown as ContaComUso;
const assunto = (extra: object = {}) =>
  ({
    id: ID, sessionId: ID, titulo: 'Arrumar a lista de compras', tituloEditado: false, objetivo: null, objetivoEm: null, estado: 'esperando', processo: false,
    contaId: 'B2', contas: ['B2'], repo: { chave: 'acme/compras', nome: 'compras', dono: 'acme', raiz: '/r/compras' }, cwd: '/r/compras', branch: 'main', ehWorktree: false, maquina: 'Notebook',
    pai: null, filhas: [], pos: null, cor: null, agora: null, primeiraData: null, ultimaData: null, mensagens: 2, entrypoint: 'cli', origem: 'interativa', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: false, aprovacoes: 0,
    ...extra,
  }) as unknown as Assunto;
const SESSAO: SessaoQuadro = { viva: true, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: 'claude-opus-5-5', esforco: null, esforcoEmUso: null, modo: 'default', leitura: false };
const detalhe = (extra: Partial<AssuntoDetalhe> = {}, doAssunto: object = {}): AssuntoDetalhe => {
  const a = assunto(doAssunto);
  return {
    assunto: a, raiz: a, familia: [a], conta: PESSOAL, outrasContas: [ESTUDOS], prs: [], prsCarregando: false,
    progresso: { etapas: [], feitas: 1, total: 4, prontoParaFechar: false, pendencias: [] }, worktrees: [], artefatos: [],
    capitulos: [{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: null, compactado: false, manual: false }], trocas: [], sessao: null, podeBifurcar: false,
    acoes: { abrirNoApp: false, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null, assumir: { pode: true, motivo: null } },
    ...extra,
  };
};
const DO_QUADRO = () => detalhe({ sessao: SESSAO, acoes: { abrirNoApp: false, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null } }, { quadro: true, assumida: true });
const FEITO: ResultadoAcao = { ok: true, simulado: false, mensagem: 'A conversa continua aqui: a sessão foi reaberta pelo Quadro na conta Pessoal, e o campo de mensagem já vale. Nada foi enviado.', passos: [] };

let atual: AssuntoDetalhe;
let respostas: ResultadoAcao[];
let chamadas: { url: string; corpo: Record<string, unknown> }[];
const montadas: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  atual = detalhe();
  respostas = [];
  chamadas = [];
  fingirFluxo();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      chamadas.push({ url, corpo: JSON.parse(String(init.body)) as Record<string, unknown> });
      return new Response(JSON.stringify(respostas.shift() ?? { ok: false, simulado: false, mensagem: 'sem resposta no teste', passos: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    const fio: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: false, eventos: [{ id: 'e0', pos: 0, em: '2026-12-23T10:00:00.000Z', k: 'u', txt: 'arrume a lista de compras', origem: 'terminal', cortado: false }] };
    const dados = url.includes('/fio?') ? fio : url.endsWith('/abas') ? { decisoes: { doClaude: [], doDono: [] }, artefatos: [] } : atual;
    return new Response(JSON.stringify(dados), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const ate = async (cond: () => boolean, oQue: string) => {
  for (let i = 0; i < 100 && !cond(); i += 1) await esperar(10);
  expect(cond(), oQue).toBe(true);
};
type AvisoDeAcao = [ResultadoAcao];
async function montar(extra: object = {}) {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  const avisos: AvisoDeAcao[] = [];
  let versao = 1;
  const el = (): ReactElement => (
    <Painel id={ID} versao={versao} simular={false} aoSelecionar={() => {}} avisar={() => {}} avisarAcao={(...a: unknown[]) => void avisos.push(a as AvisoDeAcao)} recarregar={() => void (versao += 1, act(() => raiz.render(el())))} {...extra} />
  );
  await act(async () => raiz.render(el()));
  await esperar(180);
  return { div, avisos };
}
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto);
const clicar = async (el: Element | null | undefined) => {
  expect(el, 'elemento para clicar').toBeTruthy();
  await act(async () => void (el as HTMLElement).click());
  await esperar();
};
const CAMPO = 'textarea[aria-label="Mensagem para a sessão"]';
const faixa = (raiz: Element) => raiz.querySelector<HTMLElement>('[data-continuar-aqui]');

test('a conversa aberta por fora: a faixa no lugar do campo; um clique, o campo aparece com o foco e nada é enviado', async () => {
  const { div, avisos } = await montar();
  // Antes: sem campo de mensagem, a faixa com o botão, e o cabeçalho continua com "Abrir no terminal".
  expect(div.querySelector(CAMPO)).toBeNull();
  expect(faixa(div)!.dataset.continuarAqui).toBe('pode');
  expect(faixa(div)!.closest('.col-fio'), 'a faixa fica na coluna do fio, onde o campo fica').toBeTruthy();
  expect(botao(div, 'Abrir no terminal')).toBeTruthy();
  expect(botao(div, 'Assumir conversa')).toBeUndefined();

  respostas.push(FEITO);
  atual = DO_QUADRO();
  await clicar(botao(div, 'Continuar aqui'));
  await ate(() => div.querySelector(CAMPO) !== null, 'o campo de mensagem não apareceu');
  // Do clique só saiu o pedido de trazer a conversa: sem conta, sem pasta e sem mensagem.
  expect(chamadas).toEqual([{ url: `/api/assuntos/${ID}/assumir`, corpo: {} }]);
  expect(avisos.at(-1)![0]).toMatchObject({ ok: true });
  expect(faixa(div)).toBeNull();
  expect(document.activeElement).toBe(div.querySelector(CAMPO));
  // O modelo, o esforço e o modo ao lado do campo já valem: a pessoa pode trocar o modo antes da primeira mensagem.
  expect(div.querySelector('.comp select, .comp [aria-label*="Modo"]')).toBeTruthy();
});

test('quando o servidor diz que não dá, o botão fica desligado e o motivo fica escrito na faixa', async () => {
  atual = detalhe({ acoes: { abrirNoApp: false, emUso: true, motivoEmUso: 'processo 4242', podeRetomar: true, motivoRetomar: null, assumir: { pode: false, motivo: 'A conversa está em uso (o processo 4242 do Claude Code está com ela).' } } });
  const { div } = await montar();
  expect(botao(div, 'Continuar aqui')!.disabled).toBe(true);
  expect(faixa(div)!.textContent).toMatch(/processo 4242/);
  await clicar(botao(div, 'Continuar aqui'));
  expect(chamadas).toEqual([]);
});

test('noutra conta: "Continuar em outra conta" abre a lista, e "Continuar aqui" na conta escolhida copia a conversa e segue por aqui', async () => {
  atual = detalhe({ conta: APP, outrasContas: [PESSOAL, ESTUDOS], acoes: { abrirNoApp: true, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null, assumir: { pode: true, motivo: null } } }, { contaId: 'padrao', contas: ['padrao'] });
  const { div } = await montar();
  await clicar(div.querySelector('.cab-det'));
  await clicar(botao(div, 'Continuar em outra conta'));
  // A lista de contas abre, e a conta escolhida mostra os dois caminhos.
  await ate(() => [...div.querySelectorAll('.accopt')].some((b) => b.textContent?.includes('Pessoal')), 'a lista de contas não abriu');
  await clicar([...div.querySelectorAll('.accopt')].find((b) => b.textContent?.includes('Pessoal')));
  const confirmacao = div.querySelector('.accconf')!;
  expect(confirmacao.textContent).toMatch(/Copiar a conversa para Pessoal e seguir de lá: aqui no Quadro .*nada é enviado agora.* ou num terminal/);
  expect(botao(confirmacao, 'Abrir no Terminal')).toBeTruthy();
  respostas.push({ ...FEITO, mensagem: 'A conversa foi copiada para a conta Pessoal e continua aqui.' });
  atual = DO_QUADRO();
  await clicar(botao(confirmacao, 'Continuar aqui'));
  await ate(() => div.querySelector(CAMPO) !== null, 'o campo de mensagem não apareceu');
  expect(chamadas).toEqual([{ url: `/api/assuntos/${ID}/continuar-aqui`, corpo: { contaId: 'B2' } }]);
  expect(document.activeElement).toBe(div.querySelector(CAMPO));
});

test('conversa que ainda não gravou nada (sem o campo `assumir`): não há faixa', async () => {
  atual = detalhe({ acoes: { abrirNoApp: false, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null } });
  const { div } = await montar();
  expect(faixa(div)).toBeNull();
  expect(div.querySelector(CAMPO)).toBeNull();
  expect(botao(div, 'Abrir no terminal')).toBeTruthy();
});
