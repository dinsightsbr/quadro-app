// @vitest-environment jsdom
// A pergunta que a sessão registrou: no cartão do quadro ("Precisa de você: 1 decisão" e o título dela), na faixa do
// painel e no grupo "Esperando você" da aba Decisões, com as opções em botões e a recomendada em destaque. Responder é
// mandar uma mensagem comum ("<título> → <opção>"). A API é de mentira.

import { ReactFlow } from '@xyflow/react';
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MotivoDoDono } from '../../compartilhado/precisa.ts';
import type { Assunto, AssuntoDetalhe, ContaComUso, EventoFio, Fio as DadosFio, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { resumoDoPrecisa, rotuloDoAssunto, soEsperaATarefa } from './comum/formatos.ts';
import { linhaCurtaDoMotivo } from './comum/Precisa.tsx';
import { perguntaPendente, perguntaRegistradaPendente } from './leitura/leitura.ts';
import { Markdown } from './leitura/Markdown.tsx';
import { montarAndamento } from './navegacao/andamento.ts';
import { pendentesDaConversa } from './painel/abas.ts';
import { portadoresDasPerguntas } from './painel/fio.ts';
import { estadoCurto } from './quadro/cartao.ts';
import { Painel } from './painel/Painel.tsx';
import { CartaoAssunto } from './quadro/nos.tsx';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AVISO: MotivoDoDono = { tipo: 'pergunta', texto: 'Onde mostrar o aviso', desde: '2026-12-10T08:40:00.000Z', padrao: 'No Quadro', opcoes: ['No Quadro', 'No e-mail', 'Os dois'], porque: 'É onde você já olha os cartões.' };
const SOM: MotivoDoDono = { tipo: 'pergunta', texto: 'Aviso também por som', desde: '2026-12-10T08:40:00.000Z', padrao: null, opcoes: ['Sim', 'Não'] };

const PESSOAL: ContaComUso = { id: 'B2', nome: 'Pessoal', sigla: 'Pe', cor: 'azul', pasta: '/contas/B2', app: false, uso: { contaId: 'B2', lidoEm: null, h5: 10, semana: 30, h5ZeraEm: null, semanaZeraEm: null, outras: [] } };
const assunto = (id: string, extra: object = {}) =>
  ({
    id, sessionId: id, titulo: `Assunto ${id}`, tituloEditado: false, objetivo: 'Avisar da decisão', objetivoEm: null, estado: 'esperando', processo: true,
    contaId: 'B2', contas: ['B2'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, cwd: '/r/loja/w', branch: 'assunto/x', ehWorktree: true, maquina: 'Notebook',
    pai: null, filhas: [], pos: null, cor: null, agora: 'Só começo com o seu ok.', primeiraData: null, ultimaData: null, mensagens: 2, entrypoint: 'sdk-ts', origem: 'headless', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: true, aprovacoes: 0,
    precisa: [AVISO],
    ...extra,
  }) as unknown as Assunto;
const SESSAO: SessaoQuadro = { viva: true, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: 'claude-opus-5-5', esforco: null, esforcoEmUso: null, modo: 'auto', leitura: false };
const detalhe = (id: string, extra: Partial<AssuntoDetalhe> = {}, doAssunto: object = {}): AssuntoDetalhe => {
  const a = assunto(id, doAssunto);
  return {
    assunto: a, raiz: a, familia: [a], conta: PESSOAL, outrasContas: [], prs: [], prsCarregando: false,
    progresso: { etapas: [], feitas: 1, total: 4, prontoParaFechar: false, pendencias: [] }, worktrees: [], artefatos: [],
    capitulos: [{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: null, compactado: false, manual: false }], trocas: [], sessao: SESSAO, podeBifurcar: true,
    acoes: { abrirNoApp: false, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null },
    ...extra,
  };
};

const BLOCO = ['```pergunta', JSON.stringify({ titulo: AVISO.texto, opcoes: AVISO.opcoes, padrao: AVISO.padrao, porque: AVISO.porque }), '```'].join('\n');
const ev = (e: Record<string, unknown>, i: number) => ({ id: `e${i}`, pos: i, em: '2026-12-10T08:40:00.000Z', ...e }) as EventoFio;

let eventos: EventoFio[] = [];
let detalhes: Record<string, AssuntoDetalhe> = {};
let chamadas: { url: string; corpo: unknown }[] = [];
const montadas: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  detalhes = { pai: detalhe('pai') };
  chamadas = [];
  eventos = [ev({ k: 'u', txt: 'Veja onde cabe o aviso', origem: 'humano', cortado: false }, 0), ev({ k: 'a', txt: `A minha recomendação é a 1. Só começo com o seu ok.\n\n${BLOCO}`, cortado: false }, 1), ev({ k: 'r', txt: 'Turno concluído', ok: true }, 2)];
  fingirFluxo();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') chamadas.push({ url, corpo: JSON.parse(String(init.body)) });
    const fio: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: true, eventos };
    const id = /\/assuntos\/([^/?]+)/.exec(url)?.[1] ?? 'pai';
    const dados = url.includes('/fio?') ? fio : url.endsWith('/abas') ? { decisoes: { doClaude: [], doDono: [] }, artefatos: [] } : init?.method === 'POST' ? { ok: true, simulado: false, mensagem: 'enviada', passos: [] } : detalhes[id];
    return new Response(JSON.stringify(dados), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const nada = () => {};
const painel = (id = 'pai') => <Painel id={id} versao={1} simular={false} aoSelecionar={nada} avisar={nada} avisarAcao={nada} recarregar={nada} />;
async function montar(el: ReactElement, ms = 180) {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await esperar(ms);
  return { div };
}
async function clicar(el: Element | null | undefined): Promise<void> {
  expect(el, 'elemento para clicar').toBeTruthy();
  await act(async () => void (el as HTMLElement).click());
  await esperar();
}
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const porRotulo = (raiz: Element, rotulo: string) => raiz.querySelector<HTMLElement>(`[aria-label="${rotulo}"]`);
const aba = (raiz: Element, id: string) => raiz.querySelector<HTMLButtonElement>(`[role="tablist"][aria-label="Partes da conversa"] [data-aba="${id}"]`);

// ---------- o cartão do quadro ----------

test('no cartão: "Precisa de você" em âmbar (com "1 decisão" na dica e o destaque), e o título da pergunta na linha de baixo', async () => {
  const a = assunto('dec');
  const { div } = await montar(
    <div style={{ width: 900, height: 600 }}>
      <ReactFlow
        nodeTypes={{ assunto: CartaoAssunto }}
        nodes={[{ id: a.id, type: 'assunto', position: { x: 30, y: 58 }, width: 304, height: 252, data: { assunto: a, cor: 'var(--a-azul)', sigla: 'Pe', conta: 'Pessoal', filha: false, selecionado: false, apagado: false, alvo: false } }]}
      />
    </div>,
    30,
  );
  const st = div.querySelector('.react-flow__node[data-id="dec"] .st');
  // O estado do cartão é curto e sempre igual; a frase inteira fica na dica, e o cartão ganha o destaque.
  expect(st?.textContent).toBe('Precisa de você');
  expect(st?.getAttribute('title')).toBe('Precisa de você: 1 decisão');
  expect(st?.classList.contains('wait')).toBe(true);
  expect(div.querySelector('.react-flow__node[data-id="dec"] .node.pede')).not.toBeNull();
  expect(div.querySelector('.react-flow__node[data-id="dec"] .nnow')?.textContent).toBe('Decisão: Onde mostrar o aviso');
  // A dica da linha diz o motivo inteiro, como a Lista o escreve.
  expect(div.querySelector('.react-flow__node[data-id="dec"] .nnow .pm')?.getAttribute('title')).toBe('Precisa de você: decisão · Onde mostrar o aviso');
});

test('o rótulo e a linha do motivo: a pergunta registrada é "decisão"; a lida do fim do texto continua "pergunta"', () => {
  const emTexto: MotivoDoDono = { tipo: 'pergunta', texto: 'Sigo com a A?', desde: null };
  expect(resumoDoPrecisa([AVISO], 0)).toBe('1 decisão');
  expect(resumoDoPrecisa([AVISO, SOM], 0)).toBe('2 decisões');
  expect(resumoDoPrecisa([emTexto], 0)).toBe('1 pergunta');
  expect(resumoDoPrecisa([{ tipo: 'permissao', texto: 'x', desde: null }, AVISO, emTexto], 1)).toBe('1 aprovação e 1 decisão e 1 pergunta');
  expect(rotuloDoAssunto(assunto('x'))).toEqual({ texto: 'Precisa de você: 1 decisão', classe: 'wait' });
  expect(linhaCurtaDoMotivo(AVISO)).toBe('Decisão: Onde mostrar o aviso');
  expect(linhaCurtaDoMotivo(emTexto)).toBe('Pergunta: Sigo com a A?');
});

// ---------- o painel ----------

test('a faixa do painel mostra a pergunta registrada com as opções em botões, a recomendada em destaque e "Responder outra coisa"', async () => {
  const { div } = await montar(painel());
  const faixa = porRotulo(div, 'Decisão que espera você')!;
  expect(faixa.textContent).toContain('Precisa de você: Onde mostrar o aviso');
  expect(faixa.textContent).toContain('É onde você já olha os cartões.');
  const opcoes = [...faixa.querySelectorAll('[role="group"] button')];
  expect(opcoes.map((b) => b.textContent)).toEqual(['No Quadrorecomendada', 'No e-mail', 'Os dois']);
  expect(opcoes.map((b) => b.classList.contains('pri'))).toEqual([true, false, false]);
  expect(botao(faixa, 'Responder outra coisa')).toBeTruthy();
  // Nada foi mandado só por abrir o painel.
  expect(chamadas).toEqual([]);
  // No fio, o bloco é uma linha, e não JSON; a da pergunta que ainda espera tem os botões, num grupo de outro nome (o
  // leitor de tela não lê duas regiões iguais).
  const linha = div.querySelector('.md-registro[data-registro="pergunta"]')!;
  expect(linha.hasAttribute('data-pendente')).toBe(true);
  expect(linha.querySelector('em')!.textContent).toBe('Pergunta para você');
  expect(linha.querySelector('b')!.textContent).toBe('Onde mostrar o aviso');
  const noFio = porRotulo(linha, 'Responder na conversa: Onde mostrar o aviso')!;
  expect(noFio.getAttribute('role')).toBe('group');
  const botoes = [...noFio.querySelectorAll('button')];
  expect(botoes.map((b) => b.textContent)).toEqual(['No Quadrorecomendada', 'No e-mail', 'Os dois']);
  expect(botoes.map((b) => b.classList.contains('pri'))).toEqual([true, false, false]);
  expect(botoes.every((b) => !b.disabled && b.type === 'button')).toBe(true);
  expect(botoes[1]!.title).toBe('Responde à sessão: Onde mostrar o aviso → No e-mail');
  expect(chamadas).toEqual([]);
});

// ---------- os botões na linha do fio ----------

test('na linha do fio: um clique manda "<título> → <opção>" pela rota de mensagem, e os botões somem na hora (a linha volta a ser texto)', async () => {
  const { div } = await montar(painel());
  await clicar(botao(porRotulo(div, 'Responder na conversa: Onde mostrar o aviso')!, 'No e-mail'));
  expect(chamadas).toEqual([{ url: '/api/assuntos/pai/mensagem', corpo: { texto: 'Onde mostrar o aviso → No e-mail' } }]);
  expect(porRotulo(div, 'Responder na conversa: Onde mostrar o aviso')).toBeNull();
  expect(porRotulo(div, 'Decisão que espera você')).toBeNull();
  const linha = div.querySelector('.md-registro[data-registro="pergunta"]')!;
  expect(linha.hasAttribute('data-pendente')).toBe(false);
  expect(linha.querySelector('button')).toBeNull();
  expect(linha.textContent).toBe('Pergunta para vocêOnde mostrar o avisoNo Quadro (recomendada) · No e-mail · Os dois');
});

test('na linha do fio: quando a mensagem não vai, o aviso é o da rota e os botões continuam', async () => {
  const avisos: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') chamadas.push({ url, corpo: JSON.parse(String(init.body)) });
    const fio: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: true, eventos };
    const dados = url.includes('/fio?') ? fio : url.endsWith('/abas') ? { decisoes: { doClaude: [], doDono: [] }, artefatos: [] } : init?.method === 'POST' ? { ok: false, simulado: false, mensagem: 'a sessão está sendo encerrada', passos: [] } : detalhes.pai;
    return new Response(JSON.stringify(dados), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const { div } = await montar(<Painel id="pai" versao={1} simular={false} aoSelecionar={nada} avisar={nada} avisarAcao={(r) => avisos.push(r)} recarregar={nada} />);
  await clicar(botao(porRotulo(div, 'Responder na conversa: Onde mostrar o aviso')!, 'Os dois'));
  expect(chamadas).toHaveLength(1);
  expect(avisos).toEqual([expect.objectContaining({ ok: false, mensagem: 'a sessão está sendo encerrada' })]);
  expect(porRotulo(div, 'Responder na conversa: Onde mostrar o aviso')!.querySelectorAll('button')).toHaveLength(3);
  expect(porRotulo(div, 'Decisão que espera você')).not.toBeNull();
});

test('na linha do fio: a conversa que não recebe mensagem por aqui tem os botões desligados, com o motivo', async () => {
  detalhes = { pai: detalhe('pai', { sessao: null }, { quadro: false }) };
  const { div } = await montar(painel());
  const botoes = [...porRotulo(div, 'Responder na conversa: Onde mostrar o aviso')!.querySelectorAll<HTMLButtonElement>('button')];
  expect(botoes).toHaveLength(3);
  expect(botoes.every((b) => b.disabled)).toBe(true);
  expect(botoes[0]!.title).toContain('responda no terminal');
});

test('na linha do fio: só a pergunta que ainda espera tem botões; a já respondida e a refeita antes continuam texto', async () => {
  // A mesma pergunta, respondida pela pessoa e feita de novo; e uma decisão registrada no meio.
  eventos = [
    ev({ k: 'u', txt: 'Veja onde cabe o aviso', origem: 'humano', cortado: false }, 0),
    ev({ k: 'a', txt: `Primeira vez.\n\n${BLOCO}`, cortado: false }, 1),
    ev({ k: 'u', txt: 'Onde mostrar o aviso → Os dois', origem: 'humano', cortado: false }, 2),
    ev({ k: 'a', txt: `Mudou uma coisa; pergunto de novo.\n\n${BLOCO}`, cortado: false }, 3),
    ev({ k: 'a', txt: `Reformulei.\n\n${BLOCO}`, cortado: false }, 4),
    ev({ k: 'r', txt: 'Turno concluído', ok: true }, 5),
  ];
  const { div } = await montar(painel());
  const linhas = [...div.querySelectorAll('.md-registro[data-registro="pergunta"]')];
  expect(linhas.map((l) => l.hasAttribute('data-pendente'))).toEqual([false, false, true]);
  expect(linhas.map((l) => l.querySelectorAll('button').length)).toEqual([0, 0, 3]);
  expect(div.querySelectorAll('[aria-label="Responder na conversa: Onde mostrar o aviso"]')).toHaveLength(1);
});

test('na linha do fio: sem pergunta esperando (o servidor não diz que ela espera), a linha é só texto', async () => {
  detalhes = { pai: detalhe('pai', {}, { estado: 'trabalhando', precisa: [] }) };
  const { div } = await montar(painel());
  const linha = div.querySelector('.md-registro[data-registro="pergunta"]')!;
  expect(linha.tagName).toBe('P');
  expect(linha.querySelector('button')).toBeNull();
});

test('na linha do fio: com duas perguntas esperando, a linha não tem botões e manda responder todas na faixa de cima', async () => {
  const blocoDoSom = ['```pergunta', JSON.stringify({ titulo: SOM.texto, opcoes: SOM.opcoes }), '```'].join('\n');
  eventos = [ev({ k: 'u', txt: 'Veja', origem: 'humano', cortado: false }, 0), ev({ k: 'a', txt: `Duas coisas.\n\n${BLOCO}\n\n${blocoDoSom}`, cortado: false }, 1)];
  detalhes = { pai: detalhe('pai', {}, { precisa: [AVISO, SOM] }) };
  const { div } = await montar(painel());
  const linhas = [...div.querySelectorAll('.md-registro[data-registro="pergunta"]')];
  expect(linhas).toHaveLength(2);
  expect(linhas.every((l) => l.hasAttribute('data-pendente') && l.querySelector('button') === null)).toBe(true);
  expect(linhas[0]!.textContent).toContain('responda todas juntas na faixa acima');
  // A faixa de cima continua mandando as duas numa mensagem só.
  expect(botao(porRotulo(div, 'Decisão que espera você')!, 'Enviar respostas')).toBeTruthy();
});

test('portadoresDasPerguntas: a última mensagem, depois da última da pessoa, que registrou o título; a mensagem cortada só vale pelos registros do servidor', () => {
  const a = (i: number, txt: string, extra: object = {}) => ev({ k: 'a', txt, cortado: false, ...extra }, i);
  const pessoa = (i: number) => ev({ k: 'u', txt: 'ok', origem: 'humano', cortado: false }, i);
  expect(portadoresDasPerguntas([a(0, BLOCO), pessoa(1), a(2, BLOCO), a(3, 'Sigo esperando.')], [AVISO.texto])).toEqual(new Map([['e2', new Set(['onde mostrar o aviso'])]]));
  // A mensagem da pessoa fecha tudo o que veio antes: sem registro depois dela, ninguém carrega.
  expect(portadoresDasPerguntas([a(0, BLOCO), pessoa(1), a(2, 'Combinado.')], [AVISO.texto])).toEqual(new Map());
  // A acordada do Quadro não é a pessoa: a pergunta de antes dela continua esperando.
  expect(portadoresDasPerguntas([a(0, BLOCO), ev({ k: 'u', txt: 'Aviso automático do Quadro', origem: 'quadro', cortado: false }, 1), a(2, 'Vi o aviso.')], [AVISO.texto]).has('e0')).toBe(true);
  // Cortada: o texto pode ter o bloco pela metade; só vale o que o servidor leu do texto inteiro.
  expect(portadoresDasPerguntas([a(0, BLOCO, { cortado: true })], [AVISO.texto])).toEqual(new Map());
  expect(portadoresDasPerguntas([a(0, 'Pergunto: …', { cortado: true, registros: { decisoes: [], artefatos: [], perguntas: [{ titulo: AVISO.texto, opcoes: AVISO.opcoes, padrao: 0, porque: null }] } })], [AVISO.texto]).has('e0')).toBe(true);
  expect(portadoresDasPerguntas([a(0, BLOCO)], [])).toEqual(new Map());
});

// ---------- a pergunta com tarefa em segundo plano viva ----------

const VIGIA = { n: 1, descricao: 'Vigia dos testes', desde: '2026-12-10T08:30:00.000Z' };

test('com tarefa em segundo plano viva, a pergunta registrada vale: o rótulo, o cartão curto e a faixa de andamento pedem a pessoa', () => {
  const comTarefa = assunto('x', { segundoPlano: VIGIA, origem: 'interativa' });
  expect(soEsperaATarefa(comTarefa)).toBe(false);
  expect(rotuloDoAssunto(comTarefa)).toEqual({ texto: 'Precisa de você: 1 decisão', classe: 'wait' });
  expect(estadoCurto(comTarefa)).toMatchObject({ texto: 'Precisa de você', classe: 'wait', pede: true });
  // A espera da tarefa continua na lista de esperas do cartão só quando a linha do agora não a mostra.
  const [item] = montarAndamento([comTarefa], { vistos: { base: '2026-12-10T00:00:00.000Z', ids: {} }, agora: Date.parse('2026-12-10T09:00:00.000Z'), aberto: null });
  expect(item).toMatchObject({ sinal: 'pede', marca: 'decisão', estado: 'Precisa de você: 1 decisão' });
  // Só a tarefa, sem nada para a pessoa responder: a espera.
  const soTarefa = assunto('y', { estado: 'trabalhando', precisa: [], segundoPlano: VIGIA });
  expect(soEsperaATarefa(soTarefa)).toBe(true);
  expect(rotuloDoAssunto(soTarefa)).toEqual({ texto: 'Esperando 1 tarefa em segundo plano', classe: 'fundo' });
});

test('com tarefa em segundo plano viva: o cartão mostra a decisão e, embaixo, a tarefa; o painel tem a faixa, os botões no fio e "Precisa de você" no campo', async () => {
  const a = assunto('dec', { segundoPlano: VIGIA, agora: 'Esperando 1 tarefa em segundo plano: Vigia dos testes' });
  const cartao = await montar(
    <div style={{ width: 900, height: 600 }}>
      <ReactFlow
        nodeTypes={{ assunto: CartaoAssunto }}
        nodes={[{ id: a.id, type: 'assunto', position: { x: 30, y: 58 }, width: 304, height: 252, data: { assunto: a, cor: 'var(--a-azul)', sigla: 'Pe', conta: 'Pessoal', filha: false, selecionado: false, apagado: false, alvo: false } }]}
      />
    </div>,
    30,
  );
  const no = cartao.div.querySelector('.react-flow__node[data-id="dec"]')!;
  expect(no.querySelector('.st')?.textContent).toBe('Precisa de você');
  expect(no.querySelector('.node.pede')).not.toBeNull();
  expect(no.querySelector('.nnow.nprecisa')?.textContent).toBe('Decisão: Onde mostrar o aviso');
  expect(no.querySelector('.nnow:not(.nprecisa)')?.textContent).toContain('Em segundo plano: Vigia dos testes');

  detalhes = { pai: detalhe('pai', {}, { segundoPlano: VIGIA }) };
  const { div } = await montar(painel());
  expect(porRotulo(div, 'Decisão que espera você')).not.toBeNull();
  expect(porRotulo(div, 'Responder na conversa: Onde mostrar o aviso')!.querySelectorAll('button')).toHaveLength(3);
  expect(div.querySelector('.comp .st')?.textContent).toContain('Precisa de você');
});

test('um clique numa opção manda a mensagem "<título> → <opção>" pela rota de mensagem, e a pergunta sai da tela', async () => {
  const { div } = await montar(painel());
  await clicar(botao(porRotulo(div, 'Decisão que espera você')!, 'Os dois'));
  expect(chamadas).toEqual([{ url: '/api/assuntos/pai/mensagem', corpo: { texto: 'Onde mostrar o aviso → Os dois' } }]);
  expect(porRotulo(div, 'Decisão que espera você')).toBeNull();
  expect(aba(div, 'decisoes')!.textContent).toBe('Decisões');
});

test('aba Decisões: a pergunta registrada fica em "Esperando você", com os mesmos botões, e a aba conta "1 espera"', async () => {
  const { div } = await montar(painel());
  expect(aba(div, 'decisoes')!.textContent).toBe('Decisões1 espera');
  await clicar(aba(div, 'decisoes'));
  const pane = div.querySelector('[role="tabpanel"]')!;
  expect(pane.querySelector('h5')?.textContent).toBe('Esperando você 1');
  const pendente = porRotulo(pane, 'Pergunta que espera você, na aba Decisões')!;
  expect([...pendente.querySelectorAll('[role="group"] button')].map((b) => b.textContent)).toEqual(['No Quadrorecomendada', 'No e-mail', 'Os dois']);
  // A pergunta registrada não aparece uma segunda vez como "a sessão perguntou em texto".
  expect(pane.textContent).not.toContain('A sessão perguntou em texto');
  await clicar(botao(pendente, 'No Quadro'));
  expect(chamadas).toEqual([{ url: '/api/assuntos/pai/mensagem', corpo: { texto: 'Onde mostrar o aviso → No Quadro' } }]);
});

test('duas perguntas: a pessoa marca uma opção de cada e manda tudo numa mensagem só', async () => {
  detalhes = { pai: detalhe('pai', {}, { precisa: [AVISO, SOM] }) };
  const { div } = await montar(painel());
  const faixa = porRotulo(div, 'Decisão que espera você')!;
  const enviar = botao(faixa, 'Enviar respostas') as HTMLButtonElement;
  expect(enviar.disabled).toBe(true);
  await clicar(botao(faixa, 'No e-mail'));
  // Marcar não manda nada, e falta a outra pergunta.
  expect(chamadas).toEqual([]);
  expect(enviar.disabled).toBe(true);
  expect(botao(faixa, 'No e-mail')!.getAttribute('aria-pressed')).toBe('true');
  await clicar(botao(faixa, 'Sim'));
  expect(enviar.disabled).toBe(false);
  await clicar(enviar);
  expect(chamadas).toEqual([{ url: '/api/assuntos/pai/mensagem', corpo: { texto: 'Onde mostrar o aviso → No e-mail\nAviso também por som → Sim' } }]);
});

test('conversa aberta por fora do Quadro: a pergunta aparece, e os botões ficam desligados com o motivo', async () => {
  detalhes = { pai: detalhe('pai', { sessao: null }, { quadro: false }) };
  const { div } = await montar(painel());
  const faixa = porRotulo(div, 'Decisão que espera você')!;
  const opcoes = [...faixa.querySelectorAll<HTMLButtonElement>('[role="group"] button')];
  expect(opcoes).toHaveLength(3);
  expect(opcoes.every((b) => b.disabled)).toBe(true);
  expect(opcoes[0]!.title).toContain('responda no terminal');
});

// ---------- a lógica, sem tela ----------

test('a pergunta registrada sai dos motivos do assunto, e não do fio; a em texto não vira botões', () => {
  const p = perguntaRegistradaPendente([{ tipo: 'permissao', texto: 'x', desde: null }, AVISO, SOM]);
  expect(p).toMatchObject({ tipo: 'registro', perguntas: [{ titulo: 'Onde mostrar o aviso', opcoes: AVISO.opcoes, padrao: 0, porque: AVISO.porque }, { titulo: 'Aviso também por som', padrao: null, porque: null }] });
  expect(perguntaRegistradaPendente([{ tipo: 'pergunta', texto: 'Sigo com a A?', desde: null }])).toBeNull();
  expect(perguntaRegistradaPendente(undefined)).toBeNull();
  // O fio sozinho (sem o motivo) não a põe na tela: quem diz que ela espera é o servidor.
  expect(perguntaPendente(eventos)).toBeNull();
  // Em "Esperando você" ela é uma pergunta com opções; escondida por já ter sido respondida, não volta como "em texto".
  expect(pendentesDaConversa([], p, [AVISO]).map((x) => x.tipo)).toEqual(['pergunta']);
  expect(pendentesDaConversa([], null, [AVISO])).toEqual([]);
});

test('no fio, o bloco de pergunta fora do formato continua um bloco de código', async () => {
  const { div } = await montar(<Markdown texto={['```pergunta', '{"titulo": "sem opções"}', '```'].join('\n')} />, 20);
  expect(div.querySelector('.md-registro')).toBeNull();
  expect(div.querySelector('.md-codigo')!.textContent).toContain('sem opções');
});
