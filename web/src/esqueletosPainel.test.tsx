// @vitest-environment jsdom
// Os esqueletos do painel do assunto: enquanto a primeira resposta não chega, o lugar do conteúdo leva o esqueleto
// (aria-busy, com a forma do que vem), nunca o estado vazio; quando chega, ele sai e o conteúdo entra no mesmo lugar; e a
// recarga (a `versao` nova) não volta ao esqueleto. DOM simulado e API de mentira, com os pedidos escolhidos presos até o
// teste soltar.

import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, EventoFio, Fio as DadosFio, MaquinaInfo, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { Painel } from './painel/Painel.tsx';
import { Passar } from './painel/Passar.tsx';
import { Promover } from './painel/Promover.tsx';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ---- Dados sintéticos ----

const conta = (id: string, nome: string, h5: number): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2).toUpperCase(), cor: 'azul', pasta: `/contas/${id}`, app: false, uso: { contaId: id, lidoEm: null, h5, semana: 20, h5ZeraEm: null, semanaZeraEm: null, outras: [] } });
const Trabalho = conta('trabalho', 'Trabalho', 4);
const PESSOAL = conta('pessoal', 'Pessoal', 10);
const ASSUNTO = {
  id: 'pai', sessionId: 'pai', titulo: 'Mapear as entregas', tituloEditado: false, objetivo: 'Cruzar as regras', objetivoEm: null, estado: 'esperando', processo: true,
  contaId: 'trabalho', contas: ['trabalho'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, cwd: '/r/loja', branch: 'assunto/x', ehWorktree: true, maquina: 'Notebook',
  pai: null, filhas: [], pos: null, cor: null, agora: null, primeiraData: null, ultimaData: null, mensagens: 2, entrypoint: 'sdk-ts', origem: 'headless', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: true, aprovacoes: 0,
} as unknown as Assunto;
const SESSAO: SessaoQuadro = { viva: true, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: 'claude-opus-5-5', esforcoEmUso: 'high', modo: 'default', leitura: false };
const detalhe = (extra: Partial<AssuntoDetalhe> = {}): AssuntoDetalhe => ({
  assunto: ASSUNTO, raiz: ASSUNTO, familia: [ASSUNTO], conta: Trabalho, outrasContas: [PESSOAL], prs: [], prsCarregando: false,
  progresso: { etapas: [], feitas: 1, total: 4, prontoParaFechar: false, pendencias: [] }, worktrees: [], artefatos: [],
  capitulos: [{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: null, compactado: false, manual: false }], trocas: [], sessao: SESSAO, podeBifurcar: true,
  acoes: { abrirNoApp: false, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null },
  ...extra,
});
const ev = (e: Record<string, unknown>, i: number) => ({ id: `e${i}`, pos: i, em: '2026-12-02T10:00:00.000Z', ...e }) as EventoFio;
const FIO: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: true, eventos: [ev({ k: 'u', txt: 'Mapeie as regras', origem: 'humano', cortado: false }, 0), ev({ k: 'a', txt: 'Feito, mapeado.', cortado: false }, 1)] };

let rotas: Record<string, () => unknown>;
/** Os caminhos que esperam o portão. */
let presos: RegExp[] = [];
let portao: Promise<void> = Promise.resolve();
let abrirPortao: () => void = () => {};

/** Prende, a partir de agora, os pedidos cujo caminho casa com algum padrão. */
function prender(...padroes: RegExp[]): void {
  portao = new Promise<void>((r) => (abrirPortao = r));
  presos = padroes;
}
async function soltar(): Promise<void> {
  presos = [];
  abrirPortao();
  await esperar(60);
}

beforeEach(() => {
  localStorage.clear();
  presos = [];
  rotas = {
    'GET /api/assuntos/pai': () => detalhe(),
    'GET /api/assuntos/pai/fio': () => FIO,
    'GET /api/maquinas': () => [{ id: 'local', nome: 'Notebook', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null }, { id: 'servidor', nome: 'Servidor', local: false, estado: 'ligada', vistoEm: null, host: 'servidor', motivo: null }],
    'POST /api/assuntos/pai/promover/plano': () => ({ pode: false, motivo: 'a filha está no meio de um turno' }),
    'POST /api/assuntos/pai/fechar/simular': () => ({ assinatura: 'x', itens: [], avisos: [], sessoesVivas: [], simular: false }),
  };
  fingirFluxo();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? 'GET';
    const caminho = url.split('?')[0]!;
    if (presos.some((p) => p.test(caminho))) await portao;
    const rota = rotas[`${metodo} ${caminho}`];
    if (!rota) return new Response(JSON.stringify({ erro: `sem rota ${metodo} ${caminho}` }), { status: 404, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify(rota()), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});

const montadas: (() => void)[] = [];
afterEach(async () => {
  // Os pedidos presos saem antes da limpeza: nada fica esperando depois do teste.
  abrirPortao();
  await esperar(10);
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function montar(el: ReactElement): Promise<{ div: HTMLElement; raiz: Root }> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await esperar(60);
  return { div, raiz };
}
async function clicar(el: Element | null | undefined): Promise<void> {
  expect(el, 'elemento para clicar').toBeTruthy();
  await act(async () => void (el as HTMLElement).click());
  await esperar();
}
const botao = (raiz: ParentNode, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const ocupados = (raiz: ParentNode) => [...raiz.querySelectorAll('[aria-busy="true"]')];
const nada = () => {};

// ---- O painel ----

const painel = (versao = 1) => <Painel id="pai" versao={versao} simular={false} aoSelecionar={nada} avisar={nada} avisarAcao={nada} recarregar={nada} />;

test('painel, abrindo o assunto: o esqueleto dos detalhes e do fio, sem "a sessão ainda não começou"; o assunto lido troca no lugar', async () => {
  prender(/\/assuntos\/pai$/);
  const { div } = await montar(painel());
  const [esq, ...resto] = ocupados(div);
  expect(resto).toHaveLength(0);
  expect(esq?.textContent).toBe('Lendo o assunto…');
  expect(esq?.querySelectorAll('.bloco .esq-linha').length).toBeGreaterThan(0);
  expect(esq?.querySelectorAll('.ev').length).toBeGreaterThan(1);
  expect(div.querySelector('.crumb')?.textContent).toBe('Abrindo o assunto…');
  expect(div.textContent).not.toContain('A sessão ainda não começou');
  await soltar();
  expect(ocupados(div)).toHaveLength(0);
  expect(div.querySelector('.ph.cab')).toBeTruthy();
  expect(div.textContent).toContain('Feito, mapeado.');
});

test('fio, lendo a conversa: o capítulo aberto leva o esqueleto com a forma das mensagens, sem "nenhuma mensagem"', async () => {
  prender(/\/fio$/);
  const { div } = await montar(painel());
  const [esq, ...resto] = ocupados(div);
  expect(resto).toHaveLength(0);
  expect(esq?.closest('.thread')).toBeTruthy();
  expect(esq?.textContent).toBe('Lendo a conversa…');
  expect(esq?.querySelectorAll('.ev .esq-linha').length).toBeGreaterThan(2);
  expect(div.textContent).not.toContain('Nenhuma mensagem neste capítulo');
  await soltar();
  expect(ocupados(div)).toHaveLength(0);
  expect(div.textContent).toContain('Mapeie as regras');
});

test('painel, recarga (versao nova): com o assunto e o fio à vista, a releitura presa não volta ao esqueleto', async () => {
  const { div, raiz } = await montar(painel(1));
  expect(div.textContent).toContain('Feito, mapeado.');
  prender(/./);
  await act(async () => raiz.render(painel(2)));
  await esperar(60);
  expect(ocupados(div)).toHaveLength(0);
  expect(div.querySelector('.ph.cab')).toBeTruthy();
  expect(div.textContent).toContain('Feito, mapeado.');
});

test('promover, conferindo o plano: o esqueleto no lugar da confirmação; o plano lido troca no lugar', async () => {
  prender(/\/promover\/plano$/);
  const { div } = await montar(<Promover id="pai" simular={false} pedido avisar={nada} avisarAcao={nada} recarregar={nada} />);
  const esq = div.querySelector('.promover [aria-busy="true"]');
  expect(esq?.textContent).toBe('Conferindo o que a promoção faria…');
  expect(esq?.querySelectorAll('.esq-linha').length).toBeGreaterThan(0);
  await soltar();
  expect(ocupados(div)).toHaveLength(0);
  expect(div.textContent).toContain('Não dá para promover agora');
});

test('fechar assunto, conferindo: o esqueleto no lugar do plano, sem "não há worktree"', async () => {
  const { div } = await montar(painel());
  prender(/\/fechar\/simular$/);
  await clicar(div.querySelector('button[aria-label="Fechar assunto"]'));
  const esq = div.querySelector('.fechar [aria-busy="true"]');
  expect(esq?.textContent).toBe('Conferindo worktrees, branches e PRs…');
  expect(esq?.querySelectorAll('.esq-item').length).toBeGreaterThan(0);
  expect(div.textContent).not.toContain('Não há worktree nem branch');
  await soltar();
  expect(div.querySelector('.fechar [aria-busy="true"]')).toBeNull();
  expect(div.textContent).toContain('Não há worktree nem branch');
});

// ---- Passar para outra máquina ----

test('passar, lendo a máquina escolhida: o esqueleto enquanto os repositórios e as contas dela não chegam; lidos, a conta se escolhe', async () => {
  const outra: MaquinaInfo = { id: 'servidor', nome: 'Servidor', local: false, estado: 'ligada', vistoEm: null, host: 'servidor', motivo: null };
  rotas['GET /api/maquinas'] = () => [{ ...outra, id: 'local', nome: 'Esta', local: true, host: null }, outra];
  rotas['GET /api/m/servidor/novo-assunto'] = () => ({ repos: [{ chave: ASSUNTO.repo.chave, nome: 'loja', raiz: '/r/loja' }], contas: [Trabalho, PESSOAL], modos: ['default'] });
  const { div } = await montar(<Passar id="pai" assunto={ASSUNTO} avisar={nada} avisarAcao={nada} recarregar={nada} />);
  await clicar(botao(div, 'Passar para outra máquina'));
  const para = div.querySelector<HTMLSelectElement>('select[aria-label="Máquina de destino"]')!;
  const conta = () => div.querySelector<HTMLSelectElement>('select[aria-label="Conta no destino"]')!;
  const escolher = (sel: HTMLSelectElement, valor: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, valor);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
  prender(/novo-assunto/);
  await escolher(para, 'servidor');
  expect(ocupados(div).map((e) => e.textContent)).toEqual(['Lendo os repositórios e as contas de Servidor…']);
  expect(conta().disabled).toBe(true);
  await soltar();
  expect(ocupados(div)).toEqual([]);
  // Com mais de uma conta, nenhuma vem marcada: quem escolhe é a pessoa.
  expect(conta().value).toBe('');
  const passar = [...div.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Passar')!;
  expect(passar.disabled).toBe(true);
  await escolher(conta(), 'trabalho');
  expect(passar.disabled).toBe(false);
});
