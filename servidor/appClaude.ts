// O registro de conversas do app do Claude (desktop, macOS). O app guarda um arquivo por conversa em
// `~/Library/Application Support/Claude/claude-code-sessions/<id>/<id>/local_<id>.json`, e é nele que fica a
// marca de arquivada. O Quadro lê essa marca para não mostrar o que a pessoa já arquivou no app.
//
// Só leitura: nada aqui grava, move ou apaga. De cada arquivo saem só três campos do topo do JSON:
// `cliSessionId` (o id da sessão do Claude Code, o mesmo da transcrição e do assunto), `sessionId` (o id da conversa no
// app, que vale quando o primeiro falta) e `isArchived`. O resto do arquivo (título, resumos, pedaços de prompt) é
// conteúdo da pessoa: não é guardado, mostrado nem registrado em log.

import fs from 'node:fs/promises';
import path from 'node:path';

export type OpcoesRegistroDoApp = {
  /** A pasta do registro. null (fora do macOS, ou desligado): nada é lido e nenhuma conversa é arquivada. */
  pasta: string | null;
  /** Arquivo maior que isto não é lido, para um JSON gigante não segurar o laço de eventos. */
  tamanhoMaximo?: number;
};

/** O que fica de um arquivo: de quando é a leitura, de que sessão ele fala e a marca. */
type Leitura = { mtimeMs: number; tamanho: number; chave: string | null; arquivada: boolean };

const NOME_DO_ARQUIVO = /^local_[A-Za-z0-9._-]{1,200}\.json$/;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
/** Os arquivos de verdade vão de poucos KB a alguns MB. */
const TAMANHO_MAXIMO = 32 * 1024 * 1024;

const cederAVez = () => new Promise<void>((ok) => setImmediate(ok));

/**
 * Só o que parece id entra. A cópia é um texto novo: o id nunca fica apontando para dentro do texto do
 * arquivo inteiro, que assim sai da memória logo depois da leitura.
 */
const idDe = (v: unknown): string | null => (typeof v === 'string' && ID.test(v) ? Buffer.from(v, 'latin1').toString('latin1') : null);

/**
 * As conversas arquivadas no app do Claude, por id de sessão do Claude Code. Cada passada só relê o arquivo
 * que mudou (data e tamanho). A primeira lê tudo (mais de cem MB num registro grande): um arquivo por vez,
 * cedendo a vez ao laço de eventos entre um e outro, e o resultado só vale quando ela termina.
 */
export class RegistroDoApp {
  /** Quantos arquivos já foram abertos e lidos (para os testes e para medir). */
  estatisticas = { arquivosLidos: 0 };

  private readonly pasta: string | null;
  private readonly tamanhoMaximo: number;
  private readonly porArquivo = new Map<string, Leitura>();
  private arquivadas: ReadonlySet<string> = new Set();
  private primeiraFeita: boolean;
  private emAndamento: Promise<void> | null = null;

  constructor(opcoes: OpcoesRegistroDoApp) {
    this.pasta = opcoes.pasta;
    this.tamanhoMaximo = opcoes.tamanhoMaximo ?? TAMANHO_MAXIMO;
    this.primeiraFeita = opcoes.pasta === null;
  }

  /** O app diz que a conversa desta sessão está arquivada? Sem registro, ou na dúvida, não. */
  arquivada(sessionId: string): boolean {
    return this.arquivadas.has(sessionId);
  }

  /** A primeira leitura já terminou? Até lá nenhuma conversa conta como arquivada. */
  concluida(): boolean {
    return this.primeiraFeita;
  }

  /** Uma passada: relê só o que mudou. Chamadas simultâneas esperam a mesma passada. Nunca falha. */
  atualizar(): Promise<void> {
    this.emAndamento ??= this.passada()
      .catch(() => {})
      .finally(() => {
        this.primeiraFeita = true;
        this.emAndamento = null;
      });
    return this.emAndamento;
  }

  private async passada(): Promise<void> {
    if (this.pasta === null) return;
    const achados = await this.listar(this.pasta);
    for (const arquivo of [...this.porArquivo.keys()]) if (!achados.has(arquivo)) this.porArquivo.delete(arquivo);
    for (const [arquivo, st] of achados) {
      const antes = this.porArquivo.get(arquivo);
      if (antes && antes.mtimeMs === st.mtimeMs && antes.tamanho === st.tamanho) continue;
      const nova = st.tamanho > this.tamanhoMaximo ? null : await this.ler(arquivo);
      // JSON pela metade (o app regravando) ou arquivo ilegível: vale a última leitura boa dele. A data e o
      // tamanho ficam anotados, e ele só é relido quando mudar de novo.
      this.porArquivo.set(arquivo, { ...st, chave: nova ? nova.chave : (antes?.chave ?? null), arquivada: nova ? nova.arquivada : (antes?.arquivada ?? false) });
      if (st.tamanho <= this.tamanhoMaximo) await cederAVez();
    }
    this.arquivadas = this.juntar();
  }

  /** Os `local_*.json` dois níveis abaixo da pasta, com data e tamanho. Pasta ausente ou ilegível: nada. Não segue link. */
  private async listar(pasta: string): Promise<Map<string, { mtimeMs: number; tamanho: number }>> {
    const achados = new Map<string, { mtimeMs: number; tamanho: number }>();
    const entradas = (dir: string) => fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const a of await entradas(pasta)) {
      if (!a.isDirectory()) continue;
      for (const b of await entradas(path.join(pasta, a.name))) {
        if (!b.isDirectory()) continue;
        const dir = path.join(pasta, a.name, b.name);
        for (const f of await entradas(dir)) {
          if (!f.isFile() || !NOME_DO_ARQUIVO.test(f.name)) continue;
          const arquivo = path.join(dir, f.name);
          const st = await fs.lstat(arquivo).catch(() => null);
          if (st?.isFile()) achados.set(arquivo, { mtimeMs: st.mtimeMs, tamanho: st.size });
        }
      }
    }
    return achados;
  }

  /** Lê um arquivo e tira dele só os dois ids e a marca. null: não deu para ler, ou o JSON não está inteiro. */
  private async ler(arquivo: string): Promise<{ chave: string | null; arquivada: boolean } | null> {
    this.estatisticas.arquivosLidos += 1;
    let dados: unknown;
    try {
      dados = JSON.parse(await fs.readFile(arquivo, 'utf8'));
    } catch {
      return null;
    }
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return { chave: null, arquivada: false };
    const { cliSessionId, sessionId, isArchived } = dados as Record<string, unknown>;
    return { chave: idDe(cliSessionId) ?? idDe(sessionId), arquivada: isArchived === true };
  }

  /** Arquivada é a sessão com registro arquivado e nenhum aberto: aberta em qualquer conversa do app, ela fica. */
  private juntar(): Set<string> {
    const arquivadas = new Set<string>();
    const abertas = new Set<string>();
    for (const l of this.porArquivo.values()) if (l.chave !== null) (l.arquivada ? arquivadas : abertas).add(l.chave);
    for (const id of abertas) arquivadas.delete(id);
    return arquivadas;
  }
}
