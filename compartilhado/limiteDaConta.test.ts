import { describe, expect, test } from 'vitest';
import {
  fimDoLimite,
  lerLimiteGravado,
  limiteDoCorte,
  limitePedeODono,
  motivoDoLimite,
  rotuloDaEspera,
  textoDoLimite,
  type LimiteGravado,
} from './limiteDaConta.ts';
import { linhaDoMotivo } from './precisa.ts';

// Sexta, 11 de dezembro, 12:00 no fuso dos testes (UTC-3).
const AGORA = Date.parse('2026-12-11T15:00:00.000Z');
const ZERA = '2026-12-11T17:20:00.000Z'; // 14:20
const CORTE: LimiteGravado = { conta: 'trabalho', ate: ZERA, janela: '5h', em: '2026-12-11T14:50:00.000Z' };

describe('o turno cortado', () => {
  test('até a hora de zerar é "cortado"; depois, "zerou"; em outra conta, nada', () => {
    expect(limiteDoCorte(CORTE, { contaAtual: 'trabalho', nome: 'Trabalho', agora: AGORA })).toEqual({ fase: 'cortado', contaId: 'trabalho', conta: 'Trabalho', janela: '5h', ate: ZERA, desde: CORTE.em, esperando: false });
    expect(limiteDoCorte(CORTE, { contaAtual: 'trabalho', nome: 'Trabalho', agora: Date.parse(ZERA) })).toMatchObject({ fase: 'zerou', esperando: false });
    expect(limiteDoCorte(CORTE, { contaAtual: 'pessoal', nome: 'Pessoal', agora: AGORA })).toBeNull();
  });

  test('"Esperar até" vale só enquanto a janela não zera', () => {
    const esperando = { ...CORTE, esperar: true };
    expect(limiteDoCorte(esperando, { contaAtual: 'trabalho', nome: 'Trabalho', agora: AGORA })).toMatchObject({ fase: 'cortado', esperando: true });
    expect(limiteDoCorte(esperando, { contaAtual: 'trabalho', nome: 'Trabalho', agora: Date.parse(ZERA) + 1 })).toMatchObject({ fase: 'zerou', esperando: false });
  });

  test('sem a hora: a janela de 5 h volta em até 5 h do corte; nas outras, não sei', () => {
    const semHora = { ...CORTE, ate: null };
    expect(fimDoLimite(semHora)).toBe(Date.parse(CORTE.em) + 5 * 3_600_000);
    expect(limiteDoCorte(semHora, { contaAtual: 'trabalho', nome: 'Trabalho', agora: AGORA })).toMatchObject({ fase: 'cortado', ate: null });
    expect(limiteDoCorte(semHora, { contaAtual: 'trabalho', nome: 'Trabalho', agora: Date.parse(CORTE.em) + 5 * 3_600_000 })).toMatchObject({ fase: 'zerou' });
    expect(fimDoLimite({ ...semHora, janela: '7d' })).toBeNull();
    expect(limiteDoCorte({ ...semHora, janela: 'outra' }, { contaAtual: 'trabalho', nome: 'Trabalho', agora: AGORA + 30 * 24 * 3_600_000 })).toMatchObject({ fase: 'cortado' });
  });
});

describe('as frases', () => {
  const base = { conta: 'Trabalho', ate: ZERA, esperando: false };
  test('cada fase diz a sua', () => {
    expect(textoDoLimite({ ...base, fase: 'cortado' }, AGORA)).toBe('Sem limite na conta Trabalho até 14:20');
    expect(textoDoLimite({ ...base, fase: 'cortado', esperando: true }, AGORA)).toBe('Esperando o limite da conta Trabalho voltar às 14:20');
    expect(textoDoLimite({ ...base, fase: 'zerou' }, AGORA)).toBe('O limite da conta Trabalho voltou às 14:20: dá para continuar');
  });

  test('sem a hora, a frase diz que não sabe; em outro dia, diz o dia', () => {
    expect(textoDoLimite({ ...base, fase: 'cortado', ate: null }, AGORA)).toBe('Sem limite na conta Trabalho (o Claude Code não disse até quando)');
    expect(textoDoLimite({ ...base, fase: 'cortado', ate: null, esperando: true }, AGORA)).toBe('Esperando o limite da conta Trabalho voltar');
    expect(textoDoLimite({ ...base, fase: 'zerou', ate: null }, AGORA)).toContain('já deve ter voltado');
    expect(textoDoLimite({ ...base, fase: 'cortado', ate: '2026-12-14T13:00:00.000Z' }, AGORA)).toBe('Sem limite na conta Trabalho até seg 14/12 10:00');
  });

  test('o motivo de "Precisa de você" e a linha dele', () => {
    const m = motivoDoLimite({ ...base, fase: 'cortado', desde: CORTE.em }, AGORA);
    expect(m).toEqual({ tipo: 'limite', texto: 'sem limite na conta Trabalho até 14:20', desde: CORTE.em });
    expect(linhaDoMotivo(m)).toBe('Sem limite na conta Trabalho até 14:20');
    expect(motivoDoLimite({ ...base, fase: 'zerou', desde: CORTE.em }, AGORA).texto).toBe('o limite da conta Trabalho voltou às 14:20: dá para continuar');
  });

  test('quem pede a pessoa: o cortado sem espera e o que zerou', () => {
    expect(limitePedeODono({ fase: 'cortado', esperando: false })).toBe(true);
    expect(limitePedeODono({ fase: 'cortado', esperando: true })).toBe(false);
    expect(limitePedeODono({ fase: 'zerou', esperando: false })).toBe(true);
  });

  test('o rótulo do botão de esperar', () => {
    expect(rotuloDaEspera({ ate: ZERA }, AGORA)).toBe('Esperar até 14:20');
    expect(rotuloDaEspera({ ate: null }, AGORA)).toBe('Esperar o limite voltar');
  });
});

test('o corte gravado é conferido: o que veio torto fica de fora', () => {
  expect(lerLimiteGravado(CORTE)).toEqual(CORTE);
  expect(lerLimiteGravado({ ...CORTE, esperar: true })).toEqual({ ...CORTE, esperar: true });
  expect(lerLimiteGravado({ ...CORTE, janela: 'mensal', ate: 'amanhã', esperar: 'sim' })).toEqual({ conta: 'trabalho', ate: null, janela: 'outra', em: CORTE.em });
  for (const ruim of [null, undefined, 'x', {}, { conta: 'trabalho' }, { conta: '', em: CORTE.em }, { conta: 'trabalho', em: 'ontem' }, { conta: 7, em: CORTE.em }]) expect(lerLimiteGravado(ruim)).toBeNull();
});
