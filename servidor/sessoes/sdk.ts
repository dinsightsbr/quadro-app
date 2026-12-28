// O único arquivo que importa o Claude Agent SDK. O resto do servidor fala com `Consulta`, que os
// testes trocam por um SDK de mentira (testes/sdkFalso.ts). O SDK roda o binário oficial do Claude
// Code que vem no pacote, em modo de entrada contínua.

import { spawn, type ChildProcess } from 'node:child_process';
import { query, USAGE_LIMIT_ERROR_PREFIXES, type EffortLevel, type HookCallback, type Options, type PreToolUseHookInput, type SDKUserMessage, type SpawnedProcess } from '@anthropic-ai/claude-agent-sdk';
import { INSTRUCAO_DE_REGISTRO } from '../../compartilhado/abasDaConversa.ts';
import type { Esforco, ModoPermissao } from '../../compartilhado/tipos.ts';
import type { BlocoDeAnexo } from '../anexos.ts';
import { chaveDoAmbiente, semSegredo } from '../contas/ambiente.ts';
import { criarFila } from './fila.ts';

export type PedidoPermissaoSdk = { ferramenta: string; entrada: Record<string, unknown>; titulo?: string; sinal: AbortSignal };

type Iguais<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
/**
 * Os esforços do Quadro (`compartilhado/esforcos.ts`) são os do SDK, nem mais nem menos. Se uma versão nova do SDK mudar
 * o `EffortLevel`, a compilação falha nesta linha, e a lista do Quadro é revista com ela.
 */
export const ESFORCOS_SAO_OS_DO_SDK: Iguais<Esforco, EffortLevel> = true;

/**
 * Os começos de mensagem que, para o SDK instalado, querem dizer "o limite de uso acabou" (`USAGE_LIMIT_ERROR_PREFIXES`).
 * Só o teste de `limite.ts` usa: se uma versão nova do SDK ganhar um começo que o Quadro não conhece, ele avisa.
 */
export const PREFIXOS_DE_LIMITE_DO_SDK: readonly string[] = USAGE_LIMIT_ERROR_PREFIXES;

/**
 * O que a sessão lê da configuração do projeto. `confia`: a pessoa confia no repositório (`servidor/confianca.ts`).
 * `raiz`: o checkout principal, quando a branch da pasta veio de outra máquina: a configuração sai dele, não da branch.
 */
export type ConfigDoProjeto = { confia: false } | { confia: true; raiz?: string };

export type OpcoesConsulta = {
  cwd: string;
  /** Sem valor padrão: quem abre uma sessão diz se confia na pasta. */
  projeto: ConfigDoProjeto;
  /** Ambiente completo do processo (ver ambiente.ts). */
  env: Record<string, string>;
  /** Id da sessão nova ou, com `bifurcar`, da bifurcação. */
  sessionId?: string;
  /** Sessão a retomar. */
  resume?: string;
  /** Com `resume`: a conversa segue numa sessão nova, sem mexer na original. */
  bifurcar?: boolean;
  /** Sem modelo, vale o da configuração do Claude Code da conta. */
  modelo?: string;
  /** O esforço de raciocínio (`effort`, que o SDK passa como `--effort`). Sem ele, vale o da conta ou o padrão do modelo. */
  esforco?: Esforco;
  modo: ModoPermissao;
  /** Ferramentas tiradas da sessão (filha de leitura): nem regra `allow` da conta as libera. */
  negadas?: string[];
  /**
   * A pergunta ao lado: a consulta não grava transcrição (`persistSession: false`) e não lê MCP da configuração da conta
   * (`strictMcpConfig` sem servidor nenhum). Com `resume` e `bifurcar`, lê a conversa sem mexer nela.
   */
  efemera?: boolean;
  /** As únicas ferramentas embutidas que a consulta tem (`tools`); sem isso, as de sempre do Claude Code. */
  ferramentas?: string[];
  /** Teto de turnos da consulta (`maxTurns`). */
  maxTurnos?: number;
  /** Teto de gasto da consulta, em dólares (`maxBudgetUsd`). */
  tetoUsd?: number;
  /**
   * Pastas que a sessão pode ler além da de trabalho (`additionalDirectories`, o `--add-dir`): só a pasta de anexos do
   * próprio assunto, na pasta de dados do Quadro. Nunca a pasta de dados inteira.
   */
  pastasAdicionais?: string[];
  /** Caminho de outro binário oficial do Claude Code; sem isso, o do pacote do SDK. */
  claude?: string;
  /** Chamado a cada pedido de permissão. Só a pessoa responde: true aprova, false nega. */
  pedirPermissao: (p: PedidoPermissaoSdk) => Promise<boolean>;
  /**
   * A guarda do Quadro (guarda.ts): o motivo para recusar a chamada, ou null. Roda no gancho `PreToolUse`, antes do
   * modo de permissão decidir: vale em todo modo, também no automático, cujo classificador nem chega a ver a chamada.
   */
  guarda?: (ferramenta: string, entrada: Record<string, unknown>) => string | null;
};

/**
 * O gancho `PreToolUse` da guarda: recusa (`deny`) o que ela recusa e não opina no resto, que segue para o modo de
 * permissão e o `canUseTool`. Erro na guarda também recusa: na dúvida, a chamada não sai.
 */
export function ganchoDaGuarda(guarda: NonNullable<OpcoesConsulta['guarda']>): HookCallback {
  return async (entrada) => {
    if (entrada.hook_event_name !== 'PreToolUse') return {};
    const e = entrada as PreToolUseHookInput;
    let motivo: string | null;
    try {
      const args = e.tool_input && typeof e.tool_input === 'object' ? (e.tool_input as Record<string, unknown>) : {};
      motivo = guarda(e.tool_name, args);
    } catch {
      motivo = 'O Quadro não conseguiu conferir esta chamada na guarda dele: ela foi recusada.';
    }
    if (motivo) return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: motivo } };
    return {};
  };
}

/** Mensagem do SDK, lida com cuidado: o formato muda entre versões. */
export type MensagemSdk = { type: string; subtype?: string; [campo: string]: unknown };

export type Consulta = {
  mensagens: AsyncIterable<MensagemSdk>;
  /**
   * Lança erro se a entrada já foi fechada: mensagem nunca é descartada calada. Com `blocos` (os anexos que cabem na
   * mensagem), o conteúdo vai como lista: o texto primeiro, depois cada imagem e cada PDF.
   */
  enviar(texto: string, blocos?: BlocoDeAnexo[]): void;
  interromper(): Promise<void>;
  /**
   * Para uma tarefa em segundo plano da sessão: o `stopTask` do SDK, o mesmo pedido de controle que o Claude Code usa
   * para parar uma tarefa. O SDK encerra a tarefa e manda o `task_notification` com `stopped`; o Quadro não mata
   * processo nenhum por conta própria.
   */
  pararTarefa(tarefaId: string): Promise<void>;
  definirModo(modo: ModoPermissao): Promise<void>;
  definirModelo(modelo: string | undefined): Promise<void>;
  /**
   * Troca o esforço da sessão viva: vale a partir da próxima mensagem. `undefined` tira a escolha, e a sessão volta ao
   * padrão do modelo (o da configuração da conta só volta a valer na próxima abertura, sem `--effort`). Lança erro se o
   * Claude Code recusar o pedido.
   */
  definirEsforco(esforco: Esforco | undefined): Promise<void>;
  /**
   * A lista de modelos que o Claude Code desta sessão oferece, como veio, e a versão dele, se disse. SÓ LEITURA: é a
   * resposta de inicialização que o SDK já recebeu ao abrir (o mesmo dado de `supportedModels()`), sem inferência, sem
   * mensagem e sem processo novo. Lança erro se a sessão não chegou a inicializar. A lista é dado de fora: quem recebe
   * confere (`lerModelosDoSdk`).
   */
  modelos(): Promise<{ modelos: unknown; versao: string | null }>;
  /** Fecha a entrada, encerra o processo e espera ele sair. false: não saiu no prazo. */
  encerrar(prazoMs?: number): Promise<boolean>;
};

export type AbrirConsulta = (o: OpcoesConsulta) => Consulta;

const ESPERA_ANTES_DE_FORCAR_MS = 2500;
const PRAZO_PARA_SAIR_MS = 10_000;
const MAX_ERRO = 600;

/**
 * O conteúdo de uma mensagem da pessoa para o SDK (o `content` de um `MessageParam` da API): o texto, ou, com anexos, uma
 * lista com o texto primeiro (é nele que está a marca dos anexos, que o fio procura no começo da linha da transcrição),
 * a imagem como bloco `image` e o PDF como bloco `document`, os dois em base64.
 */
export function conteudoDaMensagem(texto: string, blocos: BlocoDeAnexo[] = []): SDKUserMessage['message']['content'] {
  if (!blocos.length) return texto;
  return [
    { type: 'text', text: texto },
    ...blocos.map((b) =>
      b.classe === 'imagem'
        ? { type: 'image' as const, source: { type: 'base64' as const, media_type: b.tipo as 'image/png', data: b.dados.toString('base64') } }
        : { type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: b.dados.toString('base64') }, title: b.nome },
    ),
  ];
}

/**
 * Tira de uma mensagem do SDK (ou da entrada de um pedido de permissão) a chave da conta API, se ela aparecer em algum
 * texto. Defesa a mais: o Claude Code já tira a chave do ambiente do que a sessão roda (CLAUDE_CODE_SUBPROCESS_ENV_SCRUB),
 * mas o que viesse com ela não chega ao fio, ao cartão nem ao log. Sem a chave no texto, devolve o mesmo objeto.
 */
export function semChaveNaMensagem<T>(m: T, chave: string | null): T {
  if (!chave) return m;
  let texto: string | undefined;
  try {
    texto = JSON.stringify(m);
  } catch {
    return m;
  }
  const agulha = JSON.stringify(chave).slice(1, -1);
  if (!texto || !texto.includes(agulha)) return m;
  return JSON.parse(texto.replaceAll(agulha, '[chave]')) as T;
}

export const abrirConsultaSdk: AbrirConsulta = (o) => {
  const fila = criarFila<SDKUserMessage>();
  /** Só a sessão de conta API leva a chave no ambiente (contas/ambiente.ts). */
  const chave = chaveDoAmbiente(o.env);
  let processo: ChildProcess | null = null;
  let erroDoProcesso = '';
  const confia = o.projeto?.confia === true;

  const opcoes: Options = {
    cwd: o.cwd,
    env: o.env,
    // As fontes vão sempre escritas: por omissão, o SDK lê as do projeto, e os hooks delas rodam sem perguntar. Sem
    // 'project' e 'local' saem hooks, permissões, `env`, plugins, agentes, skills, comandos e o CLAUDE.md da pasta; o
    // `.mcp.json` não é dessas fontes e sai pelo `strictMcpConfig`.
    settingSources: confia ? ['user', 'project', 'local'] : ['user'],
    strictMcpConfig: !confia || o.efemera === true,
    ...(o.projeto?.confia && o.projeto.raiz ? { projectConfigRoot: o.projeto.raiz } : {}),
    permissionMode: o.modo,
    // O prompt do Claude Code, mais o registro das abas Decisões e Artefatos: um texto fixo do Quadro, sem nada da
    // pessoa nem da máquina. A pergunta ao lado (efêmera) não registra nada.
    systemPrompt: { type: 'preset', preset: 'claude_code', ...(o.efemera ? {} : { append: INSTRUCAO_DE_REGISTRO }) },
    // O Quadro ainda não mostra perguntas com opções: o Claude pergunta em texto.
    disallowedTools: ['AskUserQuestion', ...(o.negadas ?? [])],
    canUseTool: async (ferramenta, entrada, extra) => {
      return (await o.pedirPermissao({ ferramenta, entrada: semChaveNaMensagem(entrada, chave), titulo: extra.title, sinal: extra.signal }))
        ? { behavior: 'allow', updatedInput: entrada }
        : { behavior: 'deny', message: 'A pessoa negou este pedido no Quadro.' };
    },
    ...(o.guarda ? { hooks: { PreToolUse: [{ hooks: [ganchoDaGuarda(o.guarda)] }] } } : {}),
    // O Quadro cria o processo para poder esperar ele sair de verdade (troca de conta).
    spawnClaudeCodeProcess: (s) => {
      const p = spawn(s.command, s.args, { cwd: s.cwd, env: s.env as NodeJS.ProcessEnv, signal: s.signal, stdio: ['pipe', 'pipe', 'pipe'] });
      p.stderr?.on('data', (d: Buffer) => {
        erroDoProcesso = (erroDoProcesso + d.toString('utf8')).slice(-MAX_ERRO);
      });
      processo = p;
      return p as unknown as SpawnedProcess;
    },
    ...(o.modelo ? { model: o.modelo } : {}),
    ...(o.esforco ? { effort: o.esforco } : {}),
    ...(o.resume ? { resume: o.resume, forkSession: o.bifurcar === true } : {}),
    ...(o.sessionId ? { sessionId: o.sessionId } : {}),
    ...(o.claude ? { pathToClaudeCodeExecutable: o.claude } : {}),
    ...(o.pastasAdicionais?.length ? { additionalDirectories: [...o.pastasAdicionais] } : {}),
    ...(o.efemera ? { persistSession: false, mcpServers: {} } : {}),
    ...(o.ferramentas ? { tools: [...o.ferramentas] } : {}),
    ...(o.maxTurnos ? { maxTurns: o.maxTurnos } : {}),
    ...(o.tetoUsd ? { maxBudgetUsd: o.tetoUsd } : {}),
  };
  const q = query({ prompt: fila.itens, options: opcoes });

  async function* mensagens(): AsyncGenerator<MensagemSdk> {
    try {
      for await (const m of q) yield semChaveNaMensagem(m as unknown as MensagemSdk, chave);
    } catch (e) {
      const base = e instanceof Error ? e.message : String(e);
      const detalhe = erroDoProcesso.trim().split('\n').slice(-3).join(' ').trim();
      throw new Error(semSegredo(detalhe ? `${base}: ${detalhe}` : base, o.env));
    }
  }

  const saiu = () => !processo || processo.exitCode !== null || processo.signalCode !== null;

  return {
    mensagens: mensagens(),
    enviar(texto, blocos) {
      const entrou = fila.por({ type: 'user', message: { role: 'user', content: conteudoDaMensagem(texto, blocos) }, parent_tool_use_id: null } as SDKUserMessage);
      if (!entrou) throw new Error('a entrada da sessão já foi fechada');
    },
    async interromper() {
      await q.interrupt();
    },
    async pararTarefa(tarefaId) {
      await q.stopTask(tarefaId);
    },
    async definirModo(modo) {
      await q.setPermissionMode(modo);
    },
    async definirModelo(modelo) {
      await q.setModel(modelo);
    },
    async definirEsforco(esforco) {
      // Só a chave do esforço vai para a camada de configurações da sessão: nada de permissões nem do resto. Com `null`
      // o Claude Code tira a escolha e volta ao esforço padrão do modelo.
      await q.applyFlagSettings({ effortLevel: esforco ?? null });
    },
    async modelos() {
      // `supportedModels()` é `initializationResult().models`: a mesma resposta, que traz também a versão do Claude Code.
      // Nada é pedido de novo ao processo, e nada é mandado a ele.
      const r = await q.initializationResult();
      return { modelos: r.models as unknown, versao: typeof r.claude_code_version === 'string' ? r.claude_code_version : null };
    },
    async encerrar(prazoMs = PRAZO_PARA_SAIR_MS) {
      fila.fechar();
      const p = processo;
      if (!p || saiu()) {
        q.close();
        return true;
      }
      const fim = new Promise<boolean>((ok) => p.once('exit', () => ok(true)));
      // Com a entrada fechada o Claude Code sai sozinho; se não sair logo, o SDK encerra o processo.
      const forcar = setTimeout(() => q.close(), Math.min(ESPERA_ANTES_DE_FORCAR_MS, prazoMs / 2));
      let prazo: NodeJS.Timeout | undefined;
      const venceu = new Promise<boolean>((ok) => (prazo = setTimeout(() => ok(false), prazoMs)));
      const resultado = await Promise.race([fim, venceu]);
      clearTimeout(forcar);
      clearTimeout(prazo);
      if (!resultado) q.close();
      return resultado || saiu();
    },
  };
};
