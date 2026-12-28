import fs from 'node:fs/promises';

/**
 * Uma linha de um arquivo .jsonl. `texto`, `cabeca` e `cauda` só valem dentro da chamada de `aoLer`:
 * o bloco de leitura é reaproveitado em seguida.
 */
export type Linha = {
  /** Deslocamento do primeiro byte da linha. */
  inicio: number;
  /** Deslocamento logo depois do `\n`. */
  fim: number;
  /** Tamanho em bytes, sem a quebra de linha. */
  tamanho: number;
  /** Os primeiros 96 bytes, para classificar a linha sem decodificá-la. */
  prefixo: string;
  /** A linha inteira, ou null quando ela passa do limite. */
  texto(): string | null;
  /** Até 2 KB do começo da linha. */
  cabeca(): string;
  /** Até 4 KB do fim da linha. */
  cauda(): string;
};

export type OpcoesVarredura = {
  /** Deslocamento em que a leitura começa (o começo de uma linha, a não ser com `alinhar`). */
  inicio?: number;
  /** Deslocamento em que a leitura para. */
  fim?: number;
  /** Linhas maiores que isto não são decodificadas inteiras. Padrão: 256 KiB. */
  limite?: number;
  /** Tamanho do bloco de leitura. Padrão: 1 MiB. */
  bloco?: number;
  /** O começo pode ter caído no meio de uma linha: descarta até a primeira quebra. */
  alinhar?: boolean;
  /** Bloco de leitura a reaproveitar entre arquivos lidos em sequência (o tamanho dele vira o `bloco`). */
  buffer?: Buffer;
};

const LIMITE_LINHA = 262_144;
const TAM_BLOCO = 1 << 20;
const TAM_PREFIXO = 96;
const TAM_CABECA = 2048;
const TAM_CAUDA = 4096;
const NL = 10;
const CR = 13;

/**
 * Lê um arquivo linha a linha, por bytes, sem carregar o arquivo nem linhas gigantes na memória.
 * Entrega só linhas completas (terminadas em `\n`) e devolve o deslocamento logo depois da última
 * linha completa, para a próxima leitura retomar dali.
 */
export async function varrerLinhas(arquivo: string, opts: OpcoesVarredura, aoLer: (l: Linha) => void): Promise<number> {
  const limite = opts.limite ?? LIMITE_LINHA;
  const bloco = opts.buffer ? opts.buffer.length : Math.max(1, opts.bloco ?? TAM_BLOCO);
  const inicio = opts.inicio ?? 0;
  const fimPedido = opts.fim ?? Number.POSITIVE_INFINITY;
  let consumido = inicio;
  if (fimPedido <= inicio) return consumido;

  const fh = await fs.open(arquivo, 'r');
  try {
    const buf = opts.buffer ?? Buffer.allocUnsafe(bloco);
    let pos = inicio;
    let alinhando = opts.alinhar === true && inicio > 0;

    // Estado da linha que atravessa blocos.
    let linhaInicio = inicio;
    let partes: Buffer[] = [];
    let acumulado = 0;
    let estourou = false;
    let cabecaBuf: Buffer = Buffer.alloc(0);
    let caudaBuf: Buffer = Buffer.alloc(0);

    const acrescentar = (seg: Buffer) => {
      if (seg.length === 0) return;
      if (!estourou && acumulado + seg.length <= limite) {
        partes.push(Buffer.from(seg));
      } else if (!estourou) {
        estourou = true;
        const junto = Buffer.concat([...partes, seg]);
        cabecaBuf = Buffer.from(junto.subarray(0, TAM_CABECA));
        caudaBuf = Buffer.from(junto.subarray(Math.max(0, junto.length - TAM_CAUDA)));
        partes = [];
      } else if (seg.length >= TAM_CAUDA) {
        caudaBuf = Buffer.from(seg.subarray(seg.length - TAM_CAUDA));
      } else {
        const junto = Buffer.concat([caudaBuf, seg]);
        caudaBuf = Buffer.from(junto.subarray(Math.max(0, junto.length - TAM_CAUDA)));
      }
      acumulado += seg.length;
    };

    const entregar = (dados: Buffer, de: number, ate: number, fim: number) => {
      // `dados[de, ate)` é a linha inteira, sem a quebra.
      let f = ate;
      if (f > de && dados[f - 1] === CR) f -= 1;
      const tamanho = f - de;
      if (tamanho === 0) return;
      aoLer({
        inicio: linhaInicio,
        fim,
        tamanho,
        prefixo: dados.toString('latin1', de, Math.min(f, de + TAM_PREFIXO)),
        texto: () => (tamanho <= limite ? dados.toString('utf8', de, f) : null),
        cabeca: () => dados.toString('utf8', de, Math.min(f, de + TAM_CABECA)),
        cauda: () => dados.toString('utf8', Math.max(de, f - TAM_CAUDA), f),
      });
    };

    const entregarGigante = (fim: number) => {
      let cauda = caudaBuf;
      let tamanho = acumulado;
      if (cauda.length > 0 && cauda[cauda.length - 1] === CR) {
        cauda = cauda.subarray(0, cauda.length - 1);
        tamanho -= 1;
      }
      const cabeca = cabecaBuf;
      aoLer({
        inicio: linhaInicio,
        fim,
        tamanho,
        prefixo: cabeca.toString('latin1', 0, Math.min(cabeca.length, TAM_PREFIXO)),
        texto: () => null,
        cabeca: () => cabeca.toString('utf8'),
        cauda: () => cauda.toString('utf8'),
      });
    };

    for (;;) {
      const querer = Math.min(bloco, fimPedido - pos);
      if (querer <= 0) break;
      const { bytesRead } = await fh.read(buf, 0, querer, pos);
      if (bytesRead === 0) break;
      const visao = buf.subarray(0, bytesRead);
      let i = 0;
      while (i < bytesRead) {
        const nl = visao.indexOf(NL, i);
        if (nl === -1) {
          if (!alinhando) acrescentar(visao.subarray(i));
          break;
        }
        const fimLinha = pos + nl + 1;
        if (alinhando) {
          alinhando = false;
        } else if (acumulado === 0) {
          entregar(visao, i, nl, fimLinha);
        } else {
          acrescentar(visao.subarray(i, nl));
          if (estourou) entregarGigante(fimLinha);
          else {
            const inteira = partes.length === 1 ? partes[0]! : Buffer.concat(partes);
            entregar(inteira, 0, inteira.length, fimLinha);
          }
        }
        consumido = fimLinha;
        linhaInicio = fimLinha;
        partes = [];
        acumulado = 0;
        estourou = false;
        i = nl + 1;
      }
      pos += bytesRead;
    }
  } finally {
    await fh.close();
  }
  return consumido;
}
