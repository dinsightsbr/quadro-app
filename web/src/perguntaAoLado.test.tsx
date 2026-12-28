// @vitest-environment jsdom
// A pergunta ao lado no painel do assunto: o botão junto do compositor, o campo próprio com o microfone, a resposta num
// balão marcado "pergunta ao lado" fora do fio, fechar e perguntar de novo, a tecla B e o `/btw`. A API é de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, Fio as DadosFio, ResultadoAcao, ResultadoAoLado, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { Painel } from './painel/Painel.tsx';
import { ate, esperar, portao } from './testes/espera.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PESSOAL: ContaComUso = { id: 'B2', nome: 'Pessoal', sigla: 'Pe', cor: 'azul', pasta: '/contas/B2', app: false, uso: { contaId: 'B2', lidoEm: null, h5: 10, semana: 30, h5ZeraEm: null, semanaZeraEm: null, outras: [] } };
const ASSUNTO = {
  id: 'pai', sessionId: 'pai', titulo: 'Arrumar o login', tituloEditado: false, objetivo: 'Login sem erro 500', objetivoEm: '2026-11-25T10:00:00.000Z', estado: 'trabalhando', processo: true,
  contaId: 'B2', contas: ['B2'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, cwd: '/r/loja/.claude/worktrees/assunto-x', branch: 'assunto/x', ehWorktree: true, maquina: 'Notebook',
  pai: null, filhas: [], pos: null, cor: null, agora: 'Rodando os testes.', primeiraData: null, ultimaData: null, mensagens: 2, entrypoint: 'sdk-ts', origem: 'headless', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: true, aprovacoes: 0,
} as Assunto;
const SESSAO: SessaoQuadro = { viva: true, emTurno: true, aprovacoes: 0, modelo: null, modeloEmUso: 'claude-opus-5-5', modo: 'default', leitura: false };
const DETALHE: AssuntoDetalhe = {
  assunto: ASSUNTO, raiz: ASSUNTO, familia: [ASSUNTO], conta: PESSOAL, outrasContas: [], prs: [], prsCarregando: false,
  progresso: { etapas: [], feitas: 0, total: 4, prontoParaFechar: false, pendencias: [] }, worktrees: [], artefatos: [],
  capitulos: [{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: null, compactado: false, manual: false }], trocas: [], sessao: SESSAO, podeBifurcar: true,
  acoes: { abrirNoApp: false, emUso: true, motivoEmUso: 'processo', podeRetomar: true, motivoRetomar: null },
} as AssuntoDetalhe;
const FIO: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: true, eventos: [{ id: 'v1:1', pos: 0, em: '2026-11-25T10:00:00.000Z', k: 'u', txt: 'Login sem erro 500', origem: 'humano', cortado: false }] };

let chamadas: { url: string; corpo: unknown }[] = [];
/** A resposta da API de mentira para a pergunta ao lado; `segurar` deixa a resposta pendurada até o teste soltar. */
let respostaAoLado: () => ResultadoAoLado = () => ({ ok: true, simulado: false, mensagem: 'Resposta ao lado: não entrou na conversa.', passos: [], resposta: 'Porque o **site** antigo já usava.', custoUsd: 0.031, modelo: 'claude-opus-5-5' });
let segurar: Promise<void> | null = null;
const montadas: (() => void)[] = [];
let avisos: { texto: string; erro?: boolean }[] = [];
let acoes: ResultadoAcao[] = [];

beforeEach(() => {
  chamadas = [];
  avisos = [];
  acoes = [];
  segurar = null;
  respostaAoLado = () => ({ ok: true, simulado: false, mensagem: 'Resposta ao lado: não entrou na conversa.', passos: [], resposta: 'Porque o **site** antigo já usava.', custoUsd: 0.031, modelo: 'claude-opus-5-5' });
  fingirFluxo(class {
    addEventListener() {}
    close() {}
  });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') chamadas.push({ url, corpo: JSON.parse(String(init.body)) });
    if (url.endsWith('/pergunta-ao-lado') && segurar) await segurar;
    const dados = url.endsWith('/pergunta-ao-lado') ? respostaAoLado() : url.includes('/fio?') ? FIO : init?.method === 'POST' ? { ok: true, simulado: false, mensagem: 'feito', passos: [] } : DETALHE;
    return new Response(JSON.stringify(dados), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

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
async function digitar(el: Element | null, valor: string): Promise<void> {
  expect(el).toBeTruthy();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, valor);
  await act(async () => void el!.dispatchEvent(new Event('input', { bubbles: true })));
}
async function teclar(alvo: EventTarget, key: string, extra: KeyboardEventInit = {}): Promise<void> {
  await act(async () => void alvo.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra })));
  await esperar();
}
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const nada = () => {};
const painel = () => (
  <Painel id="pai" versao={1} simular={false} aoSelecionar={nada} avisar={(texto, erro) => avisos.push({ texto, ...(erro ? { erro } : {}) })} avisarAcao={(r) => acoes.push(r)} recarregar={nada} />
);
const campoAoLado = (raiz: Element) => raiz.querySelector<HTMLTextAreaElement>('textarea[aria-label="Pergunta ao lado"]');

test('"Perguntar ao lado" abre o campo com o microfone; a resposta vem num balão marcado, fora do fio; fecha e pergunta de novo', async () => {
  const tela = await montar(painel());
  expect(campoAoLado(tela)).toBeNull();
  const mensagem = tela.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem para a sessão"]')!;
  await digitar(mensagem, 'rascunho da mensagem principal');
  // Um botão de ícone junto do microfone (o nome no aria-label e na dica), para caber na linha do compositor.
  const abrir = tela.querySelector('.comp button[aria-label="Perguntar ao lado"]');
  expect(abrir?.getAttribute('title')).toMatch(/sem interromper/);
  await clicar(abrir);
  const lado = tela.querySelector('[data-ao-lado]')!;
  expect(lado).toBeTruthy();
  // O campo próprio, com o mesmo microfone do compositor e o foco nele.
  const campo = campoAoLado(tela)!;
  expect(document.activeElement).toBe(campo);
  expect(lado.querySelector('button.falar')).toBeTruthy();
  expect(lado.textContent).toMatch(/não entra na conversa/i);

  // A resposta fica presa até o teste soltar (e não "por 60 ms"): com a máquina carregada, o clique e a espera dele
  // passavam dos 60 ms, a resposta chegava antes da conferência e o "respondendo" já tinha saído.
  const resposta = portao();
  segurar = resposta.espera;
  await digitar(campo, 'Por que o login usa cookie?');
  await clicar(botao(lado, 'Perguntar'));
  // Enquanto espera: a pergunta já está no balão, com "respondendo", e o campo fica livre para depois.
  expect(lado.querySelector('.bal-lado')?.textContent).toContain('Por que o login usa cookie?');
  expect(lado.textContent).toMatch(/respondendo/i);
  resposta.soltar();
  segurar = null;
  await ate(() => lado.querySelector('.bal-lado strong'), 'a resposta no balão da pergunta ao lado');
  expect(chamadas.filter((c) => c.url.endsWith('/pergunta-ao-lado'))).toEqual([{ url: '/api/assuntos/pai/pergunta-ao-lado', corpo: { pergunta: 'Por que o login usa cookie?' } }]);
  const balao = lado.querySelector('.bal-lado')!;
  expect(balao.querySelector('.bal-marca')?.textContent).toMatch(/pergunta ao lado/i);
  expect(balao.querySelector('strong')?.textContent).toBe('site');
  expect(balao.textContent).toContain('US$ 0,03');
  // Nada disso entra no fio, nem na mensagem principal, que continua com o rascunho.
  expect(tela.querySelector('.thread')?.textContent).not.toContain('site');
  expect(tela.querySelector('.thread')?.textContent).not.toContain('cookie');
  expect(mensagem.value).toBe('rascunho da mensagem principal');
  expect(chamadas.some((c) => c.url.endsWith('/mensagem'))).toBe(false);

  // Outra pergunta: o balão novo vem depois do primeiro.
  respostaAoLado = () => ({ ok: true, simulado: false, mensagem: 'ok', passos: [], resposta: 'Uns 10 minutos.', custoUsd: null, modelo: null });
  await digitar(campoAoLado(tela), 'Quanto falta?');
  await clicar(botao(lado, 'Perguntar'));
  await ate(() => lado.querySelectorAll('.bal-lado').length === 2 && lado.textContent?.includes('Uns 10 minutos.'), 'a segunda resposta ao lado');
  expect([...lado.querySelectorAll('.bal-lado')].map((b) => b.textContent)).toEqual([expect.stringContaining('cookie'), expect.stringContaining('Uns 10 minutos.')]);

  await clicar(lado.querySelector('button[aria-label="Fechar a pergunta ao lado"]'));
  expect(tela.querySelector('[data-ao-lado]')).toBeNull();
});

test('a resposta que falhou aparece no balão com o erro; a simulação avisa e não mostra resposta', async () => {
  respostaAoLado = () => ({ ok: false, simulado: false, mensagem: 'A pergunta ao lado não respondeu: passou do prazo.', passos: [], resposta: null, custoUsd: null, modelo: null });
  const tela = await montar(painel());
  await clicar(tela.querySelector('.comp button[aria-label="Perguntar ao lado"]'));
  await digitar(campoAoLado(tela), 'E agora?');
  await clicar(botao(tela.querySelector('[data-ao-lado]')!, 'Perguntar'));
  await ate(() => tela.querySelector('.bal-lado.erro'), 'o balão com o erro da pergunta ao lado');
  expect(tela.querySelector('.bal-lado.erro')?.textContent).toContain('passou do prazo');

  respostaAoLado = () => ({ ok: true, simulado: true, mensagem: 'Simulação: a pergunta ao lado não foi feita.', passos: ['Bifurcar a sessão'], resposta: null, custoUsd: null, modelo: null });
  await digitar(campoAoLado(tela), 'De novo?');
  await clicar(botao(tela.querySelector('[data-ao-lado]')!, 'Perguntar'));
  await ate(() => acoes.at(-1)?.simulado === true && /simulação/i.test(tela.querySelector('.bal-lado:last-child')?.textContent ?? ''), 'o aviso da simulação da pergunta ao lado');
  expect(acoes.at(-1)).toMatchObject({ simulado: true });
  expect(tela.querySelector('.bal-lado:last-child')?.textContent).toMatch(/simulação/i);
});

test('a tecla B abre a pergunta ao lado (fora de campo de texto); "/btw" no compositor pergunta ao lado em vez de mandar', async () => {
  const tela = await montar(painel());
  const mensagem = tela.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem para a sessão"]')!;
  // Dentro do campo de mensagem, B é só uma letra.
  await teclar(mensagem, 'b');
  expect(campoAoLado(tela)).toBeNull();
  await teclar(document.body, 'b', { metaKey: true });
  expect(campoAoLado(tela)).toBeNull();
  await teclar(document.body, 'b');
  expect(campoAoLado(tela)).toBeTruthy();
  await clicar(tela.querySelector('button[aria-label="Fechar a pergunta ao lado"]'));

  await digitar(mensagem, '/btw o que você está lendo agora?');
  await clicar(botao(tela, 'Enviar'));
  await ate(() => chamadas.length > 0 && mensagem.value === '' && tela.querySelector('[data-ao-lado] .bal-lado'), 'a pergunta do "/btw" no balão ao lado');
  expect(chamadas).toEqual([{ url: '/api/assuntos/pai/pergunta-ao-lado', corpo: { pergunta: 'o que você está lendo agora?' } }]);
  expect(mensagem.value).toBe('');
  expect(tela.querySelector('[data-ao-lado] .bal-lado')?.textContent).toContain('o que você está lendo agora?');
});
