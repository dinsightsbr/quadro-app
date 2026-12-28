// Apoio dos testes de tela (jsdom): esperar a condição, nunca o tempo.
//
// Os testes de tela esperavam um tempo fixo depois de cada gesto (`esperar(30)`) e conferiam. Com a máquina carregada,
// o que a tela faz nesse meio (o `fetch` de mentira que responde, o `import()` de uma tela carregada sob demanda, que o
// Vitest transforma na hora, os efeitos em cadeia) não cabe em 30 ms, e o teste falha numa rodada e passa sozinho.
// `ate` chama a condição até ela valer, com um prazo largo (quando ela chega cedo, o teste não fica mais lento), e
// falha dizendo o que não chegou.

import { act } from 'react';

/** O fator do `vitest.config.ts` (a carga da máquina na partida, de 1 a 4): o mesmo do `comFolga` de testes/apoio.ts. */
const folga = (): number => {
  const v = Number((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.QUADRO_FOLGA_DE_PRAZO);
  return Math.min(4, Math.max(1, v || 1));
};

/** Deixa a tela andar por `ms` (os efeitos e as promessas dentro de um `act`). Não é espera de condição: use `ate`. */
export const esperar = (ms = 30): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

/**
 * Espera a condição valer (erro lançado por ela conta como "ainda não"). Cada volta é um `act` próprio: dentro de um
 * `act` só, o React guarda as atualizações para o fim, e a condição nunca veria a tela mudar. O prazo conta pelo relógio
 * de verdade do processo (`performance.now`), que o relógio de mentira de um teste não para.
 */
export async function ate(condicao: () => unknown, descricao: string, prazoMs = Math.round(10_000 * folga())): Promise<void> {
  const fim = performance.now() + prazoMs;
  let ultimoErro: unknown = null;
  for (;;) {
    try {
      if (condicao()) return;
      ultimoErro = null;
    } catch (e) {
      ultimoErro = e;
    }
    if (performance.now() > fim) throw new Error(`esperei ${prazoMs} ms por ${descricao} e não chegou${ultimoErro ? ` (${ultimoErro instanceof Error ? ultimoErro.message : String(ultimoErro)})` : ''}`);
    await esperar(10);
  }
}

/** Uma promessa que o teste solta quando quer: no lugar de "responde daqui a 60 ms", que corre contra a espera do teste. */
export function portao(): { espera: Promise<void>; soltar: () => void } {
  let soltar!: () => void;
  const espera = new Promise<void>((ok) => (soltar = ok));
  return { espera, soltar };
}
