import { expect, test } from 'vitest';
import type { Assunto, AssuntoDetalhe, ContaComUso, MaquinaInfo, Quadro } from '../../compartilhado/tipos.ts';
import { filtrarPorMaquina, idGlobal, juntarQuadros, maquinaDoCartao, partirId, prefixarDetalhe } from './quadro/juntar.ts';

const assunto = (id: string, extra: Partial<Assunto> = {}): Assunto =>
  ({ id, sessionId: id, titulo: id, pai: null, filhas: [], contaId: 'c1', contas: ['c1'], maquina: 'Notebook', ...extra }) as Assunto;
const conta = (id: string, nome: string, app = false): ContaComUso => ({ id, nome, sigla: nome.slice(0, 2), cor: 'azul', pasta: `/p/${id}`, app, uso: null });
const quadro = (maquina: string, assuntos: Assunto[], contas: ContaComUso[], maquinas?: MaquinaInfo[]): Quadro => ({
  geradoEm: '2026-11-26T10:00:00.000Z',
  simular: false,
  maquina,
  contas,
  assuntos,
  ocultos: { headless: 1, antigas: 2, arquivadas: 5 },
  fechados: 3,
  dias: 14,
  varredura: { total: 1, lidos: 1, concluida: true },
  ...(maquinas ? { maquinas } : {}),
});
const maquina = (id: string, nome: string, estado: MaquinaInfo['estado'], q: Quadro | null): MaquinaInfo => ({ id, nome, local: id === 'local', estado, vistoEm: null, host: id === 'local' ? null : id, motivo: null, quadro: q });

test('o id de um assunto de outra máquina leva a máquina na frente, e volta', () => {
  expect(idGlobal(null, 'abc')).toBe('abc');
  expect(idGlobal('local', 'abc')).toBe('abc');
  expect(idGlobal('servidor', 'abc')).toBe('servidor:abc');
  expect(partirId('abc')).toEqual({ maquina: null, id: 'abc' });
  expect(partirId('servidor:abc')).toEqual({ maquina: 'servidor', id: 'abc' });
});

test('juntar os quadros: ids, pai, filhas e contas da outra máquina ganham o prefixo, e máquina fora do ar fica marcada', () => {
  const daReserva = quadro('Reserva', [assunto('v1', { maquina: 'Reserva', filhas: ['v2'], contaId: 'app' }), assunto('v2', { maquina: 'Reserva', pai: 'v1' })], [conta('app', 'App do Claude', true), conta('c1', 'Conta Reserva')]);
  // O Servidor ainda roda um Quadro de antes do filtro das arquivadas: o quadro dele vem sem essa contagem.
  const doServidor = { ...quadro('Servidor', [assunto('g1', { maquina: 'Servidor' })], [conta('c1', 'Conta Servidor')]), ocultos: { headless: 1, antigas: 2 } as Quadro['ocultos'] };
  const junto = juntarQuadros(
    quadro('Notebook', [assunto('m1')], [conta('c1', 'Conta Notebook')], [maquina('local', 'Notebook', 'ligada', null), maquina('reserva', 'Reserva', 'ligada', daReserva), maquina('servidor', 'Servidor', 'fora do ar', doServidor), maquina('nova', 'Nova', 'fora do ar', null)]),
  );
  expect(junto.assuntos.map((a) => [a.id, a.sessionId, a.pai, a.filhas, a.contaId, a.maquinaId, a.maquina])).toEqual([
    ['m1', 'm1', null, [], 'c1', 'local', 'Notebook'],
    ['reserva:v1', 'v1', null, ['reserva:v2'], 'reserva:app', 'reserva', 'Reserva'],
    ['reserva:v2', 'v2', 'reserva:v1', [], 'reserva:c1', 'reserva', 'Reserva'],
    ['servidor:g1', 'g1', null, [], 'servidor:c1', 'servidor', 'Servidor (fora do ar)'],
  ]);
  expect(junto.assuntos.map((a) => Boolean(a.foraDoAr))).toEqual([false, false, false, true]);
  expect(junto.contas.map((c) => [c.id, c.nome])).toEqual([['c1', 'Conta Notebook'], ['reserva:app', 'App do Claude · Reserva'], ['reserva:c1', 'Conta Reserva · Reserva'], ['servidor:c1', 'Conta Servidor · Servidor']]);
  expect(junto.ocultos).toEqual({ headless: 3, antigas: 6, arquivadas: 10 });
  expect(junto.fechados).toBe(9);
  expect(filtrarPorMaquina(junto, 'reserva').assuntos.map((a) => a.id)).toEqual(['reserva:v1', 'reserva:v2']);
  expect(filtrarPorMaquina(junto, 'local').assuntos.map((a) => a.id)).toEqual(['m1']);
  // Sem máquinas pareadas, o quadro passa como veio.
  const sozinho = quadro('Notebook', [assunto('m1')], [conta('c1', 'Conta Notebook')]);
  expect(juntarQuadros(sozinho)).toBe(sozinho);
});

test('o assunto que passou para outra máquina aparece uma vez só: some de quem passou quando o novo dono está no quadro', () => {
  const passado = { situacao: 'passado' as const, maquina: 'Reserva', em: '2026-11-26T10:00:00.000Z' };
  const comDono = juntarQuadros(quadro('Notebook', [assunto('s1', { maquina: 'Reserva', passagem: passado })], [], [maquina('local', 'Notebook', 'ligada', null), maquina('reserva', 'Reserva', 'ligada', quadro('Reserva', [assunto('s1', { maquina: 'Reserva' })], []))]));
  expect(comDono.assuntos.map((a) => a.id)).toEqual(['reserva:s1']);
  // Sem o quadro do novo dono (máquina que ainda não respondeu), fica o de quem passou, só para leitura.
  const semDono = juntarQuadros(quadro('Notebook', [assunto('s1', { maquina: 'Reserva', passagem: passado })], [], [maquina('local', 'Notebook', 'ligada', null), maquina('reserva', 'Reserva', 'fora do ar', quadro('Reserva', [], []))]));
  expect(semDono.assuntos.map((a) => a.id)).toEqual(['s1']);
});

test('a máquina dos eventos ao vivo do cartão aberto: a do prefixo; o assunto daqui não tem nenhuma', () => {
  expect(maquinaDoCartao(null)).toBeNull();
  expect(maquinaDoCartao('abc')).toBeNull();
  expect(maquinaDoCartao('servidor:abc')).toBe('servidor');
});

test('o detalhe de um assunto de outra máquina volta com os ids do quadro', () => {
  const d = { assunto: assunto('v2', { pai: 'v1' }), raiz: assunto('v1', { filhas: ['v2'] }), familia: [assunto('v1', { filhas: ['v2'] }), assunto('v2', { pai: 'v1' })], prs: [{ sessoes: ['v2'] }] } as unknown as AssuntoDetalhe;
  const p = prefixarDetalhe('reserva', d);
  expect([p.assunto.id, p.assunto.pai, p.raiz.id, p.raiz.filhas, p.familia.map((a) => a.id), p.prs[0]!.sessoes]).toEqual(['reserva:v2', 'reserva:v1', 'reserva:v1', ['reserva:v2'], ['reserva:v1', 'reserva:v2'], ['reserva:v2']]);
  // A conta continua com o id que a máquina dela conhece: é o que as ações mandam de volta.
  expect(p.assunto.contaId).toBe('c1');
  expect(prefixarDetalhe(null, d)).toBe(d);
});

test('cor do grupo no quadro juntado: vale a deste servidor, pela chave; a que vem de outra máquina é ignorada', () => {
  const daReserva: Quadro = { ...quadro('Reserva', [assunto('v1')], []), coresDosGrupos: { 'acme/loja': 'rosa', 'acme/so-na-reserva': 'azul' } };
  const maquinas = [maquina('local', 'Notebook', 'ligada', null), maquina('reserva', 'Reserva', 'ligada', daReserva)];
  const junto = juntarQuadros({ ...quadro('Notebook', [assunto('m1')], [], maquinas), coresDosGrupos: { 'acme/loja': 'verde' } });
  expect(junto.assuntos.map((a) => a.id)).toEqual(['m1', 'reserva:v1']);
  expect(junto.coresDosGrupos).toEqual({ 'acme/loja': 'verde' });
  expect(filtrarPorMaquina(junto, 'reserva').coresDosGrupos).toEqual({ 'acme/loja': 'verde' });
  // Sem cor nenhuma aqui, o quadro juntado não herda a da outra máquina.
  expect(juntarQuadros(quadro('Notebook', [assunto('m1')], [], maquinas)).coresDosGrupos ?? {}).toEqual({});
});
