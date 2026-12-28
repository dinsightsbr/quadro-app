// @vitest-environment jsdom
// As abas da conversa: a fileira Conversa · Artefatos · Decisões · Tarefas, a aba Decisões (três grupos, a mudança que
// só vai com "Mandar para o chat") e a aba Artefatos (o visor em sandbox, os comentários por ponto, mandar para o chat
// e começar um chat novo). A API é de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AbasDaConversa, ArtefatoConstruido, DecisaoDaConversa } from '../../compartilhado/abasDaConversa.ts';
import type { Assunto, AssuntoDetalhe, ContaComUso, EventoFio, Fio as DadosFio, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { ligarSetasNasAbas } from './comum/abas.ts';
import { Markdown } from './leitura/Markdown.tsx';
import { abasDoPainel, comentariosValidos, lerComentarios, mensagemDeMudanca, mensagemDosComentarios, pendentesDaConversa } from './painel/abas.ts';
import { Painel } from './painel/Painel.tsx';
import { comBilhete, respostaDoBilhete } from './testes/bilhete.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PESSOAL: ContaComUso = { id: 'B2', nome: 'Pessoal', sigla: 'Pe', cor: 'azul', pasta: '/contas/B2', app: false, uso: { contaId: 'B2', lidoEm: null, h5: 10, semana: 30, h5ZeraEm: null, semanaZeraEm: null, outras: [] } };
const assunto = (id: string, extra: object = {}) =>
  ({
    id, sessionId: id, titulo: `Assunto ${id}`, tituloEditado: false, objetivo: 'Montar a tela', objetivoEm: null, estado: 'esperando', processo: true,
    contaId: 'B2', contas: ['B2'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, cwd: '/r/loja/w', branch: 'assunto/x', ehWorktree: true, maquina: 'Notebook',
    pai: null, filhas: [], pos: null, cor: null, agora: null, primeiraData: null, ultimaData: null, mensagens: 2, entrypoint: 'sdk-ts', origem: 'headless', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: true, aprovacoes: 0,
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

const PERGUNTA = { k: 't', txt: 'AskUserQuestion', ferramenta: 'AskUserQuestion', pergunta: { perguntas: [{ texto: 'Corrijo o login agora?', titulo: null, varias: false, opcoes: [{ rotulo: 'Corrigir agora', descricao: null }, { rotulo: 'Depois', descricao: null }] }] } };
const ev = (e: Record<string, unknown>, i: number) => ({ id: `e${i}`, pos: i, em: '2026-12-10T08:30:00.000Z', ...e }) as EventoFio;
const TODO = { k: 't', txt: 'TodoWrite', ferramenta: 'TodoWrite', tarefas: [{ texto: 'Ler as regras', estado: 'feita' }, { texto: 'Cruzar', estado: 'feita' }, { texto: 'Escrever', estado: 'andamento' }] };
const MAPA: DecisaoDaConversa = { id: 'registro:mapa', origem: 'registro', titulo: 'Onde guardar o mapa das regras', opcoes: ['docs/regras.md', 'Comentário no PR', 'Só no chat'], escolhida: 0, porque: 'O repositório já tem a pasta docs/.', em: '2026-12-10T08:37:00.000Z', mutavel: true };
const ESCOPO: DecisaoDaConversa = { id: 'pergunta:e0', origem: 'pergunta', titulo: 'Escopo do mapeamento', opcoes: ['Site e aplicativo'], escolhida: null, resposta: 'Só o site', porque: null, em: '2026-12-10T08:30:00.000Z', mutavel: true };
const PERMISSAO: DecisaoDaConversa = { id: 'permissao:p1', origem: 'permissao', titulo: 'Bash · npm test', opcoes: ['Aprovar', 'Negar'], escolhida: 0, porque: null, em: '2026-12-10T08:37:00.000Z', mutavel: false };
const artefato = (extra: Partial<ArtefatoConstruido> & { caminho: string }): ArtefatoConstruido => ({ id: extra.caminho, nome: extra.caminho.split('/').pop()!, titulo: null, tipo: 'html', em: '2026-12-10T08:41:00.000Z', origem: 'gravado', ...extra });
const TELA = artefato({ caminho: 'docs/tela.html', titulo: 'Tela do carrinho', origem: 'registrado' });
const ABAS: AbasDaConversa = { decisoes: { doClaude: [MAPA], doDono: [PERMISSAO, ESCOPO] }, artefatos: [TELA, artefato({ caminho: 'docs/mapa.md', tipo: 'markdown' }), artefato({ caminho: 'docs/manual.pdf', tipo: 'pdf' })] };

let eventos: EventoFio[] = [];
let detalhes: Record<string, AssuntoDetalhe> = {};
let abas: unknown = ABAS;
let chamadas: { url: string; corpo: unknown }[] = [];
let lidas: string[] = [];
let respostaMensagem: () => unknown = () => ({ ok: true, simulado: false, mensagem: 'enviada', passos: [] });
const montadas: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  detalhes = { pai: detalhe('pai'), outro: detalhe('outro') };
  abas = ABAS;
  chamadas = [];
  lidas = [];
  respostaMensagem = () => ({ ok: true, simulado: false, mensagem: 'enviada', passos: [] });
  eventos = [ev({ k: 'u', txt: 'Monte a tela', origem: 'humano', cortado: false }, 0), ev(TODO, 1), ev(PERGUNTA, 2), ev({ k: 'r', txt: 'Turno concluído', ok: true }, 3)];
  fingirFluxo();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const bilhete = respostaDoBilhete(url, init);
    if (bilhete) return bilhete;
    if (init?.method === 'POST') chamadas.push({ url, corpo: JSON.parse(String(init.body)) });
    else lidas.push(url);
    if (url.includes('/artefato?')) return new Response('# Mapa\n\nRegras <b>cruas</b> e **fortes**.', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const fio: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: true, eventos };
    const id = /\/assuntos\/([^/?]+)/.exec(url)?.[1] ?? 'pai';
    const dados = url.includes('/fio?') ? fio : url.endsWith('/abas') ? abas : url.endsWith('/mensagem') ? respostaMensagem() : init?.method === 'POST' ? { ok: true, simulado: false, mensagem: 'feito', passos: [], assuntoId: 'filha' } : detalhes[id];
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
const painel = (id = 'pai', extra: object = {}) => <Painel id={id} versao={1} simular={false} aoSelecionar={nada} avisar={nada} avisarAcao={nada} recarregar={nada} {...extra} />;
async function montar(el: ReactElement) {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  // O painel lê o assunto, o fio e, logo depois, as abas.
  await esperar(180);
  return { div, trocar: async (outro: ReactElement) => (await act(async () => raiz.render(outro)), esperar(180)), desmontar: () => act(() => raiz.unmount()) };
}
async function clicar(el: Element | null | undefined): Promise<void> {
  expect(el, 'elemento para clicar').toBeTruthy();
  await act(async () => void (el as HTMLElement).click());
  await esperar();
}
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const porRotulo = (raiz: Element, rotulo: string) => raiz.querySelector<HTMLElement>(`[aria-label="${rotulo}"]`);
const fileira = (raiz: Element) => raiz.querySelector<HTMLElement>('[role="tablist"][aria-label="Partes da conversa"]')!;
const aba = (raiz: Element, id: string) => fileira(raiz).querySelector<HTMLButtonElement>(`[data-aba="${id}"]`);
const escolhida = (raiz: Element) => fileira(raiz).querySelector('[aria-selected="true"]')?.getAttribute('data-aba');
const tecla = (el: Element, key: string) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
const CAMPO = 'textarea[aria-label="Mensagem para a sessão"]';

// ---------- a fileira ----------

test('a fileira fica abaixo da pergunta pendente, com as contagens; as setas levam o foco e Enter troca de aba', async () => {
  const { div } = await montar(painel());
  const abasDaTela = [...fileira(div).querySelectorAll('[role="tab"]')];
  expect(abasDaTela.map((b) => b.textContent)).toEqual(['Conversa', 'Artefatos3', 'Decisões1 espera', 'Tarefas2 de 3']);
  expect(aba(div, 'decisoes')!.querySelector('.aba-n')!.className).toBe('aba-n pede');
  expect(aba(div, 'decisoes')!.getAttribute('aria-label')).toBe('Decisões: 1 espera você, 4 no total');
  // Depois do cabeçalho e da pergunta pendente, antes do fio.
  const topo = div.querySelector('.topo')!;
  expect(topo.compareDocumentPosition(fileira(div)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(fileira(div).compareDocumentPosition(div.querySelector('.thread')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // Como nas outras fileiras de abas do Quadro (comum/abas.ts, ligado no App): as setas, Home e End levam o foco (dando
  // a volta) sem trocar de aba, e Enter ou espaço (o clique do botão) troca.
  const desligar = ligarSetasNasAbas();
  try {
    expect(escolhida(div)).toBe('conversa');
    aba(div, 'conversa')!.focus();
    await tecla(aba(div, 'conversa')!, 'ArrowRight');
    expect(document.activeElement).toBe(aba(div, 'artefatos'));
    expect(escolhida(div)).toBe('conversa');
    await clicar(document.activeElement);
    expect(escolhida(div)).toBe('artefatos');
    await tecla(aba(div, 'artefatos')!, 'End');
    expect(document.activeElement).toBe(aba(div, 'tarefas'));
    await tecla(aba(div, 'tarefas')!, 'ArrowRight');
    expect(document.activeElement).toBe(aba(div, 'conversa'));
    await tecla(aba(div, 'conversa')!, 'ArrowLeft');
    expect(document.activeElement).toBe(aba(div, 'tarefas'));
    await tecla(aba(div, 'tarefas')!, 'Home');
    expect(document.activeElement).toBe(aba(div, 'conversa'));
    expect(escolhida(div)).toBe('artefatos');
  } finally {
    desligar();
  }
});

test('em toda aba o campo de mensagem continua à vista, e o fio continua montado por baixo', async () => {
  const { div } = await montar(painel());
  for (const id of ['artefatos', 'decisoes', 'tarefas']) {
    await clicar(aba(div, id));
    const painelDaAba = div.querySelector('[role="tabpanel"]')!;
    expect(painelDaAba.getAttribute('aria-labelledby')).toBe(aba(div, id)!.id);
    expect(aba(div, id)!.getAttribute('aria-controls')).toBe(painelDaAba.id);
    expect(div.querySelector(CAMPO), id).toBeTruthy();
    expect(div.querySelector('.col-fio')!.classList.contains('aba-fora')).toBe(true);
    expect(div.querySelector('.col-fio > .thread')).toBeTruthy();
  }
  await clicar(aba(div, 'conversa'));
  expect(div.querySelector('[role="tabpanel"]')).toBeNull();
  expect(div.querySelector('.col-fio')!.classList.contains('aba-fora')).toBe(false);
});

test('a aba fica lembrada por assunto só enquanto o painel está aberto', async () => {
  const { div, trocar, desmontar } = await montar(painel('pai'));
  await clicar(aba(div, 'decisoes'));
  await trocar(painel('outro'));
  expect(escolhida(div)).toBe('conversa');
  await clicar(aba(div, 'artefatos'));
  await trocar(painel('pai'));
  expect(escolhida(div)).toBe('decisoes');
  await trocar(painel('outro'));
  expect(escolhida(div)).toBe('artefatos');
  // Fechado o painel, a lembrança acaba.
  desmontar();
  const depois = await montar(painel('pai'));
  expect(escolhida(depois.div)).toBe('conversa');
});

test('sem nada registrado nem pendente as abas ficam sem contagem; no painel largo a aba Tarefas sai', async () => {
  abas = {};
  eventos = [ev({ k: 'u', txt: 'Oi', origem: 'humano', cortado: false }, 0), ev({ k: 'a', txt: 'Olá.', cortado: false }, 1)];
  const { div } = await montar(painel());
  expect([...fileira(div).querySelectorAll('[role="tab"]')].map((b) => b.textContent)).toEqual(['Conversa', 'Artefatos', 'Decisões', 'Tarefas']);
  await clicar(aba(div, 'tarefas'));
  expect(div.querySelector('[role="tabpanel"]')!.textContent).toContain('ainda não montou uma lista de tarefas');
  // No painel largo as tarefas têm a coluna ao lado: a aba some, e quem estava nela volta à conversa.
  await clicar(porRotulo(div, 'Painel largo'));
  expect([...fileira(div).querySelectorAll('[role="tab"]')].map((b) => b.getAttribute('data-aba'))).toEqual(['conversa', 'artefatos', 'decisoes']);
  expect(escolhida(div)).toBe('conversa');
  expect(div.querySelector('.lateral')).toBeTruthy();
});

// ---------- Decisões ----------

test('Decisões: três grupos; a pergunta pendente responde pela rota de mensagem, como a faixa de cima', async () => {
  const { div } = await montar(painel());
  await clicar(aba(div, 'decisoes'));
  const pane = div.querySelector('[role="tabpanel"]')!;
  expect([...pane.querySelectorAll('h5')].map((h) => h.textContent)).toEqual(['Esperando você 1', 'O Claude decidiu sozinho 1', 'Você decidiu 2']);
  const pendente = porRotulo(pane, 'Pergunta que espera você, na aba Decisões')!;
  expect(pendente.textContent).toContain('Corrijo o login agora?');
  await clicar(botao(pendente, 'Corrigir agora'));
  expect(chamadas).toEqual([{ url: '/api/assuntos/pai/mensagem', corpo: { texto: 'Corrigir agora' } }]);
  // Respondida, sai dos dois lugares e da contagem da aba.
  expect(porRotulo(div, 'Pergunta que espera você, na aba Decisões')).toBeNull();
  expect(porRotulo(div, 'Pergunta que espera você')).toBeNull();
  expect(aba(div, 'decisoes')!.textContent).toBe('Decisões3');
});

test('Decisões: a que o Claude registrou mostra as alternativas, a escolhida e o porquê; a permissão decidida é só histórico', async () => {
  const { div } = await montar(painel());
  await clicar(aba(div, 'decisoes'));
  const mapa = porRotulo(div, MAPA.titulo)!;
  expect(mapa.querySelector('.cdec-auto')?.textContent).toBe('automático');
  expect(mapa.textContent).toContain('O repositório já tem a pasta docs/.');
  const opcoes = [...mapa.querySelectorAll('.cdec-o button')];
  expect(opcoes.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['docs/regras.md', 'true'], ['Comentário no PR', 'false'], ['Só no chat', 'false']]);
  expect(opcoes[0]!.classList.contains('pri')).toBe(true);
  // A resposta que não foi uma das opções aparece por extenso, com o padrão que havia.
  const escopo = porRotulo(div, ESCOPO.titulo)!;
  expect(escopo.querySelector('.cdec-auto')).toBeNull();
  expect(escopo.querySelector('.cdec-resp')?.textContent).toBe('Você respondeu: Só o site');
  expect([...escopo.querySelectorAll('.cdec-o button')].map((b) => b.textContent)).toEqual(['Site e aplicativo']);
  // O pedido de permissão decidido não tem botão: não se "muda" uma aprovação.
  const permissao = porRotulo(div, PERMISSAO.titulo)!;
  expect(permissao.querySelector('button')).toBeNull();
  expect([...permissao.querySelectorAll('.cdec-fixa')].map((s) => [s.textContent, s.classList.contains('on')])).toEqual([['Aprovar (a sua resposta)', true], ['Negar', false]]);
});

test('Decisões: clicar em outra opção só prepara a mudança; "Desfazer" volta, e só "Mandar para o chat" envia', async () => {
  const { div } = await montar(painel());
  await clicar(aba(div, 'decisoes'));
  const mapa = () => porRotulo(div, MAPA.titulo)!;
  await clicar(botao(mapa(), 'Comentário no PR'));
  expect(chamadas).toEqual([]);
  const pronta = mapa().querySelector('.cdec-mudou')!;
  expect(pronta.getAttribute('role')).toBe('status');
  expect(pronta.textContent).toContain('Mudança pronta: Onde guardar o mapa das regras → Comentário no PR');
  expect(botao(mapa(), 'Comentário no PR')!.getAttribute('aria-pressed')).toBe('true');
  await clicar(botao(mapa(), 'Desfazer'));
  expect(mapa().querySelector('.cdec-mudou')).toBeNull();
  expect(botao(mapa(), 'docs/regras.md')!.getAttribute('aria-pressed')).toBe('true');
  expect(chamadas).toEqual([]);

  await clicar(botao(mapa(), 'Só no chat'));
  // Clicar na opção que vale hoje também desfaz.
  await clicar(botao(mapa(), 'docs/regras.md'));
  expect(mapa().querySelector('.cdec-mudou')).toBeNull();
  await clicar(botao(mapa(), 'Só no chat'));
  await clicar(botao(mapa(), 'Mandar para o chat'));
  expect(chamadas).toHaveLength(1);
  expect(chamadas[0]!.url).toBe('/api/assuntos/pai/mensagem');
  const texto = (chamadas[0]!.corpo as { texto: string }).texto;
  expect(texto).toContain('Quero mudar esta decisão: "Onde guardar o mapa das regras".');
  expect(texto).toContain('Antes: "docs/regras.md".');
  expect(texto).toContain('Agora: "Só no chat".');
  expect(texto).toContain('"por": "dono"');
  // Mandada, a mudança preparada sai (a decisão só muda na tela quando a sessão registrar de novo).
  expect(mapa().querySelector('.cdec-mudou')).toBeNull();

  // A resposta a uma pergunta também muda pelo mesmo caminho.
  await clicar(botao(porRotulo(div, ESCOPO.titulo)!, 'Site e aplicativo'));
  await clicar(botao(porRotulo(div, ESCOPO.titulo)!, 'Mandar para o chat'));
  expect((chamadas[1]!.corpo as { texto: string }).texto).toBe('Quero mudar esta decisão: "Escopo do mapeamento".\nAntes: "Só o site".\nAgora: "Site e aplicativo".\nAjuste o que já foi feito com a resposta anterior.');
});

test('Decisões: a mensagem que não foi (ou a simulação) deixa a mudança pronta; conversa aberta por fora não manda', async () => {
  respostaMensagem = () => ({ ok: true, simulado: true, mensagem: 'Simulação', passos: [] });
  const { div, trocar } = await montar(painel());
  await clicar(aba(div, 'decisoes'));
  await clicar(botao(porRotulo(div, MAPA.titulo)!, 'Comentário no PR'));
  await clicar(botao(porRotulo(div, MAPA.titulo)!, 'Mandar para o chat'));
  expect(chamadas).toHaveLength(1);
  expect(porRotulo(div, MAPA.titulo)!.querySelector('.cdec-mudou')).toBeTruthy();

  // Sem sessão do Quadro: dá para preparar, mas o "Mandar" fica desligado, com o motivo.
  detalhes.outro = detalhe('outro', { sessao: null });
  await trocar(painel('outro'));
  await clicar(aba(div, 'decisoes'));
  await clicar(botao(porRotulo(div, MAPA.titulo)!, 'Comentário no PR'));
  const mandar = botao(porRotulo(div, MAPA.titulo)!, 'Mandar para o chat')!;
  expect(mandar.disabled).toBe(true);
  expect(mandar.title).toContain('aberta por fora do Quadro');
  expect(chamadas).toHaveLength(1);
});

test('Decisões: conversa antiga, sem registro, mostra os grupos vazios com a explicação; o pedido pendente leva à conversa', async () => {
  abas = { decisoes: { doClaude: [], doDono: [] }, artefatos: [] };
  eventos = [ev({ k: 'u', txt: 'Rode os testes', origem: 'humano', cortado: false }, 0), ev({ k: 'p', txt: 'Bash npm test', ferramenta: 'Bash', pedidoId: 'p9', situacao: 'pendente' }, 1)];
  const { div } = await montar(painel());
  expect(aba(div, 'decisoes')!.textContent).toBe('Decisões1 espera');
  await clicar(aba(div, 'decisoes'));
  const pane = div.querySelector('[role="tabpanel"]')!;
  expect(porRotulo(pane, 'O Claude decidiu sozinho')!.textContent).toContain('não tem decisão registrada');
  expect(porRotulo(pane, 'O Claude decidiu sozinho')!.textContent).toContain('conversas antigas');
  expect(porRotulo(pane, 'Você decidiu')!.textContent).toContain('Ainda não há resposta sua');
  // O pedido de permissão pendente não se aprova daqui: a pessoa aprova o que lê, na conversa.
  const pedido = porRotulo(pane, 'Bash · npm test')!;
  expect(botao(pedido, 'Aprovar')).toBeUndefined();
  await clicar(botao(pedido, 'Ver o pedido na conversa'));
  expect(escolhida(div)).toBe('conversa');
  expect(chamadas).toEqual([]);
});

// ---------- Artefatos ----------

test('Artefatos: a lista, e o HTML num quadro em sandbox sem permissão nenhuma, pela rota do artefato', async () => {
  const { div } = await montar(painel());
  await clicar(aba(div, 'artefatos'));
  const lista = porRotulo(div, 'Artefatos da conversa')!;
  expect([...lista.querySelectorAll('.art-item b')].map((b) => b.textContent)).toEqual(['Tela do carrinho', 'mapa.md', 'manual.pdf']);
  expect(lista.querySelector('.art-item.on')?.textContent).toContain('Tela do carrinho');
  const quadro = div.querySelector('iframe')!;
  expect(quadro.getAttribute('sandbox')).toBe('');
  expect(quadro.getAttribute('src')).toBe(comBilhete('/api/assuntos/pai/artefato?c=docs%2Ftela.html'));
  expect(quadro.getAttribute('referrerpolicy')).toBe('no-referrer');
  // Nada do arquivo entra na página do Quadro: nem como HTML, nem por `srcdoc`.
  expect(quadro.hasAttribute('srcdoc')).toBe(false);
  expect(quadro.hasAttribute('allow')).toBe(false);
  const janela = [...div.querySelectorAll('a')].find((a) => a.textContent === 'Abrir em janela')!;
  expect(janela.getAttribute('href')).toBe(quadro.getAttribute('src'));
  expect(janela.getAttribute('target')).toBe('_blank');
  expect(janela.getAttribute('rel')).toContain('noopener');
});

test('Artefatos: o Markdown usa o renderizador do fio (sem HTML), e o PDF só abre em janela', async () => {
  const { div } = await montar(painel());
  await clicar(aba(div, 'artefatos'));
  await clicar(botao(porRotulo(div, 'Artefatos da conversa')!, 'mapa.md'));
  await esperar();
  expect(lidas).toContain('/api/assuntos/pai/artefato?c=docs%2Fmapa.md');
  const md = div.querySelector('.art-md')!;
  expect(md.querySelector('h3')?.textContent).toBe('Mapa');
  expect(md.querySelector('strong')?.textContent).toBe('fortes');
  expect(md.querySelector('b')).toBeNull();
  expect(md.textContent).toContain('<b>cruas</b>');
  expect(div.querySelector('iframe')).toBeNull();

  await clicar(botao(porRotulo(div, 'Artefatos da conversa')!, 'manual.pdf'));
  expect(div.querySelector('iframe, .art-capa')).toBeNull();
  expect(div.querySelector('.art-aberto')!.textContent).toContain('O PDF não abre aqui dentro');
  expect([...div.querySelectorAll('a')].find((a) => a.textContent === 'Abrir em janela')!.getAttribute('href')).toBe(comBilhete('/api/assuntos/pai/artefato?c=docs%2Fmanual.pdf'));
});

/** Um clique na camada por cima do artefato, em % da área (o jsdom não desenha: a caixa é dada aqui). */
async function clicarNoPonto(div: Element, x: number, y: number) {
  const capa = div.querySelector<HTMLElement>('[data-capa]')!;
  capa.getBoundingClientRect = () => ({ left: 100, top: 50, width: 400, height: 200, right: 500, bottom: 250, x: 100, y: 50, toJSON: () => ({}) });
  await act(async () => void capa.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 100 + (x / 100) * 400, clientY: 50 + (y / 100) * 200 })));
}
async function escrever(campo: HTMLTextAreaElement, texto: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(campo, texto);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

test('Artefatos: comentar num ponto numera ao lado e guarda no navegador; mandar para o chat envia a lista com as posições', async () => {
  const { div } = await montar(painel());
  await clicar(aba(div, 'artefatos'));
  // O clique é numa camada por cima do quadro: a página de dentro não conversa com a tela.
  const capa = div.querySelector('[data-capa]')!;
  expect(capa.parentElement).toBe(div.querySelector('iframe')!.parentElement);
  expect(botao(div, 'Mandar comentários para o chat')!.disabled).toBe(true);
  await clicarNoPonto(div, 78, 46);
  const campo = div.querySelector<HTMLTextAreaElement>('.art-novo textarea')!;
  expect(document.activeElement).toBe(campo);
  expect(div.querySelector('.art-pin.novo')?.textContent).toBe('1');
  await escrever(campo, 'Mostrar o prazo de entrega aqui.');
  await tecla(campo, 'Enter');
  await clicarNoPonto(div, 60, 84);
  await escrever(div.querySelector<HTMLTextAreaElement>('.art-novo textarea')!, 'Trocar por "Comprar".');
  await clicar(botao(div, 'Guardar'));
  // Um comentário sem ponto, pelo teclado.
  await clicar(botao(div, 'comente sem ponto'));
  await escrever(div.querySelector<HTMLTextAreaElement>('.art-novo textarea')!, 'Falta o estado vazio.');
  await tecla(div.querySelector('.art-novo textarea')!, 'Enter');

  const itens = [...porRotulo(div, 'Comentários seus')!.querySelectorAll('li')];
  expect(itens.map((li) => [li.querySelector('b')!.textContent, li.querySelector('span')!.textContent])).toEqual([['78% · 46%', 'Mostrar o prazo de entrega aqui.'], ['60% · 84%', 'Trocar por "Comprar".'], ['sem ponto', 'Falta o estado vazio.']]);
  expect([...div.querySelectorAll('.art-pin')].map((p) => [p.textContent, (p as HTMLElement).style.left, (p as HTMLElement).style.top])).toEqual([['1', '78%', '46%'], ['2', '60%', '84%']]);
  expect(lerComentarios('pai', 'docs/tela.html')).toHaveLength(3);
  expect(div.querySelector('.art-cab')!.textContent).toContain('3 comentários seus');
  expect(porRotulo(div, 'Artefatos da conversa')!.querySelector('.art-item.on small')!.textContent).toContain('3 comentários');
  expect(chamadas).toEqual([]);

  // Tirar um, e mandar: a mensagem da pessoa leva o arquivo e a lista numerada.
  await clicar(porRotulo(div, 'Tirar o comentário 3'));
  await clicar(botao(div, 'Mandar comentários para o chat'));
  expect(chamadas).toEqual([
    {
      url: '/api/assuntos/pai/mensagem',
      corpo: {
        texto: [
          'Comentários sobre o artefato `docs/tela.html` ("Tela do carrinho"):',
          '',
          '1. (ponto a 78% da largura e 46% da altura) Mostrar o prazo de entrega aqui.',
          '2. (ponto a 60% da largura e 84% da altura) Trocar por "Comprar".',
          '',
          'As posições são em porcentagem da área do artefato como ele aparece no visor do Quadro, a partir do canto de cima à esquerda.',
        ].join('\n'),
      },
    },
  ]);
  // Mandados, saem da tela e do navegador.
  expect(porRotulo(div, 'Comentários seus')!.querySelectorAll('li')).toHaveLength(0);
  expect(lerComentarios('pai', 'docs/tela.html')).toEqual([]);
});

test('Artefatos: "Começar chat novo com eles" abre o Nova filha com o texto preenchido, sem criar nem mandar nada', async () => {
  localStorage.setItem('quadro.comentarios:pai:docs/tela.html', JSON.stringify([{ x: 10, y: 20, texto: 'Aumentar o botão.' }]));
  const { div } = await montar(painel());
  await clicar(aba(div, 'artefatos'));
  expect(div.querySelector('.art-cab')!.textContent).toContain('1 comentário seu');
  await clicar(botao(div, 'Começar chat novo com eles'));
  const foco = div.querySelector<HTMLTextAreaElement>('textarea[aria-label="Foco da filha"]')!;
  expect(foco.value).toBe('Comentários sobre o artefato `docs/tela.html` ("Tela do carrinho"):\n\n1. (ponto a 10% da largura e 20% da altura) Aumentar o botão.\n\nAs posições são em porcentagem da área do artefato como ele aparece no visor do Quadro, a partir do canto de cima à esquerda.');
  expect(chamadas).toEqual([]);
  // Os comentários continuam guardados: quem cria a filha é a pessoa, e ela pode desistir.
  expect(lerComentarios('pai', 'docs/tela.html')).toHaveLength(1);
  await clicar(botao(div, 'Criar filha'));
  expect(chamadas).toEqual([{ url: '/api/assuntos/pai/filha', corpo: { mensagem: foco.value, escreve: false } }]);
});

test('Artefatos: Esc desiste do comentário sem fechar o painel; "Comentar: desligado" tira a camada', async () => {
  const fechar = vi.fn();
  const { div } = await montar(painel('pai', { aoSelecionar: fechar }));
  await clicar(aba(div, 'artefatos'));
  await clicarNoPonto(div, 50, 50);
  await tecla(div.querySelector('.art-novo textarea')!, 'Escape');
  expect(div.querySelector('.art-novo')).toBeNull();
  expect(div.querySelector('.art-pin')).toBeNull();
  expect(fechar).not.toHaveBeenCalled();
  await clicar(botao(div, 'Comentar: ligado'));
  expect(div.querySelector('[data-capa]')).toBeNull();
  expect(botao(div, 'Comentar: desligado')!.getAttribute('aria-pressed')).toBe('false');
});

test('Artefatos de um assunto de outra máquina: a lista vem pelo repasse, e o visor não abre daqui', async () => {
  detalhes.pai = detalhe('pai', {}, { maquina: 'Servidor' });
  const { div } = await montar(painel('servidor:pai'));
  await clicar(aba(div, 'artefatos'));
  expect(lidas).toContain('/api/m/servidor/assuntos/pai/abas');
  expect(div.querySelector('iframe, [data-capa]')).toBeNull();
  expect(div.querySelector('.aba-pane')!.textContent).toContain('os arquivos só abrem no Quadro dela');
  expect([...div.querySelectorAll('a')].some((a) => a.textContent === 'Abrir em janela')).toBe(false);
  expect(lidas.some((u) => u.includes('/artefato'))).toBe(false);
});

test('conversa sem artefato: a aba explica o que aparece nela', async () => {
  abas = { decisoes: { doClaude: [], doDono: [] }, artefatos: [] };
  const { div } = await montar(painel());
  expect(aba(div, 'artefatos')!.textContent).toBe('Artefatos');
  await clicar(aba(div, 'artefatos'));
  expect(div.querySelector('[role="tabpanel"]')!.textContent).toContain('ainda não tem artefato');
});

// ---------- o registro no fio ----------

test('no fio, o bloco de decisão ou de artefato vira uma linha; o bloco fora do formato continua código', async () => {
  const decisao = { titulo: 'Biblioteca de datas', opcoes: ['Manter date-fns', 'Trocar por Temporal'], escolhida: 'Manter date-fns', porque: 'Trocar aumentaria o PR.' };
  const texto = ['Segui.', '```decisao', JSON.stringify(decisao), '```', '```artefato', '{"arquivo": "docs/tela.html", "titulo": "Tela"}', '```', '```decisao', '{"titulo": "sem opções"}', '```'].join('\n');
  const { div } = await montar(<Markdown texto={texto} />);
  const linhas = [...div.querySelectorAll('.md-registro')];
  expect(linhas.map((l) => l.textContent)).toEqual(['Decisão registradaBiblioteca de datas→ Manter date-fns', 'ArtefatoTeladocs/tela.html']);
  expect(linhas[0]!.getAttribute('title')).toBe('Trocar aumentaria o PR.');
  expect(div.querySelectorAll('.md-codigo')).toHaveLength(1);
  expect(div.querySelector('.md-codigo')!.textContent).toContain('sem opções');
});

// ---------- a lógica, sem tela ----------

test('as abas e as contagens', () => {
  const defs = abasDoPainel({ artefatos: 0, decididas: 0, esperando: 0, tarefas: null, comTarefas: true });
  expect(defs.map((a) => [a.id, a.n])).toEqual([['conversa', null], ['artefatos', null], ['decisoes', null], ['tarefas', null]]);
  expect(abasDoPainel({ artefatos: 2, decididas: 3, esperando: 2, tarefas: [], comTarefas: false }).map((a) => [a.id, a.n, a.pede ?? false])).toEqual([['conversa', null, false], ['artefatos', '2', false], ['decisoes', '2 espera', true]]);
});

test('o que espera a pessoa: a pergunta com opções, a pergunta em texto e os pedidos de permissão pendentes', () => {
  const pedido = ev({ k: 'p', txt: 'Bash git push', ferramenta: 'Bash', pedidoId: 'p1', situacao: 'pendente' }, 1);
  const decidido = ev({ k: 'p', txt: 'Bash ls', ferramenta: 'Bash', pedidoId: 'p0', situacao: 'aprovado' }, 0);
  expect(pendentesDaConversa([decidido, pedido], null, [{ tipo: 'pergunta', texto: 'Sigo pelo site?', desde: null }]).map((p) => p.tipo)).toEqual(['texto', 'permissao']);
  const comOpcoes = { tipo: 'opcoes' as const, id: 'e2', pergunta: { perguntas: [{ texto: 'Publico?', titulo: null, varias: false, opcoes: [{ rotulo: 'Publicar', descricao: null }] }] } };
  // A pergunta com opções já é a do fim do turno: a do motivo, em texto, não entra duas vezes.
  expect(pendentesDaConversa([], comOpcoes, [{ tipo: 'pergunta', texto: 'Publico?', desde: null }]).map((p) => p.tipo)).toEqual(['pergunta']);
  expect(pendentesDaConversa([decidido], null, undefined)).toEqual([]);
});

test('as mensagens que vão para o chat e os comentários guardados', () => {
  expect(mensagemDeMudanca(MAPA, 1)).toBe('Quero mudar esta decisão: "Onde guardar o mapa das regras".\nAntes: "docs/regras.md".\nAgora: "Comentário no PR".\nAjuste o que já foi feito com a opção anterior e registre a decisão de novo (o mesmo título, a nova escolhida e "por": "dono").');
  expect(mensagemDosComentarios({ caminho: 'a.png', titulo: null }, [{ x: null, y: null, texto: 'Duas\nlinhas' }])).toBe('Comentários sobre o artefato `a.png`:\n\n1. (sem ponto) Duas linhas');
  expect(comentariosValidos([{ x: 10.26, y: 200, texto: '  ok  ' }, { x: 'a', y: 3, texto: 'sem x' }, { x: 1, y: 2, texto: '   ' }, null, 'x', { x: 1, y: 2 }])).toEqual([{ x: 10.3, y: 100, texto: 'ok' }, { x: null, y: null, texto: 'sem x' }]);
  expect(comentariosValidos('nada')).toEqual([]);
  expect(comentariosValidos(Array.from({ length: 60 }, () => ({ x: 1, y: 1, texto: 'x' })))).toHaveLength(40);
});
