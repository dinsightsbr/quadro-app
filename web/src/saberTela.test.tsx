// @vitest-environment jsdom
// Na tela: a versão de cada máquina e "Atualizar" (com a confirmação no próprio botão,
// a da Reserva pelo repasse) e a lista por estado. DOM simulado e API de mentira.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Assunto, MaquinaInfo, Quadro, VersaoDoQuadro } from '../../compartilhado/tipos.ts';
import { Maquinas } from './quadro/Maquinas.tsx';
import { ListaPorEstado } from './saber/Lista.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const versao = (mais: Partial<VersaoDoQuadro> = {}): VersaoDoQuadro => ({
  maquina: 'Notebook',
  simular: false,
  commit: 'a'.repeat(40),
  checkout: 'a'.repeat(40),
  data: '2026-12-01T10:00:00-03:00',
  branch: 'main',
  atras: 0,
  alteracoes: 0,
  erroBusca: null,
  reinicio: 'manual',
  impedimento: null,
  atualizando: false,
  ultima: null,
  ...mais,
});

let raiz: Root;
let el: HTMLDivElement;
let chamadas: { metodo: string; url: string }[];
let respostas: Record<string, unknown>;
beforeEach(() => {
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  chamadas = [];
  respostas = {};
  vi.stubGlobal('fetch', async (url: string, o?: RequestInit) => {
    const caminho = url.split('?')[0]!;
    chamadas.push({ metodo: o?.method ?? 'GET', url });
    const dados = respostas[`${o?.method ?? 'GET'} ${caminho}`];
    return { ok: dados !== undefined, status: dados === undefined ? 404 : 200, json: async () => dados ?? { erro: 'rota desconhecida' }, headers: new Headers() } as unknown as Response;
  });
});
afterEach(() => {
  act(() => raiz.unmount());
  el.remove();
  vi.unstubAllGlobals();
});

const esperar = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const botao = (texto: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));

const MAQUINAS: MaquinaInfo[] = [
  { id: 'local', nome: 'Notebook', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null },
  { id: 'reserva', nome: 'Reserva', local: false, estado: 'ligada', vistoEm: null, host: 'reserva', motivo: null },
  { id: 'servidor', nome: 'Servidor', local: false, estado: 'fora do ar', vistoEm: null, host: 'servidor', motivo: 'não respondeu' },
];

test('Máquinas: a versão de cada máquina ligada (buscando a origin/main), "versão nova" no resumo e "Atualizar" da Reserva pelo repasse', async () => {
  respostas['GET /api/versao'] = versao();
  respostas['GET /api/m/reserva/versao'] = versao({ maquina: 'Reserva', reinicio: 'systemd', atras: 3 });
  respostas['POST /api/m/reserva/versao/atualizar'] = { ok: true, simulado: false, mensagem: 'Atualizado para bbbbbbb. O Quadro de Reserva reinicia em instantes.', passos: [] };
  const avisos: string[] = [];
  act(() => raiz.render(<Maquinas maquinas={MAQUINAS} filtro={null} aoFiltrar={() => {}} avisar={(t) => avisos.push(t)} avisarAcao={(r) => avisos.push(r.mensagem)} recarregar={() => {}} />));
  await esperar();
  // Só as ligadas, e com a busca pedida; a do Servidor (fora do ar) nem é pedida.
  expect(chamadas.map((c) => c.url).filter((u) => u.includes('/versao')).sort()).toEqual(['/api/m/reserva/versao?buscar=1', '/api/versao?buscar=1']);
  expect(el.querySelector('[role="status"]')?.textContent).toContain('versão nova para 1 máquina');
  const texto = el.textContent ?? '';
  expect(texto).toContain('em dia');
  expect(texto).toContain('3 commits atrás');
  // Só a Reserva tem o botão; clicar mostra o que vai acontecer antes.
  const atualizar = [...el.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Atualizar');
  expect(atualizar).toHaveLength(1);
  act(() => atualizar[0]!.click());
  expect(el.textContent).toContain('reinicia o Quadro de Reserva');
  expect(chamadas.some((c) => c.metodo === 'POST')).toBe(false);
  await act(async () => botao('Atualizar Reserva')!.click());
  await esperar();
  expect(chamadas.filter((c) => c.metodo === 'POST').map((c) => c.url)).toEqual(['/api/m/reserva/versao/atualizar']);
  expect(avisos).toContain('Atualizado para bbbbbbb. O Quadro de Reserva reinicia em instantes.');
});

test('Máquinas: atualizada e ainda no commit antigo, a linha diz para reiniciar o servidor; o que impede aparece', async () => {
  respostas['GET /api/versao'] = versao({ checkout: 'b'.repeat(40) });
  respostas['GET /api/m/reserva/versao'] = versao({ atras: 2, impedimento: 'O checkout do Quadro está na branch teste, não na main: "Atualizar" só avança a main.' });
  act(() => raiz.render(<Maquinas maquinas={MAQUINAS} filtro={null} aoFiltrar={() => {}} avisar={() => {}} avisarAcao={() => {}} recarregar={() => {}} />));
  await esperar();
  expect(el.textContent).toContain('reinicie o servidor do Quadro');
  expect(el.textContent).toContain('na branch teste');
  expect([...el.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Atualizar')).toHaveLength(0);
});

test('Máquinas: servidor de versão anterior (sem a rota) diz isso, sem botão', async () => {
  respostas['GET /api/versao'] = versao();
  act(() => raiz.render(<Maquinas maquinas={MAQUINAS} filtro={null} aoFiltrar={() => {}} avisar={() => {}} avisarAcao={() => {}} recarregar={() => {}} />));
  await esperar();
  expect(el.textContent).toContain('versão anterior ao "Atualizar"');
});

const assunto = (id: string, titulo: string, mais: Partial<Assunto> = {}): Assunto =>
  ({ id, titulo, estado: 'parada', aprovacoes: 0, prs: { total: 0, mergeados: 0 }, contaId: 'trabalho', ultimaData: '2026-12-02T10:00:00Z', pai: null, maquinaId: 'local', ...mais }) as Assunto;

test('a lista por estado: os grupos na ordem, as linhas com máquina e conta, e clicar abre o cartão com o id do quadro', () => {
  const quadro = {
    maquina: 'Notebook',
    maquinas: MAQUINAS,
    contas: [{ id: 'trabalho', nome: 'Trabalho', sigla: 'Trabalho', cor: 'trabalho' }],
    assuntos: [
      assunto('a1', 'Corrigir o link do rastreio', { estado: 'esperando' }),
      assunto('a2', 'Testes das regras de frete', { estado: 'trabalhando', maquinaId: 'reserva' }),
      assunto('a3', 'Padronizar mensagens de erro', { prs: { total: 1, mergeados: 0 } }),
      assunto('a4', 'Importar a tabela de preços'),
    ],
  } as unknown as Quadro;
  const abertos: string[] = [];
  act(() => raiz.render(<ListaPorEstado quadro={quadro} aoAbrir={(id) => abertos.push(id)} />));
  expect([...el.querySelectorAll('.le-gh')].map((h) => h.textContent)).toEqual(['Precisa de você1', 'Pronto para revisar1', 'Rodando1', 'Parado1']);
  const linha = [...el.querySelectorAll('.le-r')].find((b) => b.textContent?.includes('Testes das regras'))!;
  expect(linha.textContent).toContain('Reserva');
  expect(linha.textContent).toContain('Trabalho');
  act(() => (linha as HTMLButtonElement).click());
  expect(abertos).toEqual(['reserva:a2']);
});

test('a lista por estado: a sessão esperando tarefa em segundo plano fica em Rodando, com a espera na linha', () => {
  const desde = new Date(Date.now() - 25 * 60_000).toISOString();
  const quadro = { maquina: 'Notebook', maquinas: MAQUINAS, contas: [], assuntos: [assunto('a9', 'Avisos de estoque baixo', { estado: 'trabalhando', segundoPlano: { n: 1, descricao: 'Vigia dos testes', desde } })] } as unknown as Quadro;
  act(() => raiz.render(<ListaPorEstado quadro={quadro} aoAbrir={() => {}} />));
  expect(el.querySelector('.le-gh')?.textContent).toBe('Rodando1');
  expect(el.querySelector('.le-r small')?.textContent).toMatch(/^Esperando 1 tarefa em segundo plano: Vigia dos testes, há 2[45] min$/);
});

test('a lista por estado no quadro juntado: o id que já tem a máquina não ganha o prefixo de novo', () => {
  const quadro = { maquina: 'Notebook', maquinas: MAQUINAS, contas: [], assuntos: [assunto('reserva:a2', 'Da Reserva', { estado: 'trabalhando', maquinaId: 'reserva' })] } as unknown as Quadro;
  const abertos: string[] = [];
  act(() => raiz.render(<ListaPorEstado quadro={quadro} aoAbrir={(id) => abertos.push(id)} />));
  act(() => (el.querySelector('.le-r') as HTMLButtonElement).click());
  expect(abertos).toEqual(['reserva:a2']);
});
