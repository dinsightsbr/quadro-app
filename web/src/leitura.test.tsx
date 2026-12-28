// @vitest-environment jsdom
// Testes de tela da leitura do assunto: cabeçalho compacto e detalhes, os três tamanhos, Markdown no fio, lista de
// tarefas, pergunta pendente em botões, modelo e esforço no compositor e o microfone por clique. A API é de mentira.

import { act, useState, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, EventoFio, Fio as DadosFio, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { Falar } from './leitura/Falar.tsx';
import { Markdown } from './leitura/Markdown.tsx';
import { CHAVE_DETALHES, CHAVE_TAMANHO } from './leitura/tamanho.ts';
import { Compositor } from './painel/Compositor.tsx';
import { Painel } from './painel/Painel.tsx';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const conta = (id: string, nome: string, h5: number): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2), cor: 'azul', pasta: `/contas/${id}`, app: false, uso: { contaId: id, lidoEm: null, h5, semana: 30, h5ZeraEm: null, semanaZeraEm: null, outras: [] } });
const PESSOAL = conta('B2', 'Pessoal', 10);
const ASSUNTO = {
  id: 'pai', sessionId: 'pai', titulo: 'Mapear as entregas', tituloEditado: false, objetivo: 'Cruzar as regras de entrega com as telas', objetivoEm: '2026-12-01T10:00:00.000Z', estado: 'esperando', processo: true,
  contaId: 'B2', contas: ['B2'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, cwd: '/r/loja/.claude/worktrees/assunto-x', branch: 'assunto/x', ehWorktree: true, maquina: 'Notebook',
  pai: null, filhas: [], pos: null, cor: null, agora: null, primeiraData: null, ultimaData: null, mensagens: 2, entrypoint: 'sdk-ts', origem: 'headless', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: true, aprovacoes: 0,
} as unknown as Assunto;
const SESSAO: SessaoQuadro = { viva: true, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: 'claude-opus-5-5', esforco: null, esforcoEmUso: 'high', modo: 'default', leitura: false };
const detalhe = (extra: Partial<AssuntoDetalhe> = {}): AssuntoDetalhe => ({
  assunto: ASSUNTO, raiz: ASSUNTO, familia: [ASSUNTO], conta: PESSOAL, outrasContas: [], prs: [], prsCarregando: false,
  progresso: { etapas: [], feitas: 1, total: 4, prontoParaFechar: false, pendencias: [] }, worktrees: [], artefatos: [],
  capitulos: [{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: null, compactado: false, manual: false }], trocas: [], sessao: SESSAO, podeBifurcar: true,
  acoes: { abrirNoApp: false, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null },
  ...extra,
});

const PERGUNTA = { k: 't', txt: 'AskUserQuestion', ferramenta: 'AskUserQuestion', pergunta: { perguntas: [{ texto: 'Corrijo o login agora ou só os apps primeiro?', titulo: null, varias: false, opcoes: [{ rotulo: 'Corrigir o login agora', descricao: null }, { rotulo: 'Só os apps', descricao: null }] }] } };

const ev = (e: Record<string, unknown>, i: number) => ({ id: `e${i}`, pos: i, em: '2026-12-02T10:00:00.000Z', ...e }) as EventoFio;
const TODO = { k: 't', txt: 'TodoWrite', ferramenta: 'TodoWrite', tarefas: [{ texto: 'Ler as regras', estado: 'feita' }, { texto: 'Cruzar com as telas', estado: 'andamento' }, { texto: 'Escrever o relatório', estado: 'pendente' }] };
let eventos: EventoFio[] = [];
let detalheAtual = detalhe();
let chamadas: { url: string; corpo: unknown }[] = [];
let respostaMensagem: () => unknown = () => ({ ok: true, simulado: false, mensagem: 'enviada', passos: [] });
const montadas: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  detalheAtual = detalhe();
  chamadas = [];
  eventos = [ev({ k: 'u', txt: 'Mapeie as regras', origem: 'humano', cortado: false }, 0), ev(TODO, 1), ev(PERGUNTA, 2), ev({ k: 'r', txt: 'Turno concluído', ok: true }, 3)];
  respostaMensagem = () => ({ ok: true, simulado: false, mensagem: 'enviada', passos: [] });
  fingirFluxo();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') chamadas.push({ url, corpo: JSON.parse(String(init.body)) });
    const fio: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: true, eventos };
    const dados = url.includes('/fio?') ? fio : url.endsWith('/mensagem') ? respostaMensagem() : init?.method === 'POST' ? { ok: true, simulado: false, mensagem: 'feito', passos: [] } : detalheAtual;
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
  expect(el, 'elemento para clicar').toBeTruthy();
  await act(async () => void (el as HTMLElement).click());
  await esperar();
}
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const porRotulo = (raiz: Element, rotulo: string) => raiz.querySelector<HTMLElement>(`[aria-label="${rotulo}"]`);
const abaDe = (raiz: Element, aba: string) => raiz.querySelector<HTMLButtonElement>(`[role="tablist"][aria-label="Partes da conversa"] [data-aba="${aba}"]`);
const nada = () => {};
const painel = () => <Painel id="pai" versao={1} simular={false} aoSelecionar={nada} avisar={nada} avisarAcao={nada} recarregar={nada} />;

// ---------- Markdown ----------

test('Markdown: títulos, listas, código com realce, tabela e links, sem HTML cru', async () => {
  const texto = '## O que encontrei\n\n- **26** regras batem\n- 3 falham\n\n| Falha | Onde |\n| --- | --- |\n| `R002` | site |\n\n```ts\nconst a = "x"; // nota\n```\n\nVeja [o PR](https://github.com/acme/loja/pull/1) e <b>isto</b><script>alert(1)</script>';
  const div = await montar(<Markdown texto={texto} />);
  expect(div.querySelector('h3')?.textContent).toBe('O que encontrei');
  expect([...div.querySelectorAll('ul > li')].map((l) => l.textContent)).toEqual(['26 regras batem', '3 falham']);
  expect(div.querySelector('li strong')?.textContent).toBe('26');
  expect(div.querySelector('table th')?.textContent).toBe('Falha');
  expect(div.querySelector('table td code')?.textContent).toBe('R002');
  expect(div.querySelector('.md-codigo .tk-k')?.textContent).toBe('const');
  expect(div.querySelector('.md-codigo .tk-s')?.textContent).toBe('"x"');
  expect(div.querySelector('.md-codigo .tk-c')?.textContent).toBe('// nota');
  const link = div.querySelector('a')!;
  expect(link.getAttribute('href')).toBe('https://github.com/acme/loja/pull/1');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toContain('noreferrer');
  // O HTML da mensagem continua texto: nenhum elemento novo nasce dele.
  expect(div.querySelector('script, b')).toBeNull();
  expect(div.textContent).toContain('<b>isto</b><script>alert(1)</script>');
});

// ---------- cabeçalho, detalhes e tamanhos ----------

test('cabeçalho compacto: título e estado numa linha (o objetivo nos detalhes); os detalhes nascem recolhidos e a escolha fica guardada', async () => {
  const div = await montar(painel());
  const cab = div.querySelector('.ph.cab')!;
  expect(cab.querySelector('.crumb b')?.textContent).toBe('Mapear as entregas');
  // O objetivo não fica no cabeçalho: fica inteiro (em até 3 linhas) nos detalhes.
  expect(cab.querySelector('.cab-obj')).toBeNull();
  expect(cab.querySelector('.cab-st')?.textContent).toBe('Precisa de você');
  // Recolhidos: nada de objetivo inteiro, conta ou sessão acima do fio.
  expect(div.querySelector('.goalbox')).toBeNull();
  expect(botao(div, 'Trocar de conta')).toBeUndefined();
  const det = botao(cab, 'Detalhes')!;
  expect(det.getAttribute('aria-expanded')).toBe('false');
  await clicar(det);
  expect(div.querySelector('.det .goalbox')).toBeTruthy();
  expect(botao(div, 'Trocar de conta')).toBeTruthy();
  expect(localStorage.getItem(CHAVE_DETALHES)).toBe('1');
  await clicar(det);
  expect(div.querySelector('.goalbox')).toBeNull();
  expect(localStorage.getItem(CHAVE_DETALHES)).toBe('0');
});

test('o cabeçalho diz máquina, conta e estado; as ações do rodapé vêm numa linha', async () => {
  const div = await montar(painel());
  const meta = div.querySelector('.ph.cab [data-cab-meta]')!;
  expect(meta.querySelector('.cab-st')?.textContent).toBe('Precisa de você');
  expect(meta.querySelector('[data-cab-maquina]')?.textContent).toBe('Notebook');
  expect(meta.querySelector('[data-cab-maquina] .mq-ponto')?.className).toContain('ligada');
  expect(meta.querySelector('[data-cab-conta]')?.textContent).toBe('Pe · 5 h 10% · sem. 30%');
  // A conta abre os detalhes, com a troca de conta.
  await clicar(meta.querySelector('[data-cab-conta]'));
  expect(botao(div, 'Trocar de conta')).toBeTruthy();

  // As ações, numa linha: criar a partir do assunto e, à direita, fechar. Os nomes são curtos, com o nome inteiro para
  // o leitor de tela e na dica. O terminal não fica aqui: a sessão do Quadro tem a aba Terminal.
  const acoes = div.querySelector('.acoes')!;
  const grupo = (rotulo: string) => [...(porRotulo(acoes, rotulo)?.querySelectorAll('button') ?? [])];
  expect([...acoes.querySelectorAll('.cr button')].map((b) => b.textContent)).toEqual(['Mais', 'Nova filha', 'Terminal', 'Fechar']);
  expect(grupo('A partir deste assunto').map((b) => b.textContent)).toEqual(['Nova filha', 'Terminal']);
  expect(grupo('A partir deste assunto').map((b) => b.getAttribute('aria-label'))).toEqual([null, 'Terminal']);
  expect(grupo('Fechar').map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([['Fechar', 'Fechar assunto']]);
  expect(grupo('Fechar')[0]!.title).toContain('Fechar assunto');
  expect(porRotulo(div, 'Continuar a conversa')).toBeNull();
  expect(div.querySelector('.ph.cab .vistas')?.getAttribute('role')).toBe('tablist');

  // A filha ganha "Desligar do pai" no mesmo grupo (no painel lateral, só o ícone: o nome continua lido).
  detalheAtual = detalhe({ assunto: { ...ASSUNTO, pai: 'raiz' } as Assunto });
  const filha = await montar(painel());
  expect([...(porRotulo(filha, 'A partir deste assunto')?.querySelectorAll('button') ?? [])].map((b) => b.textContent)).toEqual(['Nova filha', 'Terminal', 'Desligar do pai']);
});

test('o cabeçalho de um assunto em máquina fora do ar diz isso, com o selo de sempre', async () => {
  detalheAtual = detalhe({ assunto: { ...ASSUNTO, maquina: 'Servidor', foraDoAr: true } as Assunto });
  const div = await montar(painel());
  const maquina = div.querySelector('[data-cab-maquina]')!;
  expect(maquina.textContent).toBe('Servidor');
  expect(maquina.querySelector('.mq-ponto')?.className).toContain('fora');
  expect(maquina.getAttribute('title')).toContain('fora do ar');
});

test('três tamanhos: painel, largo (com a coluna ao lado) e tela cheia, pelo botão e pela tecla F', async () => {
  const div = await montar(painel());
  const aside = div.querySelector('aside.panel')!;
  expect(aside.classList.contains('t-painel')).toBe(true);
  expect(div.querySelector('.lateral')).toBeNull();
  await clicar(porRotulo(div, 'Painel largo'));
  expect(aside.classList.contains('t-largo')).toBe(true);
  expect(localStorage.getItem(CHAVE_TAMANHO)).toBe('largo');
  const lateral = porRotulo(div, 'Tarefas, PRs e artefatos')!;
  expect(lateral.textContent).toContain('Tarefas');
  expect(lateral.textContent).toContain('PRs e progresso');
  // No largo, a lista de tarefas fica na coluna, e a aba Tarefas sai da fileira.
  expect(abaDe(div, 'tarefas')).toBeNull();
  expect(abaDe(div, 'conversa')).toBeTruthy();

  await clicar(porRotulo(div, 'Tela cheia'));
  expect(aside.classList.contains('t-cheio')).toBe(true);
  await clicar(porRotulo(div, 'Sair da tela cheia'));
  expect(aside.classList.contains('t-largo')).toBe(true); // volta ao tamanho de antes

  // F alterna a tela cheia, mas não dentro de um campo de texto.
  await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' })));
  expect(aside.classList.contains('t-cheio')).toBe(true);
  const campo = div.querySelector('textarea[aria-label="Mensagem para a sessão"]')!;
  await act(async () => void campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true })));
  expect(aside.classList.contains('t-cheio')).toBe(true);
  await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F' })));
  expect(aside.classList.contains('t-largo')).toBe(true);
});

// ---------- lista de tarefas ----------

test('lista de tarefas: o TodoWrite vira a aba Tarefas, com a contagem, e a aba mostra a lista', async () => {
  const div = await montar(painel());
  // A contagem fica na aba, e a lista só aparece nela.
  expect(div.querySelector('.lt-faixa')).toBeNull();
  expect(porRotulo(div, 'Lista de tarefas')).toBeNull();
  const aba = abaDe(div, 'tarefas')!;
  expect(aba.textContent).toBe('Tarefas1 de 3');
  expect(aba.getAttribute('aria-label')).toBe('Tarefas: 1 de 3 feitas');
  await clicar(aba);
  const lista = porRotulo(div, 'Lista de tarefas')!;
  expect(lista.closest('[role="tabpanel"]')).toBeTruthy();
  const itens = [...lista.querySelectorAll('.tf li')];
  expect(itens.map((l) => l.className)).toEqual(['f', 'a', '']);
  expect(itens[0]!.textContent).toContain('Ler as regras');
  expect(itens[0]!.textContent).toContain('(feita)');
  // O campo de mensagem continua à vista na aba Tarefas.
  expect(div.querySelector('textarea[aria-label="Mensagem para a sessão"]')).toBeTruthy();
});

test('lista de tarefas se atualiza quando a sessão manda outra (fio ao vivo)', async () => {
  const fontes: { ouvintes: Map<string, (e: { data: string }) => void> }[] = [];
  fingirFluxo(class {
    ouvintes = new Map<string, (e: { data: string }) => void>();
    constructor() {
      fontes.push(this);
    }
    addEventListener(tipo: string, fn: (e: { data: string }) => void) {
      this.ouvintes.set(tipo, fn);
    }
    close() {}
  });
  const div = await montar(painel());
  const nova = ev({ k: 't', txt: 'TodoWrite', ferramenta: 'TodoWrite', tarefas: [{ texto: 'Ler as regras', estado: 'feita' }, { texto: 'Cruzar com as telas', estado: 'feita' }, { texto: 'Escrever o relatório', estado: 'andamento' }] }, 9);
  await act(async () => void fontes.forEach((f) => f.ouvintes.get('fio')?.({ data: JSON.stringify({ id: 'pai', eventos: [nova] }) })));
  expect(abaDe(div, 'tarefas')!.textContent).toBe('Tarefas2 de 3');
  await clicar(abaDe(div, 'tarefas'));
  expect(porRotulo(div, 'Lista de tarefas')!.querySelector('.tf li.a')?.textContent).toContain('Escrever o relatório');
});

test('lista de tarefas com as ferramentas novas ao vivo: TaskCreate ganha o id no resultado e o TaskUpdate anda com ele', async () => {
  const fontes: { ouvintes: Map<string, (e: { data: string }) => void> }[] = [];
  fingirFluxo(class {
    ouvintes = new Map<string, (e: { data: string }) => void>();
    constructor() {
      fontes.push(this);
    }
    addEventListener(tipo: string, fn: (e: { data: string }) => void) {
      this.ouvintes.set(tipo, fn);
    }
    close() {}
  });
  const div = await montar(painel());
  const mandar = (eventos: unknown[]) => act(async () => void fontes.forEach((f) => f.ouvintes.get('fio')?.({ data: JSON.stringify({ id: 'pai', eventos }) })));
  const criada = ev({ k: 't', txt: 'TaskCreate: Medir o zoom', ferramenta: 'TaskCreate', tarefa: { op: 'criar', id: null, texto: 'Medir o zoom' } }, 9);
  await mandar([criada]);
  expect(abaDe(div, 'tarefas')!.textContent).toBe('Tarefas1 de 4');
  // O resultado chega: o mesmo evento, agora com o id; e o TaskUpdate põe a tarefa em andamento.
  await mandar([{ ...criada, resultado: 'ok', tarefa: { op: 'criar', id: '4', texto: 'Medir o zoom' } }]);
  await mandar([ev({ k: 't', txt: 'TaskUpdate: #4 in_progress', ferramenta: 'TaskUpdate', tarefa: { op: 'mudar', id: '4', texto: null, estado: 'andamento', apagar: false } }, 10)]);
  expect(abaDe(div, 'tarefas')!.textContent).toBe('Tarefas1 de 4');
  await clicar(abaDe(div, 'tarefas'));
  expect(porRotulo(div, 'Lista de tarefas')!.querySelector('.tf li.a')?.textContent).toContain('Medir o zoom');
});

// ---------- pergunta pendente ----------

test('pergunta pendente: "Responder outra coisa" leva ao campo; depois de uma mensagem da pessoa, ela não está mais pendente', async () => {
  const div = await montar(painel());
  await clicar(botao(porRotulo(div, 'Pergunta que espera você')!, 'Responder outra coisa'));
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Mensagem para a sessão');

  eventos = [...eventos, ev({ k: 'u', txt: 'Só os apps', origem: 'humano', cortado: false }, 4)];
  const outra = await montar(painel());
  expect(porRotulo(outra, 'Pergunta que espera você')).toBeNull();
});

test('pergunta com opções (AskUserQuestion): o clique na opção responde; a recomendada fica em destaque', async () => {
  const pergunta = { perguntas: [{ texto: 'Qual banco usar?', titulo: 'Banco', varias: false, opcoes: [{ rotulo: 'Postgres', descricao: null }, { rotulo: 'SQLite (Recomendado)', descricao: 'Sem serviço novo' }] }] };
  eventos = [ev({ k: 't', txt: 'AskUserQuestion', ferramenta: 'AskUserQuestion', pergunta }, 0)];
  const div = await montar(painel());
  const perg = porRotulo(div, 'Pergunta que espera você')!;
  expect(botao(perg, 'SQLite')!.classList.contains('pri')).toBe(true);
  expect(botao(perg, 'Postgres')!.classList.contains('pri')).toBe(false);
  // A pergunta fica registrada no fio, sem os botões.
  expect(div.querySelector('.thread .perg-fio')?.textContent).toContain('Qual banco usar?');
  await clicar(botao(perg, 'Postgres'));
  expect(chamadas.at(-1)).toEqual({ url: '/api/assuntos/pai/mensagem', corpo: { texto: 'Postgres' } });
});

test('várias perguntas com opções: marca uma de cada e envia as respostas juntas', async () => {
  const pergunta = {
    perguntas: [
      { texto: 'Qual banco?', titulo: 'Banco', varias: false, opcoes: [{ rotulo: 'SQLite', descricao: null }, { rotulo: 'Postgres', descricao: null }] },
      { texto: 'Quais telas?', titulo: 'Telas', varias: true, opcoes: [{ rotulo: 'iOS', descricao: null }, { rotulo: 'Android', descricao: null }] },
    ],
  };
  eventos = [ev({ k: 't', txt: 'AskUserQuestion', ferramenta: 'AskUserQuestion', pergunta }, 0)];
  const div = await montar(painel());
  const perg = porRotulo(div, 'Pergunta que espera você')!;
  const enviar = botao(perg, 'Enviar respostas')!;
  expect(enviar.disabled).toBe(true);
  await clicar(botao(perg, 'SQLite'));
  await clicar(botao(perg, 'Android'));
  await clicar(botao(perg, 'iOS'));
  expect(botao(perg, 'iOS')!.getAttribute('aria-pressed')).toBe('true');
  expect(enviar.disabled).toBe(false);
  await clicar(enviar);
  expect(chamadas.at(-1)).toEqual({ url: '/api/assuntos/pai/mensagem', corpo: { texto: 'Banco: SQLite\nTelas: iOS, Android' } });
});

test('sessão aberta por fora: a pergunta aparece, mas os botões ficam desligados com o motivo', async () => {
  detalheAtual = detalhe({ sessao: null });
  const div = await montar(painel());
  const perg = porRotulo(div, 'Pergunta que espera você')!;
  const padrao = botao(perg, 'Corrigir o login agora')!;
  expect(padrao.disabled).toBe(true);
  expect(padrao.title).toContain('terminal');
});

test('mensagem que não foi (simulação) deixa a pergunta no topo e avisa', async () => {
  respostaMensagem = () => ({ ok: true, simulado: true, mensagem: 'simulação: nada foi enviado', passos: [] });
  const avisos: string[] = [];
  const div = await montar(<Painel id="pai" versao={1} simular aoSelecionar={nada} avisar={nada} avisarAcao={(r) => avisos.push(r.mensagem)} recarregar={nada} />);
  await clicar(botao(porRotulo(div, 'Pergunta que espera você')!, 'Corrigir o login agora'));
  expect(avisos).toEqual(['simulação: nada foi enviado']);
  expect(porRotulo(div, 'Pergunta que espera você')).toBeTruthy();
});

// ---------- modelo, esforço e modo ----------

/** Escolhe um valor num seletor, como quem clica na opção. */
async function escolher(sel: HTMLSelectElement, valor: string): Promise<void> {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, valor);
  await act(async () => void sel.dispatchEvent(new Event('change', { bubbles: true })));
}
const seletor = (raiz: Element, rotulo: string) => raiz.querySelector<HTMLSelectElement>(`.comp select[aria-label="${rotulo}"]`)!;

test('compositor: modelo, esforço e modo lado a lado, nessa ordem, cada um pela rota da sessão', async () => {
  const div = await montar(painel());
  const comp = div.querySelector('.comp')!;
  expect([...comp.querySelectorAll('.modesf select')].map((s) => s.getAttribute('aria-label'))).toEqual(['Modelo da sessão', 'Esforço da sessão', 'Modo da sessão']);
  // Quem diz o esforço é o seletor.
  expect(comp.querySelector('.esf')).toBeNull();

  // O esforço: "padrão" com o que a sessão informou, e os níveis que o SDK aceita.
  const esforco = seletor(div, 'Esforço da sessão');
  expect(esforco.disabled).toBe(false);
  expect(esforco.value).toBe('');
  expect([...esforco.options].map((o) => o.value)).toEqual(['', 'low', 'medium', 'high', 'xhigh', 'max']);
  expect([...esforco.options].map((o) => o.textContent)).toEqual(['Padrão · alto', 'Esforço baixo', 'Esforço médio', 'Esforço alto', 'Esforço muito alto', 'Esforço máximo']);
  // A dica diz quando a escolha passa a valer.
  expect(esforco.title).toContain('a partir do próximo turno');
  expect(esforco.title).toContain('próxima retomada');
  await escolher(esforco, 'max');
  expect(chamadas.at(-1)).toEqual({ url: '/api/assuntos/pai/sessao', corpo: { esforco: 'max' } });
  // Voltar ao padrão da conta manda null (e não um texto vazio).
  await escolher(esforco, '');
  expect(chamadas.at(-1)).toEqual({ url: '/api/assuntos/pai/sessao', corpo: { esforco: null } });

  // O modo: os quatro do Quadro, com a dica do que está valendo.
  const modo = seletor(div, 'Modo da sessão');
  expect(modo.value).toBe('default');
  expect([...modo.options].map((o) => o.textContent)).toEqual(['Pedir permissão', 'Aceitar edições', 'Planejar', 'Automático']);
  expect([...modo.options].every((o) => !o.disabled)).toBe(true);
  expect(modo.title).toMatch(/^Pedir permissão: /);
  await escolher(modo, 'plan');
  expect(chamadas.at(-1)).toEqual({ url: '/api/assuntos/pai/sessao', corpo: { modo: 'plan' } });
});

test('compositor: o esforço escolhido fica no seletor, e a dica diz o que a sessão informou quando é outro', async () => {
  // A pessoa pediu o máximo, e o Claude Code rodou no alto (o modelo ou o limite da organização não têm o máximo).
  detalheAtual = detalhe({ sessao: { ...SESSAO, esforco: 'max', esforcoEmUso: 'high' } });
  const rebaixado = seletor(await montar(painel()), 'Esforço da sessão');
  expect(rebaixado.value).toBe('max');
  expect(rebaixado.selectedOptions[0]!.textContent).toBe('Esforço máximo');
  // Com um nível escolhido, a opção padrão não repete o que a sessão informou (isso é do nível escolhido, não da conta).
  expect(rebaixado.options[0]!.textContent).toBe('Esforço padrão');
  expect(rebaixado.title).toContain('No último turno a sessão informou esforço alto');
  // Escolhido e informado iguais: a dica não repete.
  detalheAtual = detalhe({ sessao: { ...SESSAO, esforco: 'high', esforcoEmUso: 'high' } });
  const igual = seletor(await montar(painel()), 'Esforço da sessão');
  expect(igual.value).toBe('high');
  expect(igual.title).not.toContain('informou');
  // Sem o esforço informado pela sessão (parada, ou o Claude Code não mandou), o padrão é só "da conta".
  detalheAtual = detalhe({ sessao: { ...SESSAO, esforcoEmUso: null } });
  const semInformar = seletor(await montar(painel()), 'Esforço da sessão');
  expect(semInformar.options[0]!.textContent).toBe('Esforço padrão');
  expect(semInformar.value).toBe('');
  // Um nível que a sessão informou e o Quadro não conhece aparece como veio.
  detalheAtual = detalhe({ sessao: { ...SESSAO, esforcoEmUso: 'ultra' } });
  expect(seletor(await montar(painel()), 'Esforço da sessão').options[0]!.textContent).toBe('Padrão · ultra');
});

test('compositor: o Quadro de versão anterior (outra máquina) não escolhe o esforço: o seletor fica desligado e diz para atualizar', async () => {
  const { esforco: _semOCampo, ...antiga } = SESSAO;
  detalheAtual = detalhe({ sessao: antiga });
  const div = await montar(painel());
  const esforco = seletor(div, 'Esforço da sessão');
  expect(esforco.disabled).toBe(true);
  expect(esforco.title).toContain('Atualizar');
  // Continua dizendo o que a sessão informou, como antes.
  expect([...esforco.options].map((o) => o.textContent)).toEqual(['Esforço alto']);
  // O modelo e o modo, que a versão anterior já aceita, continuam ligados.
  expect(seletor(div, 'Modelo da sessão').disabled).toBe(false);
  expect(seletor(div, 'Modo da sessão').disabled).toBe(false);
  expect(chamadas.filter((c) => c.url.endsWith('/sessao'))).toEqual([]);
});

test('compositor: na filha de leitura, o modo não oferece "Automático" nem "Aceitar edições"', async () => {
  detalheAtual = detalhe({ sessao: { ...SESSAO, leitura: true } });
  const modo = seletor(await montar(painel()), 'Modo da sessão');
  expect([...modo.options].filter((o) => o.disabled).map((o) => o.textContent)).toEqual(['Aceitar edições', 'Automático']);
  expect(modo.title).toContain('Filha de leitura');
});

test('compositor: com o terminal conduzindo a conversa, os três seletores ficam desligados com o motivo', async () => {
  const motivo = 'O terminal deste assunto está aberto: a conversa é conduzida por ele.';
  const div = await montar(<Compositor id="pai" sessao={SESSAO} estado="trabalhando" bloqueio={motivo} avisar={nada} avisarAcao={nada} recarregar={nada} />);
  for (const rotulo of ['Modelo da sessão', 'Esforço da sessão', 'Modo da sessão']) {
    expect(seletor(div, rotulo).disabled, rotulo).toBe(true);
    expect(seletor(div, rotulo).title, rotulo).toBe(motivo);
  }
});

test('compositor: o estado da sessão é a bolinha com o texto na dica e no nome lido; o texto à vista some quando não cabe (CSS)', async () => {
  detalheAtual = detalhe({ sessao: { ...SESSAO, aprovacoes: 2 } });
  const div = await montar(painel());
  const st = div.querySelector<HTMLElement>('.comp .cr > .st')!;
  expect(st.classList.contains('wait')).toBe(true);
  // O nome lido e a dica trazem o estado inteiro, também quando só a bolinha está à vista.
  expect(st.getAttribute('role')).toBe('img');
  expect(st.getAttribute('aria-label')).toBe('Estado da sessão: Precisa de você · 2 aprovações pendentes');
  expect(st.title).toBe('Precisa de você · 2 aprovações pendentes');
  // A bolinha e o texto são elementos separados: o CSS esconde só o texto quando a linha não cabe.
  expect(st.querySelector('i')).toBeTruthy();
  expect(st.querySelector('.st-t')?.textContent).toBe('Precisa de você · 2 aprovações pendentes');
  // O estado vem antes dos seletores, e o "Enviar" fecha a linha.
  const linha = [...div.querySelector('.comp .cr')!.children];
  expect(linha[0]).toBe(st);
  expect(linha[1]?.className).toBe('modesf');
  expect(linha.at(-1)?.textContent).toBe('Enviar');
});

test('compositor: o modelo do próximo turno vai pela rota da sessão, com o rótulo curto', async () => {
  const div = await montar(painel());
  const comp = div.querySelector('.comp')!;
  const sel = comp.querySelector<HTMLSelectElement>('select[aria-label="Modelo da sessão"]')!;
  expect(sel.value).toBe('');
  // O rótulo da opção padrão é curto, para o seletor caber na linha do compositor.
  expect(sel.options[0]!.textContent).toBe('Padrão · opus 5.5');
  expect([...sel.options].map((o) => o.value)).toEqual(['', 'claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5']);
  // A Pessoal não tem a semana do Fable na leitura de uso: o Fable fica à vista, desligado, com o motivo.
  expect([...sel.options].map((o) => o.textContent)).toEqual(['Padrão · opus 5.5', 'Fable 5.2 (esta conta não tem a semana do Fable na leitura de uso)', 'Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5']);
  expect(sel.options[1]!.disabled).toBe(true);
  await escolher(sel, 'claude-sonnet-5-6');
  expect(chamadas.at(-1)).toEqual({ url: '/api/assuntos/pai/sessao', corpo: { modelo: 'claude-sonnet-5-6' } });
  // Com a semana do Fable na conta, ele vale; o apelido antigo de uma sessão (`opus`) continua na lista, com o nome.
  detalheAtual = detalhe({ conta: { ...PESSOAL, uso: { ...PESSOAL.uso!, outras: [{ rotulo: 'Semanal · Fable', uso: 12 }] } }, sessao: { ...SESSAO, modelo: 'opus' } });
  const comFable = (await montar(painel())).querySelector<HTMLSelectElement>('.comp select[aria-label="Modelo da sessão"]')!;
  expect(comFable.value).toBe('opus');
  expect([...comFable.options].find((o) => o.value === 'claude-fable-5-2')!.disabled).toBe(false);
  expect([...comFable.options].find((o) => o.value === 'opus')!.textContent).toBe('Opus');
  // O modelo sem versão no nome fica só sem o prefixo; sem modelo informado, "Padrão da conta".
  detalheAtual = detalhe({ sessao: { ...SESSAO, modeloEmUso: 'claude-ensaio' } });
  expect((await montar(painel())).querySelector<HTMLSelectElement>('.comp select[aria-label="Modelo da sessão"]')!.options[0]!.textContent).toBe('Padrão · ensaio');
  detalheAtual = detalhe({ sessao: { ...SESSAO, modeloEmUso: null } });
  expect((await montar(painel())).querySelector<HTMLSelectElement>('.comp select[aria-label="Modelo da sessão"]')!.options[0]!.textContent).toBe('Padrão da conta');
});

test('compositor: o campo começa com uma linha, cresce com o texto até 240 px e volta ao tamanho quando a mensagem sai', async () => {
  const div = await montar(painel());
  const campo = div.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem para a sessão"]')!;
  expect(campo.rows).toBe(1);
  expect(campo.placeholder).toBe('Escreva para a sessão. Enter envia.');
  // Sem layout (o jsdom não mede), a altura fica com o CSS.
  expect(campo.style.height).toBe('');
  let conteudo = 0;
  Object.defineProperty(campo, 'scrollHeight', { configurable: true, get: () => conteudo });
  const escreverCom = async (texto: string, altura: number) => {
    conteudo = altura;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(campo, texto);
      campo.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  await escreverCom('uma linha', 36);
  expect(campo.style.height).toBe('36px');
  await escreverCom('uma\nduas\ntrês\nquatro', 96);
  expect(campo.style.height).toBe('96px');
  // Passou do teto: fica em 240 px e rola por dentro.
  await escreverCom('muitas linhas\n'.repeat(40), 900);
  expect(campo.style.height).toBe('240px');
  // Enviou: o campo esvazia e volta a uma linha.
  conteudo = 36;
  await act(async () => void campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  await esperar();
  expect(campo.value).toBe('');
  expect(campo.style.height).toBe('36px');
});

// ---------- falar ----------

class FalaFalsa {
  static ultima: FalaFalsa | null = null;
  /** O `stop` de verdade entrega o fim da fala e só depois chama `onend`: com `false`, o teste é quem chama. */
  static fimNaHora = true;
  lang = '';
  continuous = false;
  interimResults = false;
  onresult: ((e: { resultIndex: number; results: unknown }) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  comecou = false;
  parou = false;
  abortou = false;
  constructor() {
    FalaFalsa.ultima = this;
  }
  start() {
    this.comecou = true;
  }
  stop() {
    this.parou = true;
    if (FalaFalsa.fimNaHora) this.onend?.();
  }
  abort() {
    this.abortou = true;
    this.onend?.();
  }
  falar(...partes: string[]) {
    const results = partes.map((t, i) => Object.assign([{ transcript: t }], { isFinal: i < partes.length - 1 }));
    this.onresult?.({ resultIndex: 0, results });
  }
}
beforeEach(() => {
  FalaFalsa.ultima = null;
  FalaFalsa.fimNaHora = true;
});
afterEach(() => void vi.useRealTimers());

const ROTULO_FALAR = 'Falar: clique para começar e clique de novo para parar';
const apertar = (b: Element) => act(async () => void b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })));
const soltar = (b: Element) => act(async () => void b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })));
/** Um clique de verdade: aperta e solta logo, e o navegador manda o `click` em seguida. */
const cliqueDoMouse = async (b: HTMLElement) => {
  await apertar(b);
  await soltar(b);
  await act(async () => void b.click());
};
const tecla = (el: Element, tipo: 'keydown' | 'keyup', key: string) => act(async () => void el.dispatchEvent(new KeyboardEvent(tipo, { key, bubbles: true, cancelable: true })));
const escrever = (campo: HTMLTextAreaElement, texto: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(campo, texto);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });

test('falar por clique: um clique começa a ouvir e outro para; a transcrição aparece no campo, editável, e nada é enviado sozinho', async () => {
  const mudancas: string[] = [];
  let texto = 'Antes';
  const div = await montar(<Falar texto={texto} aoMudar={(t) => mudancas.push((texto = t))} avisar={nada} janela={{ webkitSpeechRecognition: FalaFalsa }} />);
  const b = porRotulo(div, ROTULO_FALAR)!;
  expect(b.title).toContain('Clique para falar');
  expect(b.querySelector('.falar-nivel')).toBeNull();
  await cliqueDoMouse(b);
  const fala = FalaFalsa.ultima!;
  expect(fala.comecou).toBe(true);
  expect(fala.lang).toBe('pt-BR');
  expect(fala.interimResults).toBe(true);
  // Soltou logo: continua ouvindo. O botão vira o comprimido, com as cinco barras e o cronômetro.
  expect(fala.parou).toBe(false);
  expect(b.getAttribute('aria-pressed')).toBe('true');
  expect(b.getAttribute('aria-label')).toBe('Ouvindo: clique para parar');
  expect(b.classList.contains('ouvindo')).toBe(true);
  expect(b.querySelectorAll('.falar-nivel i')).toHaveLength(5);
  expect(b.querySelector('.falar-tempo')?.textContent).toBe('0:00');
  // Enquanto chega fala, as barras sobem.
  expect(b.classList.contains('falando')).toBe(false);
  await act(async () => fala.falar('corrija a R002', 'agora'));
  expect(mudancas.at(-1)).toBe('Antes corrija a R002 agora');
  expect(b.classList.contains('falando')).toBe(true);
  await cliqueDoMouse(b);
  expect(fala.parou).toBe(true);
  expect(b.getAttribute('aria-pressed')).toBe('false');
  expect(b.querySelector('.falar-tempo')).toBeNull();
  expect(chamadas).toEqual([]);
});

test('falar: o botão volta ao normal assim que para, e o fim da fala ainda entra no campo', async () => {
  FalaFalsa.fimNaHora = false;
  const mudancas: string[] = [];
  const div = await montar(<Falar texto="" aoMudar={(t) => mudancas.push(t)} avisar={nada} janela={{ SpeechRecognition: FalaFalsa }} />);
  const b = porRotulo(div, ROTULO_FALAR)!;
  await cliqueDoMouse(b);
  const fala = FalaFalsa.ultima!;
  await act(async () => fala.falar('só os'));
  await cliqueDoMouse(b);
  expect(fala.parou).toBe(true);
  expect(b.getAttribute('aria-pressed')).toBe('false');
  await act(async () => fala.falar('só os apps'));
  expect(mudancas.at(-1)).toBe('só os apps');
  await act(async () => fala.onend?.());
  // Depois do fim, o que chegar desse reconhecedor não entra mais.
  await act(async () => fala.falar('outra coisa'));
  expect(mudancas.at(-1)).toBe('só os apps');
});

test('segurar para falar continua valendo: soltar depois de 0,4 s para de ouvir, com o ponteiro e com o Espaço', async () => {
  const div = await montar(<Falar texto="" aoMudar={nada} avisar={nada} janela={{ SpeechRecognition: FalaFalsa }} />);
  const b = porRotulo(div, ROTULO_FALAR)!;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(1_000_000);
  await apertar(b);
  const segurada = FalaFalsa.ultima!;
  expect(segurada.comecou).toBe(true);
  vi.setSystemTime(1_000_600);
  await soltar(b);
  expect(segurada.parou).toBe(true);
  expect(b.getAttribute('aria-pressed')).toBe('false');
  // O `click` que o navegador manda depois de soltar não começa outra escuta.
  await act(async () => void b.click());
  expect(FalaFalsa.ultima).toBe(segurada);

  // Pelo teclado: um toque no Espaço começa e outro para; segurar e soltar também para.
  vi.setSystemTime(2_000_000);
  await tecla(b, 'keydown', ' ');
  const pelaTecla = FalaFalsa.ultima!;
  expect(pelaTecla).not.toBe(segurada);
  await tecla(b, 'keyup', ' ');
  expect(pelaTecla.parou).toBe(false);
  vi.setSystemTime(2_005_000);
  await tecla(b, 'keydown', ' ');
  await tecla(b, 'keyup', ' ');
  expect(pelaTecla.parou).toBe(true);
  vi.setSystemTime(3_000_000);
  await tecla(b, 'keydown', 'Enter');
  const comEnter = FalaFalsa.ultima!;
  expect(comEnter).not.toBe(pelaTecla);
  vi.setSystemTime(3_000_450);
  await tecla(b, 'keyup', 'Enter');
  expect(comEnter.parou).toBe(true);
});

test('falar: Esc para de ouvir sem fechar o que está por baixo; o erro de microfone vira aviso; se o navegador encerra sozinho, o botão volta ao normal', async () => {
  const avisos: string[] = [];
  const porBaixo: string[] = [];
  const naJanela = (e: KeyboardEvent) => void porBaixo.push(`janela:${e.key}`);
  window.addEventListener('keydown', naJanela);
  const div = await montar(
    <div onKeyDown={(e) => void porBaixo.push(`formulário:${e.key}`)}>
      <Falar texto="" aoMudar={nada} avisar={(t) => avisos.push(t)} janela={{ SpeechRecognition: FalaFalsa }} />
    </div>,
  );
  const b = porRotulo(div, ROTULO_FALAR)!;
  // O clique sem aperto (o leitor de tela) também começa.
  await clicar(b);
  const fala = FalaFalsa.ultima!;
  expect(fala.comecou).toBe(true);
  await tecla(b, 'keydown', 'Escape');
  expect(fala.parou).toBe(true);
  expect(b.getAttribute('aria-pressed')).toBe('false');
  expect(porBaixo).toEqual([]);
  // Sem ouvir, o Esc é de quem está por baixo.
  await tecla(b, 'keydown', 'Escape');
  expect(porBaixo).toEqual(['formulário:Escape', 'janela:Escape']);
  window.removeEventListener('keydown', naJanela);

  await clicar(b);
  const outra = FalaFalsa.ultima!;
  expect(outra).not.toBe(fala);
  await act(async () => outra.onerror?.({ error: 'not-allowed' }));
  expect(avisos[0]).toContain('microfone');
  expect(b.getAttribute('aria-pressed')).toBe('true');
  await act(async () => outra.onend?.());
  expect(b.getAttribute('aria-pressed')).toBe('false');
  expect(b.classList.contains('ouvindo')).toBe(false);
});

test('falar: o cronômetro anda enquanto ouve, e as barras baixam quando a fala para de chegar', async () => {
  const div = await montar(<Falar texto="" aoMudar={nada} avisar={nada} janela={{ SpeechRecognition: FalaFalsa }} />);
  const b = porRotulo(div, ROTULO_FALAR)!;
  vi.useFakeTimers();
  vi.setSystemTime(5_000_000);
  await act(async () => void b.click());
  expect(b.querySelector('.falar-tempo')?.textContent).toBe('0:00');
  await act(async () => void vi.advanceTimersByTime(67_300));
  expect(b.querySelector('.falar-tempo')?.textContent).toBe('1:07');
  await act(async () => FalaFalsa.ultima!.falar('oi'));
  expect(b.classList.contains('falando')).toBe(true);
  await act(async () => void vi.advanceTimersByTime(1500));
  expect(b.classList.contains('falando')).toBe(false);
  vi.setSystemTime(5_200_000);
  await act(async () => void b.click());
  expect(b.getAttribute('aria-pressed')).toBe('false');
});

test('sem a transcrição no navegador, o botão de falar fica desligado com o motivo', async () => {
  const div = await montar(<Falar texto="" aoMudar={nada} avisar={nada} janela={{}} />);
  const b = div.querySelector<HTMLButtonElement>('button.falar')!;
  expect(b.disabled).toBe(true);
  expect(b.title).toContain('não transcreve');
});

test('compositor: o microfone fica no canto do campo, antes do "Perguntar ao lado"; ouvindo, aparece a dica; enviar para de ouvir', async () => {
  vi.stubGlobal('webkitSpeechRecognition', FalaFalsa);
  const div = await montar(painel());
  const comp = div.querySelector('.comp')!;
  const mic = comp.querySelector<HTMLButtonElement>(':scope > button.falar')!;
  // Fora da linha de baixo: logo depois do campo e antes do botão da pergunta ao lado.
  expect(mic).toBeTruthy();
  expect(comp.querySelector('.cr button.falar')).toBeNull();
  // O clipe e o seletor de arquivos escondido dele ficam entre o campo e o microfone.
  expect(comp.querySelector('textarea')!.nextElementSibling?.getAttribute('aria-label')).toBe('Anexar arquivos');
  expect(mic.previousElementSibling?.getAttribute('type')).toBe('file');
  expect(mic.nextElementSibling?.getAttribute('aria-label')).toBe('Perguntar ao lado');
  expect(comp.querySelector('.falar-dica')).toBeNull();

  await cliqueDoMouse(mic);
  const fala = FalaFalsa.ultima!;
  expect(comp.querySelector('.falar-dica')?.textContent).toBe('Ouvindo… clique no microfone (ou Esc) para parar.');
  expect(comp.querySelector('.falar-dica')?.getAttribute('role')).toBe('status');
  const campo = comp.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem para a sessão"]')!;
  await act(async () => fala.falar('só os'));
  expect(campo.value).toBe('só os');
  // Quem escreve com a escuta ligada não perde o que escreveu: o que for falado depois entra no fim.
  await escrever(campo, 'só os apps,');
  await act(async () => fala.falar('só os', 'por favor'));
  expect(campo.value).toBe('só os apps, por favor');

  await tecla(campo, 'keydown', 'Enter');
  await esperar();
  expect(chamadas.at(-1)).toEqual({ url: '/api/assuntos/pai/mensagem', corpo: { texto: 'só os apps, por favor' } });
  expect(fala.abortou).toBe(true);
  expect(mic.getAttribute('aria-pressed')).toBe('false');
  expect(comp.querySelector('.falar-dica')).toBeNull();
  expect(campo.value).toBe('');
  // O que o reconhecedor ainda entregar depois de enviar não volta ao campo.
  await act(async () => fala.falar('só os', 'por favor', 'e mais'));
  expect(campo.value).toBe('');
});

test('compositor: trocar de assunto para de ouvir e esvazia o campo', async () => {
  vi.stubGlobal('webkitSpeechRecognition', FalaFalsa);
  function Troca() {
    const [id, setId] = useState('a');
    return (
      <>
        <button onClick={() => setId('b')}>trocar de assunto</button>
        <Compositor id={id} sessao={SESSAO} estado="esperando" avisar={nada} avisarAcao={nada} recarregar={nada} />
      </>
    );
  }
  const div = await montar(<Troca />);
  const mic = div.querySelector<HTMLButtonElement>('.comp > button.falar')!;
  await cliqueDoMouse(mic);
  const fala = FalaFalsa.ultima!;
  await act(async () => fala.falar('isto é do assunto a'));
  const campo = div.querySelector<HTMLTextAreaElement>('.comp textarea')!;
  expect(campo.value).toBe('isto é do assunto a');
  await clicar(botao(div, 'trocar de assunto'));
  expect(fala.abortou).toBe(true);
  expect(mic.getAttribute('aria-pressed')).toBe('false');
  expect(campo.value).toBe('');
  await act(async () => fala.falar('isto é do assunto a', 'e isto também'));
  expect(campo.value).toBe('');
});
