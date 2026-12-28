// Os itens da paleta, sem DOM: cada tipo (assunto, tela, máquina e ação) aparece, com o que a busca lê e o que o Enter
// faz; as ações do "assunto atual" dizem por que não valem quando não há assunto aberto.

import { expect, test } from 'vitest';
import type { Assunto } from '../../../compartilhado/tipos.ts';
import { buscar } from './busca.ts';
import { iniciais, montarItens, type EntradaDaPaleta } from './itens.ts';

const assunto = (id: string, mais: Partial<Assunto> = {}): Assunto =>
  ({ id, sessionId: id, titulo: `Assunto ${id}`, estado: 'parada', processo: false, aprovacoes: 0, contaId: 'pessoal', contas: ['pessoal'], repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' }, maquina: 'Notebook', pai: null, filhas: [], prs: { total: 0, mergeados: 0 }, ultimaData: '2026-12-02T10:00:00.000Z', quadro: false, ...mais }) as unknown as Assunto;

const LOGIN = assunto('login', { titulo: 'Arrumar o login', quadro: true, issue: { repo: 'acme/loja', numero: 7 } as Assunto['issue'] });
const PAGAR = assunto('servidor:pagar', { titulo: 'Pagamento por Pix', maquina: 'Servidor', maquinaId: 'servidor', contaId: 'estudos', estado: 'esperando' });

const ENTRADA: EntradaDaPaleta = {
  assuntos: [LOGIN, PAGAR],
  contas: [
    { id: 'pessoal', nome: 'Pessoal' },
    { id: 'estudos', nome: 'Estudos' },
  ],
  maquinas: [
    { id: 'local', nome: 'Notebook', local: true, estado: 'ligada' },
    { id: 'servidor', nome: 'Servidor', local: false, estado: 'ligada' },
    { id: 'reserva', nome: 'Reserva', local: false, estado: 'fora do ar' },
  ],
  atual: null,
};

const achar = (e: EntradaDaPaleta, q: string) => buscar(montarItens(e), q);

test('acha cada tipo: assunto pelo título, issue, máquina e conta; tela; máquina; ação', () => {
  expect(achar(ENTRADA, 'login')[0]).toMatchObject({ tipo: 'assunto', acao: { tipo: 'assunto', id: 'login' } });
  // O assunto pela issue, pela máquina e pela conta.
  expect(achar(ENTRADA, 'loja#7').find((i) => i.tipo === 'assunto')?.chave).toBe('assunto:login');
  expect(achar(ENTRADA, 'pix servidor estudos').find((i) => i.tipo === 'assunto')?.chave).toBe('assunto:servidor:pagar');
  expect(montarItens(ENTRADA).find((i) => i.chave === 'assunto:servidor:pagar')?.detalhe).toContain('Precisa de você');

  expect(achar(ENTRADA, 'issues e prs')[0]).toMatchObject({ tipo: 'aba', acao: { tipo: 'aba', aba: 'issues' } });
  expect(achar(ENTRADA, 'servidor').find((i) => i.tipo === 'maquina')).toMatchObject({ acao: { tipo: 'maquina', maquina: 'servidor' } });
  expect(achar(ENTRADA, 'novo assunto')[0]).toMatchObject({ tipo: 'acao', acao: { tipo: 'novo-assunto' } });
});

test('as ações: por máquina, e as do assunto atual', () => {
  const itens = montarItens(ENTRADA);
  const acoes = itens.filter((i) => i.tipo === 'acao');
  const de = (tipo: string) => acoes.filter((i) => i.acao.tipo === tipo);
  expect(de('atualizar').map((i) => [i.titulo, i.indisponivel ?? null])).toEqual([
    ['Atualizar o Quadro do Notebook', null],
    ['Atualizar o Quadro do Servidor', null],
    ['Atualizar o Quadro do Reserva', 'Reserva está fora do ar'],
  ]);
  // Sem assunto aberto, as três do assunto atual aparecem com o motivo.
  for (const t of ['passar', 'conta', 'plano']) expect(de(t)[0]?.indisponivel).toBe('Abra um assunto antes (clique num cartão)');
  expect(achar(ENTRADA, 'atualizar quadro servidor')[0]?.acao).toEqual({ tipo: 'atualizar', maquina: 'servidor', nome: 'Servidor' });
});

test('com um assunto aberto: Passar, Continuar em outra conta e Modo Planejar valem para ele', () => {
  const comLogin = montarItens({ ...ENTRADA, atual: LOGIN });
  const passar = comLogin.find((i) => i.acao.tipo === 'passar')!;
  expect(passar).toMatchObject({ titulo: 'Passar o assunto atual', acao: { tipo: 'passar', id: 'login' } });
  expect(passar.indisponivel).toBeUndefined();
  expect(passar.detalhe).toContain('Arrumar o login');
  expect(comLogin.find((i) => i.acao.tipo === 'conta')?.acao).toEqual({ tipo: 'conta', id: 'login' });
  expect(comLogin.find((i) => i.acao.tipo === 'plano')?.acao).toEqual({ tipo: 'plano', id: 'login' });
  // Assunto sem sessão do Quadro: dá para continuar em outra conta, mas não para passar nem pedir plano.
  const semSessao = montarItens({ ...ENTRADA, atual: PAGAR });
  expect(semSessao.find((i) => i.acao.tipo === 'passar')?.indisponivel).toBe('Só assunto com sessão aberta pelo Quadro');
  expect(semSessao.find((i) => i.acao.tipo === 'plano')?.indisponivel).toBe('Só assunto com sessão aberta pelo Quadro');
  expect(semSessao.find((i) => i.acao.tipo === 'conta')?.indisponivel).toBeUndefined();
});

test('a lista inicial tem as telas, as ações e quem espera você', () => {
  const ini = iniciais(montarItens(ENTRADA));
  expect(ini[0]?.acao).toEqual({ tipo: 'novo-assunto' });
  expect(ini.some((i) => i.chave === 'assunto:servidor:pagar')).toBe(true);
  expect(ini.some((i) => i.chave === 'assunto:login')).toBe(false);
  expect(ini.filter((i) => i.tipo === 'aba')).toHaveLength(7);
});
