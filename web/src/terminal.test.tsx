// @vitest-environment jsdom
// O terminal do cartão na tela: a ordem das teclas, a saída numerada com reconexão, a troca "Fio | Terminal" e o
// que o painel desliga enquanto o terminal conduz. A API, o SSE e o xterm são de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, Fio as DadosFio, InicioDoTerminal, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { Painel } from './painel/Painel.tsx';
import { criarCanalDeEntrada, lerSaida, MOTIVO_DO_TERMINAL, motivoDoTerminal, vistaInicial, type EventoDeSaida, type FonteDeSaida } from './painel/terminal.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A tela de mentira no lugar do xterm: guarda o que foi escrito e deixa o teste "digitar". */
const telas: { escrito: string; reinicios: number; destruida: boolean; digitar: (dados: string) => void }[] = [];
vi.mock('./painel/xterm.ts', () => ({
  carregarXterm: async () => () => {
    const tela = { escrito: '', reinicios: 0, destruida: false, digitar: (_: string) => {} };
    telas.push(tela);
    return {
      escrever: (dados: Uint8Array, depois?: () => void) => {
        tela.escrito += new TextDecoder().decode(dados);
        depois?.();
      },
      reiniciar: () => {
        tela.reinicios += 1;
        tela.escrito = '';
      },
      ajustar: () => ({ cols: 97, rows: 31 }),
      aoDigitar: (fn: (dados: string) => void) => (tela.digitar = fn),
      focar: () => {},
      destruir: () => (tela.destruida = true),
    };
  },
}));

const b64 = (texto: string) => btoa(String.fromCharCode(...new TextEncoder().encode(texto)));
const inicio = (extra: Partial<InicioDoTerminal> = {}): string => JSON.stringify({ vivo: true, simulado: false, desde: '2026-11-29T10:00:00.000Z', reinicio: true, cols: 97, rows: 31, ...extra });

// ---------- a lógica, sem tela ----------

test('as teclas vão em ordem, um pedido de cada vez: o que é digitado com um pedido no ar vai junto no seguinte', async () => {
  const pedidos: string[] = [];
  let soltar: (() => void)[] = [];
  const falhas: string[] = [];
  const canal = criarCanalDeEntrada({ enviar: (dados) => new Promise<void>((ok) => (pedidos.push(dados), soltar.push(ok))), aoFalhar: (e) => falhas.push(e.message), max: 4 });
  canal.digitar('l');
  canal.digitar('s');
  canal.digitar(' ');
  canal.digitar('-la\r');
  expect(pedidos).toEqual(['l']);
  soltar.shift()!();
  await Promise.resolve();
  await Promise.resolve();
  // O resto foi junto, cortado no limite de um pedido, sem trocar a ordem.
  expect(pedidos).toEqual(['l', 's -l']);
  soltar.shift()!();
  await new Promise((ok) => setTimeout(ok, 0));
  expect(pedidos).toEqual(['l', 's -l', 'a\r']);
  soltar.shift()!();
  await new Promise((ok) => setTimeout(ok, 0));
  // Um emoji (par substituto) não é partido entre dois pedidos.
  canal.digitar('abc😀d');
  for (let n = 0; n < 3; n += 1) {
    await new Promise((ok) => setTimeout(ok, 0));
    soltar.shift()?.();
  }
  expect(pedidos.slice(3)).toEqual(['abc', '😀d']);
  expect(falhas).toEqual([]);
  soltar = [];
});

test('pedido de entrada que falha avisa e não é repetido; o que estava na fila atrás dele é descartado', async () => {
  const pedidos: string[] = [];
  const falhas: string[] = [];
  let falhar = true;
  const canal = criarCanalDeEntrada({ enviar: async (dados) => (pedidos.push(dados), falhar ? Promise.reject(new Error('a máquina está fora do ar')) : undefined), aoFalhar: (e) => falhas.push(e.message), max: 2 });
  canal.digitar('rm -rf');
  await new Promise((ok) => setTimeout(ok, 0));
  expect(pedidos).toEqual(['rm']);
  expect(falhas).toEqual(['a máquina está fora do ar']);
  falhar = false;
  canal.digitar('ok');
  await new Promise((ok) => setTimeout(ok, 0));
  expect(pedidos).toEqual(['rm', 'ok']);
  canal.fechar();
  canal.digitar('depois de fechar');
  await new Promise((ok) => setTimeout(ok, 0));
  expect(pedidos).toEqual(['rm', 'ok']);
});

function fonteFalsa() {
  const ouvintes = new Map<string, (e: EventoDeSaida) => void>();
  const fonte: FonteDeSaida & { fechada: boolean; emitir(tipo: string, data: string, id?: string): void } = {
    readyState: 1,
    onopen: null,
    onerror: null,
    fechada: false,
    addEventListener: (tipo, fn) => void ouvintes.set(tipo, fn),
    close() {
      this.fechada = true;
    },
    emitir: (tipo, data, id) => ouvintes.get(tipo)?.({ data, lastEventId: id ?? '' }),
  };
  return fonte;
}

test('a saída é numerada: o repetido não é escrito de novo, quem reconecta diz o último que tem, e `reinicio` limpa a tela', () => {
  const fontes: { desde: string | null; fonte: ReturnType<typeof fonteFalsa> }[] = [];
  const marcados: (() => void)[] = [];
  let tela = '';
  const avisos: string[] = [];
  const leitor = lerSaida({
    criarFonte: (desde) => {
      const fonte = fonteFalsa();
      fontes.push({ desde, fonte });
      return fonte;
    },
    escrever: (dados) => (tela += new TextDecoder().decode(dados)),
    reiniciar: () => ((tela = ''), avisos.push('reinicio')),
    aoInicio: (i) => avisos.push(`inicio:${i.vivo}`),
    aoFim: (codigo) => avisos.push(`fim:${codigo}`),
    aoFechar: () => avisos.push('fechado'),
    reconexao: { esperar: (fn) => marcados.push(fn), cancelar: () => {} },
  });
  const a = fontes[0]!;
  expect(a.desde).toBeNull();
  a.fonte.emitir('inicio', inicio());
  a.fonte.emitir('saida', b64('olá '), 'aa:1');
  a.fonte.emitir('saida', b64('mundo'), 'aa:2');
  // O servidor repetiu um pedaço (reconexão do navegador): não entra de novo.
  a.fonte.emitir('saida', b64('mundo'), 'aa:2');
  a.fonte.emitir('saida', b64('olá '), 'aa:1');
  expect(tela).toBe('olá mundo');
  expect(leitor.ultimo()).toBe('aa:2');

  // A ligação caiu de vez (a outra máquina saiu do ar): a fonte é recriada dizendo o último pedaço que a tela tem.
  a.fonte.readyState = 2;
  a.fonte.onerror?.();
  expect(a.fonte.fechada).toBe(true);
  marcados.shift()!();
  const b = fontes[1]!;
  expect(b.desde).toBe('aa:2');
  b.fonte.emitir('inicio', inicio({ reinicio: false }));
  b.fonte.emitir('saida', b64('!'), 'aa:3');
  expect(tela).toBe('olá mundo!');
  // Evento atrasado da fonte velha não mexe em nada.
  a.fonte.emitir('saida', b64('velho'), 'aa:9');

  // O terminal foi aberto de novo no servidor (outra marca): a tela recomeça do que ele guarda.
  b.fonte.emitir('inicio', inicio({ reinicio: true }));
  b.fonte.emitir('saida', b64('tela nova'), 'bb:1');
  expect(tela).toBe('tela nova');
  expect(leitor.ultimo()).toBe('bb:1');
  b.fonte.emitir('fim', JSON.stringify({ codigo: 0 }));
  b.fonte.emitir('fechado', '{}');
  expect(avisos).toEqual(['reinicio', 'inicio:true', 'inicio:true', 'reinicio', 'inicio:true', 'fim:0', 'fechado']);
  expect(b.fonte.fechada).toBe(true);
  // Fechado: nada mais é escrito nem recriado.
  b.fonte.emitir('saida', b64('depois'), 'bb:2');
  expect(tela).toBe('tela nova');
  expect(fontes).toHaveLength(2);
});

test('o painel abre no terminal quando o assunto tem um, e o motivo do bloqueio só existe com o terminal vivo', () => {
  const sessao = (terminal: SessaoQuadro['terminal']): SessaoQuadro => ({ viva: false, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: null, modo: 'default', leitura: false, terminal });
  expect(vistaInicial(null)).toBe('fio');
  expect(vistaInicial(sessao(null))).toBe('fio');
  expect(vistaInicial(sessao({ vivo: true, simulado: false, desde: '' }))).toBe('terminal');
  expect(vistaInicial(sessao({ vivo: false, simulado: false, desde: '', codigo: 0 }))).toBe('terminal');
  expect(motivoDoTerminal(sessao({ vivo: true, simulado: true, desde: '' }))).toBe(MOTIVO_DO_TERMINAL);
  expect(motivoDoTerminal(sessao({ vivo: false, simulado: true, desde: '', codigo: 0 }))).toBeNull();
  expect(motivoDoTerminal(sessao(null))).toBeNull();
  expect(motivoDoTerminal(null)).toBeNull();
});

// ---------- o painel ----------

const PESSOAL: ContaComUso = { id: 'B2', nome: 'Pessoal', sigla: 'Pe', cor: 'azul', pasta: '/contas/B2', app: false, uso: { contaId: 'B2', lidoEm: null, h5: 10, semana: 30, h5ZeraEm: null, semanaZeraEm: null, outras: [] } };
const TRABALHO: ContaComUso = { ...PESSOAL, id: 'A1', nome: 'Trabalho', sigla: 'Tr' };
const ASSUNTO = {
  id: 'pai', sessionId: 'pai', titulo: 'Arrumar o login', tituloEditado: false, objetivo: 'Login sem erro 500', objetivoEm: null, estado: 'parada', processo: false,
  contaId: 'B2', contas: ['B2'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, cwd: '/r/loja/.claude/worktrees/assunto-x', branch: 'assunto/x', ehWorktree: true, maquina: 'Notebook',
  pai: null, filhas: [], pos: null, cor: null, agora: null, primeiraData: null, ultimaData: null, mensagens: 2, entrypoint: 'sdk-ts', origem: 'headless', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: true, aprovacoes: 0,
} as unknown as Assunto;
const SESSAO: SessaoQuadro = { viva: true, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: 'claude-haiku-5-5', modo: 'default', leitura: false, terminal: null };
const detalhe = (sessao: SessaoQuadro): AssuntoDetalhe => ({
  assunto: ASSUNTO, raiz: ASSUNTO, familia: [ASSUNTO], conta: PESSOAL, outrasContas: [TRABALHO], prs: [], prsCarregando: false,
  progresso: { etapas: [], feitas: 0, total: 4, prontoParaFechar: false, pendencias: [] }, worktrees: [], artefatos: [],
  capitulos: [{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: null, compactado: false, manual: false }], trocas: [], sessao, podeBifurcar: true,
  acoes: { abrirNoApp: false, emUso: false, motivoEmUso: null, podeRetomar: true, motivoRetomar: null },
});
const FIO: DadosFio = { capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: false, eventos: [{ id: 't:1', pos: 0, em: '2026-11-25T10:00:00.000Z', k: 'u', txt: 'Login sem erro 500', origem: 'humano', cortado: false }] };
const MAQUINAS = [{ id: 'local', nome: 'Notebook', local: true, estado: 'ligada' }, { id: 'servidor', nome: 'Servidor', local: false, estado: 'ligada', host: 'servidor' }];

let sessaoAtual: SessaoQuadro = SESSAO;
let chamadas: { url: string; corpo: unknown }[] = [];
let fontes: { url: string; fechada: boolean; emitir(tipo: string, data: string, id?: string): void }[] = [];
let respostas: Record<string, () => unknown> = {};
const montadas: (() => void)[] = [];

beforeEach(() => {
  // Os detalhes do assunto nascem recolhidos; estes testes conferem o que ficou neles.
  localStorage.setItem('quadro.painel.detalhes', '1');
  sessaoAtual = SESSAO;
  chamadas = [];
  fontes = [];
  respostas = {};
  telas.length = 0;
  fingirFluxo(class {
    ouvintes = new Map<string, (e: EventoDeSaida) => void>();
    readyState = 1;
    fechada = false;
    url: string;
    constructor(url: string) {
      this.url = url;
      fontes.push(this);
    }
    addEventListener(tipo: string, fn: (e: EventoDeSaida) => void) {
      this.ouvintes.set(tipo, fn);
    }
    emitir(tipo: string, data: string, id?: string) {
      this.ouvintes.get(tipo)?.({ data, lastEventId: id ?? '' });
    }
    close() {
      this.fechada = true;
    }
  });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') chamadas.push({ url, corpo: JSON.parse(String(init.body)) });
    const especial = Object.entries(respostas).find(([fim]) => url.endsWith(fim))?.[1];
    const dados = especial ? especial() : url.endsWith('/maquinas') ? MAQUINAS : url.includes('/fio?') ? FIO : init?.method === 'POST' ? { ok: true, simulado: false, mensagem: 'feito', passos: [] } : detalhe(sessaoAtual);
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
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const nada = () => {};
const painel = (id = 'pai', versao = 1, o: { simular?: boolean; avisarAcao?: (r: { mensagem: string }) => void } = {}) => (
  <Painel id={id} versao={versao} simular={o.simular ?? false} aoSelecionar={nada} avisar={nada} avisarAcao={o.avisarAcao ?? nada} recarregar={nada} />
);
const doTerminal = () => chamadas.filter((c) => c.url.includes('/terminal'));
const saidas = () => fontes.filter((f) => f.url.includes('/terminal/saida'));

test('Fio | Terminal: abrir pede o terminal com o tamanho da tela, a saída aparece, as teclas vão por POST e "Voltar ao fio" encerra', async () => {
  const div = await montar(painel());
  const abas = [...div.querySelectorAll('.vistas [role="tab"]')];
  expect(abas.map((a) => a.textContent)).toEqual(['Fio', 'Terminal']);
  expect(abas[0]!.getAttribute('aria-selected')).toBe('true');
  expect(div.querySelector('.thread')).toBeTruthy();
  // Antes de a pessoa pedir, o xterm nem é carregado.
  expect(telas).toHaveLength(0);

  await clicar(abas[1]);
  expect(div.querySelector('.termvazio')?.textContent).toContain('Um condutor de cada vez');
  expect(div.querySelector('.thread')).toBeNull();
  expect(doTerminal()).toEqual([]);
  expect(saidas()).toEqual([]);

  sessaoAtual = { ...SESSAO, viva: false, terminal: { vivo: true, simulado: false, desde: '2026-11-29T10:00:00.000Z' } };
  await clicar(botao(div, 'Abrir terminal'));
  expect(doTerminal()).toEqual([{ url: '/api/assuntos/pai/terminal', corpo: { cols: 97, rows: 31 } }]);
  expect(saidas().map((f) => f.url)).toEqual(['/api/assuntos/pai/terminal/saida']);
  // Com o terminal à vista o painel alarga; "Estreitar" devolve a largura do fio, e a escolha fica guardada.
  expect(div.querySelector('.panel')!.className).toContain('com-terminal');
  await clicar(botao(div, 'Estreitar'));
  expect(div.querySelector('.panel')!.className).not.toContain('com-terminal');
  expect(localStorage.getItem('quadro.terminal.largo')).toBe('0');
  await clicar(botao(div, 'Alargar'));
  expect(div.querySelector('.panel')!.className).toContain('com-terminal');
  expect(telas).toHaveLength(1);
  const fonte = saidas()[0]!;
  await act(async () => {
    fonte.emitir('inicio', inicio());
    fonte.emitir('saida', b64('claude> '), 'aa:1');
  });
  expect(telas.at(-1)!.escrito).toBe('claude> ');
  // Enquanto a tela reescreve o que o servidor guardava, o que o xterm "digita" sozinho (a resposta a uma consulta
  // antiga do programa) não vai para o programa: as teclas só passam depois do `pronto`.
  await act(async () => telas.at(-1)!.digitar('\u001b[?1;2c'));
  await esperar();
  expect(doTerminal().filter((c) => c.url.endsWith('/entrada'))).toEqual([]);
  await act(async () => fonte.emitir('pronto', '{}'));
  expect(div.querySelector('.termbar')?.textContent).toContain('Terminal aberto');
  expect(div.querySelector('.termsim')).toBeNull();

  await act(async () => telas.at(-1)!.digitar('oi\r'));
  await esperar();
  expect(doTerminal().at(-1)).toEqual({ url: '/api/assuntos/pai/terminal/entrada', corpo: { dados: 'oi\r' } });

  // "Encerrar terminal" encerra no servidor e deixa a última tela à vista, dizendo que foi encerrado.
  await clicar(botao(div, 'Encerrar terminal'));
  expect(doTerminal().at(-1)).toEqual({ url: '/api/assuntos/pai/terminal/encerrar', corpo: {} });
  await act(async () => {
    fonte.emitir('fim', JSON.stringify({ codigo: 130 }));
    fonte.emitir('fechado', '{}');
  });
  expect(div.querySelector('.termbar')?.textContent).toContain('Terminal encerrado.');
  expect(telas.at(-1)!.escrito).toBe('claude> ');
  expect(telas.at(-1)!.destruida).toBe(false);

  sessaoAtual = { ...SESSAO, viva: false, terminal: null };
  await clicar(botao(div, 'Voltar ao fio'));
  expect(doTerminal().at(-1)).toEqual({ url: '/api/assuntos/pai/terminal/encerrar', corpo: {} });
  expect(div.querySelector('.thread')).toBeTruthy();
  expect(div.querySelector('.term')).toBeNull();
  expect(telas.at(-1)!.destruida).toBe(true);
  expect(fonte.fechada).toBe(true);
});

test('abrir recusado (limite, turno em andamento): o motivo vai para o aviso e o painel volta a oferecer o botão', async () => {
  const avisos: string[] = [];
  respostas['/terminal'] = () => ({ ok: false, simulado: false, mensagem: 'Já há 4 terminais abertos neste servidor, que é o limite.', passos: [] });
  const div = await montar(painel('pai', 1, { avisarAcao: (r) => avisos.push(r.mensagem) }));
  await clicar(div.querySelectorAll('.vistas [role="tab"]')[1]);
  await clicar(botao(div, 'Abrir terminal'));
  expect(avisos).toEqual(['Já há 4 terminais abertos neste servidor, que é o limite.']);
  expect(saidas()).toEqual([]);
  expect(botao(div, 'Abrir terminal')).toBeTruthy();
});

test('reabrir o painel de um assunto com terminal vivo reconecta sem abrir outro, mostra a faixa de simulado, e no fio tudo o que mexe na sessão fica desligado com o motivo', async () => {
  sessaoAtual = { ...SESSAO, viva: false, terminal: { vivo: true, simulado: true, desde: '2026-11-29T10:00:00.000Z' } };
  const div = await montar(painel());
  // Abre direto no terminal e só lê: nenhum pedido para abrir.
  expect(div.querySelector('.term')).toBeTruthy();
  expect(doTerminal()).toEqual([]);
  expect(saidas()).toHaveLength(1);
  await act(async () => {
    saidas()[0]!.emitir('inicio', inicio({ simulado: true, reinicio: true, cols: 97, rows: 31 }));
    saidas()[0]!.emitir('saida', b64('a última tela'), 'aa:7');
  });
  expect(telas.at(-1)!.escrito).toBe('a última tela');
  expect(div.querySelector('.termsim')?.textContent).toMatch(/^Simulado/);
  expect(div.querySelector('.vistas .vivo')).toBeTruthy();

  // No fio, com o terminal vivo: a conversa aparece, mas quem conduz é o terminal.
  await clicar(div.querySelectorAll('.vistas [role="tab"]')[0]);
  expect(div.querySelector('.thread')).toBeTruthy();
  expect(telas.at(-1)!.destruida).toBe(true);
  const campo = div.querySelector<HTMLTextAreaElement>('.comp textarea')!;
  expect(campo.disabled).toBe(true);
  expect(campo.title).toBe(MOTIVO_DO_TERMINAL);
  for (const rotulo of ['Enviar', 'Trocar de conta', 'Passar para outra máquina', 'Nova filha']) {
    const b = botao(div, rotulo)!;
    expect(b, rotulo).toBeTruthy();
    expect(b.disabled, rotulo).toBe(true);
    expect(b.title, rotulo).toBe(MOTIVO_DO_TERMINAL);
  }
  // O que não mexe na sessão continua ligado.
  expect(div.querySelector<HTMLButtonElement>('button[aria-label="Fechar assunto"]')!.disabled).toBe(false);
  // O rodapé não tem "Abrir no terminal": numa sessão do Quadro, o caminho é a aba Terminal.
  expect(botao(div, 'Abrir no terminal')).toBeUndefined();
  // "Voltar ao fio" no lugar do envio encerra o terminal.
  await clicar(botao(div.querySelector('.comp')!, 'Voltar ao fio'));
  expect(doTerminal()).toEqual([{ url: '/api/assuntos/pai/terminal/encerrar', corpo: {} }]);
});

test('quando o claude sai sozinho, o painel diz que o terminal acabou, para de mandar teclas e oferece voltar ao fio ou abrir de novo', async () => {
  sessaoAtual = { ...SESSAO, viva: false, terminal: { vivo: true, simulado: false, desde: '2026-11-29T10:00:00.000Z' } };
  const div = await montar(painel());
  await act(async () => {
    saidas()[0]!.emitir('inicio', inicio());
    saidas()[0]!.emitir('saida', b64('tchau'), 'aa:1');
    saidas()[0]!.emitir('fim', JSON.stringify({ codigo: 0 }));
  });
  expect(div.querySelector('.termbar')?.textContent).toContain('O terminal acabou (código 0).');
  expect(telas.at(-1)!.escrito).toBe('tchau');
  expect(botao(div, 'Encerrar terminal')).toBeUndefined();
  expect(botao(div, 'Voltar ao fio')).toBeTruthy();
  await act(async () => telas.at(-1)!.digitar('x'));
  await esperar();
  expect(doTerminal()).toEqual([]);
  // "Abrir de novo" pede outro terminal e lê a saída dele do começo.
  await clicar(botao(div, 'Abrir de novo'));
  expect(doTerminal()).toEqual([{ url: '/api/assuntos/pai/terminal', corpo: { cols: 97, rows: 31 } }]);
  expect(saidas()).toHaveLength(2);
  expect(saidas()[0]!.fechada).toBe(true);
});

test('assunto de outra máquina: o terminal vai pelo repasse do servidor local (/api/m/<maquina>/…)', async () => {
  const div = await montar(painel('servidor:pai'));
  await clicar(div.querySelectorAll('.vistas [role="tab"]')[1]);
  await clicar(botao(div, 'Abrir terminal'));
  expect(doTerminal()).toEqual([{ url: '/api/m/servidor/assuntos/pai/terminal', corpo: { cols: 97, rows: 31 } }]);
  expect(saidas().map((f) => f.url)).toEqual(['/api/m/servidor/assuntos/pai/terminal/saida']);
  await act(async () => saidas()[0]!.emitir('inicio', inicio()));
  await act(async () => saidas()[0]!.emitir('pronto', '{}'));
  await act(async () => telas.at(-1)!.digitar('ls\r'));
  await esperar();
  expect(doTerminal().at(-1)).toEqual({ url: '/api/m/servidor/assuntos/pai/terminal/entrada', corpo: { dados: 'ls\r' } });
});

test('sessão aberta por fora do Quadro não tem a troca: o terminal do cartão é só para o que o Quadro conduz, e o cabeçalho tem "Abrir no terminal"', async () => {
  respostas['/assuntos/pai'] = () => ({ ...detalhe(SESSAO), sessao: null });
  const div = await montar(painel());
  expect(div.querySelector('.vistas [role="tab"]')).toBeNull();
  expect(div.querySelector('.thread')).toBeTruthy();
  // Sem a aba Terminal, abrir no terminal é pelo cabeçalho.
  const abrir = botao(div.querySelector('.ph.cab [role="group"][aria-label="Continuar a conversa"]')!, 'Abrir no terminal')!;
  expect(abrir.disabled).toBe(false);
  expect(abrir.title).toBe('Retomar a conversa no terminal, na mesma conta');
  await clicar(abrir);
  expect(chamadas.at(-1)).toEqual({ url: '/api/assuntos/pai/abrir-terminal', corpo: {} });
});

test('sessão do Quadro: a aba Terminal oferece também a janela de fora, desligada com a sessão viva', async () => {
  sessaoAtual = { ...SESSAO, viva: false };
  const div = await montar(painel());
  // No cabeçalho só a troca Fio | Terminal: nenhum botão a mais.
  expect(div.querySelector('.ph.cab [role="group"][aria-label="Continuar a conversa"]')).toBeNull();
  await clicar(div.querySelectorAll('.vistas [role="tab"]')[1]);
  const fora = botao(div.querySelector('.termvazio')!, 'Abrir numa janela do Terminal')!;
  expect(fora.disabled).toBe(false);
  expect(fora.title).toBe('Retomar a conversa no terminal, na mesma conta');
  await clicar(fora);
  expect(chamadas.at(-1)).toEqual({ url: '/api/assuntos/pai/abrir-terminal', corpo: {} });
  expect(doTerminal()).toEqual([]);

  // Com a sessão viva no Quadro, a janela de fora não abre (uma instância por sessão), e o botão diz por quê.
  sessaoAtual = SESSAO;
  const viva = await montar(painel());
  await clicar(viva.querySelectorAll('.vistas [role="tab"]')[1]);
  const desligado = botao(viva.querySelector('.termvazio')!, 'Abrir numa janela do Terminal')!;
  expect(desligado.disabled).toBe(true);
  expect(desligado.title).toContain('encerre-a antes de abrir no terminal');

  // Numa máquina sem Terminal (Linux), o mesmo botão mostra o comando.
  sessaoAtual = { ...SESSAO, viva: false };
  const linux = await montar(<Painel id="pai" versao={1} simular={false} semTerminal aoSelecionar={nada} avisar={nada} avisarAcao={nada} recarregar={nada} />);
  await clicar(linux.querySelectorAll('.vistas [role="tab"]')[1]);
  expect(botao(linux.querySelector('.termvazio')!, 'Ver o comando para outro terminal')!.title).toMatch(/mostra o comando/i);
});
