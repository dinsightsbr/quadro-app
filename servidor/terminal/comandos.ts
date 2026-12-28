// O terminal de comandos do assunto ("Rodar no terminal"): um shell da pessoa, na pasta do assunto, com o comando de um
// bloco de código de uma mensagem do Claude já escrito na linha, **sem Enter**. Quem confere e aperta Enter é a pessoa;
// o servidor nunca manda o Enter nem executa o comando por outro caminho.
//
// O comando é texto do modelo: dado de fora. Ele não vira argumento de programa, não passa por `sh -c` nem é colado em
// script: vai como teclas para o pseudoterminal, e só depois de `recusaDoComando` (uma linha, sem caractere de controle).
// Num terminal que já estava aberto, só é escrito com o shell parado no prompt (`naFrente`): com um programa rodando
// nele, o texto iria para esse programa. "Não sei" não vira "pode escrever".
//
// É o mesmo terminal do cartão (servidor/terminal/), com as mesmas rotas protegidas e o mesmo limite de terminais
// vivos, mas não é o `claude` que conduz a conversa: o id dele é `comando:<assunto>`, e o fio continua mandando
// mensagem. O que passa por ele é da pessoa: nada vai para arquivo nem log (o `acoes.log` leva só o tamanho do comando).
// Em simulação e na demonstração ele roda o programa inofensivo (eco.ts), que só repete o que se digita.
//
// O assunto pode ter até `MAX_TERMINAIS_POR_ASSUNTO` deles; o limite de terminais vivos do servidor (de todos os tipos)
// vale por cima.

import os from 'node:os';
import { recusaDoComando } from '../../compartilhado/comandoDoBloco.ts';
import type { ResultadoAcao, TerminalDoCartao } from '../../compartilhado/tipos.ts';
import { ambienteLimpo } from '../sessoes/ambiente.ts';
import type { ProgramaDoTerminal } from './comando.ts';
import { escreverQuandoQuieto, LIMPAR_LINHA, shellDoDono } from './shell.ts';
import { ErroLimiteDeTerminais, ErroTerminalAberto, type AssinaturaDoTerminal, type AvisoTerminal, type GerenteTerminais } from './gerente.ts';

const PREFIXO = 'comando:';
/** Quantos terminais de comandos um assunto pode ter: a pessoa abre e fecha pela conversa, em abas. */
export const MAX_TERMINAIS_POR_ASSUNTO = 4;
export const ehNumeroDeTerminal = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_TERMINAIS_POR_ASSUNTO;
/**
 * O id do terminal de comandos no gerente de terminais. Com `:`, nunca é o id de um assunto (`[A-Za-z0-9-]`). O
 * primeiro terminal do assunto é `comando:<assunto>` (como antes); do segundo em diante, `comando:<assunto>:<n>`.
 */
export const idDoTerminalDeComandos = (assuntoId: string, n = 1): string => (n === 1 ? `${PREFIXO}${assuntoId}` : `${PREFIXO}${assuntoId}:${n}`);
const FORMA = new RegExp(`^${PREFIXO}([A-Za-z0-9-]+)(?::([2-${MAX_TERMINAIS_POR_ASSUNTO}]))?$`);
/** O assunto e o número de um terminal de comandos; null: o id é de outro tipo de terminal. */
export function terminalDeComandos(id: string): { assunto: string; n: number } | null {
  const m = FORMA.exec(id);
  return m ? { assunto: m[1]!, n: m[2] ? Number(m[2]) : 1 } : null;
}
/** O assunto de um terminal de comandos; null: o id é de outro tipo de terminal. */
export const assuntoDoTerminalDeComandos = (id: string): string | null => terminalDeComandos(id)?.assunto ?? null;

/**
 * O ambiente do shell: o do servidor sem as variáveis de credencial e de rota do Claude (ambiente.ts) e sem nenhuma
 * `QUADRO_*` (o que a pessoa roda ali não herda a porta, a pasta de dados nem o modo do servidor), com um terminal que
 * o xterm.js entende.
 */
export function ambienteDoShell(base: NodeJS.ProcessEnv): Record<string, string> {
  const env = ambienteLimpo(base, null);
  for (const nome of Object.keys(env)) if (/^QUADRO_/i.test(nome)) delete env[nome];
  return { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
}

export type DepsComandos = {
  terminais: Pick<GerenteTerminais, 'abrir' | 'assinar' | 'entrada' | 'tamanho' | 'vivo' | 'vivos' | 'encerrar' | 'situacao' | 'naFrente'>;
  max: number;
  /** O programa inofensivo no lugar do shell (simulação e demonstração). */
  simulado: boolean;
  programaSimulado: () => ProgramaDoTerminal;
  env: NodeJS.ProcessEnv;
  registrar: (r: { acao: string; alvo: string; resultado: string; simulado: boolean; detalhe: Record<string, unknown> }) => Promise<void>;
  existe?: (p: string) => boolean;
  /** A espera do prompt antes de escrever num terminal recém-aberto. */
  escrita?: { quietoMs?: number; maxMs?: number };
};

/** O que "abrir" devolve a mais: o número do terminal que abriu (ou que já estava aberto). */
export type ResultadoDoTerminal = ResultadoAcao & { terminal?: number };
/** Um terminal de comandos como a tela o vê, com o número dele no assunto. */
export type TerminalNumerado = TerminalDoCartao & { n: number };

const recusa = (mensagem: string, simulado = false): ResultadoAcao => ({ ok: false, simulado, mensagem, passos: [] });

export function criarTerminaisDeComandos(d: DepsComandos) {
  /** Um pedido de cada vez por terminal: dois cliques seguidos não abrem dois shells nem escrevem o comando duas vezes. */
  const ocupados = new Set<string>();
  const numeros = Array.from({ length: MAX_TERMINAIS_POR_ASSUNTO }, (_, i) => i + 1);

  /** Abre o shell da pessoa na pasta do assunto (o programa inofensivo, em simulação). Lança o erro do gerente. */
  function abrirShell(id: string, pasta: string, t: { cols: number; rows: number }): ProgramaDoTerminal {
    const programa = d.simulado ? d.programaSimulado() : shellDoDono(d.env, d.existe);
    // O programa inofensivo não roda na pasta da pessoa; o shell abre na pasta do assunto.
    d.terminais.abrir({ id, ...programa, cwd: d.simulado ? os.tmpdir() : pasta, env: ambienteDoShell(d.env), cols: t.cols, rows: t.rows, simulado: d.simulado });
    return programa;
  }

  async function escrever(assuntoId: string, pasta: string, comando: string, t: { cols: number; rows: number }, n: number): Promise<ResultadoAcao> {
    const id = idDoTerminalDeComandos(assuntoId, n);
    const motivo = recusaDoComando(comando);
    if (motivo) return recusa(`Nada foi escrito no terminal: ${motivo}.`);
    const registro = (resultado: string, aberto: boolean) => d.registrar({ acao: 'comando-terminal', alvo: assuntoId, resultado, simulado: d.simulado, detalhe: { caracteres: comando.length, aberto, ...(n === 1 ? {} : { terminal: n }) } });
    const feito = d.simulado ? 'simulado' : 'feito';
    if (d.terminais.vivo(id)) {
      // Já aberto: só com o shell parado no prompt. Com um programa rodando, o texto iria para ele.
      const frente = await d.terminais.naFrente(id);
      if (frente === false) return recusa('O terminal de comandos deste assunto está rodando um programa, e o que fosse escrito iria para ele. Espere acabar (ou encerre o terminal) e clique de novo.', d.simulado);
      if (frente !== true) return recusa('Não deu para saber se o terminal de comandos está parado no prompt. Nada foi escrito: confira o terminal, ou encerre-o e clique de novo.', d.simulado);
      if (!d.terminais.entrada(id, LIMPAR_LINHA + comando)) return recusa('O terminal de comandos acabou antes de receber o comando. Clique de novo para abrir outro.', d.simulado);
      await registro(feito, false);
      return {
        ok: true,
        simulado: d.simulado,
        mensagem: 'Comando escrito no terminal de comandos que já estava aberto, sem Enter. Confira e aperte Enter lá: quem roda é você.',
        passos: ['Limpar a linha do shell (Ctrl+U)', `Escrever, sem Enter: ${comando}`],
        comando,
      };
    }
    if (d.terminais.vivos().length >= d.max) return recusa(`Já há ${d.max} terminais abertos neste servidor, que é o limite. Encerre um deles antes de rodar o comando.`, d.simulado);
    let programa: ProgramaDoTerminal;
    try {
      programa = abrirShell(id, pasta, t);
    } catch (e) {
      if (e instanceof ErroLimiteDeTerminais || e instanceof ErroTerminalAberto) return recusa(e.message, d.simulado);
      throw e;
    }
    const escrito = await escreverQuandoQuieto(d.terminais, id, comando, d.escrita);
    await registro(escrito ? feito : 'falhou', true);
    if (!escrito) return { ...recusa('O terminal de comandos acabou antes de receber o comando. Clique de novo.', d.simulado), comando };
    return {
      ok: true,
      simulado: d.simulado,
      mensagem: d.simulado
        ? 'Terminal simulado aberto com o comando escrito: ele só repete o que você digita. Nada roda.'
        : 'Terminal de comandos aberto na pasta do assunto, com o comando escrito e sem Enter. Confira e aperte Enter: quem roda é você.',
      passos: [d.simulado ? 'Rodar o programa inofensivo do repositório no lugar do shell' : `Abrir ${programa.comando} em ${pasta}`, `Escrever, sem Enter: ${comando}`],
      comando,
    };
  }

  async function abrir(assuntoId: string, pasta: string, t: { cols: number; rows: number }, n?: number): Promise<ResultadoDoTerminal> {
    const numero = n ?? numeros.find((x) => !d.terminais.vivo(idDoTerminalDeComandos(assuntoId, x)));
    if (!numero) return recusa(`Este assunto já tem ${MAX_TERMINAIS_POR_ASSUNTO} terminais de comandos abertos. Feche um deles antes de abrir outro.`, d.simulado);
    const id = idDoTerminalDeComandos(assuntoId, numero);
    if (d.terminais.vivo(id)) return { ok: true, simulado: d.simulado, mensagem: 'Esse terminal de comandos já estava aberto.', passos: [], terminal: numero };
    if (d.terminais.vivos().length >= d.max) return recusa(`Já há ${d.max} terminais abertos neste servidor, que é o limite. Encerre um deles antes de abrir outro.`, d.simulado);
    let programa: ProgramaDoTerminal;
    try {
      programa = abrirShell(id, pasta, t);
    } catch (e) {
      if (e instanceof ErroLimiteDeTerminais || e instanceof ErroTerminalAberto) return recusa(e.message, d.simulado);
      throw e;
    }
    await d.registrar({ acao: 'comando-terminal-abrir', alvo: assuntoId, resultado: d.simulado ? 'simulado' : 'feito', simulado: d.simulado, detalhe: { terminal: numero } });
    return {
      ok: true,
      simulado: d.simulado,
      mensagem: d.simulado ? 'Terminal simulado aberto: ele só repete o que você digita. Nada roda.' : 'Terminal de comandos aberto na pasta do assunto.',
      passos: [d.simulado ? 'Rodar o programa inofensivo do repositório no lugar do shell' : `Abrir ${programa.comando} em ${pasta}`],
      terminal: numero,
    };
  }

  /** Com um pedido em andamento na mesma vez, recusa; senão roda `fn` e solta a vez. */
  async function umDeCadaVez<T extends ResultadoAcao>(chave: string, ocupado: string, fn: () => Promise<T>): Promise<T | ResultadoAcao> {
    if (ocupados.has(chave)) return recusa(`${ocupado} Espere um instante e clique de novo.`, d.simulado);
    ocupados.add(chave);
    try {
      return await fn();
    } finally {
      ocupados.delete(chave);
    }
  }

  function situacao(assuntoId: string, n = 1): TerminalDoCartao | null {
    const s = d.terminais.situacao(idDoTerminalDeComandos(assuntoId, n));
    if (!s) return null;
    return { vivo: s.vivo, simulado: s.simulado, desde: s.desde, ...(s.vivo ? {} : { codigo: s.codigo ?? null }), ...(s.erro ? { erro: s.erro } : {}) };
  }

  async function encerrarUm(assuntoId: string, n: number, forcar: boolean): Promise<ResultadoAcao & { confirmar?: boolean }> {
    const id = idDoTerminalDeComandos(assuntoId, n);
    const s = d.terminais.situacao(id);
    if (!s) return { ok: true, simulado: false, mensagem: 'O terminal de comandos já estava fechado.', passos: [] };
    if (s.vivo && !forcar) {
      // Com um programa rodando na frente do shell (ou sem dar para saber), fechar pede a confirmação da pessoa.
      const frente = await d.terminais.naFrente(id);
      if (frente !== true) {
        const texto = frente === false ? 'Há um programa rodando neste terminal. Fechar o terminal encerra o shell e o programa.' : 'Não deu para saber se há um programa rodando neste terminal. Fechar o terminal encerra o shell e o que estiver rodando nele.';
        return { ...recusa(texto, s.simulado), confirmar: true };
      }
    }
    if (!(await d.terminais.encerrar(id))) return recusa('O processo do terminal de comandos não saiu. Tente de novo em instantes.', s.simulado);
    if (s.vivo) await d.registrar({ acao: 'comando-terminal-encerrar', alvo: assuntoId, resultado: s.simulado ? 'simulado' : 'feito', simulado: s.simulado, detalhe: n === 1 ? {} : { terminal: n } });
    return { ok: true, simulado: s.simulado, mensagem: 'Terminal de comandos encerrado.', passos: [] };
  }

  return {
    /**
     * Escreve `comando` na linha do terminal de comandos `n` do assunto, sem Enter; abre o shell em `pasta` se ele não
     * estiver aberto. Nunca manda Enter: o texto vai como está, depois de conferido.
     */
    escrever: (assuntoId: string, pasta: string, comando: string, t: { cols: number; rows: number }, n = 1): Promise<ResultadoAcao> =>
      umDeCadaVez(`${assuntoId}:${n}`, 'Outro comando está sendo escrito no terminal deste assunto.', () => escrever(assuntoId, pasta, comando, t, n)),
    /**
     * Abre um terminal de comandos sem escrever nada nele (o botão "Terminal" e o "+" das abas). Sem `n`, pega o
     * próximo número livre do assunto. O terminal `n` que já está aberto não ganha outro shell por cima.
     */
    abrir: (assuntoId: string, pasta: string, t: { cols: number; rows: number }, n?: number): Promise<ResultadoDoTerminal> => umDeCadaVez(`${assuntoId}:abrir`, 'Outro terminal deste assunto está sendo aberto.', () => abrir(assuntoId, pasta, t, n)),
    /** As teclas da pessoa (o Enter é dela). false: não há esse terminal de comandos vivo. */
    entrada: (assuntoId: string, dados: string, n = 1): boolean => d.terminais.entrada(idDoTerminalDeComandos(assuntoId, n), dados),
    tamanho: (assuntoId: string, cols: number, rows: number, n = 1): boolean => d.terminais.tamanho(idDoTerminalDeComandos(assuntoId, n), cols, rows),
    /** O assunto tem algum terminal de comandos vivo (é o que "Fechar assunto" olha). */
    vivo: (assuntoId: string): boolean => numeros.some((n) => d.terminais.vivo(idDoTerminalDeComandos(assuntoId, n))),
    /** O terminal de comandos `n` como a tela o vê; null: o assunto não tem esse. */
    situacao,
    /** Todos os terminais de comandos do assunto (os vivos e os que acabaram e ainda têm a última tela), pelo número. */
    situacoes(assuntoId: string): TerminalNumerado[] {
      const lista: TerminalNumerado[] = [];
      for (const n of numeros) {
        const s = situacao(assuntoId, n);
        if (s) lista.push({ n, ...s });
      }
      return lista;
    },
    assinar: (assuntoId: string, desde: string | null, ouvinte: (a: AvisoTerminal) => void, n = 1): AssinaturaDoTerminal | null => d.terminais.assinar(idDoTerminalDeComandos(assuntoId, n), desde, ouvinte),
    /**
     * Encerra o shell (e o que estiver rodando nele) e tira o terminal da memória. Sem `n`, todos os do assunto, sem
     * perguntar (é o "Fechar assunto"). Com `n`, só aquele: se há um programa rodando na frente do shell (ou não dá
     * para saber) e não veio `forcar`, nada é encerrado e a resposta pede a confirmação (`confirmar`).
     */
    async encerrar(assuntoId: string, o: { n?: number; forcar?: boolean } = {}): Promise<ResultadoAcao & { confirmar?: boolean }> {
      if (o.n !== undefined) return encerrarUm(assuntoId, o.n, o.forcar === true);
      let ultimo: ResultadoAcao = { ok: true, simulado: false, mensagem: 'O terminal de comandos já estava fechado.', passos: [] };
      for (const n of numeros) {
        if (!d.terminais.situacao(idDoTerminalDeComandos(assuntoId, n))) continue;
        const r = await encerrarUm(assuntoId, n, true);
        if (!r.ok) return r;
        ultimo = r;
      }
      return ultimo;
    },
  };
}

