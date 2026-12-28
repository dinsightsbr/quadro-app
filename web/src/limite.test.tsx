// @vitest-environment jsdom
// O limite da conta na tela: a faixa do painel com quando zera e "Esperar até HH:MM", sem sugerir outra conta; o rascunho
// "Continue de onde parou." que só entra com o campo vazio; o chip do cartão e os rótulos do "Precisa de você". A API é
// de mentira: nenhum pedido sai da página.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MENSAGEM_CONTINUAR, type LimiteDoAssunto } from '../../compartilhado/limiteDaConta.ts';
import type { Assunto, SessaoQuadro } from '../../compartilhado/tipos.ts';
import { resumoDoPrecisa, rotuloDoAssunto } from './comum/formatos.ts';
import { linhaCurtaDoMotivo } from './comum/Precisa.tsx';
import { motivoCurto } from './navegacao/andamento.ts';
import { Compositor } from './painel/Compositor.tsx';
import { FaixaDoLimite } from './painel/Limite.tsx';
import { lerRascunho } from './painel/rascunho.ts';
import { avisoDoLimite } from './quadro/cartao.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Daqui a 90 minutos, sempre no mesmo dia do teste ou no seguinte: a frase é conferida pelo que não depende da hora.
const ZERA = new Date(Date.now() + 90 * 60_000).toISOString();
// O servidor pode mandar uma sugestão (a forma do contrato entre as máquinas): a tela nunca a mostra.
const limite = (mais: Partial<LimiteDoAssunto> = {}): LimiteDoAssunto => ({ fase: 'cortado', contaId: 'trabalho', conta: 'Trabalho', janela: '5h', ate: ZERA, desde: new Date().toISOString(), esperando: false, ...mais });

let posts: { url: string; corpo: unknown }[] = [];
let respostas: Record<string, unknown> = {};
const avisos: string[] = [];
const montadas: (() => void)[] = [];

beforeEach(() => {
  posts = [];
  respostas = {};
  avisos.length = 0;
  localStorage.clear();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    posts.push({ url, corpo: JSON.parse(String(init?.body ?? '{}')) });
    const dados = Object.entries(respostas).find(([fim]) => url.endsWith(fim))?.[1] ?? { ok: true, simulado: false, mensagem: 'feito', passos: [] };
    return new Response(JSON.stringify(dados), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => {
  for (const desmontar of montadas.splice(0)) act(desmontar);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const esperar = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function montar(el: ReactElement) {
  const div = document.createElement('div');
  document.body.append(div);
  const raiz = createRoot(div);
  montadas.push(() => raiz.unmount());
  await act(async () => raiz.render(el));
  return { div, render: (novo: ReactElement) => act(async () => raiz.render(novo)) };
}
const nada = () => {};
const clicar = async (el: Element | undefined | null) => {
  expect(el).toBeTruthy();
  await act(async () => void (el as HTMLElement).click());
  await esperar();
};
const textoDe = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const botoes = (raiz: Element) => [...raiz.querySelectorAll('button')].map((b) => textoDe(b));

function faixa(l: LimiteDoAssunto, continuar: string[] = [], extra: Partial<Parameters<typeof FaixaDoLimite>[0]> = {}) {
  return <FaixaDoLimite id="a1" limite={l} avisarAcao={(r) => avisos.push(r.mensagem)} recarregar={nada} aoContinuar={(t) => continuar.push(t)} {...extra} />;
}

test('o turno cortado: a frase com quando zera e só o "Esperar até", sem outra conta', async () => {
  const { div } = await montar(faixa(limite()));
  const f = div.querySelector('[data-limite="cortado"]')!;
  expect(textoDe(f.querySelector('.rt-txt > b'))).toMatch(/^Sem limite na conta Trabalho até /);
  expect(textoDe(f)).toContain('Nada foi reenviado sozinho.');
  expect(textoDe(f)).not.toMatch(/Pessoal|Sugestão|Trocar/);
  expect(botoes(f)).toHaveLength(1);
  expect(botoes(f)[0]).toMatch(/^Esperar até /);
  expect(f.className).toContain('pede');
  // Nada sai só por mostrar a faixa.
  expect(posts).toEqual([]);
});

test('"Esperar até" só registra a espera; esperando, a faixa oferece desfazer', async () => {
  const { div, render } = await montar(faixa(limite()));
  await clicar(div.querySelector('[data-limite-esperar]'));
  expect(posts).toEqual([{ url: '/api/assuntos/a1/limite/esperar', corpo: { esperar: true } }]);
  await render(faixa(limite({ esperando: true })));
  const f = div.querySelector('[data-limite="cortado"]')!;
  expect(textoDe(f.querySelector('.rt-txt > b'))).toMatch(/^Esperando o limite da conta Trabalho voltar às /);
  expect(f.className).not.toContain('pede');
  expect(botoes(f)).toEqual(['Não esperar mais']);
  await clicar(div.querySelector('[data-limite-nao-esperar]'));
  expect(posts.at(-1)).toEqual({ url: '/api/assuntos/a1/limite/esperar', corpo: { esperar: false } });
});

test('a janela que zerou: continuar na mesma conta só preenche o campo, sem pedido nenhum', async () => {
  const continuar: string[] = [];
  const { div } = await montar(faixa(limite({ fase: 'zerou' }), continuar));
  const f = div.querySelector('[data-limite="zerou"]')!;
  expect(textoDe(f.querySelector('.rt-txt > b'))).toMatch(/^O limite da conta Trabalho voltou às .*: dá para continuar$/);
  expect(botoes(f)).toEqual(['Continuar na Trabalho']);
  await clicar(div.querySelector('[data-limite-continuar]'));
  expect(continuar).toEqual([MENSAGEM_CONTINUAR]);
  expect(posts).toEqual([]);
});

test('com o terminal do cartão conduzindo, os botões ficam desligados com o motivo', async () => {
  const { div } = await montar(faixa(limite(), [], { bloqueio: 'O terminal está conduzindo esta conversa.' }));
  for (const b of div.querySelectorAll('button')) {
    expect(b.disabled).toBe(true);
    expect(b.title).toBe('O terminal está conduzindo esta conversa.');
  }
});

// ---------- o rascunho no campo ----------

const SESSAO = { viva: true, emTurno: false, aprovacoes: 0, modelo: null, modeloEmUso: null, esforco: null, esforcoEmUso: null, modo: 'default', leitura: false, tarefas: [] } as unknown as SessaoQuadro;
const campo = (semente: { texto: string; n: number } | null, id = 'a1') => <Compositor id={id} sessao={SESSAO} estado="aguardando-mensagem" avisar={nada} avisarAcao={nada} recarregar={nada} semente={semente} />;
const valor = (div: Element) => div.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem para a sessão"]')!.value;

test('"Continue de onde parou." entra no campo como rascunho, e nada é enviado', async () => {
  const { div, render } = await montar(campo(null));
  expect(valor(div)).toBe('');
  await render(campo({ texto: MENSAGEM_CONTINUAR, n: 1 }));
  expect(valor(div)).toBe(MENSAGEM_CONTINUAR);
  expect(lerRascunho('a1')).toBe(MENSAGEM_CONTINUAR);
  expect(posts.filter((p) => p.url.endsWith('/mensagem'))).toEqual([]);
});

test('o que a pessoa já escreveu não é trocado pelo rascunho', async () => {
  localStorage.setItem('quadro-rascunho:a1', JSON.stringify({ t: 'um pedido meu, pela metade', em: Date.now() }));
  const { div, render } = await montar(campo(null));
  expect(valor(div)).toBe('um pedido meu, pela metade');
  await render(campo({ texto: MENSAGEM_CONTINUAR, n: 1 }));
  expect(valor(div)).toBe('um pedido meu, pela metade');
});

// ---------- o cartão e os rótulos ----------

const assunto = (mais: Partial<Assunto> = {}): Assunto => ({ id: 'a1', estado: 'esperando', processo: false, aprovacoes: 0, contaId: 'trabalho', quadro: true, ...mais }) as Assunto;
test('o chip do cartão: sem limite, esperando e limite que voltou, sem sugerir outra conta', () => {
  expect(avisoDoLimite(assunto({ limite: limite() }))).toMatchObject({ rotulo: 'Sem limite', texto: expect.stringMatching(/^Sem limite na conta Trabalho até [^.]*\.$/) });
  expect(avisoDoLimite(assunto({ estado: 'aguardando-mensagem', limite: limite({ esperando: true }) }))).toMatchObject({ rotulo: 'Esperando o limite' });
  expect(avisoDoLimite(assunto({ limite: limite({ fase: 'zerou' }) }))).toMatchObject({ rotulo: 'Limite voltou' });
  expect(avisoDoLimite(assunto({ estado: 'aguardando-mensagem' }))).toBeNull();
});

test('o motivo "limite" no rótulo do estado, na linha do cartão e na faixa das conversas em andamento', () => {
  const precisa = [{ tipo: 'limite' as const, texto: 'sem limite na conta Trabalho até 14:20', desde: null }];
  expect(resumoDoPrecisa(precisa, 0)).toBe('limite da conta');
  expect(rotuloDoAssunto({ estado: 'esperando', precisa, aprovacoes: 0 })).toEqual({ texto: 'Precisa de você: limite da conta', classe: 'wait' });
  expect(linhaCurtaDoMotivo(precisa[0]!)).toBe('Sem limite na conta Trabalho até 14:20');
  expect(motivoCurto({ aprovacoes: 0, precisa })).toBe('limite');
});
