// SDK de mentira para os testes: nenhuma sessão do Claude Code é aberta.
// `sdkFalso` é dirigido pelo teste (emitir, terminar, pedir permissão).

import type { BlocoDeAnexo } from '../servidor/anexos.ts';
import type { AbrirConsulta, MensagemSdk, OpcoesConsulta } from '../servidor/sessoes/sdk.ts';

export type LeituraFalsa = { modelos: unknown; versao: string | null };

export type ConsultaFalsa = {
  opcoes: OpcoesConsulta;
  enviadas: string[];
  /** Os blocos (imagem, PDF) de cada mensagem enviada, na ordem de `enviadas`; lista vazia na mensagem sem anexo. */
  blocos: BlocoDeAnexo[][];
  interrupcoes: number;
  encerrada: boolean;
  modos: string[];
  modelos: (string | undefined)[];
  /** As trocas de esforço pedidas com a consulta viva, na ordem (`undefined`: voltar ao padrão). */
  esforcos: (string | undefined)[];
  /** Com um erro aqui, a troca de esforço falha com ele (um Claude Code que não conhece o pedido). */
  erroAoDefinirEsforco: Error | null;
  /**
   * O que `modelos()` responde (a resposta de `supportedModels()` do SDK e a versão do Claude Code). `null`: a leitura
   * falha. Uma função: o teste decide na hora (uma promessa que demora, por exemplo).
   */
  modelosDoSdk: LeituraFalsa | null | (() => Promise<LeituraFalsa>);
  /** Quantas vezes a lista de modelos foi pedida a esta consulta. */
  leiturasDeModelos: number;
  /** Os `task_id` que o Quadro pediu para parar (`stopTask`). */
  tarefasParadas: string[];
  erroAoPararTarefa: Error | null;
  /** O que o SDK de mentira faz quando mandam parar uma tarefa (o roteirizado avisa que ela parou, como o de verdade). */
  aoPararTarefa: ((tarefaId: string) => void) | null;
  /** false: `encerrar` devolve false, como um processo que não sai. */
  sairAoEncerrar: boolean;
  /** Milissegundos que `encerrar` leva para responder (o processo de verdade leva até 10 s para sair). */
  atrasoAoEncerrar: number;
  emitir(m: MensagemSdk): void;
  /** Fim da consulta: sem erro, o processo saiu; com erro, a leitura das mensagens falha. */
  terminar(erro?: Error): void;
  /** Pede permissão como o SDK faz. A promessa resolve com a resposta da pessoa. */
  pedir(ferramenta: string, entrada: Record<string, unknown>): Promise<boolean>;
  /**
   * Faz uma chamada de ferramenta chegar ao Quadro como o adaptador de verdade faz (sdk.ts): a guarda e, depois, o pedido
   * à pessoa. `recusa`: o motivo com que a guarda negou (a pessoa nem foi consultada).
   */
  usar(ferramenta: string, entrada: Record<string, unknown>): Promise<{ aprovado: boolean; entrada: Record<string, unknown>; recusa: string | null }>;
};

/** Uma consulta de mentira, dirigida por quem a cria; `aoEnviar` roda a cada mensagem que chega a ela. */
export function consultaDeMentira(opcoes: OpcoesConsulta, aoEnviar?: (c: ConsultaFalsa, texto: string) => void, leitura: LeituraFalsa | null = null): { falsa: ConsultaFalsa; consulta: ReturnType<AbrirConsulta> } {
  const fila: MensagemSdk[] = [];
  let acordar: (() => void) | null = null;
  let fim: { erro?: Error } | null = null;
  const sinais = new Set<AbortController>();
  // Como no adaptador de verdade: `encerrar` fecha a entrada antes de esperar o processo sair.
  let entradaFechada = false;
  const avisar = () => {
    acordar?.();
    acordar = null;
  };
  const falsa: ConsultaFalsa = {
    opcoes,
    enviadas: [],
    blocos: [],
    interrupcoes: 0,
    encerrada: false,
    modos: [],
    modelos: [],
    esforcos: [],
    erroAoDefinirEsforco: null,
    modelosDoSdk: leitura,
    leiturasDeModelos: 0,
    tarefasParadas: [],
    erroAoPararTarefa: null,
    aoPararTarefa: null,
    sairAoEncerrar: true,
    atrasoAoEncerrar: 0,
    emitir(m) {
      fila.push(m);
      avisar();
    },
    terminar(erro) {
      fim ??= { erro };
      avisar();
    },
    pedir(ferramenta, entrada) {
      const controle = new AbortController();
      sinais.add(controle);
      return opcoes.pedirPermissao({ ferramenta, entrada, sinal: controle.signal }).finally(() => sinais.delete(controle));
    },
    async usar(ferramenta, entrada) {
      const recusa = opcoes.guarda?.(ferramenta, entrada) ?? null;
      if (recusa) return { aprovado: false, entrada, recusa };
      return { aprovado: await falsa.pedir(ferramenta, entrada), entrada, recusa: null };
    },
  };
  async function* mensagens(): AsyncGenerator<MensagemSdk> {
    for (;;) {
      while (fila.length) yield fila.shift()!;
      if (fim) {
        if (fim.erro) throw fim.erro;
        return;
      }
      await new Promise<void>((ok) => (acordar = ok));
    }
  }
  const consulta: ReturnType<AbrirConsulta> = {
    mensagens: mensagens(),
    enviar(texto, blocos) {
      if (entradaFechada) throw new Error('a entrada da sessão já foi fechada');
      falsa.enviadas.push(texto);
      falsa.blocos.push(blocos ?? []);
      aoEnviar?.(falsa, texto);
    },
    async interromper() {
      falsa.interrupcoes += 1;
      for (const s of sinais) s.abort();
    },
    async pararTarefa(tarefaId) {
      if (falsa.erroAoPararTarefa) throw falsa.erroAoPararTarefa;
      falsa.tarefasParadas.push(tarefaId);
      falsa.aoPararTarefa?.(tarefaId);
    },
    async definirModo(modo) {
      falsa.modos.push(modo);
    },
    async definirModelo(modelo) {
      falsa.modelos.push(modelo);
    },
    async definirEsforco(esforco) {
      if (falsa.erroAoDefinirEsforco) throw falsa.erroAoDefinirEsforco;
      falsa.esforcos.push(esforco);
    },
    async modelos() {
      falsa.leiturasDeModelos += 1;
      const m = falsa.modelosDoSdk;
      if (!m) throw new Error('a sessão de mentira não tem lista de modelos');
      return typeof m === 'function' ? m() : m;
    },
    async encerrar() {
      entradaFechada = true;
      if (falsa.atrasoAoEncerrar > 0) await new Promise((ok) => setTimeout(ok, falsa.atrasoAoEncerrar));
      if (!falsa.sairAoEncerrar) return false;
      falsa.encerrada = true;
      for (const s of sinais) s.abort();
      falsa.terminar();
      return true;
    },
  };
  return { falsa, consulta };
}

/** SDK dirigido pelo teste. `aoAbrir` roda a cada consulta aberta (para falhar uma abertura, por exemplo). */
export function sdkFalso(o: { aoAbrir?: (c: ConsultaFalsa) => void; modelos?: LeituraFalsa | null } = {}): { abrir: AbrirConsulta; consultas: ConsultaFalsa[] } {
  const consultas: ConsultaFalsa[] = [];
  return {
    consultas,
    abrir: (opcoes) => {
      const { falsa, consulta } = consultaDeMentira(opcoes, undefined, o.modelos ?? null);
      consultas.push(falsa);
      o.aoAbrir?.(falsa);
      return consulta;
    },
  };
}

export const assistente = (content: unknown[]): MensagemSdk => ({ type: 'assistant', parent_tool_use_id: null, message: { role: 'assistant', content } });
export const inicio = (model = 'claude-haiku-5-5', permissionMode = 'default'): MensagemSdk => ({ type: 'system', subtype: 'init', model, permissionMode });
export const resultado = (extra: object = {}): MensagemSdk => ({ type: 'result', subtype: 'success', is_error: false, duration_ms: 1200, ...extra });

/**
 * O evento oficial de limite (`SDKRateLimitEvent`), como o `query()` o entrega: a situação, a janela, a hora de zerar
 * (segundos desde 1970) e, quando se passa `janelas`, o `unifiedWindows` com a utilização de 0 a 1.
 */
export const eventoDeLimiteSdk = (
  status: 'allowed' | 'allowed_warning' | 'rejected',
  o: { tipo?: string; zeraEm?: string; janelas?: { h5?: number; h5ZeraEm?: string; semana?: number; semanaZeraEm?: string } } = {},
): MensagemSdk => {
  const seg = (iso: string | undefined) => (iso ? Math.round(Date.parse(iso) / 1000) : undefined);
  const j = o.janelas;
  return {
    type: 'rate_limit_event',
    rate_limit_info: {
      status,
      ...(o.tipo ? { rateLimitType: o.tipo } : {}),
      ...(o.zeraEm ? { resetsAt: seg(o.zeraEm) } : {}),
      ...(j
        ? {
            unifiedWindows: {
              ...(j.h5 !== undefined ? { five_hour: { utilization: j.h5, resetsAt: seg(j.h5ZeraEm ?? o.zeraEm) } } : {}),
              ...(j.semana !== undefined ? { seven_day: { utilization: j.semana, resetsAt: seg(j.semanaZeraEm) } } : {}),
            },
          }
        : {}),
    },
  };
};
/** O texto com que o Claude Code fecha o turno cortado pelo limite (um dos prefixos de `USAGE_LIMIT_ERROR_PREFIXES`). */
export const TEXTO_DO_LIMITE = "You've hit your session limit · resets 2:20pm";
/** As duas mensagens que fecham o turno cortado pelo limite: a fala com `error: 'rate_limit'` e o resultado com erro. */
export const turnoCortadoPeloLimite = (): MensagemSdk[] => [
  { ...assistente([{ type: 'text', text: TEXTO_DO_LIMITE }]), error: 'rate_limit' },
  resultado({ is_error: true, result: TEXTO_DO_LIMITE, api_error_status: 429 }),
];

/** Uma tarefa em segundo plano começou (o `Bash` com `run_in_background`, o `Agent` em segundo plano, o `Monitor`), como o SDK avisa. */
export const tarefaComecou = (taskId: string, description: string, extra: object = {}): MensagemSdk => ({ type: 'system', subtype: 'task_started', task_id: taskId, description, task_type: 'local_bash', is_backgrounded: true, ...extra });
/** A tarefa acabou: o SDK manda a notificação que a sessão recebe. */
export const tarefaTerminou = (taskId: string, status: 'completed' | 'failed' | 'stopped' = 'completed', extra: object = {}): MensagemSdk => ({ type: 'system', subtype: 'task_notification', task_id: taskId, status, output_file: '/tmp/saida', summary: 'terminou', ...extra });
/** O conjunto inteiro das tarefas vivas em segundo plano (troca o que havia). */
export const tarefasVivas = (tarefas: { task_id: string; description: string; ambient?: boolean }[]): MensagemSdk => ({ type: 'system', subtype: 'background_tasks_changed', tasks: tarefas.map((t) => ({ task_type: 'local_bash', ...t })) });
