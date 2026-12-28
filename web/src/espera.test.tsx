// @vitest-environment jsdom
// "Espera você": o que entra na lista e em que ordem (montado do quadro, sem rota própria), o que cada cartão oferece, o
// vazio e a primeira vez, no componente e no App. DOM simulado e API de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { LimiteDoAssunto } from '../../compartilhado/limiteDaConta.ts';
import type { Assunto, ContaComUso, Quadro } from '../../compartilhado/tipos.ts';
import { App } from './App.tsx';
import { EsperaVoce } from './espera/EsperaVoce.tsx';
import { montarEspera } from './espera/logica.ts';
import { limparPedidos } from './paleta/pedidos.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AGORA = Date.now();
const ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();
const VISTOS = { base: ha(600), ids: {} };
const assunto = (id: string, mais: Partial<Assunto> = {}): Assunto =>
  ({
    id, sessionId: id, titulo: `Assunto ${id}`, tituloEditado: false, objetivo: null, objetivoEm: null, estado: 'esperando', processo: true, contaId: 'trabalho', contas: ['trabalho'],
    repo: { chave: 'exemplo/loja', nome: 'loja', dono: 'exemplo', raiz: '/r/loja' }, cwd: '/r/loja', branch: 'main', ehWorktree: false, maquina: 'Esta', pai: null, filhas: [], pos: null, cor: null, agora: '',
    primeiraData: ha(300), ultimaData: ha(10), mensagens: 3, entrypoint: null, origem: 'interativa', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: true, aprovacoes: 0, ...mais,
  }) as Assunto;

const LIMITE: LimiteDoAssunto = { fase: 'cortado', contaId: 'trabalho', conta: 'Trabalho', janela: '5h', ate: new Date(AGORA + 90 * 60_000).toISOString(), desde: ha(4), esperando: false };
const TURNO = assunto('turno', { estado: 'aguardando-mensagem', agora: 'Pronto: abri o PR.' });
const ERRO = assunto('erro', { estado: 'aguardando-mensagem', agora: 'O turno terminou com erro: sem conexão' });
const INTERROMPIDA = assunto('caiu', { precisa: [{ tipo: 'retomar', texto: 'retomar a sessão', desde: ha(20) }], interrompida: { motivo: 'reinicio', texto: 'o Quadro reiniciou', tarefas: ['testes'], em: ha(20) } });
const CORTADO = assunto('cortado', { precisa: [{ tipo: 'limite', texto: 'sem limite na conta Trabalho até 14:20', desde: ha(4) }], limite: LIMITE });
const PERGUNTA = assunto('pergunta', { precisa: [{ tipo: 'pergunta', texto: 'Onde mostrar o aviso', desde: ha(5), opcoes: ['No topo', 'No rodapé'], padrao: 'No topo' }] });
const PERMISSAO = assunto('permissao', { aprovacoes: 1, precisa: [{ tipo: 'permissao', texto: 'aprovar 1 comando: Bash · npm test', desde: ha(1) }] });
const TODOS = [TURNO, ERRO, INTERROMPIDA, CORTADO, PERGUNTA, PERMISSAO];

const CONTAS = [{ id: 'trabalho', nome: 'Trabalho', sigla: 'Tr', cor: 'azul', pasta: '/c/trabalho', app: false, uso: null }] as ContaComUso[];
const quadro = (assuntos: Assunto[], mais: Partial<Quadro> = {}): Quadro =>
  ({ geradoEm: ha(0), simular: false, maquina: 'Esta', contas: CONTAS, assuntos, ocultos: { headless: 0, antigas: 0, arquivadas: 0 }, fechados: 0, dias: 14, varredura: { total: 1, lidos: 1, concluida: true }, maquinas: [{ id: 'local', nome: 'Esta', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null }], ...mais }) as Quadro;

let posts: { url: string; corpo: unknown }[];
let doQuadro: Quadro;
const montadas: (() => void)[] = [];
beforeEach(() => {
  posts = [];
  doQuadro = quadro([]);
  localStorage.clear();
  limparPedidos();
  history.replaceState(null, '', '/');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  fingirFluxo();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
    if (init?.method === 'POST') {
      posts.push({ url, corpo: JSON.parse(String(init.body)) });
      return json({ ok: true, simulado: false, mensagem: 'feito', passos: [] });
    }
    return url.startsWith('/api/quadro') ? json(doQuadro) : json({ erro: 'não há' }, 404);
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const esperar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function montar(el: ReactElement): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await esperar(60);
  return div;
}
const clicar = async (el: Element | null | undefined) => {
  expect(el, 'elemento para clicar').toBeTruthy();
  await act(async () => void (el as HTMLElement).click());
  await esperar();
};
const abertos: string[] = [];
const tela = (assuntos: Assunto[], mais: Partial<Quadro> = {}, aoCriar = () => {}) => {
  abertos.length = 0;
  const q = quadro(assuntos, mais);
  return <EsperaVoce quadro={q} itens={montarEspera(assuntos, { vistos: VISTOS, agora: AGORA, aberto: null })} aoCriar={aoCriar} aoAbrir={(id) => abertos.push(id)} avisar={() => {}} avisarAcao={() => {}} recarregar={() => {}} />;
};
const cartao = (div: HTMLElement, id: string) => div.querySelector<HTMLElement>(`[data-assunto="${id}"]`)!;
const botoes = (el: Element) => [...el.querySelectorAll('button')].map((b) => b.textContent?.trim());

test('um item por assunto, com o que mais trava na frente: permissão, pergunta, limite, erro e turno que acabou', () => {
  const itens = montarEspera(TODOS, { vistos: VISTOS, agora: AGORA, aberto: null });
  expect(itens.map((i) => [i.id, i.tipo])).toEqual([
    ['permissao', 'permissao'],
    ['pergunta', 'pergunta'],
    ['cortado', 'limite'],
    ['caiu', 'erro'],
    ['erro', 'erro'],
    ['turno', 'turno'],
  ]);
  // Com dois motivos, vale o que trava mais, e o assunto conta uma vez.
  const dois = assunto('dois', { aprovacoes: 1, precisa: [...PERGUNTA.precisa!, ...PERMISSAO.precisa!] });
  expect(montarEspera([dois], { vistos: VISTOS, agora: AGORA, aberto: null }).map((i) => i.tipo)).toEqual(['permissao']);
});

test('fica de fora: quem trabalha, quem espera algo de fora, a máquina fora do ar, a espera marcada e o turno já visto', () => {
  const fora = [
    assunto('trabalha', { estado: 'trabalhando' }),
    assunto('ci', { estado: 'aguardando-mensagem', esperas: [{ tipo: 'ci', alvo: 'CI do PR #1', desde: ha(2), ate: null, destrava: 'os checks' }] }),
    { ...PERMISSAO, id: 'longe', foraDoAr: true },
    assunto('esperando', { estado: 'aguardando-mensagem', ultimaData: ha(700), limite: { ...LIMITE, esperando: true } }),
  ];
  expect(montarEspera(fora, { vistos: VISTOS, agora: AGORA, aberto: null })).toEqual([]);
  expect(montarEspera([TURNO], { vistos: { base: ha(600), ids: { turno: TURNO.ultimaData! } }, agora: AGORA, aberto: null })).toEqual([]);
  // O turno que acaba com o painel à vista não vira item; o que pede resposta continua, mesmo aberto.
  expect(montarEspera([TURNO, PERGUNTA], { vistos: VISTOS, agora: AGORA, aberto: 'turno' }).map((i) => i.id)).toEqual(['pergunta']);
  expect(montarEspera([PERGUNTA], { vistos: VISTOS, agora: AGORA, aberto: 'pergunta' }).map((i) => i.id)).toEqual(['pergunta']);
});

test('a permissão nunca se aprova daqui: o cartão diz o que é e leva ao pedido inteiro, no assunto', async () => {
  const div = await montar(tela([PERMISSAO]));
  const c = cartao(div, 'permissao');
  expect(c.textContent).toContain('Pedido de permissão');
  expect(c.textContent).toContain('Aprovar 1 comando: Bash · npm test');
  expect(botoes(c)).toEqual(['Ver o pedido e responder']);
  await clicar(c.querySelector('button'));
  expect(abertos).toEqual(['permissao']);
  expect(posts).toEqual([]);
});

test('a pergunta registrada responde ali, pela rota da mensagem; a escrita em texto leva ao assunto', async () => {
  const emTexto = assunto('texto', { precisa: [{ tipo: 'pergunta', texto: 'Sigo com a A?', desde: ha(2) }] });
  const div = await montar(tela([PERGUNTA, emTexto]));
  expect(botoes(cartao(div, 'pergunta'))).toEqual(['No toporecomendada', 'No rodapé', 'Responder outra coisa']);
  await clicar([...cartao(div, 'pergunta').querySelectorAll('button')][1]);
  expect(posts).toEqual([{ url: '/api/assuntos/pergunta/mensagem', corpo: { texto: 'Onde mostrar o aviso → No rodapé' } }]);
  expect(cartao(div, 'texto').textContent).toContain('Pergunta: Sigo com a A?');
  expect(botoes(cartao(div, 'texto'))).toEqual(['Responder no assunto']);
});

test('o limite da conta diz até quando e oferece esperar, sem falar em outra conta', async () => {
  const div = await montar(tela([CORTADO]));
  const c = cartao(div, 'cortado');
  expect(c.querySelector('.ev-pede')?.textContent).toMatch(/^Sem limite na conta Trabalho até /);
  expect(c.textContent).not.toMatch(/Pessoal|folga|[Tt]rocar/);
  expect(botoes(c)).toEqual([expect.stringMatching(/^Esperar até /), 'Abrir o assunto']);
  await clicar(c.querySelector('[data-limite-esperar]'));
  expect(posts).toEqual([{ url: '/api/assuntos/cortado/limite/esperar', corpo: { esperar: true } }]);
});

test('o erro mostra o erro; a sessão interrompida tem "Retomar"; o turno que acabou mostra a última fala', async () => {
  const div = await montar(tela([ERRO, INTERROMPIDA, TURNO]));
  expect(cartao(div, 'erro').textContent).toContain('O turno terminou com erro: sem conexão');
  expect(cartao(div, 'turno').textContent).toContain('Pronto: abri o PR.');
  expect(botoes(cartao(div, 'turno'))).toEqual(['Abrir o assunto']);
  await clicar([...cartao(div, 'caiu').querySelectorAll('button')].find((b) => b.textContent === 'Retomar'));
  expect(posts).toEqual([{ url: '/api/assuntos/caiu/mensagem', corpo: { texto: 'Retome de onde parou.' } }]);
});

test('vazia, a tela diz com clareza que nada espera; sem assunto nenhum, diz o que é o Quadro e oferece "Novo assunto"', async () => {
  const vazia = await montar(tela([assunto('trabalha', { estado: 'trabalhando' })]));
  expect(vazia.querySelector('[data-nada-espera]')?.textContent).toContain('Nada espera você.');
  expect(vazia.querySelector('[data-primeira-vez]')).toBeNull();
  // Os assuntos escondidos pelos filtros (ou fechados) existem: não é a primeira vez.
  for (const mais of [{ fechados: 2 }, { ocultos: { headless: 0, antigas: 5, arquivadas: 0 } }]) expect((await montar(tela([], mais))).querySelector('[data-nada-espera]')).toBeTruthy();
  let criou = 0;
  const primeira = await montar(tela([], {}, () => void (criou += 1)));
  expect(primeira.querySelector('[data-nada-espera]')).toBeNull();
  expect(primeira.querySelector('[data-primeira-vez]')?.textContent).toContain('O Quadro mostra e conduz as suas sessões do Claude Code');
  await clicar(primeira.querySelector('[data-primeiro-assunto]'));
  expect(criou).toBe(1);
});

test('no App: a primeira vez abre em Espera você, e o botão leva ao Mapa com o formulário aberto', async () => {
  const div = await montar(<App />);
  expect(location.hash).toBe('');
  await clicar(div.querySelector('#vista-espera [data-primeiro-assunto]'));
  await esperar(80);
  expect(location.hash).toBe('#/agora/assuntos?v=mapa');
  expect(div.querySelector('#vista-quadro [role="dialog"][aria-label="Novo assunto"]')).toBeTruthy();
  expect(posts).toEqual([]);
});

test('no App: abrir pelo cartão leva ao assunto mesmo com o Mapa filtrado em outra máquina', async () => {
  doQuadro = quadro([PERMISSAO], { maquinas: [{ id: 'local', nome: 'Esta', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null }, { id: 'servidor', nome: 'Servidor', local: false, estado: 'ligada', vistoEm: null, host: 'servidor', motivo: null, quadro: quadro([]) }] });
  const div = await montar(<App />);
  const filtro = () => div.querySelector<HTMLSelectElement>('select[aria-label="Filtrar por máquina"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(filtro(), 'servidor');
    filtro().dispatchEvent(new Event('change', { bubbles: true }));
  });
  await clicar([...div.querySelectorAll('#vista-espera [data-assunto="permissao"] button')].at(-1));
  await esperar(100);
  expect(location.hash).toBe('#/agora/assuntos?v=mapa');
  expect(filtro().value).toBe('');
  expect(div.querySelector('#vista-quadro')!.classList.contains('has-panel')).toBe(true);
});
