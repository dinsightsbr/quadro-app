// @vitest-environment jsdom
// A lista de modelos que vem do Claude Code, na tela: o "Novo assunto" acompanha a conta escolhida, o seletor do campo da
// conversa usa a da conta do assunto, e o servidor de versão anterior (sem o campo) fica na reserva. A API é de mentira e
// as listas são sintéticas.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { lerModelosDoSdk, type ModelosDaConta } from '../../compartilhado/modelos.ts';
import type { Assunto, AssuntoDetalhe, ContaComUso, Fio as DadosFio, OpcoesNovoAssunto, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { LISTA_COM_NOVO, LISTA_REAL } from '../../testes/modelosDoSdk.ts';
import { Painel } from './painel/Painel.tsx';
import { NovoAssunto } from './quadro/NovoAssunto.tsx';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const conta = (id: string, nome: string): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2), cor: 'azul', pasta: `/contas/${id}`, app: false, uso: { contaId: id, lidoEm: null, h5: 10, semana: 30, h5ZeraEm: null, semanaZeraEm: null, outras: [{ rotulo: 'Semanal · Fable', uso: 20 }] } });
const PESSOAL = conta('B2', 'Pessoal');
const TRABALHO = conta('A1', 'Trabalho');
/**
 * A Pessoal abriu sessão e tem a lista dela, com um modelo novo; a Trabalho ainda não, e leva a leitura mais recente da
 * máquina.
 */
const DA_PESSOAL: ModelosDaConta = { ...lerModelosDoSdk(LISTA_COM_NOVO)!, lidoEm: '2026-12-23T13:42:00.000Z', versao: '2.1.117' };
const DA_TRABALHO: ModelosDaConta = { ...lerModelosDoSdk(LISTA_REAL)!, lidoEm: '2026-12-22T09:00:00.000Z', versao: '2.1.110', deOutraConta: true };
const OPCOES: OpcoesNovoAssunto = {
  repos: [{ chave: 'acme/api', nome: 'api', raiz: '/r/api' }, { chave: 'acme/quadro', nome: 'quadro', raiz: '/r/quadro' }],
  contas: [PESSOAL, TRABALHO],
  modos: ['auto', 'default', 'acceptEdits', 'plan'],
  esforcos: ['low', 'medium', 'high', 'xhigh', 'max'],
  modelos: { B2: DA_PESSOAL, A1: DA_TRABALHO },
  modelosVistos: [{ id: 'claude-sonnet-6', nome: 'Sonnet 6' }, { id: 'claude-opus-5-6', nome: 'Opus 5.6' }, { id: 'claude-opus-5-5-20261001', nome: 'Opus 5.5' }],
};

const ASSUNTO = {
  id: 'pai', sessionId: 'pai', titulo: 'Arrumar o login', tituloEditado: false, objetivo: 'Login sem erro 500', objetivoEm: '2026-11-25T10:00:00.000Z', estado: 'aguardando-mensagem', processo: true,
  contaId: 'B2', contas: ['B2'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, cwd: '/r/loja/.claude/worktrees/assunto-x', branch: 'assunto/x', ehWorktree: true, maquina: 'Notebook',
  pai: null, filhas: [], pos: null, cor: null, agora: 'Vou olhar.', primeiraData: null, ultimaData: null, mensagens: 2, entrypoint: 'sdk-ts', origem: 'headless', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: true, aprovacoes: 0,
} as Assunto;
const SESSAO: SessaoQuadro = { viva: true, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: null, esforco: null, modo: 'default', leitura: false };
const detalhe = (sessao: Partial<SessaoQuadro>): AssuntoDetalhe => ({
  assunto: ASSUNTO, raiz: ASSUNTO, familia: [ASSUNTO], conta: PESSOAL, outrasContas: [TRABALHO], prs: [], prsCarregando: false,
  progresso: { etapas: [], feitas: 0, total: 4, prontoParaFechar: false, pendencias: [] }, worktrees: [], artefatos: [],
  capitulos: [{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: null, compactado: false, manual: false }], trocas: [], sessao: { ...SESSAO, ...sessao }, podeBifurcar: true,
  acoes: { abrirNoApp: false, emUso: true, motivoEmUso: 'processo', podeRetomar: true, motivoRetomar: null },
});
const FIO: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: true, eventos: [{ id: 'v1:1', pos: 0, em: '2026-11-25T10:00:00.000Z', k: 'u', txt: 'Login sem erro 500', origem: 'humano', cortado: false }] };

let opcoes: OpcoesNovoAssunto = OPCOES;
let detalheAtual = detalhe({});
let chamadas: { url: string; corpo: unknown }[] = [];
const montadas: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  opcoes = OPCOES;
  detalheAtual = detalhe({});
  chamadas = [];
  fingirFluxo(class {
    addEventListener() {}
    close() {}
  });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') chamadas.push({ url, corpo: JSON.parse(String(init.body)) });
    const dados = url === '/api/novo-assunto' ? opcoes : url.includes('/fio?') ? FIO : init?.method === 'POST' ? { ok: true, simulado: false, mensagem: 'feito', passos: [], assuntoId: 'novo' } : detalheAtual;
    return new Response(JSON.stringify(dados), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function montar(el: ReactElement): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await esperar();
  return div;
}
async function clicar(el: Element | null | undefined): Promise<void> {
  expect(el).toBeTruthy();
  await act(async () => void (el as HTMLElement).click());
  await esperar();
}
async function escolher(el: Element | null, valor: string): Promise<void> {
  expect(el).toBeTruthy();
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, valor);
  await act(async () => void el!.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })));
  await esperar(10);
}
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const nada = () => {};
const seletor = (tela: Element, rotulo = 'Modelo') => tela.querySelector(`select[aria-label="${rotulo}"]`) as HTMLSelectElement;
/** As opções soltas (fora de grupo) e as de cada grupo, pelo texto. */
const soltas = (s: HTMLSelectElement) => [...s.querySelectorAll(':scope > option')].map((o) => o.textContent);
const grupo = (s: HTMLSelectElement, nome: string) => [...(s.querySelector(`optgroup[label="${nome}"]`)?.querySelectorAll('option') ?? [])].map((o) => o.textContent);
/** O "Novo assunto" com a primeira conta (a Pessoal) escolhida, como quem clica nela: nenhuma vem marcada. */
async function montarNovoAssunto(): Promise<HTMLElement> {
  const tela = await montar(<NovoAssunto aoFechar={nada} aoCriar={nada} avisar={nada} avisarAcao={nada} />);
  await clicar(tela.querySelector('.accopt'));
  return tela;
}

test('Novo assunto: a lista é a da conta escolhida, com o modelo novo, os anteriores e os vistos em uso em grupos', async () => {
  const tela = await montarNovoAssunto();
  const s = seletor(tela);
  // A Pessoal tem a lista que o Claude Code dela respondeu: o Opus 5.6 apareceu sem ninguém mexer no código.
  expect(soltas(s)).toEqual(['Padrão da conta (Opus 5.5)', 'Opus 5.5', 'Fable 5.2', 'Sonnet 5.5', 'Haiku 5.5', 'Opus 5.6']);
  expect(grupo(s, 'Anteriores')).toEqual(['Fable 5.1', 'Haiku 4.5', 'Sonnet 5', 'Opus 5']);
  // Dos vistos em uso, só o que a lista da conta ainda não tem (nem pelo id, nem pelo nome).
  expect(grupo(s, 'Vistos em uso nesta máquina')).toEqual(['Sonnet 6']);
  // O valor de cada opção é o id exato: nenhum apelido, nenhum `default`.
  expect([...s.querySelectorAll('option')].map((o) => o.value).filter(Boolean).every((v) => v.startsWith('claude-'))).toBe(true);
  expect(s.title).toMatch(/^Lista de modelos do Claude Code 2\.1\.117, lida em \d\d\/\d\d às \d\d:\d\d\. /);
});

test('Novo assunto: trocar de conta troca a lista; o modelo que a outra conta não tem volta ao padrão, e o que ela tem fica', async () => {
  // Sem o Opus 5.6 entre os vistos em uso: com ele, a outra conta o ofereceria no grupo dos vistos, e a escolha ficaria.
  opcoes = { ...OPCOES, modelosVistos: [{ id: 'claude-sonnet-6', nome: 'Sonnet 6' }] };
  const tela = await montarNovoAssunto();
  const s = seletor(tela);
  const contas = () => [...tela.querySelectorAll('.accopt')];
  await escolher(s, 'claude-opus-5-6');
  expect(s.value).toBe('claude-opus-5-6');
  // A Trabalho ainda não abriu sessão: leva a leitura mais recente desta máquina (sem o Opus 5.6), e a dica diz isso.
  await clicar(contas()[1]);
  expect(soltas(s)).toEqual(['Padrão da conta (Opus 5.5)', 'Opus 5.5', 'Fable 5.2', 'Sonnet 5.5', 'Haiku 5.5']);
  expect(grupo(s, 'Vistos em uso nesta máquina')).toEqual(['Sonnet 6']);
  expect(s.value).toBe('');
  expect(s.title).toMatch(/Claude Code 2\.1\.110, .* em outra conta desta máquina/);
  await escolher(s, 'claude-sonnet-5-5');
  await clicar(contas()[0]);
  expect(s.value).toBe('claude-sonnet-5-5');
  await escolher(s, 'claude-opus-5-6');
  await escolher(tela.querySelector('textarea[aria-label="Objetivo do assunto"]'), 'Arrumar o login');
  await clicar(botao(tela, 'Criar assunto'));
  expect(chamadas.at(-1)).toMatchObject({ url: '/api/assuntos', corpo: { contaId: 'B2', modelo: 'claude-opus-5-6' } });
});

test('Novo assunto: o modelo visto em uso nesta máquina fica oferecido na conta cuja lista ainda não o tem', async () => {
  const tela = await montarNovoAssunto();
  const s = seletor(tela);
  await escolher(s, 'claude-opus-5-6');
  await clicar([...tela.querySelectorAll('.accopt')][1]);
  expect(grupo(s, 'Vistos em uso nesta máquina')).toEqual(['Sonnet 6', 'Opus 5.6']);
  expect(s.value).toBe('claude-opus-5-6');
});

test('servidor de versão anterior (sem o campo): a reserva fixa, sem grupos, e a dica diz que é a lista fixa', async () => {
  const { modelos: _m, modelosVistos: _v, ...antigo } = OPCOES;
  opcoes = antigo;
  const tela = await montarNovoAssunto();
  const s = seletor(tela);
  expect(soltas(s)).toEqual(['Padrão da conta', 'Fable 5.2', 'Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5']);
  expect(s.querySelector('optgroup')).toBeNull();
  expect(s.title).toMatch(/^Lista fixa do Quadro/);
});

test('a lista é dado de fora: a de forma ruim não entra (vale a reserva), e o nome aparece como texto, nunca como HTML', async () => {
  opcoes = { ...OPCOES, modelos: { B2: { ...DA_PESSOAL, modelos: [{ id: 'claude opus; rm -rf', nome: 'Ruim' }] }, A1: { ...DA_TRABALHO, modelos: [{ id: 'claude-aurora-1', nome: '<img src=x onerror=alert(1)>' }], padrao: null } } };
  const tela = await montarNovoAssunto();
  const s = seletor(tela);
  expect(soltas(s)).toEqual(['Padrão da conta', 'Fable 5.2', 'Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5']);
  await clicar([...tela.querySelectorAll('.accopt')][1]);
  expect(soltas(s)).toEqual(['Padrão da conta', '<img src=x onerror=alert(1)>']);
  expect(tela.querySelector('img')).toBeNull();
});

const painel = () => <Painel id="pai" versao={1} simular={false} aoSelecionar={nada} avisar={nada} avisarAcao={nada} recarregar={nada} />;

test('campo da conversa: o seletor usa a lista da conta do assunto, o modelo atual fora da lista continua lá, e a escolha vai pelo id exato', async () => {
  detalheAtual = detalhe({ modelo: 'opus', modelos: DA_PESSOAL, modelosVistos: [{ id: 'claude-sonnet-6', nome: 'Sonnet 6' }] });
  const tela = await montar(painel());
  const s = seletor(tela, 'Modelo da sessão');
  // O apelido de uma sessão antiga não está na lista: aparece no começo, com o nome que se reconhece.
  expect(soltas(s)).toEqual(['Padrão · Opus 5.5', 'Opus', 'Opus 5.5', 'Fable 5.2', 'Sonnet 5.5', 'Haiku 5.5', 'Opus 5.6']);
  expect(s.value).toBe('opus');
  expect(grupo(s, 'Anteriores')).toEqual(['Fable 5.1', 'Haiku 4.5', 'Sonnet 5', 'Opus 5']);
  expect(grupo(s, 'Vistos em uso nesta máquina')).toEqual(['Sonnet 6']);
  expect(s.title).toMatch(/Vale a partir da próxima mensagem\. Lista de modelos do Claude Code 2\.1\.117, lida em /);
  await escolher(s, 'claude-opus-5-6');
  expect(chamadas.at(-1)).toEqual({ url: '/api/assuntos/pai/sessao', corpo: { modelo: 'claude-opus-5-6' } });
});

test('campo da conversa: o Quadro de versão anterior (sem a lista na sessão) fica na reserva', async () => {
  detalheAtual = detalhe({ modeloEmUso: 'claude-haiku-5-5' });
  const tela = await montar(painel());
  const s = seletor(tela, 'Modelo da sessão');
  expect(soltas(s)).toEqual(['Padrão · haiku 5.5', 'Fable 5.2', 'Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5']);
  expect(s.querySelector('optgroup')).toBeNull();
  expect(s.title).toMatch(/Lista fixa do Quadro/);
});
