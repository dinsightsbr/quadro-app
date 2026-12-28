// @vitest-environment jsdom
// "Copiar" e "Rodar no terminal" nos blocos de código das mensagens do Claude e a gaveta do terminal de comandos no
// painel: o comando vai para o servidor como dado, a gaveta mostra o que foi escrito (sem Enter), as teclas da pessoa
// vão por POST, o campo de mensagem continua valendo e "Encerrar" fecha. A API, o SSE e o xterm são de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, EventoFio, Fio as DadosFio, InicioDoTerminal, SessaoQuadro, TerminalDoCartao } from '../../compartilhado/tipos.ts';
import { AcoesDoCodigoContexto, Markdown } from './leitura/Markdown.tsx';
import { lerBlocos } from './leitura/markdown.ts';
import { Painel } from './painel/Painel.tsx';
import type { EventoDeSaida } from './painel/terminal.ts';
import { fingirFluxo } from './testes/fluxo.ts';

vi.mock('./comum/fluxo.ts', () => import('./testes/fluxo.ts'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A tela de mentira no lugar do xterm: guarda o que foi escrito, se ganhou o foco, e deixa o teste "digitar". */
const telas: { escrito: string; focos: number; destruida: boolean; digitar: (dados: string) => void }[] = [];
vi.mock('./painel/xterm.ts', () => ({
  carregarXterm: async () => () => {
    const tela = { escrito: '', focos: 0, destruida: false, digitar: (_: string) => {} };
    telas.push(tela);
    return {
      escrever: (dados: Uint8Array, depois?: () => void) => {
        tela.escrito += new TextDecoder().decode(dados);
        depois?.();
      },
      reiniciar: () => (tela.escrito = ''),
      ajustar: () => ({ cols: 97, rows: 12 }),
      aoDigitar: (fn: (dados: string) => void) => (tela.digitar = fn),
      focar: () => (tela.focos += 1),
      destruir: () => (tela.destruida = true),
    };
  },
}));

const b64 = (texto: string) => btoa(String.fromCharCode(...new TextEncoder().encode(texto)));
const inicio = (extra: Partial<InicioDoTerminal> = {}): string => JSON.stringify({ vivo: true, simulado: false, desde: '2026-12-10T10:00:00.000Z', reinicio: true, cols: 97, rows: 12, ...extra });

const PESSOAL: ContaComUso = { id: 'B2', nome: 'Pessoal', sigla: 'Pe', cor: 'azul', pasta: '/contas/B2', app: false, uso: { contaId: 'B2', lidoEm: null, h5: 10, semana: 30, h5ZeraEm: null, semanaZeraEm: null, outras: [] } };
const ASSUNTO = {
  id: 'pai', sessionId: 'pai', titulo: 'Arrumar o login', tituloEditado: false, objetivo: 'Login sem erro 500', objetivoEm: null, estado: 'parada', processo: false,
  contaId: 'B2', contas: ['B2'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, cwd: '/r/loja/.claude/worktrees/assunto-x', branch: 'assunto/x', ehWorktree: true, maquina: 'Notebook',
  pai: null, filhas: [], pos: null, cor: null, agora: null, primeiraData: null, ultimaData: null, mensagens: 2, entrypoint: 'sdk-ts', origem: 'headless', prs: { total: 0, mergeados: 0 }, artefatos: 0, antiga: false, quadro: true, aprovacoes: 0,
} as unknown as Assunto;
const SESSAO: SessaoQuadro = { viva: true, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: 'claude-haiku-5-5', modo: 'default', leitura: false, terminal: null };
const detalhe = (o: { comandos?: TerminalDoCartao | null; podeRetomar?: boolean } = {}): AssuntoDetalhe => ({
  assunto: ASSUNTO, raiz: ASSUNTO, familia: [ASSUNTO], conta: PESSOAL, outrasContas: [], prs: [], prsCarregando: false,
  progresso: { etapas: [], feitas: 0, total: 4, prontoParaFechar: false, pendencias: [] }, worktrees: [], artefatos: [],
  capitulos: [{ indice: 0, titulo: 'Início', inicioEm: null, mensagens: null, compactado: false, manual: false }], trocas: [], sessao: SESSAO, podeBifurcar: true,
  terminalDeComandos: o.comandos ?? null,
  acoes: { abrirNoApp: false, emUso: false, motivoEmUso: null, podeRetomar: o.podeRetomar ?? true, motivoRetomar: o.podeRetomar === false ? 'a pasta /r/loja não existe mais' : null },
});
const ev = (n: number, k: 'u' | 'a', txt: string, extra: Record<string, unknown> = {}): EventoFio => ({ id: `t:${n}`, pos: n, em: '2026-12-10T10:00:00.000Z', k, txt, cortado: false, ...(k === 'u' ? { origem: 'humano' } : {}), ...extra }) as EventoFio;
const CERCA = '```';
const UM_COMANDO = `Para aplicar a correção no banco de ensaio, rode isto no terminal:\n\n${CERCA}sh\n# aplica só os preços\n$ npm run migrar -- --loja 12 --so-precos\n${CERCA}\n`;
const fioCom = (...eventos: EventoFio[]): DadosFio => ({ capitulo: 0, haAnteriores: false, proximoAntes: null, vivo: false, eventos });

let detalheAtual: AssuntoDetalhe = detalhe();
let fioAtual: DadosFio = fioCom(ev(1, 'u', 'Corrija os preços'), ev(2, 'a', UM_COMANDO));
let chamadas: { url: string; corpo: unknown }[] = [];
let fontes: { url: string; fechada: boolean; emitir(tipo: string, data: string, id?: string): void }[] = [];
let respostas: Record<string, () => unknown> = {};
let copiados: string[] = [];
const montadas: (() => void)[] = [];

beforeEach(() => {
  detalheAtual = detalhe();
  fioAtual = fioCom(ev(1, 'u', 'Corrija os preços'), ev(2, 'a', UM_COMANDO));
  chamadas = [];
  fontes = [];
  respostas = {};
  copiados = [];
  telas.length = 0;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void copiados.push(t) } });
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
    const dados = especial ? especial() : url.endsWith('/maquinas') ? [] : url.includes('/fio?') ? fioAtual : init?.method === 'POST' ? { ok: true, simulado: false, mensagem: 'feito', passos: [] } : detalheAtual;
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
/** Um clique do ponteiro (`detail` 1) ou do teclado (`detail` 0, como o Enter no botão). */
async function clicar(el: Element | null | undefined, o: { teclado?: boolean } = {}): Promise<void> {
  expect(el).toBeTruthy();
  await act(async () => void el!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: o.teclado ? 0 : 1 })));
  await esperar();
}
const botao = (raiz: Element, texto: string) => [...raiz.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));
const nada = () => {};
const avisos: { ok: boolean; mensagem: string }[] = [];
const painel = (versao = 1) => <Painel id="pai" versao={versao} simular={false} aoSelecionar={nada} avisar={nada} avisarAcao={(r) => void avisos.push(r)} recarregar={nada} />;
const dosComandos = () => chamadas.filter((c) => c.url.includes('/comandos/terminal'));
const saidas = () => fontes.filter((f) => f.url.includes('/comandos/terminal/saida'));

// ---------- o bloco de código ----------

test('o bloco aberto (a cerca não fechou) é marcado: pode estar incompleto', () => {
  expect(lerBlocos(`${CERCA}sh\nnpm test\n${CERCA}`)).toEqual([{ t: 'codigo', lang: 'sh', v: 'npm test' }]);
  expect(lerBlocos(`${CERCA}sh\nrm -rf /tmp/pasta`)).toEqual([{ t: 'codigo', lang: 'sh', v: 'rm -rf /tmp/pasta', aberto: true }]);
});

test('sem as ações o bloco é como sempre; com elas, "Copiar" em todo bloco e "Rodar no terminal" só no de shell com um comando', async () => {
  const texto = [`${CERCA}ts\nconst a = 1;\n${CERCA}`, `${CERCA}bash\nnpm test # tudo\n${CERCA}`, `${CERCA}bash\ncd app\nnpm ci\n${CERCA}`, `${CERCA}\nsem linguagem\n${CERCA}`, `${CERCA}zsh\nrm -rf /tmp/pasta`].join('\n\n');
  const sem = await montar(<Markdown texto={texto} />);
  expect(sem.querySelectorAll('.md-codigo')).toHaveLength(5);
  expect(sem.querySelectorAll('button')).toHaveLength(0);
  expect(sem.querySelector('.com-acoes')).toBeNull();

  const pedidos: [string, boolean][] = [];
  const com = await montar(
    <AcoesDoCodigoContexto.Provider value={{ rodar: async (comando, teclado) => (pedidos.push([comando, teclado]), true) }}>
      <Markdown texto={texto} />
    </AcoesDoCodigoContexto.Provider>,
  );
  const blocos = [...com.querySelectorAll('.md-codigo')];
  expect(blocos.map((b) => [...b.querySelectorAll('button')].map((x) => x.textContent))).toEqual([['Copiar'], ['Copiar', '▶ Rodar no terminal'], ['Copiar', '▶ Rodar no terminal'], ['Copiar'], ['Copiar', '▶ Rodar no terminal']]);
  // Mais de um comando: o Quadro só escreve um, sem Enter. O botão fica desligado e diz por quê.
  const varios = botao(blocos[2]!, 'Rodar')!;
  expect(varios.disabled).toBe(true);
  expect(varios.title).toMatch(/2 comandos/);
  // O bloco que não fechou pode estar pela metade: nada dele vai para o terminal.
  const aberto = botao(blocos[4]!, 'Rodar')!;
  expect(aberto.disabled).toBe(true);
  expect(aberto.title).toMatch(/não foi fechado.*incompleto/);
  // O comando vai sem o comentário; o botão diz que foi escrito.
  await clicar(botao(blocos[1]!, 'Rodar'));
  expect(pedidos).toEqual([['npm test', false]]);
  expect(botao(blocos[1]!, 'Escrito')?.textContent).toBe('✓ Escrito no terminal');
  // "Copiar" leva o bloco inteiro, como está.
  await clicar(botao(blocos[2]!, 'Copiar'));
  expect(copiados).toEqual(['cd app\nnpm ci']);
  expect(blocos[2]!.querySelector('.md-copiar')?.textContent).toBe('Copiado');
});

test('sem "rodar" (ou com motivo), os blocos ficam com "Copiar"; o motivo desliga o botão', async () => {
  const so = await montar(
    <AcoesDoCodigoContexto.Provider value={{}}>
      <Markdown texto={`${CERCA}sh\nnpm test\n${CERCA}`} />
    </AcoesDoCodigoContexto.Provider>,
  );
  expect([...so.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Copiar']);
  const motivo = await montar(
    <AcoesDoCodigoContexto.Provider value={{ rodar: async () => true, semRodar: 'a pasta saiu' }}>
      <Markdown texto={`${CERCA}sh\nnpm test\n${CERCA}`} />
    </AcoesDoCodigoContexto.Provider>,
  );
  expect(botao(motivo, 'Rodar')).toMatchObject({ disabled: true, title: 'a pasta saiu' });
});

// ---------- o painel ----------

test('Rodar no terminal: o comando vai para o servidor, a gaveta mostra o que foi escrito e o Enter é da pessoa; o campo de mensagem continua valendo', async () => {
  const div = await montar(painel());
  // Só a mensagem do Claude tem os botões: a da pessoa é texto.
  expect(div.querySelectorAll('.ev.k-u button')).toHaveLength(0);
  expect([...div.querySelectorAll('.ev.k-a .md-acoes button')].map((b) => b.textContent)).toEqual(['Copiar', '▶ Rodar no terminal']);
  // Antes do clique não há gaveta, e o xterm nem é carregado.
  expect(div.querySelector('.cmdt')).toBeNull();
  expect(telas).toHaveLength(0);

  detalheAtual = detalhe({ comandos: { vivo: true, simulado: false, desde: '2026-12-10T10:00:00.000Z' } });
  await clicar(botao(div, 'Rodar no terminal'));
  // O comando do bloco (sem o comentário nem o prompt de exemplo) e o tamanho da tela; nada de Enter.
  expect(dosComandos()).toEqual([{ url: '/api/assuntos/pai/comandos/terminal', corpo: { comando: 'npm run migrar -- --loja 12 --so-precos', cols: 97, rows: 12 } }]);
  expect(saidas().map((f) => f.url)).toEqual(['/api/assuntos/pai/comandos/terminal/saida']);
  const gaveta = div.querySelector('.cmdt')!;
  expect(gaveta.getAttribute('aria-label')).toBe('Terminal de comandos do assunto');
  await act(async () => {
    saidas()[0]!.emitir('inicio', inicio());
    saidas()[0]!.emitir('saida', b64('pronto> npm run migrar -- --loja 12 --so-precos'), 'aa:1');
    saidas()[0]!.emitir('pronto', '{}');
  });
  expect(telas[0]!.escrito).toBe('pronto> npm run migrar -- --loja 12 --so-precos');
  expect(gaveta.querySelector('.termbar')?.textContent).toContain('Comando escrito, sem Enter: confira e aperte Enter no terminal');
  // O comando inteiro fica à vista na gaveta.
  expect(gaveta.querySelector('.cmdt-cmd')?.textContent).toBe('npm run migrar -- --loja 12 --so-precos');
  expect(botao(div, 'Escrito')?.textContent).toBe('✓ Escrito no terminal');
  // Clique do ponteiro: o foco vai para o terminal. O Enter é uma tecla da pessoa, e vai por POST.
  expect(telas[0]!.focos).toBe(1);
  await act(async () => telas[0]!.digitar('\r'));
  await esperar();
  expect(dosComandos().at(-1)).toEqual({ url: '/api/assuntos/pai/comandos/terminal/entrada', corpo: { dados: '\r' } });

  // Não é o condutor da conversa: o campo de mensagem e o "Enviar" continuam valendo, e o fio continua à vista.
  const campo = div.querySelector<HTMLTextAreaElement>('.compositor textarea, textarea')!;
  expect(campo.disabled).toBe(false);
  expect(div.querySelector('.thread')).toBeTruthy();
  expect([...div.querySelectorAll('.vistas [role="tab"]')].find((a) => a.getAttribute('aria-selected') === 'true')?.textContent).toBe('Fio');

  // Pelo teclado (Enter no botão), o foco não vai sozinho para o terminal: a tecla não pode virar o Enter do comando.
  await clicar(botao(div, 'Escrito'), { teclado: true });
  expect(dosComandos().filter((c) => c.url.endsWith('/comandos/terminal'))).toHaveLength(2);
  expect(telas).toHaveLength(1);
  expect(telas[0]!.focos).toBe(1);

  // "Encerrar" encerra o shell no servidor e fecha a gaveta.
  detalheAtual = detalhe();
  await clicar(botao(gaveta, 'Encerrar'));
  expect(dosComandos().at(-1)).toEqual({ url: '/api/assuntos/pai/comandos/terminal/encerrar', corpo: {} });
  expect(div.querySelector('.cmdt')).toBeNull();
  expect(telas[0]!.destruida).toBe(true);
  expect(saidas()[0]!.fechada).toBe(true);
});

test('o servidor recusou (a pasta saiu, por exemplo): nada de gaveta, o aviso diz por quê e o botão volta', async () => {
  avisos.length = 0;
  respostas = { '/comandos/terminal': () => ({ ok: false, simulado: false, mensagem: 'A pasta do assunto não existe mais (/r/loja).', passos: [] }) };
  const div = await montar(painel());
  await clicar(botao(div, 'Rodar no terminal'));
  expect(dosComandos()).toHaveLength(1);
  expect(div.querySelector('.cmdt')).toBeNull();
  expect(avisos).toEqual([expect.objectContaining({ ok: false, mensagem: 'A pasta do assunto não existe mais (/r/loja).' })]);
  expect(botao(div, 'Rodar no terminal')?.textContent).toBe('▶ Rodar no terminal');
  expect(saidas()).toEqual([]);
});

test('com o terminal de comandos já aberto, reabrir o painel reconecta sem escrever nada; a recusa com ele aberto aparece na gaveta', async () => {
  detalheAtual = detalhe({ comandos: { vivo: true, simulado: true, desde: '2026-12-10T10:00:00.000Z' } });
  const div = await montar(painel());
  expect(div.querySelector('.cmdt')).toBeTruthy();
  expect(dosComandos()).toEqual([]);
  expect(saidas()).toHaveLength(1);
  await act(async () => {
    saidas()[0]!.emitir('inicio', inicio({ simulado: true }));
    saidas()[0]!.emitir('pronto', '{}');
  });
  expect(div.querySelector('.cmdt .termsim')?.textContent).toContain('Simulado');
  expect(div.querySelector('.cmdt .termbar')?.textContent).toContain('Terminal de comandos aberto na pasta do assunto');
  // Um programa está rodando no shell: o servidor não escreve, e a gaveta diz por quê.
  respostas = { '/comandos/terminal': () => ({ ok: false, simulado: true, mensagem: 'O terminal de comandos deste assunto está rodando um programa, e o que fosse escrito iria para ele.', passos: [] }) };
  await clicar(botao(div, 'Rodar no terminal'));
  expect(div.querySelector('.cmdt .cmdt-msg')?.textContent).toContain('está rodando um programa');
  expect(div.querySelector('.cmdt-cmd')).toBeNull();
  expect(botao(div, 'Rodar no terminal')?.textContent).toBe('▶ Rodar no terminal');
});

test('mensagem cortada ou pasta que saiu: o "Rodar" fica desligado com o motivo, e o "Copiar" continua', async () => {
  fioAtual = fioCom(ev(1, 'u', 'Corrija'), ev(2, 'a', `${CERCA}sh\nrm -rf /tmp/pasta-do-ensaio`, { cortado: true }));
  const cortada = await montar(painel());
  expect(botao(cortada, 'Rodar no terminal')).toMatchObject({ disabled: true, title: expect.stringMatching(/não foi fechado|cortada/) });
  expect(botao(cortada, 'Copiar')?.disabled).toBe(false);

  fioAtual = fioCom(ev(1, 'u', 'Corrija'), ev(2, 'a', UM_COMANDO));
  detalheAtual = detalhe({ podeRetomar: false });
  const semPasta = await montar(painel());
  expect(botao(semPasta, 'Rodar no terminal')).toMatchObject({ disabled: true, title: expect.stringMatching(/a pasta \/r\/loja não existe mais/) });
  // O botão "Terminal" do rodapé também fica desligado, com o mesmo motivo.
  expect(semPasta.querySelector<HTMLButtonElement>('.acoes .ac-term')).toMatchObject({ disabled: true, title: expect.stringMatching(/a pasta \/r\/loja não existe mais/) });
});

// ---------- os terminais em abas, abertos e fechados pela conversa ----------

const VIVO: TerminalDoCartao = { vivo: true, simulado: false, desde: '2026-12-10T10:00:00.000Z' };
const comTerminais = (...ns: number[]): AssuntoDetalhe => ({ ...detalhe({ comandos: ns.includes(1) ? VIVO : null }), terminaisDeComandos: ns.map((n) => ({ n, ...VIVO })) });
const botaoTerminal = (div: Element) => div.querySelector<HTMLButtonElement>('.acoes .ac-term')!;
const abas = (div: Element) => [...div.querySelectorAll('.cmdts [role="tab"]')].map((a) => [a.textContent, a.getAttribute('aria-selected')]);

test('o botão "Terminal" abre um shell sem escrever nada, esconde sem encerrar e mostra de novo; diz quantos estão abertos', async () => {
  let abertos = 0;
  respostas = { '/comandos/terminal/abrir': () => ({ ok: true, simulado: false, mensagem: 'Terminal de comandos aberto na pasta do assunto.', passos: [], terminal: (abertos += 1) }) };
  const div = await montar(painel());
  expect(div.querySelector('.cmdts')).toBeNull();
  expect([botaoTerminal(div).getAttribute('aria-pressed'), botaoTerminal(div).getAttribute('aria-label')]).toEqual(['false', 'Terminal']);
  detalheAtual = comTerminais(1);
  await clicar(botaoTerminal(div));
  // Abre pela rota de abrir (nenhum comando é escrito) e liga a tela na saída do terminal 1.
  expect(dosComandos()).toEqual([{ url: '/api/assuntos/pai/comandos/terminal/abrir', corpo: { cols: 80, rows: 24 } }]);
  expect(abas(div)).toEqual([['Terminal 1', 'true']]);
  expect(saidas().map((f) => f.url)).toEqual(['/api/assuntos/pai/comandos/terminal/saida']);
  expect(botaoTerminal(div).getAttribute('aria-pressed')).toBe('true');
  // No painel lateral os terminais ficam na gaveta, dentro da coluna do fio; o campo de mensagem continua valendo.
  expect(div.querySelector('.col-fio > .cmdts')?.className).toBe('cmdts');
  expect(div.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem para a sessão"]')!.disabled).toBe(false);
  // O painel muda de tamanho (os terminais vão para o lado do fio, e a área é montada de novo): o pedido de abrir já
  // foi atendido, e nenhum outro shell é aberto sozinho.
  await clicar(div.querySelector('.cab-largo'));
  await clicar(div.querySelector('.cab-largo'));
  expect(dosComandos().filter((c) => c.url.endsWith('/abrir'))).toHaveLength(1);
  // O painel relê o assunto: o botão diz quantos estão abertos.
  await act(async () => montadas.length && undefined);
  const outro = await montar(painel(2));
  expect(botaoTerminal(outro).getAttribute('aria-label')).toBe('Terminal (1 aberto)');
  expect(abas(outro)).toEqual([['Terminal 1', 'true']]);
  // Esconder não encerra nada: nenhum pedido de encerrar, e o terminal volta com outro clique, sem abrir outro shell.
  const antes = dosComandos().length;
  await clicar(botaoTerminal(outro));
  expect(outro.querySelector('.cmdts')).toBeNull();
  expect(botaoTerminal(outro).getAttribute('aria-pressed')).toBe('false');
  await clicar(botaoTerminal(outro));
  expect(abas(outro)).toEqual([['Terminal 1', 'true']]);
  expect(dosComandos().length).toBe(antes);
});

test('abas: o "+" abre outro terminal, "Rodar no terminal" escreve no que está em foco (uma vez só), e o "×" fecha, com confirmação se há programa rodando', async () => {
  respostas = { '/comandos/terminal/abrir': () => ({ ok: true, simulado: false, mensagem: 'aberto', passos: [], terminal: 2 }) };
  detalheAtual = comTerminais(1);
  const div = await montar(painel());
  expect(abas(div)).toEqual([['Terminal 1', 'true']]);
  await clicar(div.querySelector('.cmdts [aria-label="Novo terminal"]'));
  expect(dosComandos().at(-1)).toEqual({ url: '/api/assuntos/pai/comandos/terminal/abrir', corpo: { cols: 80, rows: 24 } });
  expect(abas(div)).toEqual([['Terminal 1', 'false'], ['Terminal 2', 'true']]);
  expect(saidas().at(-1)!.url).toBe('/api/assuntos/pai/comandos/terminal/saida?t=2');
  expect(div.querySelector('.cmdt')?.getAttribute('aria-label')).toBe('Terminal de comandos 2 do assunto');
  // "Rodar no terminal" vai para o terminal em foco, o 2.
  await clicar(botao(div, 'Rodar no terminal'));
  const escritas = () => dosComandos().filter((c) => c.url.endsWith('/comandos/terminal'));
  expect(escritas()).toEqual([{ url: '/api/assuntos/pai/comandos/terminal', corpo: { comando: 'npm run migrar -- --loja 12 --so-precos', cols: 97, rows: 12, t: 2 } }]);
  // As teclas também (depois de a saída do terminal 2 começar).
  await act(async () => {
    saidas().at(-1)!.emitir('inicio', inicio());
    saidas().at(-1)!.emitir('pronto', '{}');
  });
  await act(async () => telas.at(-1)!.digitar('\r'));
  await esperar();
  expect(dosComandos().at(-1)).toEqual({ url: '/api/assuntos/pai/comandos/terminal/entrada', corpo: { dados: '\r', t: 2 } });
  // Trocar de aba não escreve o comando de novo no outro terminal.
  await clicar([...div.querySelectorAll('.cmdts [role="tab"]')][0]);
  expect(abas(div)).toEqual([['Terminal 1', 'true'], ['Terminal 2', 'false']]);
  expect(escritas()).toHaveLength(1);
  // Fechar o 2 com um programa rodando: o servidor pede a confirmação, e nada fecha antes dela.
  respostas = { '/comandos/terminal/encerrar': () => ({ ok: false, simulado: false, mensagem: 'Há um programa rodando neste terminal. Fechar o terminal encerra o shell e o programa.', passos: [], confirmar: true }) };
  await clicar(div.querySelector('.cmdts [aria-label="Fechar o terminal 2"]'));
  expect(dosComandos().at(-1)).toEqual({ url: '/api/assuntos/pai/comandos/terminal/encerrar', corpo: { t: 2 } });
  expect(div.querySelector('.cmdts-conf')?.textContent).toContain('Terminal 2: Há um programa rodando neste terminal.');
  expect(abas(div).map((a) => a[0])).toEqual(['Terminal 1', 'Terminal 2']);
  await clicar(botao(div.querySelector('.cmdts-conf')!, 'Cancelar'));
  expect(div.querySelector('.cmdts-conf')).toBeNull();
  await clicar(div.querySelector('.cmdts [aria-label="Fechar o terminal 2"]'));
  respostas = {};
  await clicar(botao(div.querySelector('.cmdts-conf')!, 'Fechar mesmo assim'));
  expect(dosComandos().at(-1)).toEqual({ url: '/api/assuntos/pai/comandos/terminal/encerrar', corpo: { t: 2, forcar: true } });
  expect(abas(div)).toEqual([['Terminal 1', 'true']]);
  // Fechar o último: a área dos terminais sai da tela.
  detalheAtual = detalhe();
  await clicar(div.querySelector('.cmdts [aria-label="Fechar o terminal 1"]'));
  expect(dosComandos().at(-1)).toEqual({ url: '/api/assuntos/pai/comandos/terminal/encerrar', corpo: {} });
  expect(div.querySelector('.cmdts')).toBeNull();
});

test('no painel largo e na tela cheia os terminais ficam numa coluna ao lado do fio, com a alça de largura lembrada; o limite de abas desliga o "+"', async () => {
  localStorage.setItem('quadro.painel.tamanho', 'largo');
  localStorage.removeItem('quadro.painel.terminais.largura');
  detalheAtual = comTerminais(1, 2, 3, 4);
  const div = await montar(painel());
  const coluna = div.querySelector('.corpo > .cmdts')!;
  expect(coluna.className).toBe('cmdts de-lado');
  expect(div.querySelector('.col-fio .cmdts')).toBeNull();
  expect((coluna as HTMLElement).style.getPropertyValue('--term-larg')).toBe('460px');
  // A alça pelo teclado: a seta para a esquerda alarga, e a largura fica guardada no navegador.
  const alca = coluna.querySelector<HTMLElement>('.alca-term')!;
  expect([alca.getAttribute('role'), alca.getAttribute('aria-orientation')]).toEqual(['separator', 'vertical']);
  await act(async () => void alca.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
  expect((coluna as HTMLElement).style.getPropertyValue('--term-larg')).toBe('484px');
  expect(localStorage.getItem('quadro.painel.terminais.largura')).toBe('484');
  // Quatro terminais é o limite por assunto: o "+" fica desligado, com o motivo.
  expect(abas(div).map((a) => a[0])).toEqual(['Terminal 1', 'Terminal 2', 'Terminal 3', 'Terminal 4']);
  expect(coluna.querySelector<HTMLButtonElement>('[aria-label="Novo terminal"]')).toMatchObject({ disabled: true, title: 'No máximo 4 terminais por assunto' });
  localStorage.removeItem('quadro.painel.tamanho');
  localStorage.removeItem('quadro.painel.terminais.largura');
});
