// A lógica do terminal do cartão que não depende do xterm nem da tela: a ordem das teclas, a saída numerada
// (com reconexão sem buraco nem repetição) e o que o painel desliga enquanto o terminal conduz a conversa.

import type { InicioDoTerminal, SessaoQuadro } from '../../../compartilhado/tipos.ts';
import { manterFonte, type DepsReconexao, type FonteReconectavel } from '../reconectar.ts';

/** Um condutor de cada vez: com o terminal vivo, o fio não manda mensagem e as ações que mexem na sessão ficam desligadas. */
export const MOTIVO_DO_TERMINAL = 'O terminal está conduzindo esta conversa. Volte ao fio (o que encerra o terminal) para usar isto.';
export const motivoDoTerminal = (sessao: SessaoQuadro | null | undefined): string | null => (sessao?.terminal?.vivo ? MOTIVO_DO_TERMINAL : null);

/** Assunto com terminal (vivo, ou que acabou e ainda mostra a última tela) abre nele: reabrir o painel reconecta. */
export const vistaInicial = (sessao: SessaoQuadro | null | undefined): 'fio' | 'terminal' => (sessao?.terminal ? 'terminal' : 'fio');

const CHAVE_DA_LARGURA = 'quadro.terminal.largo';
/** O painel alarga com o terminal à vista, a não ser que a pessoa tenha escolhido estreito. */
export function lerLargura(): boolean {
  try {
    return globalThis.localStorage?.getItem(CHAVE_DA_LARGURA) !== '0';
  } catch {
    return true;
  }
}
export function guardarLargura(largo: boolean): void {
  try {
    globalThis.localStorage?.setItem(CHAVE_DA_LARGURA, largo ? '1' : '0');
  } catch {
    // sem armazenamento (navegação privada): vale só nesta página
  }
}

/** O que cabe num pedido de entrada: uma colagem grande vai em vários, em ordem. */
const MAX_POR_PEDIDO = 32_000;

/**
 * As teclas vão por POST, um pedido de cada vez: o que é digitado com um pedido no ar espera e vai junto no
 * seguinte. Assim a ordem nunca troca (dois pedidos ao mesmo tempo podem chegar invertidos), e digitar rápido
 * não vira um pedido por tecla. Pedido que falha não é repetido: tecla repetida no terminal é pior que tecla perdida.
 */
export function criarCanalDeEntrada(d: { enviar: (dados: string) => Promise<unknown>; aoFalhar: (e: Error) => void; max?: number }) {
  const max = d.max ?? MAX_POR_PEDIDO;
  let fila = '';
  let voando = false;
  let fechado = false;
  async function escoar(): Promise<void> {
    if (voando) return;
    voando = true;
    try {
      while (fila && !fechado) {
        // Um par substituto (emoji) não é partido entre dois pedidos.
        let corte = Math.min(max, fila.length);
        const ultimo = fila.charCodeAt(corte - 1);
        if (corte < fila.length && corte > 1 && ultimo >= 0xd800 && ultimo <= 0xdbff) corte -= 1;
        const pedaco = fila.slice(0, corte);
        fila = fila.slice(corte);
        try {
          await d.enviar(pedaco);
        } catch (e) {
          fila = '';
          if (!fechado) d.aoFalhar(e instanceof Error ? e : new Error(String(e)));
        }
      }
    } finally {
      voando = false;
    }
  }
  return {
    digitar(dados: string): void {
      if (fechado || !dados) return;
      fila += dados;
      void escoar();
    },
    fechar(): void {
      fechado = true;
      fila = '';
    },
  };
}

export type EventoDeSaida = { data: string; lastEventId?: string };
export type FonteDeSaida = FonteReconectavel & { addEventListener(tipo: string, fn: (e: EventoDeSaida) => void): void };

const seqDe = (id: string | null): { marca: string; seq: number } | null => {
  const m = id === null ? null : /^([0-9a-f]+):(\d+)$/.exec(id);
  return m ? { marca: m[1]!, seq: Number(m[2]) } : null;
};

const deBase64 = (texto: string): Uint8Array => Uint8Array.from(atob(texto), (c) => c.charCodeAt(0));

/**
 * Lê a saída do terminal (SSE). Cada pedaço tem um id `<marca>:<seq>`: o que já foi escrito na tela não é
 * escrito de novo, e quem reconecta (a fonte sozinha, ou recriada depois de a máquina cair) diz o
 * último que tem e recebe só o que falta. Se o servidor diz que não dá para continuar (`reinicio`), a tela é
 * limpa e recomeça do fim que ele guarda.
 */
export function lerSaida(d: {
  criarFonte: (desde: string | null) => FonteDeSaida;
  escrever: (dados: Uint8Array) => void;
  reiniciar: () => void;
  aoInicio: (i: InicioDoTerminal) => void;
  /** O servidor terminou de mandar o que estava guardado: daqui em diante a saída é ao vivo. */
  aoPronto?: () => void;
  /** O programa saiu (a ligação continua até o servidor fechar ou a tela sair). */
  aoFim: (codigo: number | null) => void;
  /** Não há mais terminal no servidor. */
  aoFechar: () => void;
  reconexao?: Pick<DepsReconexao, 'esperar' | 'cancelar' | 'inicialMs' | 'maximoMs'>;
}): { fechar(): void; ultimo(): string | null } {
  let ultimo: string | null = null;
  let fechado = false;
  const manter = manterFonte({
    ...d.reconexao,
    aoReabrir: () => {},
    criar: () => {
      const fonte = d.criarFonte(ultimo);
      const ouvir = (tipo: string, fn: (e: EventoDeSaida) => void) =>
        fonte.addEventListener(tipo, (e) => {
          if (!fechado) fn(e);
        });
      ouvir('inicio', (e) => {
        const i = JSON.parse(e.data) as InicioDoTerminal;
        if (i.reinicio) {
          d.reiniciar();
          ultimo = null;
        }
        d.aoInicio(i);
      });
      ouvir('saida', (e) => {
        const novo = seqDe(e.lastEventId ?? null);
        const tenho = seqDe(ultimo);
        if (novo && tenho && novo.marca === tenho.marca && novo.seq <= tenho.seq) return;
        d.escrever(deBase64(e.data));
        if (novo) ultimo = e.lastEventId!;
      });
      ouvir('pronto', () => d.aoPronto?.());
      ouvir('fim', (e) => d.aoFim((JSON.parse(e.data) as { codigo: number | null }).codigo));
      ouvir('fechado', () => {
        fechar();
        d.aoFechar();
      });
      return fonte;
    },
  });
  function fechar(): void {
    fechado = true;
    manter.fechar();
  }
  return { fechar, ultimo: () => ultimo };
}

/** O que o componente precisa do xterm (xterm.ts): os testes trocam por uma tela de mentira. */
export type TelaDoTerminal = {
  /** `depois` roda quando a tela terminou de interpretar este pedaço (e todos os anteriores). */
  escrever(dados: Uint8Array, depois?: () => void): void;
  reiniciar(): void;
  /** Ajusta o terminal ao tamanho da caixa e diz quantas colunas e linhas cabem. */
  ajustar(): { cols: number; rows: number };
  aoDigitar(fn: (dados: string) => void): void;
  focar(): void;
  destruir(): void;
};
export type CriarTela = (caixa: HTMLElement) => TelaDoTerminal;
