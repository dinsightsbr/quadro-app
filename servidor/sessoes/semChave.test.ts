// A chave da conta API não chega ao fio: o que a sessão emite passa por `semChaveNaMensagem`, e o erro do processo, por
// `semToken`. Defesa a mais: o Claude Code já tira a chave do ambiente do que a sessão roda.

import { expect, test } from 'vitest';
import { chaveDoAmbiente, semSegredo } from '../contas/ambiente.ts';
import { semChaveNaMensagem } from './sdk.ts';

const CHAVE = 'sk-ant-api03-CHAVE-DE-TESTE-nao-e-de-verdade-0123456789';

test('a chave some de qualquer texto da mensagem, por mais fundo que esteja', () => {
  const m = {
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: `PATH=/usr/bin\nANTHROPIC_API_KEY=${CHAVE}\nHOME=/home/x` }] }] },
    extra: { [`campo-${CHAVE}`]: [CHAVE, 7, null, { outro: `antes ${CHAVE} depois` }] },
  };
  const limpa = semChaveNaMensagem(m, CHAVE);
  const texto = JSON.stringify(limpa);
  expect(texto).not.toContain('CHAVE-DE-TESTE');
  expect(texto).toContain('ANTHROPIC_API_KEY=[chave]');
  expect(texto).toContain('antes [chave] depois');
  expect(limpa.message.content[0]!.content[0]!.text).toBe('PATH=/usr/bin\nANTHROPIC_API_KEY=[chave]\nHOME=/home/x');
  // A mensagem original não é mexida.
  expect(JSON.stringify(m)).toContain(CHAVE);
});

test('sem a chave no texto (ou sem chave na sessão), a mensagem volta a mesma', () => {
  const m = { type: 'assistant', message: { content: [{ type: 'text', text: 'Feito.' }] } };
  expect(semChaveNaMensagem(m, CHAVE)).toBe(m);
  expect(semChaveNaMensagem(m, null)).toBe(m);
  const comChave = { texto: CHAVE };
  expect(semChaveNaMensagem(comChave, null)).toBe(comChave);
});

test('a entrada de um pedido de permissão também passa pelo filtro', () => {
  const entrada = { command: `curl -H "x-api-key: ${CHAVE}" https://exemplo.invalid` };
  expect(semChaveNaMensagem(entrada, CHAVE)).toEqual({ command: 'curl -H "x-api-key: [chave]" https://exemplo.invalid' });
});

test('o erro do processo sai sem a chave', () => {
  const env = { ANTHROPIC_API_KEY: CHAVE };
  expect(semSegredo(`401 invalid x-api-key ${CHAVE}`, env)).toBe('401 invalid x-api-key [chave]');
  expect(chaveDoAmbiente(env)).toBe(CHAVE);
  expect(chaveDoAmbiente({ PATH: '/usr/bin' })).toBeNull();
});
