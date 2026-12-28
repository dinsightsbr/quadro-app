import fs from 'node:fs/promises';
import type { UsoConta } from '../compartilhado/tipos.ts';

/** Uma linha do history.jsonl do iSessions. */
export type AmostraUso = {
  accountId: string;
  fetchedAt: string;
  windows: { id: string; label?: string; utilization: number; resetsAt?: string }[];
};

const JANELA_INICIAL = 128 * 1024;
/**
 * Até onde voltar no arquivo atrás da amostra de uma conta. Conta sem amostra neste tanto de
 * histórico (dias de leituras) fica "sem leitura de uso", em vez de fazer ler megabytes a cada ciclo.
 */
export const LEITURA_MAXIMA = 4 * 1024 * 1024;

function comoAmostra(v: unknown): AmostraUso | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const a = v as Partial<AmostraUso>;
  if (typeof a.accountId !== 'string' || !Array.isArray(a.windows)) return null;
  return {
    accountId: a.accountId,
    fetchedAt: typeof a.fetchedAt === 'string' ? a.fetchedAt : '',
    windows: a.windows.filter((w) => w && typeof w === 'object' && typeof w.id === 'string' && typeof w.utilization === 'number'),
  };
}

/** `temFonte` false: o arquivo de leituras não existe nesta máquina (sem iSessions), e os limites ficam "sem dados". */
export type Amostras = Map<string, AmostraUso> & { leituraBytes: number; temFonte: boolean };

/**
 * A última amostra de cada conta. Lê o arquivo do fim para o começo, em janelas que crescem, e para
 * assim que achou todas as contas pedidas: o arquivo tem megabytes e só o fim interessa.
 */
export async function lerUltimasAmostras(arquivo: string, ids: string[]): Promise<Amostras> {
  const achadas: Amostras = Object.assign(new Map<string, AmostraUso>(), { leituraBytes: 0, temFonte: true });
  let fh: fs.FileHandle;
  try {
    fh = await fs.open(arquivo, 'r');
  } catch {
    achadas.temFonte = false;
    return achadas;
  }
  try {
    const { size } = await fh.stat();
    const faltam = new Set(ids);
    let fim = size;
    let janela = JANELA_INICIAL;
    let resto: Buffer = Buffer.alloc(0); // começo de linha que ficou cortado na janela anterior
    while (fim > 0 && faltam.size > 0 && achadas.leituraBytes < LEITURA_MAXIMA) {
      const inicio = Math.max(0, fim - Math.min(janela, LEITURA_MAXIMA - achadas.leituraBytes));
      const pedido = Buffer.allocUnsafe(fim - inicio);
      // O arquivo pode ter encolhido depois do stat (o iSessions podando): só vale o que o read leu de fato. O resto do
      // buffer é memória sem inicializar e não pode virar linha.
      const { bytesRead } = await fh.read(pedido, 0, pedido.length, inicio);
      const lido = pedido.subarray(0, bytesRead);
      achadas.leituraBytes += pedido.length;
      // Junta em bytes antes de decodificar, para não partir um acento na divisa das janelas.
      let bytes: Buffer = resto.length ? Buffer.concat([lido, resto]) : lido;
      if (inicio > 0) {
        const corte = bytes.indexOf(10);
        resto = corte === -1 ? bytes : bytes.subarray(0, corte);
        bytes = corte === -1 ? Buffer.alloc(0) : bytes.subarray(corte + 1);
      }
      const linhas = bytes.toString('utf8').split('\n');
      for (let i = linhas.length - 1; i >= 0 && faltam.size > 0; i -= 1) {
        const linha = linhas[i]!;
        if (!linha) continue;
        let amostra: AmostraUso | null = null;
        try {
          amostra = comoAmostra(JSON.parse(linha));
        } catch {
          continue;
        }
        if (amostra && faltam.has(amostra.accountId)) {
          achadas.set(amostra.accountId, amostra);
          faltam.delete(amostra.accountId);
        }
      }
      fim = inicio;
      janela *= 4;
    }
  } finally {
    await fh.close();
  }
  return achadas;
}

/**
 * Leitor das últimas amostras que só abre o arquivo quando ele mudou (tamanho ou data) ou quando a
 * lista de contas mudou. O ciclo do Quadro chama a cada 5 segundos; o iSessions grava de minutos em minutos.
 */
export function criarLeitorDeAmostras(arquivo: string): (ids: string[]) => Promise<Amostras> {
  let ultima: { chave: string; amostras: Map<string, AmostraUso> } | null = null;
  return async (ids) => {
    const info = await fs.stat(arquivo).catch(() => null);
    const chave = info ? `${info.size}:${info.mtimeMs}:${[...ids].sort().join('\n')}` : 'sem-arquivo';
    if (ultima?.chave === chave) return Object.assign(new Map(ultima.amostras), { leituraBytes: 0, temFonte: info !== null });
    const amostras = await lerUltimasAmostras(arquivo, ids);
    ultima = { chave, amostras };
    return amostras;
  };
}

/**
 * Junta as fontes de uso: o history.jsonl de cada iSessions e o uso.jsonl do Quadro (o evento oficial).
 * Fica com a amostra mais nova de cada conta. Há fonte quando pelo menos um dos arquivos existe.
 */
export function criarLeitorDeUso(arquivos: string[]): (ids: string[]) => Promise<Amostras> {
  const leitores = arquivos.map(criarLeitorDeAmostras);
  return async (ids) => {
    const lidas = await Promise.all(leitores.map((ler) => ler(ids)));
    const juntas: Amostras = Object.assign(new Map<string, AmostraUso>(), {
      leituraBytes: lidas.reduce((n, l) => n + l.leituraBytes, 0),
      temFonte: lidas.some((l) => l.temFonte),
    });
    const quando = (a: AmostraUso) => Date.parse(a.fetchedAt) || 0;
    for (const l of lidas) {
      for (const [id, a] of l) {
        const atual = juntas.get(id);
        if (!atual || quando(a) > quando(atual)) juntas.set(id, a);
      }
    }
    return juntas;
  };
}

/** Uso da conta a partir da última amostra. Janela cujo prazo já venceu conta como 0. */
export function usoDaConta(contaId: string, a: AmostraUso | undefined, agora: number, temFonte = true): UsoConta {
  if (!a) return { contaId, lidoEm: null, h5: null, semana: null, h5ZeraEm: null, semanaZeraEm: null, outras: [], semDados: !temFonte };
  const valor = (w: AmostraUso['windows'][number]) => {
    const zera = w.resetsAt ? Date.parse(w.resetsAt) : Number.NaN;
    return Number.isFinite(zera) && zera <= agora ? 0 : Math.round(w.utilization);
  };
  const j5 = a.windows.find((w) => w.id === '5h');
  const j7 = a.windows.find((w) => w.id === '7d');
  const h5 = j5 ? valor(j5) : null;
  const semana = j7 ? valor(j7) : null;
  return {
    contaId,
    lidoEm: a.fetchedAt || null,
    h5,
    semana,
    h5ZeraEm: j5?.resetsAt ?? null,
    semanaZeraEm: j7?.resetsAt ?? null,
    outras: a.windows.filter((w) => w.id !== '5h' && w.id !== '7d').map((w) => ({ rotulo: w.label ?? w.id, uso: valor(w) })),
  };
}
