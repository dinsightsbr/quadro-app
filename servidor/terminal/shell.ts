// O shell da pessoa num terminal do Quadro, e o jeito de escrever nele um comando sem Enter.

import { existsSync } from 'node:fs';
import path from 'node:path';
import type { AssinaturaDoTerminal, AvisoTerminal, GerenteTerminais } from './gerente.ts';
import type { ProgramaDoTerminal } from './comando.ts';

const SHELLS = new Set(['bash', 'zsh', 'sh', 'dash', 'ksh']);

/** Ctrl+U: apaga o que estiver escrito na linha do shell, antes de escrever o comando num terminal que já estava aberto. */
export const LIMPAR_LINHA = '\x15';

/**
 * O shell da pessoa (`SHELL`), se for absoluto, existir e for um dos conhecidos; senão o `/bin/sh`. bash e zsh abrem como
 * login (`-l`), para o PATH do perfil (nvm, npm).
 */
export function shellDoDono(env: NodeJS.ProcessEnv, existe: (p: string) => boolean = existsSync): ProgramaDoTerminal {
  const pedido = env.SHELL?.trim();
  const shell = pedido && path.isAbsolute(pedido) && SHELLS.has(path.basename(pedido)) && existe(pedido) ? pedido : '/bin/sh';
  return { comando: shell, args: ['bash', 'zsh'].includes(path.basename(shell)) ? ['-l'] : ['-i'] };
}

type Terminais = Pick<GerenteTerminais, 'assinar' | 'entrada'>;

/**
 * Escreve `texto` no terminal quando o programa se aquietar (a primeira saída, o prompt, seguida de `quietoMs` sem nada),
 * ou no prazo `maxMs`. Escrever antes de o shell desenhar o prompt faria o texto aparecer duas vezes. Nunca manda Enter:
 * o texto vai como está. false: o programa acabou antes, e nada foi escrito.
 */
export function escreverQuandoQuieto(t: Terminais, id: string, texto: string, o: { quietoMs?: number; maxMs?: number } = {}): Promise<boolean> {
  const quietoMs = o.quietoMs ?? 300;
  const maxMs = o.maxMs ?? 5000;
  return new Promise((resolve) => {
    let feito = false;
    let assinatura: AssinaturaDoTerminal | null = null;
    let quieto: ReturnType<typeof setTimeout> | undefined;
    let prazo: ReturnType<typeof setTimeout> | undefined;
    const fim = (escrever: boolean) => {
      if (feito) return;
      feito = true;
      clearTimeout(quieto);
      clearTimeout(prazo);
      assinatura?.cancelar();
      resolve(escrever ? t.entrada(id, texto) : false);
    };
    const armar = () => {
      clearTimeout(quieto);
      quieto = setTimeout(() => fim(true), quietoMs);
    };
    assinatura = t.assinar(id, null, (a: AvisoTerminal) => (a.tipo === 'saida' ? armar() : fim(false)));
    if (!assinatura || !assinatura.situacao.vivo) return fim(false);
    if (assinatura.pendentes.length) armar();
    prazo = setTimeout(() => fim(true), maxMs);
  });
}
