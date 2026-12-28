// Terminais do cartão vivos neste servidor: um pseudoterminal por assunto (pty.ts), com a saída numerada e o fim
// recente dela guardado em memória, para quem reabre o painel ver a tela de novo. O que passa pelo terminal é a
// conversa da pessoa: nada daqui vai para arquivo nem para log.

import { randomBytes } from 'node:crypto';
import { tamanhoValido, type AbrirPty, type OpcoesPty, type Pty } from './pty.ts';

/** Cada terminal é um `claude` interativo inteiro: o limite existe pela memória da máquina. */
export const MAX_TERMINAIS = 4;
/** Quanto do fim da saída fica guardado, por terminal. */
const MAX_GUARDADO = 256 * 1024;

export class ErroLimiteDeTerminais extends Error {}
export class ErroTerminalAberto extends Error {}

export type AberturaTerminal = {
  /** O id do assunto (o id da sessão). */
  id: string;
  comando: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  cols: number;
  rows: number;
  /** O programa é o inofensivo do repositório (modo simular ou demonstração), não o `claude`. */
  simulado: boolean;
};

export type SituacaoDoTerminal = {
  vivo: boolean;
  simulado: boolean;
  /** Quando abriu. */
  desde: string;
  cols: number;
  rows: number;
  /** Só depois de acabar: o código de saída do programa (null: não deu para saber). */
  codigo?: number | null;
  /** Só quando o terminal nem começou (o `python3` não existe, por exemplo). */
  erro?: string;
};

/** `id` é `<marca da abertura>:<seq>`: a tela diz o último que tem, e o servidor manda só o que falta. */
export type PedacoDeSaida = { id: string; seq: number; dados: Buffer };

export type AvisoTerminal =
  | { tipo: 'saida'; pedaco: PedacoDeSaida }
  /** O programa saiu. O registro continua, com a última tela, até alguém voltar ao fio. */
  | { tipo: 'fim'; codigo: number | null }
  /** O registro saiu da memória (voltou ao fio, ou o servidor está parando): não há mais o que assinar. */
  | { tipo: 'fechado' };

export type AssinaturaDoTerminal = {
  marca: string;
  /** A tela tem de recomeçar: o que ela tinha não continua no que está guardado (ou ela não tinha nada). */
  reinicio: boolean;
  /** O que está guardado e a tela ainda não tem, em ordem. O que vier depois chega pelo ouvinte. */
  pendentes: PedacoDeSaida[];
  situacao: SituacaoDoTerminal;
  cancelar(): void;
};

export type DepsTerminais = {
  abrirPty: AbrirPty;
  python: string;
  agora: () => number;
  /** A situação de um terminal mudou (abriu, acabou ou saiu da memória). */
  avisar: (id: string) => void;
  max?: number;
  maxGuardado?: number;
  prazos?: OpcoesPty['prazos'];
};

type Registro = {
  a: AberturaTerminal;
  marca: string;
  pty: Pty;
  desde: string;
  cols: number;
  rows: number;
  seq: number;
  guardados: PedacoDeSaida[];
  bytes: number;
  vivo: boolean;
  codigo: number | null;
  erro: string | null;
  /** Ordem em que acabou, para tirar o mais antigo quando os acabados passam do limite. */
  acabouEm: number;
  ouvintes: Set<(a: AvisoTerminal) => void>;
};

export class GerenteTerminais {
  private readonly d: DepsTerminais;
  private readonly max: number;
  private readonly maxGuardado: number;
  private readonly registros = new Map<string, Registro>();

  constructor(d: DepsTerminais) {
    this.d = d;
    this.max = d.max ?? MAX_TERMINAIS;
    this.maxGuardado = d.maxGuardado ?? MAX_GUARDADO;
  }

  private avisarOuvintes(r: Registro, aviso: AvisoTerminal): void {
    for (const fn of [...r.ouvintes]) {
      try {
        fn(aviso);
      } catch {
        // um ouvinte quebrado não derruba os outros nem o terminal
      }
    }
  }

  /** Abre o terminal do assunto. Lança `ErroLimiteDeTerminais` com o servidor cheio. */
  abrir(a: AberturaTerminal): void {
    const anterior = this.registros.get(a.id);
    if (anterior?.vivo) throw new ErroTerminalAberto('O terminal deste assunto já está aberto.');
    if (this.vivos().length >= this.max) {
      throw new ErroLimiteDeTerminais(`Já há ${this.max} terminais abertos neste servidor, que é o limite (cada um é um Claude Code inteiro na memória). Encerre um deles antes de abrir outro.`);
    }
    if (anterior) this.tirar(anterior);
    const r = { a, marca: randomBytes(6).toString('hex'), desde: new Date(this.d.agora()).toISOString(), cols: a.cols, rows: a.rows, seq: 0, guardados: [], bytes: 0, vivo: true, codigo: null, erro: null, acabouEm: 0, ouvintes: new Set() } as unknown as Registro;
    r.pty = this.d.abrirPty({
      python: this.d.python,
      comando: a.comando,
      args: a.args,
      cwd: a.cwd,
      env: a.env,
      cols: a.cols,
      rows: a.rows,
      aoDado: (dados) => this.aoDado(r, dados),
      ...(this.d.prazos ? { prazos: this.d.prazos } : {}),
    });
    this.registros.set(a.id, r);
    void r.pty.fim.then((fim) => {
      r.vivo = false;
      r.codigo = fim.codigo;
      r.erro = fim.erro;
      r.acabouEm = this.d.agora();
      this.avisarOuvintes(r, { tipo: 'fim', codigo: fim.codigo });
      if (this.registros.get(a.id) !== r) return;
      // Os acabados guardam a última tela: ficam só os mais recentes.
      const acabados = [...this.registros.values()].filter((x) => !x.vivo).sort((x, y) => x.acabouEm - y.acabouEm);
      for (const velho of acabados.slice(0, Math.max(0, acabados.length - this.max))) this.tirar(velho);
      this.d.avisar(a.id);
    });
    this.d.avisar(a.id);
  }

  private aoDado(r: Registro, dados: Buffer): void {
    r.seq += 1;
    const pedaco: PedacoDeSaida = { id: `${r.marca}:${r.seq}`, seq: r.seq, dados };
    r.guardados.push(pedaco);
    r.bytes += dados.length;
    // Um pedaço maior que o limite fica só com o fim dele: a tela de quem reabre recomeça dali.
    if (dados.length > this.maxGuardado) {
      r.bytes -= dados.length - this.maxGuardado;
      r.guardados[r.guardados.length - 1] = { ...pedaco, dados: dados.subarray(dados.length - this.maxGuardado) };
    }
    while (r.bytes > this.maxGuardado && r.guardados.length > 1) r.bytes -= r.guardados.shift()!.dados.length;
    this.avisarOuvintes(r, { tipo: 'saida', pedaco });
  }

  private tirar(r: Registro): void {
    if (this.registros.get(r.a.id) === r) this.registros.delete(r.a.id);
    this.avisarOuvintes(r, { tipo: 'fechado' });
    r.ouvintes.clear();
    r.guardados = [];
    r.bytes = 0;
  }

  vivo(id: string): boolean {
    return this.registros.get(id)?.vivo === true;
  }

  vivos(): string[] {
    return [...this.registros.values()].filter((r) => r.vivo).map((r) => r.a.id);
  }

  situacao(id: string): SituacaoDoTerminal | null {
    const r = this.registros.get(id);
    if (!r) return null;
    return { vivo: r.vivo, simulado: r.a.simulado, desde: r.desde, cols: r.cols, rows: r.rows, ...(r.vivo ? {} : { codigo: r.codigo }), ...(r.erro ? { erro: `O ajudante do terminal não começou (${r.erro}). Esta máquina tem python3?` } : {}) };
  }

  /** Pid do programa dentro do pty (para os testes conferirem que ele saiu). */
  pidDoPrograma(id: string): number | null {
    return this.registros.get(id)?.pty.filho() ?? null;
  }

  /** As teclas da pessoa. false: não há terminal vivo para recebê-las. */
  entrada(id: string, dados: string | Buffer): boolean {
    const r = this.registros.get(id);
    if (!r?.vivo) return false;
    r.pty.escrever(dados);
    return true;
  }

  /**
   * O programa do terminal está na frente dele (um shell parado no prompt)? false: outro programa receberia o que for
   * escrito; null: não há terminal vivo, ou não deu para saber. "Não sei" não vira "pode escrever": quem pergunta decide.
   */
  naFrente(id: string): Promise<boolean | null> {
    const r = this.registros.get(id);
    return r?.vivo ? r.pty.naFrente() : Promise.resolve(null);
  }

  tamanho(id: string, cols: number, rows: number): boolean {
    const r = this.registros.get(id);
    if (!r?.vivo || !tamanhoValido(cols, rows)) return false;
    r.cols = cols;
    r.rows = rows;
    r.pty.redimensionar(cols, rows);
    return true;
  }

  /**
   * Assina a saída. `desde` é o id do último pedaço que a tela já tem (`<marca>:<seq>`), ou null. Devolve o que
   * falta do que está guardado; o que vier depois chega pelo ouvinte, sem buraco nem repetição entre os dois.
   */
  assinar(id: string, desde: string | null, ouvinte: (a: AvisoTerminal) => void): AssinaturaDoTerminal | null {
    const r = this.registros.get(id);
    if (!r) return null;
    const m = desde === null ? null : /^([0-9a-f]{1,32}):(\d{1,15})$/.exec(desde);
    const tem = m && m[1] === r.marca ? Number(m[2]) : null;
    const primeiro = r.guardados[0]?.seq ?? r.seq + 1;
    // Continua de onde estava só se nada do que falta já saiu da memória.
    const continua = tem !== null && tem <= r.seq && tem >= primeiro - 1;
    r.ouvintes.add(ouvinte);
    return {
      marca: r.marca,
      reinicio: !continua,
      pendentes: continua ? r.guardados.filter((p) => p.seq > tem) : [...r.guardados],
      situacao: this.situacao(id)!,
      cancelar: () => void r.ouvintes.delete(ouvinte),
    };
  }

  /** Tira da memória o terminal que já acabou (o assunto voltou ao fio). O vivo fica. */
  esquecer(id: string): void {
    const r = this.registros.get(id);
    if (!r || r.vivo) return;
    this.tirar(r);
    this.d.avisar(id);
  }

  /** Encerra o programa (pedido, SIGTERM no grupo, SIGKILL) e tira o terminal da memória. false: o processo não saiu. */
  async encerrar(id: string): Promise<boolean> {
    const r = this.registros.get(id);
    if (!r) return true;
    const saiu = await r.pty.encerrar();
    if (!saiu) return false;
    await r.pty.fim;
    if (this.registros.get(id) === r) {
      this.tirar(r);
      this.d.avisar(id);
    }
    return true;
  }

  async encerrarTodos(): Promise<void> {
    await Promise.all([...this.registros.keys()].map((id) => this.encerrar(id)));
  }
}
