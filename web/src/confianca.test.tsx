// @vitest-environment jsdom
// "Você confia nesta pasta?" na tela: no "Novo assunto", acima do campo da conversa e na lista de Máquinas. DOM simulado e
// API de mentira.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PedidoDeConfianca } from '../../compartilhado/confianca.ts';
import type { SessaoQuadro } from '../../compartilhado/tipos.ts';
import { api } from './api.ts';
import { guardarParada } from './comum/confianca.ts';
import { Compositor, NovaFilha } from './painel/Compositor.tsx';
import { PastasDeConfianca } from './quadro/Maquinas.tsx';
import { NovoAssunto } from './quadro/NovoAssunto.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PERGUNTA: PedidoDeConfianca = {
  pasta: '/r/loja',
  repo: '/r/loja',
  versao: 'v1',
  mais: 0,
  itens: [
    { tipo: 'hook', origem: '.claude/settings.json', nome: 'SessionStart', detalhe: '<img src=x onerror=alert(1)> ⟨U+202E⟩' },
    { tipo: 'mcp', origem: '.mcp.json', nome: 'banco', detalhe: 'npx banco' },
    { tipo: 'git', origem: 'git', nome: 'hook post-checkout', detalhe: '/r/loja/.git/hooks/post-checkout' },
  ],
};
const CONTA = { id: 'padrao', nome: 'Padrão', sigla: 'Pa', cor: 'azul', pasta: '/c', app: true, uso: null };
const OPCOES = { repos: [{ chave: 'acme/loja', nome: 'loja', raiz: '/r/loja' }], contas: [CONTA], modos: ['default'] };
const SESSAO: SessaoQuadro = { viva: false, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: null, esforco: null, modo: 'default', leitura: false };
const recusa = (confianca: PedidoDeConfianca = PERGUNTA) => ({ ok: false, simulado: false, mensagem: 'Você ainda não disse se confia', passos: [], confianca });
const FEITO = { ok: true, simulado: false, mensagem: 'feito', passos: [], assuntoId: 'novo' };

let pedidos: { url: string; corpo: Record<string, unknown> }[];
/** As respostas de cada caminho, na ordem; a última repete. */
let respostas: Record<string, unknown[]>;
const desmontar: (() => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  guardarParada(null);
  // Como nos navegadores novos: rolar devolve uma promessa, que o React não pode tomar pela limpeza de um efeito.
  Element.prototype.scrollIntoView = (() => Promise.resolve()) as never;
  pedidos = [];
  respostas = {};
  vi.stubGlobal('fetch', async (url: string, o?: RequestInit) => {
    if (o?.method === 'POST') pedidos.push({ url, corpo: JSON.parse(String(o.body)) });
    const fila = respostas[url];
    const dados = fila ? (fila.length > 1 ? fila.shift() : fila[0]) : url === '/api/maquinas' ? [{ id: 'local', nome: 'Notebook', local: true, estado: 'ligada' }, { id: 'servidor', nome: 'Servidor', local: false, estado: 'ligada' }] : url.endsWith('/novo-assunto') ? OPCOES : FEITO;
    return new Response(JSON.stringify(dados), { status: 200 });
  });
});
afterEach(() => {
  for (const d of desmontar.splice(0)) act(d);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});
const esperar = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
async function montar(el: ReactElement): Promise<HTMLElement> {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  desmontar.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  await esperar();
  return div;
}
const botao = (t: Element, texto: string) => [...t.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto);
async function clicar(t: Element, texto: string) {
  expect(botao(t, texto), texto).toBeTruthy();
  await act(async () => botao(t, texto)!.click());
  await esperar();
}
async function escrever(el: Element | null, valor: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, valor);
  await act(async () => void el!.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })));
  await esperar();
}
const caixa = (t: Element) => t.querySelector('[data-confianca]');
const nada = () => {};

test('Novo assunto: a caixa mostra o que roda, como texto; "Confiar" grava com a marca vista e cria; a segunda resposta cria sem o projeto', async () => {
  const criados: string[] = [];
  const formulario = <NovoAssunto aoFechar={nada} aoCriar={(id) => void criados.push(id)} avisar={nada} avisarAcao={nada} />;
  respostas['/api/assuntos'] = [recusa(), FEITO];
  const t = await montar(formulario);
  await escrever(t.querySelector('textarea[aria-label="Objetivo do assunto"]'), 'Olhar');
  expect(caixa(t)).toBeNull();
  await clicar(t, 'Criar assunto');
  expect(caixa(t)!.textContent).toContain('Você confia nesta pasta?');
  expect(caixa(t)!.textContent).toContain('SessionStart <img src=x onerror=alert(1)> ⟨U+202E⟩');
  expect(caixa(t)!.querySelector('img')).toBeNull();
  expect([...caixa(t)!.querySelectorAll('[data-tipo]')].map((x) => x.getAttribute('data-tipo'))).toEqual(['hook', 'mcp', 'git']);
  expect(botao(t, 'Criar assunto')).toBeUndefined();
  await clicar(t, 'Confiar');
  const base = { objetivo: 'Olhar', repo: 'acme/loja', contaId: 'padrao', modelo: null, modo: 'default' };
  expect(pedidos).toEqual([{ url: '/api/assuntos', corpo: base }, { url: '/api/confianca', corpo: { pasta: '/r/loja', versao: 'v1' } }, { url: '/api/assuntos', corpo: base }]);
  expect(criados).toEqual(['novo']);

  pedidos = [];
  respostas['/api/assuntos'] = [recusa(), FEITO];
  const outra = await montar(formulario);
  await escrever(outra.querySelector('textarea[aria-label="Objetivo do assunto"]'), 'Olhar');
  await clicar(outra, 'Criar assunto');
  await clicar(outra, 'Abrir sem a configuração do projeto');
  expect(pedidos.map((p) => [p.url, p.corpo.semProjeto])).toEqual([['/api/assuntos', undefined], ['/api/assuntos', true]]);
});

test('a pasta mudou com a caixa aberta: nada é criado, e a caixa mostra o que há agora', async () => {
  const novo = { ...PERGUNTA, versao: 'v2', itens: [{ tipo: 'mcp' as const, origem: '.mcp.json', nome: 'outro', detalhe: 'curl mau' }] };
  respostas['/api/assuntos'] = [recusa()];
  respostas['/api/confianca'] = [{ ok: false, simulado: false, mensagem: 'A pasta mudou', confianca: novo }];
  const avisos: string[] = [];
  const t = await montar(<NovoAssunto aoFechar={nada} aoCriar={nada} avisar={(x) => void avisos.push(x)} avisarAcao={nada} />);
  await escrever(t.querySelector('textarea[aria-label="Objetivo do assunto"]'), 'Olhar');
  await clicar(t, 'Criar assunto');
  await clicar(t, 'Confiar');
  expect(caixa(t)!.textContent).toContain('curl mau');
  expect(avisos).toEqual(['A pasta mudou']);
  expect(pedidos.filter((p) => p.url === '/api/assuntos')).toHaveLength(1);
});

test('a pasta de outra máquina: não dá para confiar daqui, só abrir sem a configuração do projeto', async () => {
  respostas['/api/m/servidor/assuntos'] = [recusa(), FEITO];
  const t = await montar(<NovoAssunto aoFechar={nada} aoCriar={nada} avisar={nada} avisarAcao={nada} />);
  await escrever(t.querySelector('textarea[aria-label="Objetivo do assunto"]'), 'Olhar');
  await escrever(t.querySelector('select[aria-label="Máquina"]'), 'servidor');
  await clicar(t, 'Criar assunto');
  expect(botao(t, 'Confiar')).toBeUndefined();
  expect(caixa(t)!.textContent).toContain('Só dá para confiar nela pelo quadro de lá');
  await clicar(t, 'Abrir sem a configuração do projeto');
  expect(pedidos.map((p) => p.url)).toEqual(['/api/m/servidor/assuntos', '/api/m/servidor/assuntos']);
});

test('a conversa que já existe: a caixa fica acima do campo, venha a mensagem de onde vier, e a resposta manda a mensagem', async () => {
  const url = '/api/assuntos/a1/mensagem';
  respostas[url] = [recusa(), FEITO];
  const t = await montar(<Compositor id="a1" sessao={SESSAO} estado="parada" avisar={nada} avisarAcao={nada} recarregar={nada} />);
  const campo = t.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem para a sessão"]')!;
  await escrever(campo, 'continue');
  await clicar(t, 'Enviar');
  expect(caixa(t)!.compareDocumentPosition(campo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(campo.value).toBe('continue');
  // Fora do bloco do campo, que prende os botões dele no canto de cima.
  expect(caixa(t)!.closest('.comp')).toBeNull();
  await clicar(t, 'Confiar');
  expect(pedidos.map((p) => p.url)).toEqual([url, '/api/confianca', url]);
  expect(caixa(t)).toBeNull();
  expect(campo.value).toBe('');

  // De um botão da conversa (o "Retomar", uma opção de resposta): a mesma caixa, e o rascunho do campo não é tocado.
  respostas[url] = [recusa(), FEITO];
  await escrever(campo, 'outro rascunho');
  await act(async () => void (await api.enviarMensagem('a1', 'Retome de onde parou.')));
  await esperar();
  await clicar(t, 'Abrir sem a configuração do projeto');
  expect(pedidos.at(-1)).toEqual({ url, corpo: { texto: 'Retome de onde parou.', semProjeto: true } });
  expect(campo.value).toBe('outro rascunho');
  expect(caixa(t)).toBeNull();
});

test('a filha que escreve só existe confiando; a lista de Máquinas mostra os repositórios e tira a confiança', async () => {
  respostas['/api/assuntos/a1/filha'] = [recusa({ ...PERGUNTA, soConfiando: true }), FEITO];
  const criadas: unknown[] = [];
  const t = await montar(<NovaFilha id="a1" aoSair={nada} aoCriar={(r) => void criadas.push(r.assuntoId)} avisar={nada} />);
  await escrever(t.querySelector('textarea'), 'escreva');
  await clicar(t, 'Criar filha');
  expect(botao(t, 'Abrir sem a configuração do projeto')).toBeUndefined();
  await clicar(t, 'Confiar');
  expect(criadas).toEqual(['novo']);

  respostas['/api/confianca'] = [[{ id: '/r/loja/.git', pasta: '/r/loja', em: '2026-12-10T12:00:00.000Z' }], []];
  const m = await montar(<PastasDeConfianca avisar={nada} avisarAcao={nada} />);
  expect(m.querySelector('.confiadas')!.textContent).toContain('/r/loja');
  await clicar(m, 'Tirar');
  expect(pedidos.at(-1)).toEqual({ url: '/api/confianca/tirar', corpo: { id: '/r/loja/.git' } });
  expect(m.querySelector('.confiadas')).toBeNull();
  expect(m.textContent).toContain('Nenhuma ainda');
});
