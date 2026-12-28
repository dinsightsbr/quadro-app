import { expect, test } from 'vitest';
import { ehFalaDeLimite, ehResultadoDeLimite, ehTextoDeLimite, eventoDeLimite, PREFIXOS_DE_LIMITE } from './limite.ts';
import { PREFIXOS_DE_LIMITE_DO_SDK } from './sdk.ts';

const ZERA = Date.parse('2026-12-11T17:20:00.000Z') / 1000;

test('o rate_limit_event rejeitado da janela de 5 h diz a janela e a hora de zerar', () => {
  const e = eventoDeLimite({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour', resetsAt: ZERA, utilization: 1 } });
  expect(e).toEqual({ situacao: 'cortado', janela: '5h', zeraEm: '2026-12-11T17:20:00.000Z' });
});

test('a semana (geral ou de um modelo) e o resto', () => {
  expect(eventoDeLimite({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'seven_day_opus', resetsAt: ZERA } })).toMatchObject({ situacao: 'cortado', janela: '7d' });
  expect(eventoDeLimite({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'overage' } })).toEqual({ situacao: 'cortado', janela: 'outra', zeraEm: null });
  expect(eventoDeLimite({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', rateLimitType: 'five_hour', resetsAt: ZERA } })).toMatchObject({ situacao: 'aviso', janela: '5h' });
  expect(eventoDeLimite({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } })).toEqual({ situacao: 'livre', janela: 'outra', zeraEm: null });
});

test('o que não é evento de limite, ou veio torto, não vira nada', () => {
  expect(eventoDeLimite({ type: 'assistant', rate_limit_info: { status: 'rejected' } })).toBeNull();
  expect(eventoDeLimite({ type: 'rate_limit_event' })).toBeNull();
  expect(eventoDeLimite({ type: 'rate_limit_event', rate_limit_info: 'rejected' })).toBeNull();
  expect(eventoDeLimite({ type: 'rate_limit_event', rate_limit_info: { status: 'outra-coisa' } })).toBeNull();
  // Hora absurda (milissegundos no lugar de segundos, zero, texto): fica "não sei".
  for (const resetsAt of [0, -5, ZERA * 1000, '15:00', Number.NaN]) {
    expect(eventoDeLimite({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour', resetsAt } })).toMatchObject({ situacao: 'cortado', zeraEm: null });
  }
});

test('a fala e o resultado do turno cortado pelo limite', () => {
  expect(ehFalaDeLimite({ type: 'assistant', error: 'rate_limit', parent_tool_use_id: null, message: { content: [] } })).toBe(true);
  expect(ehFalaDeLimite({ type: 'assistant', error: 'overloaded', parent_tool_use_id: null })).toBe(false);
  // O erro de limite de um subagente não é o corte do turno da pessoa.
  expect(ehFalaDeLimite({ type: 'assistant', error: 'rate_limit', parent_tool_use_id: 'toolu_1' })).toBe(false);
  expect(ehResultadoDeLimite({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your session limit · resets 3pm" })).toBe(true);
  expect(ehResultadoDeLimite({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ["You've reached your weekly limit"] })).toBe(true);
  expect(ehResultadoDeLimite({ type: 'result', subtype: 'success', is_error: true, result: 'API Error: 500' })).toBe(false);
  expect(ehResultadoDeLimite({ type: 'result', subtype: 'success', is_error: false, result: 'pronto' })).toBe(false);
  expect(ehTextoDeLimite(undefined)).toBe(false);
});

test('os prefixos do Quadro cobrem os do SDK instalado (se o SDK ganhar um, este teste avisa)', () => {
  expect(PREFIXOS_DE_LIMITE_DO_SDK.length).toBeGreaterThan(0);
  for (const p of PREFIXOS_DE_LIMITE_DO_SDK) {
    // "Fable 5 requires usage credits" é recusa de modelo, não o limite da conta: fica de fora de propósito.
    if (p.startsWith('Fable')) continue;
    expect(PREFIXOS_DE_LIMITE.some((meu) => p.startsWith(meu)), p).toBe(true);
  }
});
