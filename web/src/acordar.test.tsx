// @vitest-environment jsdom
// Acordar quando a espera termina, na tela: a faixa do painel (o botão de cada espera que se arma, a armada com
// "Cancelar", o aviso de que o Quadro não acordou, a chave do assunto), o "Acordar às HH:MM" dos Detalhes, a fala do
// Quadro no fio e os rótulos do "Precisa de você". A API é de mentira: nenhum pedido sai da página.

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { acordaveis, type AcordarDoAssunto } from '../../compartilhado/acordar.ts';
import type { Espera } from '../../compartilhado/esperas.ts';
import type { MotivoDoDono } from '../../compartilhado/precisa.ts';
import type { EventoFio } from '../../compartilhado/tipos.ts';
import { resumoDoPrecisa } from './comum/formatos.ts';
import { motivoCurto } from './navegacao/andamento.ts';
import { AcordarAs, FaixaDeAcordar } from './painel/Acordar.tsx';
import { ehDoDono } from './painel/fio.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EM = new Date(Date.now() - 8 * 60_000).toISOString();
const PR = { repo: 'acme/loja', numero: 12, url: 'https://github.com/acme/loja/pull/12' };
const esperaDoCi: Espera = { tipo: 'ci', alvo: 'CI do PR #12', desde: EM, ate: null, destrava: 'os checks passarem ou falharem', pr: PR, commit: 'a'.repeat(40) };
const esperaDaRevisao: Espera = { tipo: 'revisao', alvo: 'revisão do PR #12', desde: EM, ate: null, destrava: 'a aprovação ou o pedido de mudanças', pr: PR };
const esperaDaTarefa: Espera = { tipo: 'segundo-plano', alvo: '1 tarefa em segundo plano', desde: EM, ate: null, destrava: 'o fim da tarefa' };
const acordar = (mais: Partial<AcordarDoAssunto> = {}): AcordarDoAssunto => ({ ligado: true, armadas: [], hoje: 2, teto: 6, correcoesMax: 2, ...mais });
const armadaDoCi = { chave: 'ci:acme/loja#12', tipo: 'ci' as const, alvo: 'CI do PR #12', quando: null, armadaEm: EM };

let posts: { url: string; corpo: unknown }[] = [];
let respostas: Record<string, unknown> = {};
const avisos: string[] = [];
const montadas: (() => void)[] = [];

beforeEach(() => {
  posts = [];
  respostas = {};
  avisos.length = 0;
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

type DoAssunto = Parameters<typeof FaixaDeAcordar>[0]['assunto'];
const faixa = (a: DoAssunto, extra: Partial<Parameters<typeof FaixaDeAcordar>[0]> = {}) => <FaixaDeAcordar id="a1" assunto={a} avisarAcao={(r) => avisos.push(r.mensagem)} recarregar={nada} {...extra} />;

test('cada espera que se arma tem o botão; a tarefa em segundo plano (quem acorda é o Claude Code) não tem', async () => {
  const { div } = await montar(faixa({ esperas: [esperaDaTarefa, esperaDoCi, esperaDaRevisao], acordar: acordar() }));
  const linhas = [...div.querySelectorAll('[data-acordar-espera]')];
  expect(linhas.map((l) => l.getAttribute('data-acordar-espera'))).toEqual(['ci:acme/loja#12', 'revisao:acme/loja#12']);
  expect(textoDe(linhas[0])).toMatch(/^Esperando: CI do PR #12, há 8 min ?Acordar quando terminar$/);
  expect(botoes(div)).toEqual(['Acordar quando terminar', 'Acordar quando chegar', 'Desligar aqui']);
  // O botão diz o que o Quadro manda e o que ele não faz, e a faixa, quantas acordadas já foram hoje.
  expect(div.querySelector('[data-acordar-armar]')!.getAttribute('title')).toContain('mensagem de texto fixo');
  expect(textoDe(div.querySelector('[data-acordar-pe]'))).toBe('2 de 6 hoje. O Quadro manda uma mensagem de texto fixo; não aprova permissão, não responde pergunta e não troca de conta.');
  // Nada sai só por mostrar a faixa.
  expect(posts).toEqual([]);
});

test('armar manda só o tipo e o PR (repositório e número); cancelar manda a chave', async () => {
  const { div, render } = await montar(faixa({ esperas: [esperaDoCi], acordar: acordar() }));
  await clicar(div.querySelector('[data-acordar-armar]'));
  expect(posts).toEqual([{ url: '/api/assuntos/a1/acordar', corpo: { tipo: 'ci', repo: 'acme/loja', numero: 12 } }]);
  await render(faixa({ esperas: [esperaDoCi], acordar: acordar({ armadas: [{ ...armadaDoCi, rodadas: 1, segurada: 'o turno está andando: a acordada vai quando ele terminar' }] }) }));
  const linha = div.querySelector('[data-acordar-espera="ci:acme/loja#12"]')!;
  expect(linha.getAttribute('data-armada')).toBe('sim');
  expect(textoDe(linha)).toBe('Acorda quando o CI do PR #12 terminar (correção 1 de 2) · o turno está andando: a acordada vai quando ele terminarCancelar');
  await clicar(div.querySelector('[data-acordar-cancelar]'));
  expect(posts.at(-1)).toEqual({ url: '/api/assuntos/a1/acordar/desarmar', corpo: { chave: 'ci:acme/loja#12' } });
});

test('a recusa do servidor aparece na faixa; a simulada só descreve', async () => {
  respostas['/acordar'] = { ok: false, simulado: false, mensagem: 'O CI do PR #12 não está rodando agora: não há espera para armar.', passos: [] };
  const { div } = await montar(faixa({ esperas: [esperaDoCi], acordar: acordar() }));
  await clicar(div.querySelector('[data-acordar-armar]'));
  expect(textoDe(div.querySelector('.rt-erro'))).toBe('O CI do PR #12 não está rodando agora: não há espera para armar.');
  respostas['/acordar'] = { ok: true, simulado: true, mensagem: 'Simulação: nada foi armado.', passos: [] };
  await clicar(div.querySelector('[data-acordar-armar]'));
  expect(avisos).toEqual(['Simulação: nada foi armado.']);
});

test('o horário marcado e o CI entre duas rodadas aparecem como armadas, com "Cancelar"', async () => {
  const horario = { chave: 'horario', tipo: 'horario' as const, alvo: '21:00', quando: new Date(Date.now() + 3_600_000).toISOString(), armadaEm: EM };
  const { div } = await montar(faixa({ esperas: [], acordar: acordar({ armadas: [horario, { ...armadaDoCi, rodadas: 1 }] }) }));
  expect([...div.querySelectorAll('[data-acordar-espera]')].map(textoDe)).toEqual(['Acorda às 21:00Cancelar', 'Acorda quando o CI do PR #12 terminar (correção 1 de 2) · espera o CI do próximo commitCancelar']);
  await clicar(div.querySelector('[data-acordar-cancelar="horario"]'));
  expect(posts).toEqual([{ url: '/api/assuntos/a1/acordar/desarmar', corpo: { chave: 'horario' } }]);
});

test('o Quadro não acordou: o motivo em âmbar, com "Dispensar"; sem nada a dizer, a faixa não existe', async () => {
  const precisa: MotivoDoDono[] = [{ tipo: 'acordar', texto: 'o CI do PR #12 terminou (passou), e o Quadro não acordou a sessão: há um pedido de permissão esperando você', desde: EM }];
  const { div, render } = await montar(faixa({ esperas: [], precisa, acordar: acordar() }));
  const f = div.querySelector('[data-acordar]')!;
  expect(f.className).toContain('pede');
  expect(textoDe(f.querySelector('[data-acordar-aviso] b'))).toBe('O CI do PR #12 terminou (passou), e o Quadro não acordou a sessão: há um pedido de permissão esperando você.');
  await clicar(div.querySelector('[data-acordar-dispensar]'));
  expect(posts).toEqual([{ url: '/api/assuntos/a1/acordar/desarmar', corpo: { chave: 'aviso' } }]);
  // O cartão, a Lista e a faixa de andamento dizem o motivo curto.
  expect(resumoDoPrecisa(precisa, 0)).toBe('o Quadro não acordou');
  expect(motivoCurto({ aprovacoes: 0, precisa })).toBe('não acordou');
  // Sem espera que se arme, sem armada e sem aviso: nada na tela. Sem `acordar` (sessão de fora, conta API): também.
  await render(faixa({ esperas: [esperaDaTarefa], acordar: acordar() }));
  expect(div.querySelector('[data-acordar]')).toBeNull();
  await render(faixa({ esperas: [esperaDoCi] }));
  expect(div.querySelector('[data-acordar]')).toBeNull();
});

test('a chave por assunto: "Desligar aqui" e "Ligar de novo"; desligado, nenhuma espera oferece o botão', async () => {
  const { div, render } = await montar(faixa({ esperas: [esperaDoCi], acordar: acordar() }));
  await clicar(div.querySelector('[data-acordar-desligar]'));
  expect(posts).toEqual([{ url: '/api/assuntos/a1/acordar/ligar', corpo: { ligado: false } }]);
  await render(faixa({ esperas: [esperaDoCi], acordar: acordar({ ligado: false, desligadoAqui: true }) }));
  expect(acordaveis({ esperas: [esperaDoCi], acordar: acordar({ ligado: false, desligadoAqui: true }) })).toEqual([]);
  expect(botoes(div)).toEqual(['Ligar de novo']);
  expect(textoDe(div.querySelector('[data-acordar-desligado]'))).toContain('O acordar está desligado neste assunto');
  await clicar(div.querySelector('[data-acordar-ligar]'));
  expect(posts.at(-1)).toEqual({ url: '/api/assuntos/a1/acordar/ligar', corpo: { ligado: true } });
  // Desligado nas regras com uma acordada armada: ela fica à vista, parada, e só dá para cancelar.
  await render(faixa({ esperas: [esperaDoCi], acordar: acordar({ ligado: false, motivo: 'regras/acordar.yml não existe nesta máquina', armadas: [armadaDoCi] }) }));
  expect(textoDe(div.querySelector('[data-acordar-parado]'))).toContain('desligado nas regras desta máquina (regras/acordar.yml não existe nesta máquina)');
  expect(botoes(div)).toEqual(['Cancelar']);
});

test('com o terminal do cartão conduzindo, os botões ficam desligados, com o motivo', async () => {
  const { div } = await montar(faixa({ esperas: [esperaDoCi], acordar: acordar() }, { bloqueio: 'O terminal está conduzindo esta conversa.' }));
  const b = div.querySelector<HTMLButtonElement>('[data-acordar-armar]')!;
  expect(b.disabled).toBe(true);
  expect(b.title).toBe('O terminal está conduzindo esta conversa.');
});

test('"Acordar às HH:MM" nos Detalhes: manda só a hora; sem o acordar ligado, não aparece', async () => {
  const el = (a: AcordarDoAssunto | undefined) => <AcordarAs id="a1" acordar={a} avisarAcao={(r) => avisos.push(r.mensagem)} recarregar={nada} />;
  const { div, render } = await montar(el(acordar()));
  const campo = div.querySelector<HTMLInputElement>('[data-acordar-hora]')!;
  expect(div.querySelector<HTMLButtonElement>('[data-acordar-marcar]')!.disabled).toBe(true);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(campo, '21:00');
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => void div.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await esperar();
  expect(posts).toEqual([{ url: '/api/assuntos/a1/acordar', corpo: { tipo: 'horario', hora: '21:00' } }]);
  await render(el(acordar({ armadas: [{ chave: 'horario', tipo: 'horario', alvo: '21:00', quando: new Date().toISOString(), armadaEm: EM }] })));
  expect(textoDe(div.querySelector('.ac-marcado'))).toBe('Marcado: 21:00');
  expect(textoDe(div.querySelector('[data-acordar-marcar]'))).toBe('Trocar');
  await render(el(acordar({ ligado: false, desligadoAqui: true })));
  expect(div.querySelector('[data-acordar-as]')).toBeNull();
  await render(el(undefined));
  expect(div.querySelector('[data-acordar-as]')).toBeNull();
});

test('no fio, a acordada do Quadro não é fala da pessoa', () => {
  const doQuadro = { id: 'v1:2', pos: 0, em: EM, k: 'u', txt: 'O CI do PR #12 terminou: passou.', origem: 'quadro', cortado: false } as EventoFio;
  const doDono = { id: 'v1:1', pos: 0, em: EM, k: 'u', txt: 'siga', origem: 'humano', cortado: false } as EventoFio;
  expect(ehDoDono(doQuadro)).toBe(false);
  expect(ehDoDono(doDono)).toBe(true);
});
