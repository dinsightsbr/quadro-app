import fs from 'node:fs/promises';
import path from 'node:path';
import type { Conta } from '../compartilhado/tipos.ts';
import { gravarAtomico } from './arquivos.ts';
import { varrerLinhas } from './linhas.ts';
import { aplicarLinha, novoResumo, VERSAO_RESUMO, type ResumoSessao } from './transcricao.ts';

export type OpcoesIndice = {
  contas: () => Conta[];
  /** Onde guardar o índice entre uma abertura e outra. null não guarda. */
  arquivoCache?: string | null;
  limite?: number;
  bloco?: number;
};

type Achado = { arquivo: string; contaId: string; pastaProjeto: string; sessionId: string; tamanho: number; mtimeMs: number; ino: number };

/** A cada quantos arquivos lidos o cache é gravado durante uma varredura longa. */
const SALVAR_A_CADA = 200;

/**
 * Linhas acima disto são classificadas pela cabeça e pela cauda, sem decodificar. Medido em 9 GB de transcrições: 64 KiB dá
 * o mesmo resultado que 256 KiB, com menos memória.
 */
const LIMITE_INDICE = 65_536;

/**
 * Índice das sessões de todas as pastas de conta. Só leitura: abre os arquivos .jsonl de cada
 * subpasta de `projects/` e nada mais.
 * Reaproveita o resumo de arquivo que não mudou (mesmo tamanho, data e inode) e, quando o arquivo só
 * cresceu, lê a partir de onde tinha parado.
 */
export class IndiceSessoes {
  estatisticas = { arquivosVarridos: 0, linhasLidas: 0 };
  /** Chamado depois de cada arquivo lido (para testes e para avisar a interface durante a primeira varredura). */
  aoLerArquivo: ((r: ResumoSessao) => void) | null = null;

  private readonly opcoes: OpcoesIndice;
  private readonly porArquivo = new Map<string, ResumoSessao>();
  private total = 0;
  private lidos = 0;
  private concluida = false;
  private emAndamento: Promise<{ mudou: boolean }> | null = null;
  private cacheSujo = false;

  constructor(opcoes: OpcoesIndice) {
    this.opcoes = opcoes;
  }

  sessoes(): ResumoSessao[] {
    return [...this.porArquivo.values()];
  }

  obter(contaId: string, sessionId: string): ResumoSessao | undefined {
    for (const r of this.porArquivo.values()) {
      if (r.contaId === contaId && r.sessionId === sessionId) return r;
    }
    return undefined;
  }

  progresso(): { total: number; lidos: number; concluida: boolean } {
    return { total: this.total, lidos: this.lidos, concluida: this.concluida };
  }

  async carregarCache(): Promise<void> {
    const arquivo = this.opcoes.arquivoCache;
    if (!arquivo) return;
    let dados: { v?: unknown; sessoes?: unknown };
    try {
      dados = JSON.parse(await fs.readFile(arquivo, 'utf8'));
    } catch {
      return;
    }
    if (dados?.v !== VERSAO_RESUMO || !Array.isArray(dados.sessoes)) return;
    const contas = new Map(this.opcoes.contas().map((c) => [c.id, c]));
    for (const item of dados.sessoes as ResumoSessao[]) {
      if (!item || item.v !== VERSAO_RESUMO || typeof item.arquivo !== 'string') continue;
      const conta = contas.get(item.contaId);
      if (!conta || !item.arquivo.startsWith(path.join(conta.pasta, 'projects') + path.sep)) continue;
      this.porArquivo.set(item.arquivo, item);
    }
  }

  async salvarCache(): Promise<void> {
    const arquivo = this.opcoes.arquivoCache;
    if (!arquivo) return;
    this.cacheSujo = false;
    await gravarAtomico(arquivo, JSON.stringify({ v: VERSAO_RESUMO, sessoes: this.sessoes() }));
  }

  /** Varre o que mudou. Chamadas simultâneas esperam a mesma varredura. */
  atualizar(): Promise<{ mudou: boolean }> {
    this.emAndamento ??= this.varrer().finally(() => {
      this.emAndamento = null;
    });
    return this.emAndamento;
  }

  private async listar(): Promise<Achado[]> {
    const achados: Achado[] = [];
    for (const conta of this.opcoes.contas()) {
      const projetos = path.join(conta.pasta, 'projects');
      let subpastas: string[];
      try {
        subpastas = (await fs.readdir(projetos, { withFileTypes: true })).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => e.name);
      } catch {
        continue;
      }
      for (const sub of subpastas) {
        let nomes: string[];
        try {
          nomes = (await fs.readdir(path.join(projetos, sub))).filter((n) => n.endsWith('.jsonl'));
        } catch {
          continue;
        }
        for (const nome of nomes) {
          const arquivo = path.join(projetos, sub, nome);
          try {
            const st = await fs.stat(arquivo);
            if (!st.isFile()) continue;
            achados.push({
              arquivo,
              contaId: conta.id,
              pastaProjeto: sub,
              sessionId: nome.slice(0, -'.jsonl'.length),
              tamanho: st.size,
              mtimeMs: st.mtimeMs,
              ino: st.ino,
            });
          } catch {
            // sumiu entre o readdir e o stat
          }
        }
      }
    }
    return achados;
  }

  private async varrer(): Promise<{ mudou: boolean }> {
    const achados = await this.listar();
    let mudou = false;

    const vivos = new Set(achados.map((a) => a.arquivo));
    for (const arquivo of [...this.porArquivo.keys()]) {
      if (!vivos.has(arquivo)) {
        this.porArquivo.delete(arquivo);
        mudou = true;
      }
    }

    const pendentes = achados.filter((a) => {
      const r = this.porArquivo.get(a.arquivo);
      return !(r && r.v === VERSAO_RESUMO && r.tamanho === a.tamanho && r.mtimeMs === a.mtimeMs && r.ino === a.ino);
    });
    pendentes.sort((a, b) => b.mtimeMs - a.mtimeMs);
    this.total = achados.length;
    this.lidos = achados.length - pendentes.length;

    let desdeOSalvamento = 0;
    // Um bloco de leitura só para a varredura inteira: os arquivos são lidos em sequência.
    const buffer = pendentes.length && !this.opcoes.bloco ? Buffer.allocUnsafe(1 << 20) : undefined;
    for (const a of pendentes) {
      const anterior = this.porArquivo.get(a.arquivo);
      const continua = anterior && anterior.v === VERSAO_RESUMO && anterior.ino === a.ino && a.tamanho >= anterior.tamanho && anterior.consumido <= a.tamanho;
      const r: ResumoSessao = continua
        ? structuredClone(anterior)
        : novoResumo({ arquivo: a.arquivo, sessionId: a.sessionId, contaId: a.contaId, pastaProjeto: a.pastaProjeto });
      try {
        const opcoes = { inicio: r.consumido, limite: this.opcoes.limite ?? LIMITE_INDICE, bloco: this.opcoes.bloco, buffer };
        r.consumido = await varrerLinhas(a.arquivo, opcoes, (l) => {
          aplicarLinha(r, l);
          this.estatisticas.linhasLidas += 1;
        });
      } catch {
        this.lidos += 1;
        continue; // sumiu ou ficou ilegível: tenta de novo na próxima varredura
      }
      r.tamanho = a.tamanho;
      r.mtimeMs = a.mtimeMs;
      r.ino = a.ino;
      this.porArquivo.set(a.arquivo, r);
      this.estatisticas.arquivosVarridos += 1;
      this.lidos += 1;
      mudou = true;
      this.cacheSujo = true;
      this.aoLerArquivo?.(r);
      desdeOSalvamento += 1;
      if (desdeOSalvamento >= SALVAR_A_CADA) {
        desdeOSalvamento = 0;
        await this.salvarCache().catch(() => {});
      }
    }

    this.concluida = true;
    if (mudou || this.cacheSujo) await this.salvarCache().catch(() => {});
    return { mudou };
  }
}
