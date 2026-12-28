// O lado do Node do pseudoterminal: lança o ajudante `pty.py` (só biblioteca padrão do Python, nada nativo),
// entrega a entrada, recebe a saída, manda o tamanho da janela por um canal à parte e encerra tudo sem deixar
// processo para trás. Nada do que passa por aqui é gravado nem registrado: é a conversa da pessoa.

import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

export const AJUDANTE = path.join(import.meta.dirname, 'pty.py');

export type OpcoesPty = {
  /** O `python3` da máquina (3.9 ou mais novo). */
  python: string;
  comando: string;
  args: string[];
  cwd: string;
  /** Ambiente completo do programa (o ajudante roda com o mesmo). */
  env: Record<string, string>;
  cols: number;
  rows: number;
  /** Cada pedaço que o programa escreveu no pty. */
  aoDado: (dados: Buffer) => void;
  /** Para os testes: quanto esperar em cada degrau do encerramento. */
  prazos?: Partial<Prazos>;
};

/** Quanto esperar a resposta do ajudante a uma pergunta (ele responde na volta seguinte do laço dele). */
const PRAZO_DA_PERGUNTA_MS = 1500;

type Prazos = {
  /** Depois de pedir para sair (Ctrl+C duas vezes), quanto esperar antes do SIGTERM. */
  pedidoMs: number;
  /** Depois do SIGTERM no grupo, quanto esperar antes do SIGKILL. */
  termMs: number;
  /** Depois do SIGKILL, quanto esperar até desistir (o processo não saiu). */
  matarMs: number;
};

export type FimPty = { codigo: number | null; /** Só quando o ajudante nem começou (python3 ausente, por exemplo). */ erro: string | null };

export type Pty = {
  /** Pid do processo que o Node lançou (o `python3`; no macOS pode ser o lançador do Xcode). É o líder do grupo que o Node sinaliza. */
  readonly pid: number | undefined;
  /** Pid do interpretador que roda o ajudante (igual ao `pid` quando não há lançador no meio); null até ele dizer. */
  interpretador(): number | null;
  /** Pid do programa dentro do pty, líder da sessão dele; null até o ajudante dizer. */
  filho(): number | null;
  escrever(dados: string | Buffer): void;
  redimensionar(cols: number, rows: number): void;
  /**
   * O programa que o ajudante lançou está na frente do terminal? Num shell, quer dizer parado no prompt: com um comando
   * rodando, quem está na frente é o grupo desse comando. false: outro programa receberia o que for escrito. null: não
   * deu para saber (o ajudante não respondeu no prazo, o sistema não disse, ou o programa já saiu).
   */
  naFrente(): Promise<boolean | null>;
  /** Resolve quando o ajudante e tudo o que ele segurava saíram. Nunca rejeita. */
  readonly fim: Promise<FimPty>;
  /** Pede para o programa sair, depois SIGTERM no grupo e, se não sair, SIGKILL. true: saiu tudo. */
  encerrar(): Promise<boolean>;
};

export type AbrirPty = (o: OpcoesPty) => Pty;

/** O processo existe? (Sinal 0: só confere. EPERM quer dizer que existe e é de outro usuário.) */
export function vivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Sinal para o grupo de processos inteiro. Grupo que já não existe não é erro. */
function sinalizarGrupo(lider: number | null | undefined, sinal: NodeJS.Signals): void {
  if (!lider || lider <= 1) return;
  try {
    process.kill(-lider, sinal);
  } catch {
    // o grupo já saiu
  }
}

export const tamanhoValido = (cols: unknown, rows: unknown): boolean =>
  typeof cols === 'number' && typeof rows === 'number' && Number.isInteger(cols) && Number.isInteger(rows) && cols >= 1 && cols <= 1000 && rows >= 1 && rows <= 1000;

export const abrirPty: AbrirPty = (o) => {
  const prazos: Prazos = { pedidoMs: 1500, termMs: 4000, matarMs: 3000, ...o.prazos };
  // -I: o Python não lê variáveis PYTHON* nem põe a pasta do script ou a pasta atual (o worktree do assunto) no
  // caminho de importação. `detached`: o ajudante é líder de um grupo só dele, que o Node sinaliza inteiro (no macOS,
  // o `python3` do Xcode pode ser um lançador com o interpretador num processo filho).
  const p = spawn(o.python, ['-I', AJUDANTE, String(o.cols), String(o.rows), String(prazos.termMs / 1000), '--', o.comando, ...o.args], {
    cwd: o.cwd,
    env: o.env,
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe', 'pipe', 'pipe'],
  });
  const entrada = p.stdin!;
  const controle = p.stdio[3] as NodeJS.WritableStream;
  const estado = p.stdio[4] as NodeJS.ReadableStream;
  let filho: number | null = null;
  let interpretador: number | null = null;
  let relatado: number | null = null;
  let erroDeLancamento: string | null = null;
  let acabou = false;
  let restoEstado = '';
  /** As perguntas "está na frente?" esperando a resposta do ajudante, pelo número de cada uma. */
  const perguntas = new Map<number, (resposta: boolean | null) => void>();
  let proximaPergunta = 0;

  // Cano fechado do outro lado (o ajudante saiu) não derruba o servidor.
  for (const fluxo of [entrada, controle, estado, p.stdout!, p.stderr!] as NodeJS.EventEmitter[]) fluxo.on('error', () => {});
  p.stdout!.on('data', (d: Buffer) => o.aoDado(d));
  // O erro padrão do ajudante é só dele (a saída do programa vai pelo pty): descartado, para o cano não encher.
  p.stderr!.resume();
  estado.on('data', (d: Buffer) => {
    const linhas = (restoEstado + d.toString('utf8')).split('\n');
    restoEstado = linhas.pop() ?? '';
    for (const linha of linhas) {
      try {
        const dito = JSON.parse(linha) as { pid?: unknown; ajudante?: unknown; saiu?: unknown; frente?: unknown; n?: unknown };
        if (typeof dito.n === 'number' && 'frente' in dito) perguntas.get(dito.n)?.(typeof dito.frente === 'boolean' ? dito.frente : null);
        if (typeof dito.pid === 'number') filho = dito.pid;
        if (typeof dito.ajudante === 'number') interpretador = dito.ajudante;
        if (typeof dito.saiu === 'number') relatado = dito.saiu;
      } catch {
        // linha que não é JSON: ignorada
      }
    }
  });

  const fim = new Promise<FimPty>((ok) => {
    const terminar = (codigo: number | null) => {
      if (acabou) return;
      acabou = true;
      // Sem ajudante, ninguém responde: quem perguntou fica sem saber.
      for (const responder of [...perguntas.values()]) responder(null);
      ok({ codigo: relatado ?? codigo, erro: erroDeLancamento });
    };
    p.once('error', (e) => {
      erroDeLancamento = e.message;
      // Sem processo, não haverá `close`.
      if (p.pid === undefined) terminar(null);
    });
    // `close`, e não `exit`: com o lançador no meio, quem segura os canos é o interpretador, que sai depois.
    p.once('close', (codigo, sinal) => terminar(codigo ?? (sinal ? 128 + (os.constants.signals[sinal] ?? 0) : null)));
  });

  const saiuEm = (ms: number): Promise<boolean> =>
    new Promise((ok) => {
      const prazo = setTimeout(() => ok(false), ms);
      void fim.then(() => {
        clearTimeout(prazo);
        ok(true);
      });
    });

  let encerramento: Promise<boolean> | null = null;
  async function encerrar(): Promise<boolean> {
    if (acabou) return true;
    // 1. Pedir para sair, como a pessoa faria: Ctrl+C duas vezes (é assim que o `claude` interativo sai).
    escrever('\x03');
    if (await saiuEm(Math.min(150, prazos.pedidoMs))) return true;
    escrever('\x03');
    if (await saiuEm(prazos.pedidoMs)) return true;
    // 2. SIGTERM no grupo do ajudante; ele repassa SIGHUP e SIGTERM ao grupo do programa e, no prazo dele, SIGKILL.
    sinalizarGrupo(p.pid, 'SIGTERM');
    if (await saiuEm(prazos.termMs + 1000)) return true;
    // 3. Não saiu: SIGKILL nos dois grupos, o do programa e o do ajudante.
    sinalizarGrupo(filho, 'SIGKILL');
    sinalizarGrupo(p.pid, 'SIGKILL');
    return saiuEm(prazos.matarMs);
  }

  function escrever(dados: string | Buffer): void {
    if (!acabou && entrada.writable) entrada.write(dados);
  }

  return {
    pid: p.pid,
    interpretador: () => interpretador,
    filho: () => filho,
    escrever,
    redimensionar(cols, rows) {
      if (!acabou && tamanhoValido(cols, rows) && controle.writable) controle.write(`${JSON.stringify({ cols, rows })}\n`);
    },
    naFrente() {
      if (acabou || !controle.writable) return Promise.resolve(null);
      proximaPergunta += 1;
      const n = proximaPergunta;
      return new Promise((ok) => {
        const responder = (resposta: boolean | null) => {
          clearTimeout(prazo);
          perguntas.delete(n);
          ok(resposta);
        };
        const prazo = setTimeout(() => responder(null), PRAZO_DA_PERGUNTA_MS);
        perguntas.set(n, responder);
        controle.write(`${JSON.stringify({ frente: n })}\n`);
      });
    },
    fim,
    // Quem chama no meio espera o encerramento em curso; o que não saiu pode ser tentado de novo.
    encerrar: () =>
      (encerramento ??= encerrar().finally(() => {
        encerramento = null;
      })),
  };
};
