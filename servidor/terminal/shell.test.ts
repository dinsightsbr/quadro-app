// O shell da pessoa e a escrita de um comando sem Enter: só depois de o prompt aparecer, e nunca com o programa acabado.

import { describe, expect, test } from 'vitest';
import type { AvisoTerminal } from './gerente.ts';
import { escreverQuandoQuieto, shellDoDono } from './shell.ts';

const passo = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));

describe('shellDoDono', () => {
  test('o SHELL da pessoa, se for um dos conhecidos; senão o /bin/sh', () => {
    const tem = (p: string) => ['/bin/zsh', '/usr/local/bin/fish', '/bin/bash'].includes(p);
    expect(shellDoDono({ SHELL: '/bin/zsh' }, tem)).toEqual({ comando: '/bin/zsh', args: ['-l'] });
    expect(shellDoDono({ SHELL: '/bin/bash' }, tem)).toEqual({ comando: '/bin/bash', args: ['-l'] });
    expect(shellDoDono({ SHELL: '/usr/local/bin/fish' }, tem)).toEqual({ comando: '/bin/sh', args: ['-i'] });
    expect(shellDoDono({ SHELL: 'zsh' }, tem)).toEqual({ comando: '/bin/sh', args: ['-i'] });
    expect(shellDoDono({ SHELL: '/opt/zsh' }, tem)).toEqual({ comando: '/bin/sh', args: ['-i'] });
    expect(shellDoDono({}, tem)).toEqual({ comando: '/bin/sh', args: ['-i'] });
  });
});

describe('escreverQuandoQuieto', () => {
  function falso() {
    let ouvinte: ((a: AvisoTerminal) => void) | null = null;
    const entradas: string[] = [];
    let cancelado = false;
    const t = {
      assinar: (_id: string, _desde: string | null, fn: (a: AvisoTerminal) => void) => {
        ouvinte = fn;
        return { marca: 'ab', reinicio: true, pendentes: [], situacao: { vivo: true, simulado: true, desde: '', cols: 80, rows: 24 }, cancelar: () => void (cancelado = true) };
      },
      entrada: (_id: string, dados: string | Buffer) => (entradas.push(String(dados)), true),
    };
    const saida = () => ouvinte!({ tipo: 'saida', pedaco: { id: 'ab:1', seq: 1, dados: Buffer.from('$ ') } });
    return { t, entradas, saida, fim: () => ouvinte!({ tipo: 'fim', codigo: 0 }), cancelado: () => cancelado };
  }

  test('escreve depois do prompt e de um silêncio, uma vez, sem Enter', async () => {
    const f = falso();
    const p = escreverQuandoQuieto(f.t, 'x', 'npm test', { quietoMs: 40, maxMs: 2000 });
    await passo(60);
    expect(f.entradas).toEqual([]);
    f.saida();
    await passo(20);
    f.saida();
    expect(await p).toBe(true);
    expect(f.entradas).toEqual(['npm test']);
    expect(f.cancelado()).toBe(true);
  });

  test('sem saída nenhuma, escreve no prazo; se o programa acaba antes, não escreve', async () => {
    const f = falso();
    expect(await escreverQuandoQuieto(f.t, 'x', 'npm test', { quietoMs: 40, maxMs: 80 })).toBe(true);
    const g = falso();
    const p = escreverQuandoQuieto(g.t, 'x', 'npm test', { quietoMs: 40, maxMs: 2000 });
    g.fim();
    expect(await p).toBe(false);
    expect(g.entradas).toEqual([]);
  });
});
