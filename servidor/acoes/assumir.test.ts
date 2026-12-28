// As regras de "Continuar aqui", sem aplicação nem processo: o que recusa, o que oferece "Continuar em outra conta" e
// quando a conversa está em uso. Tudo sintético.

import { expect, test } from 'vitest';
import type { Conta } from '../../compartilhado/tipos.ts';
import type { LeituraProcessos } from '../processos.ts';
import { conferirAssumir, intrusoNaAssumida, PARADA_PARA_ASSUMIR_MS, retomadaPorForaNaViva, usoQueImpedeAssumir, type EntradaAssumir } from './assumir.ts';

const ID = '9963a189-c0d2-4018-b6c2-ebe6e5e46dbd';
const conta = (extra: Partial<Conta> = {}): Conta => ({ id: 'pessoal', nome: 'Pessoal', sigla: 'Pe', cor: 'a', pasta: '/contas/pessoal', ...extra }) as Conta;
const entrada = (extra: Partial<EntradaAssumir> = {}): EntradaAssumir => ({
  doQuadro: false,
  sessao: { sessionId: ID, arquivo: `/contas/pessoal/projects/-repo/${ID}.jsonl`, pastaProjeto: '-repo' },
  passagem: null,
  conta: conta(),
  pasta: '/repo',
  pastaExiste: true,
  ...extra,
});
const leitura = (processos: LeituraProcessos['processos'] = [], confiavel = true): LeituraProcessos => ({ processos, confiavel });
const AGORA = Date.parse('2026-12-11T15:00:00.000Z');

test('a conversa de fora, com transcrição, conta e pasta, pode ser assumida, e leva a pasta de retomada e a conta', () => {
  expect(conferirAssumir(entrada())).toEqual({ pode: true, pasta: '/repo', conta: conta() });
});

test('recusa com o motivo: já é do Quadro, sem transcrição, em passagem, id estranho, conta fora da lista e pasta que não existe', () => {
  const motivo = (e: Partial<EntradaAssumir>) => {
    const r = conferirAssumir(entrada(e));
    return r.pode ? null : r.motivo;
  };
  expect(motivo({ doQuadro: true })).toMatch(/já é conduzida pelo Quadro/);
  expect(motivo({ sessao: null })).toMatch(/ainda não começou/);
  expect(motivo({ passagem: 'Este assunto está passando para a máquina Servidor.' })).toBe('Este assunto está passando para a máquina Servidor.');
  expect(motivo({ sessao: { sessionId: 'abc', arquivo: '/x/abc.jsonl', pastaProjeto: '-repo' } })).toMatch(/não tem um id/);
  expect(motivo({ sessao: { sessionId: ID, arquivo: `/x/outro-${ID}.jsonl`, pastaProjeto: '-repo' } })).toMatch(/não tem um id/);
  expect(motivo({ sessao: { sessionId: ID, arquivo: `/x/${ID}.jsonl`, pastaProjeto: '..' } })).toMatch(/pasta da transcrição/);
  expect(motivo({ conta: undefined })).toMatch(/não está mais na lista/);
  expect(motivo({ conta: conta({ id: 'api-1', nome: 'API', api: true }) })).toMatch(/conta API/);
  expect(motivo({ pastaExiste: false })).toBe('A pasta de onde retomar esta conversa não existe nesta máquina (/repo). Sem ela, o Quadro não tem como reabrir a sessão.');
  expect(motivo({ pasta: null, pastaExiste: false })).toMatch(/não existe nesta máquina\./);
});

test('a conta padrão (~/.claude) se assume no lugar, como as outras', () => {
  const padrao = conta({ id: 'padrao', nome: 'Padrão', app: true });
  expect(conferirAssumir(entrada({ conta: padrao }))).toEqual({ pode: true, pasta: '/repo', conta: padrao });
});

test('em uso: o ps que não respondeu, o processo com a sessão e a transcrição gravada há menos de 2 minutos', () => {
  const parada = AGORA - PARADA_PARA_ASSUMIR_MS - 1000;
  // Livre: nenhum processo com ela e a transcrição parada há mais de 2 minutos.
  expect(usoQueImpedeAssumir({ sessionId: ID, leitura: leitura(), mtimeMs: parada, agora: AGORA })).toBeNull();
  // Outro processo, de outra conversa, não é uso desta.
  expect(usoQueImpedeAssumir({ sessionId: ID, leitura: leitura([{ pid: 7, sessionId: 'outra', cwd: '/x', headless: false }]), mtimeMs: parada, agora: AGORA })).toBeNull();
  // "Não sei" não é "livre".
  expect(usoQueImpedeAssumir({ sessionId: ID, leitura: leitura([], false), mtimeMs: parada, agora: AGORA })).toMatch(/ps não respondeu/);
  expect(usoQueImpedeAssumir({ sessionId: ID, leitura: leitura(), mtimeMs: null, agora: AGORA })).toMatch(/data da transcrição/);
  // Outro programa no meio de um turno (`claude -p --resume`), e a conversa aberta com tela.
  const semTela = usoQueImpedeAssumir({ sessionId: ID, leitura: leitura([{ pid: 4242, sessionId: ID, cwd: '/repo', headless: true }]), mtimeMs: parada, agora: AGORA });
  expect(semTela).toMatch(/processo 4242/);
  expect(semTela).toMatch(/outro programa no meio de um turno/);
  expect(usoQueImpedeAssumir({ sessionId: ID, leitura: leitura([{ pid: 9, sessionId: ID, cwd: '/repo', headless: false }]), mtimeMs: parada, agora: AGORA })).toMatch(/app do Claude ou num terminal/);
  // Gravada há 30 s: faltam 90 s. No limite exato dos 2 minutos, já pode.
  expect(usoQueImpedeAssumir({ sessionId: ID, leitura: leitura(), mtimeMs: AGORA - 30_000, agora: AGORA })).toMatch(/menos de 2 minutos.*Tente de novo em 90 s\./);
  expect(usoQueImpedeAssumir({ sessionId: ID, leitura: leitura(), mtimeMs: AGORA - PARADA_PARA_ASSUMIR_MS, agora: AGORA })).toBeNull();
  // Data no futuro (relógio torto): não é "parada".
  expect(usoQueImpedeAssumir({ sessionId: ID, leitura: leitura(), mtimeMs: AGORA + 60_000, agora: AGORA })).toMatch(/Tente de novo em 120 s\./);
});

test('depois de assumida e viva no Quadro: um processo com a sessão é o do Quadro; dois, alguém retomou por fora', () => {
  const p = (pid: number, sessionId: string | null = ID) => ({ pid, sessionId, cwd: '/repo', headless: true });
  expect(intrusoNaAssumida({ sessionId: ID, leitura: leitura([p(10)]) })).toBeNull();
  expect(intrusoNaAssumida({ sessionId: ID, leitura: leitura([p(10), p(11, 'outra')]) })).toBeNull();
  expect(intrusoNaAssumida({ sessionId: ID, leitura: leitura([p(10), p(11)]) })).toMatch(/processos 10 e 11/);
  expect(intrusoNaAssumida({ sessionId: ID, leitura: leitura([], false) })).toMatch(/ps não respondeu/);
  // O que a passada olha para o Quadro sair da frente: dois processos com a mesma conversa.
  expect(retomadaPorForaNaViva({ sessionId: ID, processos: [p(10)] })).toBe(false);
  expect(retomadaPorForaNaViva({ sessionId: ID, processos: [p(10), p(11, 'outra'), p(12, null)] })).toBe(false);
  expect(retomadaPorForaNaViva({ sessionId: ID, processos: [p(10), p(11)] })).toBe(true);
});

test('"Continuar aqui" numa conta escolhida: a conversa vai de uma conta para outra, a padrão inclusive, e a recusa diz por que não', () => {
  const app = conta({ id: 'padrao', nome: 'Padrão', app: true, pasta: '/home/.claude' });
  const trabalho = conta({ id: 'trabalho', nome: 'Trabalho', pasta: '/contas/trabalho' });
  const para = (c: Conta | undefined) => ({ destino: { pedido: true as const, conta: c } });
  // Da conta padrão para outra: segue na conta escolhida, e diz de onde copiar.
  expect(conferirAssumir(entrada({ conta: app, ...para(trabalho) }))).toEqual({ pode: true, pasta: '/repo', conta: trabalho, copiarDe: app });
  // Entre outras duas, e para a padrão, também.
  expect(conferirAssumir(entrada({ ...para(app) }))).toMatchObject({ pode: true, conta: app, copiarDe: conta() });
  expect(conferirAssumir(entrada({ ...para(trabalho) }))).toMatchObject({ pode: true, conta: trabalho, copiarDe: conta() });
  // A mesma conta: é o caso de sempre, no lugar, sem cópia.
  expect(conferirAssumir(entrada({ ...para(conta()) }))).toEqual({ pode: true, pasta: '/repo', conta: conta() });
  expect(conferirAssumir(entrada({ conta: app, ...para(app) }))).toEqual({ pode: true, pasta: '/repo', conta: app });
  const motivo = (e: Partial<EntradaAssumir>) => {
    const r = conferirAssumir(entrada(e));
    return r.pode ? null : r.motivo;
  };
  expect(motivo({ conta: app, ...para(undefined) })).toMatch(/conta escolhida não está na lista/);
  expect(motivo({ conta: app, ...para(conta({ id: 'api-1', nome: 'API', api: true })) })).toMatch(/conta API/);
  expect(motivo({ conta: conta({ id: 'api-1', nome: 'API', api: true }), ...para(trabalho) })).toMatch(/conta API/);
  expect(motivo({ conta: app, pastaExiste: false, ...para(trabalho) })).toMatch(/não existe nesta máquina/);
  // As recusas de antes da conta continuam na frente: já é do Quadro, sem transcrição, em passagem.
  expect(motivo({ doQuadro: true, ...para(trabalho) })).toMatch(/já é conduzida pelo Quadro/);
  expect(motivo({ sessao: null, ...para(trabalho) })).toMatch(/ainda não começou/);
  expect(motivo({ passagem: 'Este assunto está passando para a máquina Servidor.', ...para(trabalho) })).toMatch(/passando/);
});
