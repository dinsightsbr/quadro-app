// @vitest-environment jsdom
// O que o assunto espera de fora, na tela: o estado "Esperando" (azul, e não "Aguardando sua mensagem"), a linha das
// esperas no cartão, na lista por estado e na faixa de conversas em andamento, e o bloco "CI". DOM simulado e API de
// mentira; só leitura (nenhum POST sai daqui).

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CiDaMaquina, CiDoPr } from '../../compartilhado/ci.ts';
import type { Espera } from '../../compartilhado/esperas.ts';
import type { Assunto, Quadro } from '../../compartilhado/tipos.ts';
import { rotuloDoAssunto } from './comum/formatos.ts';
import { montarAndamento } from './navegacao/andamento.ts';
import { dividirZona, esperasNoCartao, estadoCurto } from './quadro/cartao.ts';
import { ListaPorEstado } from './saber/Lista.tsx';
import { agruparNaLista, grupoNaLista } from './saber/logica.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AGORA = Date.now();
const ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();

const ci: Espera = { tipo: 'ci', alvo: 'CI do PR #12', desde: ha(8), ate: null, destrava: 'os checks do commit abc1234 passarem ou falharem', pr: { repo: 'acme/loja', numero: 12, url: 'https://github.com/acme/loja/pull/12' } };
const revisao: Espera = { tipo: 'revisao', alvo: 'revisão do PR #7', desde: ha(60 * 30), ate: null, destrava: 'a aprovação ou o pedido de mudanças' };
const janela: Espera = { tipo: 'janela', alvo: 'limite da conta Trabalho', desde: ha(20), ate: new Date(AGORA + 80 * 60_000).toISOString(), destrava: 'a janela zerar (você marcou esperar); aí a sua mensagem continua' };
const dono: Espera = { tipo: 'dono', alvo: 'sua resposta', desde: ha(3), ate: null, destrava: 'sua mensagem ou o seu clique' };
const segundo: Espera = { tipo: 'segundo-plano', alvo: '1 tarefa em segundo plano', desde: ha(5), ate: null, destrava: 'o fim da tarefa (quem acorda a sessão é o Claude Code)' };

const pr = (numero: number, o: Partial<CiDoPr> = {}): CiDoPr => ({ repo: 'acme/loja', numero, url: `https://github.com/acme/loja/pull/${numero}`, checks: 'rodando', contagem: null, desde: null, ate: null, commit: 'abc1234'.padEnd(40, '0'), rascunho: false, revisao: null, revisaoDesde: null, ...o });

const assunto = (id: string, titulo: string, mais: Partial<Assunto> = {}): Assunto =>
  ({ id, sessionId: id, titulo, objetivo: null, estado: 'parada', aprovacoes: 0, prs: { total: 0, mergeados: 0 }, contaId: 'trabalho', contas: ['trabalho'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, primeiraData: ha(600), ultimaData: ha(30), pai: null, filhas: [], maquina: 'Notebook', maquinaId: 'local', processo: false, quadro: true, origem: 'interativa', agora: 'Terminei.', ...mais }) as Assunto;

// ---------- o que a tela decide, sem DOM ----------

test('o rótulo do estado: parado ou aguardando mensagem, só com espera de fora, diz "Esperando: <alvo>" em azul; com a pessoa no meio, continua âmbar', () => {
  expect(rotuloDoAssunto(assunto('a', 'x', { estado: 'aguardando-mensagem', esperas: [ci] }))).toEqual({ texto: 'Esperando: CI do PR #12', classe: 'espera' });
  expect(rotuloDoAssunto(assunto('a', 'x', { estado: 'parada', esperas: [ci, revisao] }))).toEqual({ texto: 'Esperando: CI do PR #12 e mais 1', classe: 'espera' });
  expect(rotuloDoAssunto(assunto('a', 'x', { estado: 'esperando', precisa: [{ tipo: 'pergunta', texto: 'Sigo?', desde: null }], esperas: [dono, ci] })).classe).toBe('wait');
  expect(rotuloDoAssunto(assunto('a', 'x', { estado: 'trabalhando', esperas: [ci] })).classe).toBe('run');
  expect(rotuloDoAssunto(assunto('a', 'x', { estado: 'aguardando-mensagem' }))).toEqual({ texto: 'Aguardando sua mensagem', classe: 'idle' });
  expect(rotuloDoAssunto(assunto('a', 'x', { estado: 'aguardando-mensagem', esperas: [ci], foraDoAr: true })).classe).toBe('idle');
  // O cartão: curto e sempre igual, e sem o destaque âmbar.
  expect(estadoCurto(assunto('a', 'x', { estado: 'aguardando-mensagem', esperas: [ci] }))).toEqual({ texto: 'Esperando', classe: 'espera', dica: 'Esperando: CI do PR #12', pede: false });
});

test('a zona do cartão: a linha das esperas entra sem mudar o total de linhas, e só tira a última linha do agora de quem só espera', () => {
  const tem = { tem: true, soEspera: false };
  expect(dividirZona(3, [], tem)).toEqual({ motivos: [], mais: 0, esperas: 1, agora: 2 });
  expect(dividirZona(1, [], tem)).toEqual({ motivos: [], mais: 0, esperas: 0, agora: 1 });
  expect(dividirZona(1, [], { tem: true, soEspera: true })).toEqual({ motivos: [], mais: 0, esperas: 1, agora: 0 });
  const motivo = { tipo: 'pergunta' as const, texto: 'Sigo?', desde: null };
  const z = dividirZona(3, [motivo], tem);
  expect(z.motivos.length + z.esperas + z.agora).toBe(3);
  expect(z).toMatchObject({ esperas: 1, agora: 1 });
  expect(dividirZona(2, [motivo, motivo], tem)).toMatchObject({ esperas: 0, agora: 0 });
  // A linha não repete a espera da pessoa (está nos motivos) nem a tarefa em segundo plano (está na frase do agora).
  expect(esperasNoCartao(assunto('a', 'x', { esperas: [dono, janela, segundo, ci], segundoPlano: { n: 1, descricao: 'npm test', desde: ha(5) } })).map((e) => e.tipo)).toEqual(['janela', 'ci']);
});

test('a Lista ganha o grupo "Esperando algo de fora" depois de "Precisa de você"; o que só espera revisão continua em "Pronto para revisar"', () => {
  const assuntos = [
    assunto('a1', 'Pergunta', { estado: 'esperando', esperas: [dono, ci] }),
    assunto('a2', 'CI rodando', { estado: 'aguardando-mensagem', prs: { total: 1, mergeados: 0 }, esperas: [ci] }),
    assunto('a3', 'Só revisão', { prs: { total: 1, mergeados: 0 }, esperas: [revisao] }),
    assunto('a4', 'Janela', { esperas: [janela] }),
    assunto('a5', 'Trabalhando', { estado: 'trabalhando', esperas: [ci] }),
    assunto('a6', 'Parado'),
  ];
  expect(assuntos.map(grupoNaLista)).toEqual(['precisa', 'espera', 'pronto', 'espera', 'rodando', 'parado']);
  expect(agruparNaLista(assuntos).map((g) => [g.rotulo, g.classe, g.assuntos.length])).toEqual([
    ['Precisa de você', 'wait', 1],
    ['Esperando algo de fora', 'espera', 2],
    ['Pronto para revisar', 'done', 1],
    ['Rodando', 'run', 1],
    ['Parado', '', 1],
  ]);
});

test('a faixa de conversas em andamento: quem só espera o CI ou a janela entra com o sinal "espera" e a marca curta; a revisão sozinha, não', () => {
  const itens = montarAndamento(
    [
      assunto('a1', 'CI rodando', { estado: 'aguardando-mensagem', esperas: [ci, revisao] }),
      assunto('a2', 'Janela e CI', { esperas: [janela, ci] }),
      assunto('a3', 'Só revisão', { esperas: [revisao], ultimaData: ha(60 * 30) }),
      assunto('a4', 'Trabalhando', { estado: 'trabalhando' }),
      assunto('a5', 'Pergunta', { estado: 'esperando', precisa: [{ tipo: 'pergunta', texto: 'Sigo?', desde: ha(2) }], esperas: [dono, ci] }),
    ],
    { vistos: { base: ha(0), ids: {} }, agora: AGORA, aberto: null },
  );
  expect(itens.map((i) => [i.id, i.sinal, i.marca])).toEqual([
    ['a5', 'pede', 'pergunta'],
    ['a4', 'trabalha', 'trabalhando'],
    ['a2', 'espera', 'limite +1'],
    ['a1', 'espera', 'CI'],
  ]);
  const a1 = itens.find((i) => i.id === 'a1')!;
  expect(a1.estado).toBe('Esperando: CI do PR #12 e mais 1');
  expect(a1.desde).toBe(ci.desde);
});

// ---------- na tela ----------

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

const quadroDe = (assuntos: Assunto[]): Quadro =>
  ({ geradoEm: new Date(AGORA).toISOString(), simular: false, maquina: 'Notebook', contas: [{ id: 'trabalho', nome: 'Trabalho', sigla: 'Trabalho', cor: 'trabalho', pasta: '/c', app: false, uso: null }], assuntos, maquinas: [{ id: 'local', nome: 'Notebook', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null }], tarefas: [] }) as unknown as Quadro;

const RUNS: CiDaMaquina = {
  maquina: 'Notebook',
  lidoEm: ha(0),
  repos: [
    {
      repo: 'acme/loja',
      fila: 1,
      rodando: 1,
      lidoEm: ha(1),
      erro: null,
      runs: [
        { id: 31, workflow: 'CI', ramo: 'fix/12-frete', estado: 'rodando', desde: ha(8), url: 'https://github.com/acme/loja/actions/runs/31' },
        { id: 32, workflow: 'Deploy teste', ramo: 'main', estado: 'fila', desde: ha(2), url: 'https://github.com/acme/loja/actions/runs/32' },
      ],
    },
    { repo: 'acme/site', fila: 0, rodando: 0, lidoEm: null, erro: 'HTTP 502', runs: [] },
  ],
};

test('a Lista: o grupo azul com a linha "Esperando: CI do PR #12, há 8 min", o CI vermelho sem virar "Precisa de você", e o bloco CI com os checks e os runs', async () => {
  respostas['GET /api/ci'] = RUNS;
  const quadro = quadroDe([
    assunto('a1', 'Frete grátis', { estado: 'aguardando-mensagem', prs: { total: 1, mergeados: 0 }, esperas: [ci], ci: [pr(12, { checks: 'rodando', contagem: { passaram: 2, rodando: 1, falharam: 0, esperam: 1 }, desde: ha(8) })] }),
    assunto('a2', 'Cupom', { prs: { total: 1, mergeados: 0 }, ci: [pr(14, { checks: 'falhando', contagem: { passaram: 3, rodando: 0, falharam: 1, esperam: 0 }, desde: ha(40), ate: ha(3) })] }),
    assunto('a3', 'Sem PR'),
  ]);
  const abertos: string[] = [];
  act(() => raiz.render(<ListaPorEstado quadro={quadro} aoAbrir={(id) => abertos.push(id)} />));
  await esperar();

  expect([...el.querySelectorAll('.le-gh')].map((h) => h.textContent)).toEqual(['Esperando algo de fora1', 'Pronto para revisar1', 'Parado1']);
  expect(el.querySelector('.le-gh .st')!.className).toBe('st espera');
  const linha = [...el.querySelectorAll('.le-r')].find((b) => b.textContent?.includes('Frete grátis'))!;
  const esp = linha.querySelector<HTMLElement>('[data-esperas]')!;
  expect(esp.textContent).toBe('Esperando: CI do PR #12, há 8 min');
  expect(esp.dataset.esperas).toBe('ci');
  expect(esp.className).toContain('esp');
  expect(esp.className).not.toContain('dono');
  expect(esp.title).toBe('CI do PR #12, há 8 min. Destrava: os checks do commit abc1234 passarem ou falharem.');
  // Quem só espera não aparece como "aguardando sua mensagem".
  expect(linha.textContent).not.toContain('aguardando sua mensagem');
  // O CI vermelho aparece na linha, e o assunto continua fora de "Precisa de você".
  const vermelho = [...el.querySelectorAll('.le-r')].find((b) => b.textContent?.includes('Cupom'))!;
  expect(vermelho.querySelector('[data-ci-falhou]')!.textContent).toBe('CI falhou no PR #14');
  expect(el.textContent).not.toContain('Precisa de você');

  // O bloco: por PR, o que falhou na frente; a contagem e o tempo.
  const bloco = el.querySelector<HTMLElement>('[data-ci]')!;
  expect(bloco.querySelector('summary')!.textContent).toBe('CIPRs: 1 com falha · 1 rodando · runs: 2 em andamento ou na fila');
  const prs = [...bloco.querySelectorAll<HTMLElement>('[data-ci-pr]')];
  expect(prs.map((p) => [p.dataset.ciPr, p.dataset.ciChecks])).toEqual([['acme/loja#14', 'falhando'], ['acme/loja#12', 'rodando']]);
  expect(prs[0]!.textContent).toBe('falhouloja#141 falhou · 3 passaramterminou há 3 minCupom');
  expect(prs[1]!.textContent).toBe('rodandoloja#121 rodando · 1 espera · 2 passaramhá 8 minFrete grátis');
  act(() => prs[1]!.querySelector<HTMLButtonElement>('.ci-as')!.click());
  expect(abertos).toEqual(['a1']);
  // Por repositório: os runs em andamento e na fila, e "não sei" para o que o gh não respondeu.
  const repos = [...bloco.querySelectorAll<HTMLElement>('[data-ci-repo]')];
  expect(repos.map((r) => r.dataset.ciRepo)).toEqual(['acme/loja', 'acme/site']);
  expect(repos[0]!.querySelector('.ci-rn')!.textContent).toBe('loja1 rodando · 1 na fila');
  expect([...repos[0]!.querySelectorAll<HTMLElement>('[data-ci-run]')].map((r) => [r.dataset.ciRun, r.querySelector('a')!.textContent, r.querySelector('a')!.getAttribute('href')])).toEqual([
    ['rodando', 'CI', 'https://github.com/acme/loja/actions/runs/31'],
    ['fila', 'Deploy teste', 'https://github.com/acme/loja/actions/runs/32'],
  ]);
  expect(repos[1]!.querySelector('.ci-rn')!.textContent).toBe('sitenão sei (o gh não respondeu)');
  // Só leitura.
  expect(chamadas.every((c) => c.metodo === 'GET')).toBe(true);
  expect(chamadas.some((c) => c.url === '/api/ci')).toBe(true);
});

test('a Lista sem PR aberto e sem run: o bloco CI não existe; a máquina de versão anterior (sem a rota) não quebra nada', async () => {
  act(() => raiz.render(<ListaPorEstado quadro={quadroDe([assunto('a1', 'Sem PR')])} aoAbrir={() => {}} />));
  await esperar();
  expect(el.querySelector('[data-ci]')).toBeNull();
  expect([...el.querySelectorAll('.le-gh')].map((h) => h.textContent)).toEqual(['Parado1']);
});

test('a Lista: com PR aberto e a leitura dos runs falhando, os checks aparecem e a nota diz "não sei"', async () => {
  act(() => raiz.render(<ListaPorEstado quadro={quadroDe([assunto('a1', 'Frete', { prs: { total: 1, mergeados: 0 }, ci: [pr(12, { checks: 'passando' })] })])} aoAbrir={() => {}} />));
  await esperar();
  const bloco = el.querySelector<HTMLElement>('[data-ci]')!;
  expect(bloco.querySelectorAll('[data-ci-pr]')).toHaveLength(1);
  expect(bloco.querySelector('[data-ci-falha]')!.textContent).toContain('Não sei os runs lidos por esta máquina');
});
