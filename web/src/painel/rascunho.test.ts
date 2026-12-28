// @vitest-environment jsdom
// O rascunho do campo de mensagem e do objetivo do "Novo assunto": guardado por chave no navegador, com limite, e nunca
// derruba a tela.

import { beforeEach, expect, test } from 'vitest';
import { abertoComRascunho, anotarAberto, guardarRascunho, lerRascunho, limparRascunho, MAX_CARACTERES, MAX_RASCUNHOS, PREFIXO, VALIDADE_MS } from './rascunho.ts';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

test('guarda por chave, lê de volta e limpa', () => {
  guardarRascunho('a1', 'texto do assunto 1');
  guardarRascunho('a2', 'texto do assunto 2');
  expect(lerRascunho('a1')).toBe('texto do assunto 1');
  expect(lerRascunho('a2')).toBe('texto do assunto 2');
  expect(lerRascunho('a3')).toBe('');
  limparRascunho('a1');
  expect(lerRascunho('a1')).toBe('');
  expect(lerRascunho('a2')).toBe('texto do assunto 2');
  // Texto vazio apaga: o campo esvaziado à mão não volta com o texto de antes.
  guardarRascunho('a2', '');
  expect(localStorage.getItem(`${PREFIXO}a2`)).toBeNull();
});

test('tem limite de tamanho por rascunho, de quantidade e de idade', () => {
  guardarRascunho('grande', 'x'.repeat(MAX_CARACTERES + 500));
  expect(lerRascunho('grande')).toHaveLength(MAX_CARACTERES);
  localStorage.clear();
  for (let i = 0; i < MAX_RASCUNHOS + 5; i += 1) guardarRascunho(`a${i}`, `t${i}`, 1_000 + i);
  const chaves = Object.keys(localStorage).filter((k) => k.startsWith(PREFIXO));
  expect(chaves).toHaveLength(MAX_RASCUNHOS);
  // Saíram os mais antigos; o mais novo ficou.
  expect(lerRascunho('a0', 2_000)).toBe('');
  expect(lerRascunho(`a${MAX_RASCUNHOS + 4}`, 2_000)).toBe(`t${MAX_RASCUNHOS + 4}`);
  // O vencido não volta e é apagado.
  guardarRascunho('velho', 'de outro mês', 0);
  expect(lerRascunho('velho', VALIDADE_MS + 1)).toBe('');
  expect(localStorage.getItem(`${PREFIXO}velho`)).toBeNull();
});

test('só mexe nas chaves do rascunho: o resto do armazém fica como está', () => {
  localStorage.setItem('quadro-filtros', '{"headless":false,"dias":14}');
  for (let i = 0; i < MAX_RASCUNHOS + 3; i += 1) guardarRascunho(`a${i}`, 't', i);
  expect(localStorage.getItem('quadro-filtros')).toBe('{"headless":false,"dias":14}');
});

test('lixo no armazém, armazém cheio ou bloqueado: não lança e o campo segue na memória', () => {
  localStorage.setItem(`${PREFIXO}lixo`, '{isto não é json');
  expect(lerRascunho('lixo')).toBe('');
  localStorage.setItem(`${PREFIXO}outro`, '{"t":5}');
  expect(lerRascunho('outro')).toBe('');
  const cheio = {
    length: 0,
    key: () => null,
    getItem: () => null,
    removeItem: () => {},
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  expect(() => guardarRascunho('a', 'texto', 1, cheio)).not.toThrow();
  const bloqueado = {
    get length(): number {
      throw new Error('SecurityError');
    },
    key: () => {
      throw new Error('SecurityError');
    },
    getItem: () => {
      throw new Error('SecurityError');
    },
    removeItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('SecurityError');
    },
  };
  expect(() => guardarRascunho('a', 'texto', 1, bloqueado)).not.toThrow();
  expect(lerRascunho('a', 1, bloqueado)).toBe('');
  expect(() => limparRascunho('a', bloqueado)).not.toThrow();
  expect(lerRascunho('a', 1, null)).toBe('');
});

test('armazém cheio: saem rascunhos antigos e o novo entra', () => {
  const dados = new Map<string, string>();
  let recusas = 1;
  const quaseCheio = {
    get length() {
      return dados.size;
    },
    key: (i: number) => [...dados.keys()][i] ?? null,
    getItem: (k: string) => dados.get(k) ?? null,
    removeItem: (k: string) => void dados.delete(k),
    setItem: (k: string, v: string) => {
      if (recusas > 0) {
        recusas -= 1;
        throw new Error('QuotaExceededError');
      }
      dados.set(k, v);
    },
  };
  dados.set(`${PREFIXO}antigo`, JSON.stringify({ t: 'antigo', em: 1 }));
  dados.set('outra-coisa', 'fica');
  guardarRascunho('novo', 'texto novo', 50, quaseCheio);
  expect(lerRascunho('novo', 60, quaseCheio)).toBe('texto novo');
  expect(dados.has(`${PREFIXO}antigo`)).toBe(false);
  expect(dados.get('outra-coisa')).toBe('fica');
});

test('depois de uma recarga, só volta ao assunto que estava aberto se ele tem rascunho', () => {
  expect(abertoComRascunho()).toBeNull();
  anotarAberto('a1');
  expect(abertoComRascunho()).toBeNull();
  guardarRascunho('a1', 'estava ditando isto');
  expect(abertoComRascunho()).toBe('a1');
  // Um id `tarefa:` não é de assunto: não volta.
  anotarAberto('tarefa:t1');
  guardarRascunho('tarefa:t1', 'x');
  expect(abertoComRascunho()).toBeNull();
  anotarAberto('a1');
  anotarAberto(null);
  expect(abertoComRascunho()).toBeNull();
});
