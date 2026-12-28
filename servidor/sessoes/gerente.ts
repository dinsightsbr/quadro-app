// Sessões do Claude Code abertas pelo Quadro, vivas neste servidor: uma consulta do SDK por assunto.
// Daqui saem o estado exato do cartão (trabalhando ou esperando você), o fio ao vivo e os pedidos de permissão, que só
// a pessoa responde. Nada aqui aprova sozinho.

import { randomBytes, randomUUID } from 'node:crypto';
import type { Esforco, EventoFio, ModoPermissao, SituacaoPedido } from '../../compartilhado/tipos.ts';
import type { AnexoDoFio } from '../../compartilhado/anexos.ts';
import type { BlocoDeAnexo } from '../anexos.ts';
import { completarTarefa } from '../extrasDaAcao.ts';
import { MAX_TEXTO_FIO } from '../fio.ts';
import { encurtar } from '../texto.ts';
import { ambienteDaConta } from '../contas/ambiente.ts';
import { comInvisiveisAVista } from '../../compartilhado/invisiveis.ts';
import { MODOS_DO_QUADRO, modoNaLeitura } from '../../compartilhado/modos.ts';
import { recusaDaGuarda } from './guarda.ts';
import { traduzir, type CorpoVivo } from './eventos.ts';
import type { AbrirConsulta, ConfigDoProjeto, Consulta, OpcoesConsulta, PedidoPermissaoSdk } from './sdk.ts';
import type { EventoMedida } from '../medida.ts';
import { textoDaEspera, type TarefaEmAndamento } from '../../compartilhado/segundoPlano.ts';
import { aplicarEsperas, aplicarRegistros, falaDoCartao, type EsperaAberta, type PerguntaAberta } from '../../compartilhado/abasDaConversa.ts';
import { motivoDaPerguntaRegistrada, perguntaDoFim, textoDaPermissao, type MotivoDoDono, type PerguntaDoTurno } from '../../compartilhado/precisa.ts';
import { aplicarTarefa, detalhesEmSegundoPlano, emSegundoPlano, STATUS_DO_FIM, textoDaDuracao, type TarefaConhecida } from './segundoPlano.ts';
import { horaDoLimite, MENSAGEM_CONTINUAR, nomeDaJanela, type JanelaDoLimite } from '../../compartilhado/limiteDaConta.ts';
import { ehFalaDeLimite, ehResultadoDeLimite, eventoDeLimite, type EventoDeLimite } from './limite.ts';
import type { MensagemSdk } from './sdk.ts';

/** O SDK não achou o binário do Claude Code. */
const SEM_BINARIO = /native binary not found|spawn .*claude.* ENOENT/i;
/** O que a pessoa roda para entrar na conta. O login é sempre dela, no Claude Code: o Quadro não o faz nem o lê. */
export const textoSemLogin = (pastaConta: string | null): string =>
  `O turno terminou com erro: esta conta está sem login no Claude Code. Num terminal, rode: ${pastaConta ? `CLAUDE_CONFIG_DIR='${pastaConta.replaceAll("'", "'\\''")}' ` : ''}claude auth login (sem o Claude Code instalado, antes: npm install -g @anthropic-ai/claude-code). Depois mande a mensagem de novo.`;

export type Abertura = {
  /** Igual ao id da sessão. */
  assuntoId: string;
  /** Pasta da conta (CLAUDE_CONFIG_DIR); null para a conta padrão (~/.claude), que o Claude Code usa sem a variável. */
  pastaConta: string | null;
  /** O id da conta: acha a chave da conta API (contas/ambiente.ts). */
  contaId?: string;
  /**
   * Conta API: o arquivo da conta é a chave da API, que vai como ANTHROPIC_API_KEY só no ambiente deste processo. Sem
   * chave boa, a sessão não abre.
   */
  api?: boolean;
  cwd: string;
  /** O que a sessão lê da configuração do projeto. Ausente: nada. */
  projeto?: ConfigDoProjeto;
  modelo?: string;
  /** O esforço que a pessoa escolheu para o assunto; sem ele, vale o da conta. */
  esforco?: Esforco;
  modo: ModoPermissao;
  /** Filha de leitura: roda na pasta do pai, sem as ferramentas de escrita e sem "aceitar edições". */
  leitura?: boolean;
  /** A pasta de anexos do assunto: a sessão a lê além da pasta de trabalho. */
  pastasAdicionais?: string[];
  /**
   * As perguntas registradas que a conversa já tinha abertas ao retomar (do resumo da transcrição): a sessão reaberta
   * sem mensagem da pessoa (a troca de conta) continua esperando a resposta.
   */
  perguntas?: readonly PerguntaAberta[];
  /** As esperas registradas (bloco `espera`) que a conversa já tinha abertas ao retomar. */
  esperas?: readonly EsperaAberta[];
} & ({ tipo: 'nova' | 'retomar' } | { tipo: 'bifurcar'; de: string });

/** Um pedido de permissão aberto, com o comando inteiro (`faltam` > 0: não coube, e só se nega). */
export type PedidoAberto = { pedidoId: string; ferramenta: string; txt: string; faltam: number; desde: string };

export type EstadoViva = {
  /**
   * `esperando`: precisa da pessoa (pedido de permissão aberto ou turno que terminou perguntando, `precisa`).
   * `aguardando-mensagem`: o turno acabou sem pergunta; nada depende da pessoa.
   */
  estado: 'trabalhando' | 'esperando' | 'aguardando-mensagem';
  emTurno: boolean;
  /** Pedidos de permissão esperando a pessoa. */
  aprovacoes: number;
  /** A última coisa que aconteceu, em uma linha. */
  agora: string | null;
  modeloEmUso: string | null;
  /** O esforço que o `init` do turno informou; null quando o Claude Code não manda. */
  esforcoEmUso: string | null;
  modo: ModoPermissao;
  /** As tarefas em segundo plano vivas, da mais antiga para a mais nova (`desde` em ISO). Com alguma, a sessão não fecha por ociosidade. */
  segundoPlano: { id: string; descricao: string; desde: string }[];
  /** A pergunta com que o último turno terminou (`compartilhado/precisa.ts`); null sem pergunta ou com turno andando. */
  pergunta: PerguntaDoTurno | null;
  /** As esperas que a sessão registrou e ainda valem (bloco `espera`); ausente no meio de um turno. */
  esperas?: readonly EsperaAberta[];
  /** Os pedidos de permissão abertos, do mais antigo ao mais novo. */
  pedidos: PedidoAberto[];
  /** Por que precisa da pessoa, um motivo por linha; vazio fora de `esperando`. */
  precisa: MotivoDoDono[];
};

/** Uma tarefa em segundo plano viva, como vai para o estado.json (para avisar na volta, se o servidor reiniciar). */
export type TarefaViva = { id: string; descricao: string; desde: string };

export type AvisoSessao =
  | { tipo: 'fio'; id: string; eventos: EventoFio[] }
  | { tipo: 'estado'; id: string }
  /** A sessão abriu um turno e disse o modelo em uso. */
  | { tipo: 'inicio'; id: string; modelo: string | null }
  /** Primeira resposta desta consulta: a sessão existe no Claude Code e pode ser retomada. */
  | { tipo: 'respondeu'; id: string }
  /** O fio ao vivo foi esvaziado (capítulo novo, compactação): a interface relê o fio. */
  | { tipo: 'recarregar'; id: string }
  /** O conjunto das tarefas em segundo plano vivas mudou (a lista inteira). */
  | { tipo: 'segundoPlano'; id: string; tarefas: TarefaViva[] }
  /**
   * O turno foi cortado pelo limite da conta: a conta em que a sessão roda, a janela e a hora de zerar (null: o Claude
   * Code não disse). A sessão continua viva e parada; nada é reenviado nem trocado sozinho.
   */
  | { tipo: 'limite'; id: string; conta: string | null; janela: JanelaDoLimite; zeraEm: string | null; em: string }
  /**
   * `tarefas`: as descrições das tarefas em segundo plano que ainda viviam quando a sessão saiu (elas morreram com o
   * processo). `teto`: a sessão foi fechada porque uma delas passou do teto; o texto vai para o fio.
   */
  | { tipo: 'fim'; id: string; erro: string | null; semResposta: boolean; tarefas: string[]; teto: string | null };

export type DepsGerente = {
  abrir: AbrirConsulta;
  /** Ambiente do servidor; o da sessão sai dele, limpo (ambiente.ts). */
  env: NodeJS.ProcessEnv;
  agora: () => number;
  claude?: string;
  /** Sem turno nem pedido por este tempo, a sessão é encerrada. 0 desliga. */
  ociosaMs: number;
  /**
   * Teto de segurança da espera por uma tarefa em segundo plano: passado dele, a sessão (parada entre turnos) é fechada
   * mesmo assim. Padrão 24 h; 0 tira o teto.
   */
  tetoSegundoPlanoMs?: number;
  avisar: (a: AvisoSessao) => void;
  /** A medida da execução: turnos, pedidos de permissão, resultados e fim, com a hora de `agora`. */
  medir?: (e: EventoMedida) => void;
  /**
   * Cada `rate_limit_event` de uma sessão de conta de assinatura (nunca da conta API), com o id da
   * conta: quem recebe grava a amostra no `uso.jsonl` (`contas/usoPorEvento.ts`).
   */
  uso?: (contaId: string, m: MensagemSdk) => void;
  /**
   * A lista de modelos do Claude Code da conta, lida de carona quando uma sessão abre: `lida`, a resposta como veio
   * (quem recebe confere e guarda); `versao`, a do Claude Code que o `init` de um turno informou. Sem isto, o gerente
   * não pede a lista.
   */
  modelos?: { lida(contaId: string, l: { modelos: unknown; versao: string | null }): void; versao(contaId: string, versao: string): void };
};

type Viva = {
  a: Abertura;
  prefixo: string;
  consulta: Consulta;
  desde: string;
  eventos: EventoFio[];
  seq: number;
  emTurno: boolean;
  pedidos: Map<string, (situacao: SituacaoPedido, aprovado: boolean) => void>;
  /** O que cada pedido aberto pede, para o cartão e a tela Decisões. */
  abertos: Map<string, PedidoAberto>;
  /** O texto da última mensagem do Claude no turno, se nada veio depois dela (uma ação apaga). */
  ultimaFala: string | null;
  /** A pergunta com que o último turno terminou, e quando. */
  pergunta: PerguntaDoTurno | null;
  perguntaEm: string | null;
  /**
   * As perguntas que a sessão registrou (o bloco `pergunta`) e que ainda esperam a pessoa: a mensagem dela fecha todas, e
   * a `decisao` de mesmo título fecha a dela. Não dependem de a mensagem ser a última do turno.
   */
  abertas: readonly PerguntaAberta[];
  /** As esperas que a sessão registrou depois da última mensagem recebida (bloco `espera`): só aparecem, nada acorda por elas. */
  esperas: readonly EsperaAberta[];
  acoes: Map<string, EventoFio>;
  agora: string | null;
  modeloEmUso: string | null;
  esforcoEmUso: string | null;
  modo: ModoPermissao;
  /** O fio já disse que o Claude Code não ligou o modo automático pedido. */
  avisouAuto: boolean;
  respondeu: boolean;
  interrompendo: boolean;
  encerrando: boolean;
  /** `encerrar` já fechou a entrada da consulta: mensagem nova não entra mais, mesmo que o processo não tenha saído. */
  entradaFechada: boolean;
  /** O encerramento em curso, para quem precisa esperar por ele. */
  encerramento: Promise<boolean> | null;
  /** Mensagens da pessoa mandadas com a sessão ocupada, ainda sem turno: a transcrição só as recebe quando o turno delas começar. */
  naFila: string[];
  /** Mensagens que abriram um turno com a sessão parada: é nelas que a janela ao vivo pode ser cortada. */
  comecos: Set<string>;
  /** A bifurcação respondeu com erro antes de começar: o motivo com que a sessão termina. */
  erroInicial: string | null;
  ociosa: NodeJS.Timeout | null;
  /** As tarefas que a sessão lançou (segundoPlano.ts): as de fundo seguram a ociosidade. */
  tarefas: Map<string, TarefaConhecida>;
  /** A sessão foi fechada pelo teto do segundo plano: o texto do fio. */
  teto: string | null;
  /** O Quadro fechou a sessão por conta própria e o motivo aparece no cartão (a conta API sem a chave em uso). */
  motivoDoFim: string | null;
  /** O último `rate_limit_event` do turno disse que o limite acabou (`rejected`): a janela e a hora de zerar. */
  semLimite: EventoDeLimite | null;
  /** Uma mensagem do Claude deste turno veio com o erro de limite (`error: 'rate_limit'`). */
  falaDeLimite: boolean;
  /** O Claude Code disse, neste turno, que a conta está sem login. */
  semLogin: boolean;
  fim: Promise<void>;
};

/** O `apiKeySource` do `init` de uma sessão que roda com a chave do ambiente (`ApiKeySource`, no SDK). */
export const ORIGEM_DA_CHAVE_API = 'ANTHROPIC_API_KEY';

/** A leitura da lista de modelos que não respondeu neste prazo é abandonada (fica a leitura anterior da conta). */
export const PRAZO_DOS_MODELOS_MS = 30_000;

/** O padrão do teto da espera por tarefa em segundo plano. */
export const TETO_SEGUNDO_PLANO_MS = 24 * 3_600_000;

const MAX_EVENTOS = 3000;
const CORTE_EVENTOS = 1000;
/** Um turno só, sem começo de turno onde cortar: daqui a janela é cortada assim mesmo. */
const MAX_EVENTOS_DURO = 6000;
/** O texto de um pedido, com todos os campos, vai inteiro até este tamanho. Passando disto, só se nega. */
export const MAX_PEDIDO = 100_000;
/** Ferramentas que gravam arquivo: a filha de leitura não as tem. */
export const FERRAMENTAS_DE_ESCRITA = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
const MODOS = new Set<string>(MODOS_DO_QUADRO);
const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const quantos = (n: number, um: string, varios: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
/** Um nome simples vai como está; com espaço nas pontas ou quebra de linha, entre aspas, para não se passar por outra coisa. */
const nomeOuAspas = (v: string) => (v === v.trim() && !v.includes('\n') ? v : JSON.stringify(v));

/**
 * O que o pedido quer fazer, para o cartão de permissão. A pessoa aprova o que lê: todo campo de toda ferramenta vai
 * inteiro, com as quebras de linha e os caracteres escondidos à mostra. No Bash, o comando vem primeiro, sem rótulo, e a
 * `description` fica de fora: é um texto do modelo sobre o comando, não muda o que roda, e o fio já a mostra logo abaixo.
 * `faltam`: caracteres que não couberam (o Quadro não deixa aprovar o que não mostra inteiro).
 */
export function descreverPedido(ferramenta: string, entrada: Record<string, unknown>): { txt: string; faltam: number } {
  const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
  const comando = ferramenta === 'Bash' && texto(entrada.command) ? 'command' : undefined;
  const alvo = comando ?? ['file_path', 'notebook_path', 'path', 'url'].find((c) => texto(entrada[c]));
  const linhas = [comando ? String(entrada.command) : alvo ? `${ferramenta} ${nomeOuAspas(String(entrada[alvo]))}` : ferramenta];
  const outros = Object.entries(entrada).filter(([campo, valor]) => campo !== alvo && valor !== undefined && !(comando && campo === 'description' && typeof valor === 'string'));
  if (comando && outros.length) linhas.push('', 'Além do comando, o pedido traz:');
  let semTexto = 0;
  for (const [campo, valor] of outros) {
    const nome = nomeOuAspas(campo);
    if (typeof valor === 'string') {
      linhas.push(`${nome} (${quantos(valor.length, 'caractere', 'caracteres')}, ${quantos(valor.split('\n').length, 'linha', 'linhas')}):`, valor);
      continue;
    }
    try {
      linhas.push(`${nome}: ${JSON.stringify(valor)}`);
    } catch {
      // Valor que não vira texto não aparece, e o que não aparece não se aprova.
      semTexto += 1;
      linhas.push(`${nome}: (não dá para mostrar)`);
    }
  }
  const txt = comInvisiveisAVista(linhas.join('\n'));
  return { txt: txt.slice(0, MAX_PEDIDO), faltam: Math.max(0, txt.length - MAX_PEDIDO) + semTexto };
}

export class GerenteSessoes {
  private readonly d: DepsGerente;
  private readonly vivas = new Map<string, Viva>();
  /** Pedidos que não couberam inteiros no fio (`faltam`): a pessoa não os vê inteiros, e não se aprovam. */
  private readonly cortados = new Set<string>();
  private readonly erros = new Map<string, { em: string; txt: string }>();
  private aberturas = 0;
  /** Marca deste servidor nos ids dos eventos ao vivo: um cartão que ficou na tela de antes de reiniciar não se confunde com um novo. */
  private readonly marca = randomBytes(4).toString('hex');
  private ultimoIso = '';

  constructor(d: DepsGerente) {
    this.d = d;
  }

  /** Data crescente: dois eventos nunca ficam fora de ordem, mesmo no mesmo milissegundo. */
  private iso(): string {
    let t = new Date(this.d.agora()).toISOString();
    if (t <= this.ultimoIso) t = new Date(Date.parse(this.ultimoIso) + 1).toISOString();
    this.ultimoIso = t;
    return t;
  }

  /** Conta ao medidor. Medir nunca atrapalha a sessão: erro aqui é engolido. */
  private medir(e: EventoMedida): void {
    try {
      this.d.medir?.(e);
    } catch {
      // a medida é só registro
    }
  }

  private avisarFio(v: Viva, eventos: EventoFio[]): void {
    if (eventos.length) this.d.avisar({ tipo: 'fio', id: v.a.assuntoId, eventos: eventos.map((e) => ({ ...e })) });
  }

  private acrescentar(v: Viva, corpo: CorpoVivo): EventoFio {
    const { toolUseId, ...resto } = corpo;
    v.seq += 1;
    const evento = { ...resto, id: `${v.prefixo}:${v.seq}`, pos: 0, em: this.iso() } as EventoFio;
    v.eventos.push(evento);
    if (toolUseId && evento.k === 't') v.acoes.set(toolUseId, evento);
    if (v.eventos.length > MAX_EVENTOS) this.cortar(v);
    return evento;
  }

  /**
   * O que sai da memória continua na transcrição, e a costura entre as duas é pela data. Por isso o corte cai
   * numa mensagem da pessoa que abriu um turno: a transcrição grava essa mensagem depois da hora em que o
   * servidor a mandou, e tudo o que veio antes dela, antes. Cortar no meio de um turno repetiria o primeiro
   * evento que fica (a hora do servidor é sempre um pouco depois da hora da transcrição).
   */
  private cortar(v: Viva): void {
    let onde = v.eventos.findIndex((e, i) => i >= CORTE_EVENTOS && v.comecos.has(e.id));
    if (onde < 0) {
      if (v.eventos.length <= MAX_EVENTOS_DURO) return;
      onde = CORTE_EVENTOS;
    }
    for (const e of v.eventos.splice(0, onde)) v.comecos.delete(e.id);
    v.desde = v.eventos[0]?.em ?? v.desde;
    this.d.avisar({ tipo: 'recarregar', id: v.a.assuntoId });
  }

  private get tetoMs(): number {
    return this.d.tetoSegundoPlanoMs ?? TETO_SEGUNDO_PLANO_MS;
  }

  /**
   * Sem turno nem pedido por `ociosaMs`, a sessão é encerrada. Com tarefa em segundo plano viva, não: o fim dela acorda a
   * sessão. Aí só vale o teto, contado do começo da tarefa mais antiga, e só com a sessão parada entre turnos (o fim do
   * turno e o do pedido rearmam).
   */
  private armarOciosidade(v: Viva): void {
    if (v.ociosa) clearTimeout(v.ociosa);
    v.ociosa = null;
    const fundo = emSegundoPlano(v.tarefas);
    if (fundo.length > 0) {
      if (this.tetoMs <= 0) return;
      const espera = Math.max(0, fundo[0]!.desde + this.tetoMs - this.d.agora());
      v.ociosa = setTimeout(() => {
        if (this.vivas.get(v.a.assuntoId) !== v || v.emTurno || v.pedidos.size > 0) return;
        const velha = emSegundoPlano(v.tarefas)[0];
        if (!velha || velha.desde + this.tetoMs > this.d.agora()) return this.armarOciosidade(v);
        v.teto = `A tarefa em segundo plano «${velha.descricao}» passou de ${textoDaDuracao(this.tetoMs)}; a sessão parou.`;
        void this.encerrar(v.a.assuntoId);
      }, espera);
      v.ociosa.unref();
      return;
    }
    if (this.d.ociosaMs <= 0) return;
    v.ociosa = setTimeout(() => {
      if (this.vivas.get(v.a.assuntoId) !== v) return;
      if (v.emTurno || v.pedidos.size > 0 || emSegundoPlano(v.tarefas).length > 0) this.armarOciosidade(v);
      else void this.encerrar(v.a.assuntoId);
    }, this.d.ociosaMs);
    v.ociosa.unref();
  }

  /** Abre a consulta do SDK. A primeira mensagem vai depois, por `enviar`. */
  abrir(a: Abertura): void {
    if (this.vivas.has(a.assuntoId)) throw new Error('a sessão já está aberta');
    this.erros.delete(a.assuntoId);
    this.aberturas += 1;
    const v = {
      a,
      prefixo: `v${this.marca}.${this.aberturas}`,
      desde: this.iso(),
      eventos: [],
      seq: 0,
      emTurno: false,
      pedidos: new Map(),
      acoes: new Map(),
      agora: null,
      modeloEmUso: null,
      esforcoEmUso: null,
      modo: a.leitura ? modoNaLeitura(a.modo) : a.modo,
      avisouAuto: false,
      respondeu: false,
      interrompendo: false,
      encerrando: false,
      entradaFechada: false,
      encerramento: null,
      naFila: [],
      comecos: new Set(),
      erroInicial: null,
      ociosa: null,
      tarefas: new Map(),
      teto: null,
      motivoDoFim: null,
      semLimite: null,
      falaDeLimite: false,
      semLogin: false,
      abertos: new Map(),
      ultimaFala: null,
      pergunta: null,
      perguntaEm: null,
      abertas: a.perguntas ? [...a.perguntas] : [],
      esperas: a.esperas ? [...a.esperas] : [],
    } as unknown as Viva;
    const opcoes: OpcoesConsulta = {
      cwd: a.cwd,
      projeto: a.projeto ?? { confia: false },
      // Conta API sem chave boa: `ambienteDaConta` lança, e a sessão não abre (nada foi registrado ainda).
      env: ambienteDaConta(a.pastaConta ? { id: a.contaId ?? '', pasta: a.pastaConta, ...(a.api ? { api: true } : {}) } : null, this.d.env),
      modo: v.modo,
      pedirPermissao: (p) => this.pedir(v, p),
      guarda: (ferramenta, entrada) => this.guardar(v, ferramenta, entrada),
      ...(a.leitura ? { negadas: [...FERRAMENTAS_DE_ESCRITA] } : {}),
      ...(a.modelo ? { modelo: a.modelo } : {}),
      ...(a.esforco ? { esforco: a.esforco } : {}),
      ...(this.d.claude ? { claude: this.d.claude } : {}),
      ...(a.pastasAdicionais?.length ? { pastasAdicionais: a.pastasAdicionais } : {}),
      ...(a.tipo === 'bifurcar' ? { resume: a.de, bifurcar: true, sessionId: a.assuntoId } : a.tipo === 'nova' ? { sessionId: a.assuntoId } : { resume: a.assuntoId }),
    };
    v.consulta = this.d.abrir(opcoes);
    this.vivas.set(a.assuntoId, v);
    this.medir({ tipo: 'abriu', id: a.assuntoId, em: this.d.agora(), conta: a.contaId ?? null, ...(a.tipo === 'bifurcar' ? { bifurcadaDe: a.de } : {}) });
    v.fim = this.consumir(v);
    this.armarOciosidade(v);
    this.d.avisar({ tipo: 'estado', id: a.assuntoId });
    this.lerModelos(v);
  }

  /**
   * A lista de modelos do Claude Code desta conta, de carona na sessão que acabou de abrir. Só leitura, e à parte:
   * ninguém espera por ela (a sessão já abriu, e a mensagem da pessoa segue), e a falha, a demora ou a sessão que sai
   * antes não derrubam nem atrasam nada: fica a leitura anterior da conta. O Quadro nunca abre sessão para isso.
   */
  private lerModelos(v: Viva): void {
    const destino = this.d.modelos;
    const contaId = v.a.contaId;
    if (!destino || !contaId) return;
    let prazo: NodeJS.Timeout | undefined;
    const venceu = new Promise<null>((ok) => {
      prazo = setTimeout(() => ok(null), PRAZO_DOS_MODELOS_MS);
      prazo.unref();
    });
    void Promise.race([Promise.resolve().then(() => v.consulta.modelos()), venceu])
      .then((l) => {
        if (l) destino.lida(contaId, l);
      })
      .catch(() => {
        // sem lista desta vez: vale a que já se tinha
      })
      .finally(() => clearTimeout(prazo));
  }

  private async consumir(v: Viva): Promise<void> {
    let erro: string | null = null;
    try {
      for await (const m of v.consulta.mensagens) this.tratar(v, m);
    } catch (e) {
      erro = textoDoErro(e);
    }
    this.finalizar(v, erro ?? v.erroInicial);
  }

  private finalizar(v: Viva, erro: string | null): void {
    const id = v.a.assuntoId;
    if (this.vivas.get(id) !== v) return;
    if (v.ociosa) clearTimeout(v.ociosa);
    for (const fechar of [...v.pedidos.values()]) fechar('cancelado', false);
    this.vivas.delete(id);
    this.medir({ tipo: 'fim', id, em: this.d.agora() });
    const visivel = v.motivoDoFim ?? (v.encerrando ? null : erro);
    if (visivel) this.erros.set(id, { em: this.iso(), txt: SEM_BINARIO.test(visivel) ? 'A sessão não abriu: falta o Claude Code que vem com o Quadro. Rode npm install na pasta do Quadro, ou aponte QUADRO_CLAUDE para o binário do Claude Code.' : `A sessão terminou com erro: ${encurtar(visivel, 500)}` });
    const tarefas = emSegundoPlano(v.tarefas).map((t) => t.descricao);
    this.d.avisar({ tipo: 'fim', id, erro: visivel, semResposta: !v.respondeu, tarefas, teto: v.teto });
  }

  private tratar(v: Viva, m: Parameters<typeof traduzir>[0]): void {
    const id = v.a.assuntoId;
    // Conta API: o `init` diz de onde veio a credencial do turno. Se não for a chave do ambiente (um login apareceu na
    // pasta da conta, por exemplo), a sessão fecha: o gasto sairia de outro lugar, fora do teto da conta.
    if (v.a.api && m.type === 'system' && m.subtype === 'init' && typeof m.apiKeySource === 'string' && m.apiKeySource !== ORIGEM_DA_CHAVE_API) {
      if (!v.motivoDoFim) {
        v.motivoDoFim = `a sessão da conta API não estava usando a chave da API (o Claude Code informou a origem "${encurtar(m.apiKeySource, 40)}"); o Quadro a fechou`;
        void this.encerrar(id);
      }
      return;
    }
    // O limite da conta: o evento oficial vai para o uso das contas, e o `rejected` fica anotado para o fim do turno.
    // Na conta API não há janela de assinatura: nada disto vale nela.
    if (m.type === 'rate_limit_event') {
      if (v.a.api) return;
      const e = eventoDeLimite(m);
      if (e) v.semLimite = e.situacao === 'cortado' ? e : null;
      if (v.a.contaId) {
        try {
          this.d.uso?.(v.a.contaId, m);
        } catch {
          // gravar o uso nunca atrapalha a sessão
        }
      }
      return;
    }
    if (!v.a.api && ehFalaDeLimite(m)) v.falaDeLimite = true;
    if (!v.a.api && m.type === 'assistant' && m.error === 'authentication_failed') v.semLogin = true;
    const tarefa = aplicarTarefa(v.tarefas, m, this.d.agora());
    if (tarefa) return this.aoMudarTarefa(v, tarefa);
    const t = traduzir(m);
    if (t.compactou) return this.reiniciar(v);
    const turnoAntes = v.emTurno;
    // O turno terminou com erro e o Claude Code disse que foi o limite (o evento `rejected`, o erro da mensagem ou o
    // texto do resultado): não é erro comum. Turno interrompido pela pessoa não conta.
    const erroNoFim = m.type === 'result' && (m.is_error === true || m.subtype !== 'success');
    const cortado = erroNoFim && !v.a.api && !v.interrompendo && (v.semLimite !== null || v.falaDeLimite || ehResultadoDeLimite(m));
    const limite = cortado ? { janela: v.semLimite?.janela ?? ('outra' as const), zeraEm: v.semLimite?.zeraEm ?? null } : null;
    // O `init` de cada turno diz a versão do Claude Code: completa a leitura dos modelos que veio sem ela.
    if (m.type === 'system' && m.subtype === 'init' && typeof m.claude_code_version === 'string' && v.a.contaId) {
      try {
        this.d.modelos?.versao(v.a.contaId, m.claude_code_version);
      } catch {
        // a versão é só informação
      }
    }
    if (t.inicio) {
      v.modeloEmUso = t.inicio.modelo ?? v.modeloEmUso;
      // O `init` de cada turno diz o esforço daquele turno; sem o campo, não se sabe (não fica o de antes).
      v.esforcoEmUso = t.inicio.esforco;
      // Pediu o automático e o Claude Code começou em outro (a conta, o modelo ou a configuração não o têm): o cartão
      // mostra o modo de verdade, e o fio diz uma vez por quê.
      if (v.modo === 'auto' && t.inicio.modo && t.inicio.modo !== 'auto' && !v.avisouAuto) {
        v.avisouAuto = true;
        const nome = t.inicio.modo === 'default' ? '«Pedir permissão»' : t.inicio.modo;
        this.avisarFio(v, [this.acrescentar(v, { k: 'n', txt: `O Claude Code não ligou o modo automático nesta conta ou neste modelo: a sessão seguiu em ${nome}. Troque o modo no Quadro.` })]);
      }
      if (t.inicio.modo && MODOS.has(t.inicio.modo)) v.modo = t.inicio.modo as ModoPermissao;
      this.d.avisar({ tipo: 'inicio', id, modelo: v.modeloEmUso });
    }
    if (t.modo && MODOS.has(t.modo)) v.modo = t.modo as ModoPermissao;
    const mudados: EventoFio[] = [];
    for (const corpo of t.novos) {
      const interrompido = corpo.k === 'r' && v.interrompendo;
      const evento = this.acrescentar(v, interrompido ? { k: 'r', txt: 'Turno interrompido por você', ok: true } : limite && corpo.k === 'r' ? { k: 'r', txt: this.textoDoCorte(limite), ok: false } : v.semLogin && corpo.k === 'r' ? { k: 'r', txt: textoSemLogin(v.a.pastaConta), ok: false } : corpo);
      if (v.semLogin && evento.k === 'r') v.agora = encurtar(evento.txt, 240);
      if (evento.k === 'a' || evento.k === 't') v.agora = encurtar(evento.k === 'a' ? falaDoCartao(evento.txt) : evento.txt, 240);
      if (limite && evento.k === 'r') v.agora = encurtar(evento.txt, 240);
      // A pergunta só vale se a mensagem é a última coisa do turno: uma ação depois dela apaga.
      if (evento.k === 'a') {
        v.ultimaFala = evento.txt;
        v.abertas = aplicarRegistros(v.abertas, evento.registros, evento.em);
        v.esperas = aplicarEsperas(v.esperas, evento.registros, evento.em);
      } else if (evento.k === 't') v.ultimaFala = null;
      mudados.push(evento);
    }
    for (const r of t.resultados) {
      const acao = v.acoes.get(r.toolUseId);
      if (!acao || acao.k !== 't') continue;
      acao.resultado = r.erro ? 'erro' : 'ok';
      // Ação de tarefa: a que falhou não mudou a lista; a que deu certo leva o id ou a lista que o resultado trouxe.
      if (acao.tarefa && r.erro) delete acao.tarefa;
      else if (acao.tarefa && r.dados) acao.tarefa = completarTarefa(acao.tarefa, r.dados);
      v.acoes.delete(r.toolUseId);
      mudados.push(acao);
    }
    if (t.atividade) {
      if (!v.emTurno) this.medir({ tipo: 'turno', id, em: this.d.agora() });
      v.emTurno = true;
    }
    if (m.type === 'result') this.medir({ tipo: 'resultado', id, em: this.d.agora(), msg: m, modelo: v.modeloEmUso, esforco: v.esforcoEmUso, continua: v.naFila.length > 0 });
    if (t.fimDoTurno) {
      // Turno interrompido pela pessoa não pergunta nada.
      // Turno cortado pelo limite também não: a última fala é o aviso do Claude Code, não uma pergunta.
      v.pergunta = v.interrompendo || limite ? null : perguntaDoFim(v.ultimaFala ?? '');
      v.perguntaEm = v.pergunta ? this.iso() : null;
      v.ultimaFala = null;
      v.emTurno = false;
      v.interrompendo = false;
      v.semLimite = null;
      v.falaDeLimite = false;
      v.semLogin = false;
      if (limite) this.d.avisar({ tipo: 'limite', id, conta: v.a.contaId ?? null, janela: limite.janela, zeraEm: limite.zeraEm, em: this.iso() });
      // O turno seguinte é o da mensagem mais antiga da fila: a partir daqui ela está na transcrição. É uma mensagem da
      // pessoa depois da pergunta registrada, que por isso não espera mais.
      if (v.naFila.shift() !== undefined) {
        v.abertas = [];
        v.esperas = [];
      }
    }
    // Resultado com erro não prova que a sessão existe no Claude Code: só uma resposta de verdade conta.
    const comErro = m.type === 'result' && (m.is_error === true || m.subtype !== 'success');
    if (!v.respondeu && (m.type === 'assistant' || (m.type === 'result' && !comErro))) {
      v.respondeu = true;
      this.d.avisar({ tipo: 'respondeu', id });
    }
    this.avisarFio(v, mudados);
    if (turnoAntes !== v.emTurno || t.inicio || t.modo) this.d.avisar({ tipo: 'estado', id });
    this.armarOciosidade(v);
    // Bifurcação que respondeu com erro sem nunca ter começado (o Claude Code não achou a conversa do pai,
    // por exemplo): a sessão sai com o erro, e quem a abriu decide se ela recomeça sem o histórico.
    if (comErro && !v.respondeu && v.a.tipo === 'bifurcar' && !v.encerrando && !v.entradaFechada) {
      const fim = mudados.findLast((e) => e.k === 'r');
      v.erroInicial = fim?.txt ?? 'a bifurcação não começou';
      v.entradaFechada = true;
      void v.consulta.encerrar().catch(() => false);
    }
  }

  /** A linha do fio (e do cartão) do turno que o limite da conta cortou. Nada é reenviado nem trocado sozinho. */
  private textoDoCorte(l: { janela: JanelaDoLimite; zeraEm: string | null }): string {
    const hora = horaDoLimite(l.zeraEm, this.d.agora());
    const onde = l.janela === 'outra' ? 'ao limite de uso' : `ao limite da ${nomeDaJanela(l.janela)}`;
    return `O turno parou: a conta chegou ${onde}${hora ? `, que zera às ${hora}` : ' (o Claude Code não disse até quando)'}. Espere voltar e mande "${MENSAGEM_CONTINUAR}"`;
  }

  /** O conjunto das tarefas em segundo plano mudou, ou uma delas acabou: o fio conta, o cartão e o estado.json sabem. */
  private aoMudarTarefa(v: Viva, t: NonNullable<ReturnType<typeof aplicarTarefa>>): void {
    const id = v.a.assuntoId;
    if (t.terminou) {
      const como = STATUS_DO_FIM[t.terminou.status] ?? t.terminou.status;
      v.agora = encurtar(`A tarefa em segundo plano «${t.terminou.descricao}» terminou (${como})`, 240);
      this.avisarFio(v, [this.acrescentar(v, { k: 'n', txt: `A tarefa em segundo plano «${t.terminou.descricao}» terminou (${como}). A sessão recebe o aviso e continua.` })]);
    }
    if (t.mudou) {
      this.d.avisar({ tipo: 'segundoPlano', id, tarefas: this.tarefasVivas(v) });
      this.d.avisar({ tipo: 'estado', id });
    }
    this.armarOciosidade(v);
  }

  private tarefasVivas(v: Viva): TarefaViva[] {
    return emSegundoPlano(v.tarefas).map((t) => ({ id: t.id, descricao: t.descricao, desde: new Date(t.desde).toISOString() }));
  }

  /**
   * A guarda do Quadro (guarda.ts), chamada pelo gancho `PreToolUse` do SDK em todo modo de permissão e de novo no
   * `canUseTool`: o motivo da recusa (que também vai ao fio) ou null.
   */
  private guardar(v: Viva, ferramenta: string, entrada: Record<string, unknown>): string | null {
    const motivo = recusaDaGuarda(ferramenta, entrada, { cwd: v.a.cwd });
    if (motivo && this.vivas.get(v.a.assuntoId) === v) this.avisarFio(v, [this.acrescentar(v, { k: 'n', txt: encurtar(motivo, 400) })]);
    return motivo;
  }

  private pedir(v: Viva, p: PedidoPermissaoSdk): Promise<boolean> {
    if (p.sinal.aborted || this.vivas.get(v.a.assuntoId) !== v) return Promise.resolve(false);
    // Negar não é aprovar: o que a guarda recusa não vira pedido, nem com o clique da pessoa.
    if (this.guardar(v, p.ferramenta, p.entrada)) return Promise.resolve(false);
    const id = v.a.assuntoId;
    const descricao = descreverPedido(p.ferramenta, p.entrada);
    if (v.a.leitura && FERRAMENTAS_DE_ESCRITA.includes(p.ferramenta)) {
      // Negar não é aprovar: a filha de leitura roda na pasta do pai e não grava ali, nem com um clique.
      this.avisarFio(v, [this.acrescentar(v, { k: 'n', txt: `Filha de leitura: o Quadro negou o pedido de escrita (${encurtar(descricao.txt.split('\n')[0] ?? p.ferramenta, 200)}). Para escrever, crie uma filha com worktree próprio.` })]);
      return Promise.resolve(false);
    }
    // Id aleatório: o clique num cartão antigo (de antes de o servidor reiniciar) nunca responde a um pedido novo.
    const pedidoId = randomUUID();
    const evento = this.acrescentar(v, { k: 'p', txt: descricao.txt, ferramenta: p.ferramenta, pedidoId, situacao: 'pendente', ...(descricao.faltam > 0 ? { faltam: descricao.faltam } : {}) });
    return new Promise<boolean>((ok) => {
      const aoAbortar = () => fechar('cancelado', false);
      const fechar = (situacao: SituacaoPedido, aprovado: boolean) => {
        if (!v.pedidos.delete(pedidoId)) return;
        v.abertos.delete(pedidoId);
        this.medir({ tipo: 'pedidos', id, em: this.d.agora(), n: v.pedidos.size });
        this.cortados.delete(pedidoId);
        p.sinal.removeEventListener('abort', aoAbortar);
        if (evento.k === 'p') evento.situacao = situacao;
        ok(aprovado);
        this.avisarFio(v, [evento]);
        this.d.avisar({ tipo: 'estado', id });
        this.armarOciosidade(v);
      };
      if (descricao.faltam > 0) this.cortados.add(pedidoId);
      v.pedidos.set(pedidoId, fechar);
      v.abertos.set(pedidoId, { pedidoId, ferramenta: p.ferramenta, txt: descricao.txt, faltam: descricao.faltam, desde: evento.em ?? this.iso() });
      this.medir({ tipo: 'pedidos', id, em: this.d.agora(), n: v.pedidos.size });
      p.sinal.addEventListener('abort', aoAbortar, { once: true });
      this.avisarFio(v, [evento]);
      this.d.avisar({ tipo: 'estado', id });
    });
  }

  private reiniciar(v: Viva): void {
    // Ficam os pedidos pendentes e as mensagens da pessoa que ainda esperam o turno delas: a transcrição ainda não as tem.
    v.eventos = v.eventos.filter((e) => (e.k === 'p' && e.situacao === 'pendente') || (e.k === 'u' && v.naFila.includes(e.id)));
    v.comecos.clear();
    v.desde = this.iso();
    this.d.avisar({ tipo: 'recarregar', id: v.a.assuntoId });
  }

  private exigir(id: string): Viva {
    const v = this.vivas.get(id);
    if (!v) throw new Error('a sessão não está aberta');
    return v;
  }

  viva(id: string): EstadoViva | undefined {
    const v = this.vivas.get(id);
    if (!v) return undefined;
    const aprovacoes = v.pedidos.size;
    const segundoPlano = this.tarefasVivas(v);
    // Parada entre turnos com tarefa em segundo plano viva: não espera a pessoa, espera a tarefa (o fim dela a acorda).
    const espera = aprovacoes === 0 && !v.emTurno && segundoPlano.length > 0;
    const pedidos = [...v.abertos.values()];
    // A pergunta lida do fim do texto é um palpite: com tarefa viva, o turno que o fim dela abre costuma respondê-la.
    const pergunta = v.emTurno || espera ? null : v.pergunta;
    const precisa: MotivoDoDono[] = [];
    if (pedidos.length) precisa.push({ tipo: 'permissao', texto: textoDaPermissao(pedidos), desde: pedidos[0]!.desde });
    // A pergunta registrada traz as opções: com ela, a pergunta lida do fim do texto (a mesma, em geral) não entra. É
    // um pedido explícito à pessoa, e vale também com tarefa em segundo plano viva: senão o cartão ficaria em
    // "Esperando 1 tarefa em segundo plano", sem os botões da resposta.
    const registradas = v.emTurno ? [] : v.abertas;
    if (registradas.length) precisa.push(...registradas.map(motivoDaPerguntaRegistrada));
    else if (pergunta) precisa.push({ tipo: 'pergunta', texto: pergunta.texto, desde: v.perguntaEm });
    // Só a espera da tarefa, sem nada da pessoa, continua "trabalhando"; o texto da espera fica no "agora" nos dois casos.
    const soEspera = espera && registradas.length === 0;
    return {
      estado: aprovacoes === 0 && (v.emTurno || soEspera) ? 'trabalhando' : precisa.length ? 'esperando' : 'aguardando-mensagem',
      emTurno: v.emTurno,
      aprovacoes,
      agora: espera ? textoDaEspera({ n: segundoPlano.length, descricao: segundoPlano[0]!.descricao }) : v.agora,
      modeloEmUso: v.modeloEmUso,
      esforcoEmUso: v.esforcoEmUso,
      modo: v.modo,
      segundoPlano,
      pergunta,
      pedidos: pedidos.map((p) => ({ ...p })),
      precisa,
      ...(!v.emTurno && v.esperas.length ? { esperas: v.esperas } : {}),
    };
  }

  /** Com que configuração do projeto a sessão viva abriu; undefined: não está viva. */
  projeto(id: string): ConfigDoProjeto | undefined {
    const v = this.vivas.get(id);
    return v ? (v.a.projeto ?? { confia: false }) : undefined;
  }

  ids(): string[] {
    return [...this.vivas.keys()];
  }

  /** O fio ao vivo: tudo o que a sessão produziu desde `desde`. O que veio antes está na transcrição. */
  fio(id: string): { desde: string; eventos: EventoFio[] } | undefined {
    const v = this.vivas.get(id);
    return v ? { desde: v.desde, eventos: v.eventos.map((e) => ({ ...e })) } : undefined;
  }

  ultimoErro(id: string): { em: string; txt: string } | undefined {
    return this.erros.get(id);
  }

  /**
   * `anexos`: a mensagem leva arquivos. `texto` é o que vai à sessão (com o bloco dos caminhos), `blocos`, as imagens e
   * os PDFs que vão dentro dela, e o fio mostra `noFio` (o que a pessoa escreveu) com as fichas.
   * `visivel`: o que o fio mostra quando `texto` leva na frente uma nota do Quadro que não é da pessoa (a instrução de
   * registro para a sessão que já existia); sem ele, o fio mostra `texto`.
   * `doQuadro`: a mensagem é a acordada de uma espera que a pessoa armou, um texto fixo do Quadro. O fio a mostra como
   * "Quadro" (`origem: 'quadro'`), e ela não fecha pergunta registrada (não é resposta da pessoa).
   */
  enviar(id: string, texto: string, anexos?: { noFio: string; lote: string; lista: AnexoDoFio[]; blocos: BlocoDeAnexo[] }, visivel?: string, doQuadro = false): void {
    const v = this.exigir(id);
    // Com a entrada fechada a mensagem não chegaria a ninguém: recusa em vez de responder "enviada".
    if (v.encerrando) throw new Error('a sessão está sendo encerrada');
    if (v.entradaFechada) throw new Error('a entrada da sessão já foi fechada e o processo ainda não saiu: encerre a sessão de novo antes de mandar mensagem');
    const ocupada = v.emTurno;
    v.consulta.enviar(texto, anexos?.blocos);
    if (!ocupada) this.medir({ tipo: 'turno', id, em: this.d.agora() });
    const noFio = anexos ? anexos.noFio : (visivel ?? texto);
    const evento = this.acrescentar(v, { k: 'u', txt: noFio.slice(0, MAX_TEXTO_FIO), origem: doQuadro ? 'quadro' : 'humano', cortado: noFio.length > MAX_TEXTO_FIO, ...(anexos ? { lote: anexos.lote, anexos: anexos.lista } : {}) });
    if (ocupada) v.naFila.push(evento.id);
    else v.comecos.add(evento.id);
    v.emTurno = true;
    v.pergunta = null;
    v.perguntaEm = null;
    // Turno novo: o que o turno anterior disse do limite não vale para este.
    if (!ocupada) {
      v.semLimite = null;
      v.falaDeLimite = false;
    }
    // A mensagem mandada com a sessão ocupada só chega no turno dela: até lá, o que a sessão perguntar ainda espera.
    if (!ocupada && !doQuadro) v.abertas = [];
    // A espera registrada vale até a mensagem seguinte, da pessoa ou do Quadro (a acordada é o fim dela).
    if (!ocupada) v.esperas = [];
    v.agora = `${doQuadro ? 'Quadro' : 'Você'}: ${encurtar(noFio || (anexos?.lista.length === 1 ? '1 anexo' : `${anexos?.lista.length ?? 0} anexos`), 220)}`;
    this.avisarFio(v, [evento]);
    this.d.avisar({ tipo: 'estado', id });
    this.armarOciosidade(v);
  }

  async interromper(id: string): Promise<void> {
    const v = this.exigir(id);
    v.interrompendo = v.emTurno;
    await v.consulta.interromper();
  }

  /** As tarefas em segundo plano da sessão viva, com o que o SDK disse de cada uma; vazio sem sessão viva. */
  tarefasDe(id: string): TarefaEmAndamento[] {
    const v = this.vivas.get(id);
    return v ? detalhesEmSegundoPlano(v.tarefas) : [];
  }

  /**
   * "Não precisa mais": pede ao SDK para parar uma tarefa em segundo plano desta sessão. Só uma tarefa que a
   * sessão tem viva agora: o id nunca vai ao SDK sem ser um dos que ele mesmo informou. false: a tarefa não existe mais
   * (já terminou). O fim chega pelo `task_notification` de sempre, e o fio conta.
   */
  async pararTarefa(id: string, tarefaId: string): Promise<boolean> {
    const v = this.exigir(id);
    if (!emSegundoPlano(v.tarefas).some((t) => t.id === tarefaId)) return false;
    await v.consulta.pararTarefa(tarefaId);
    return true;
  }

  /**
   * A resposta da pessoa a um pedido de permissão. false: o pedido não existe mais. `cortado`: o pedido não coube
   * inteiro no fio e não se aprova (negar pode), por nenhum cliente: a pessoa aprova o que lê.
   */
  responder(id: string, pedidoId: string, aprovar: boolean): boolean | 'cortado' {
    const fechar = this.vivas.get(id)?.pedidos.get(pedidoId);
    if (!fechar) return false;
    if (aprovar && this.cortados.has(pedidoId)) return 'cortado';
    fechar(aprovar ? 'aprovado' : 'negado', aprovar);
    return true;
  }

  async definirModo(id: string, modo: ModoPermissao): Promise<void> {
    const v = this.exigir(id);
    if (v.a.leitura && modoNaLeitura(modo) !== modo) throw new Error('filha de leitura não aceita edições nem o modo automático: ela roda na pasta do pai');
    if (modo === 'auto') v.avisouAuto = false;
    await v.consulta.definirModo(modo);
    v.modo = modo;
    this.d.avisar({ tipo: 'estado', id });
  }

  async definirModelo(id: string, modelo: string | undefined): Promise<void> {
    await this.exigir(id).consulta.definirModelo(modelo);
  }

  /** O esforço da sessão viva, a partir do próximo turno; `undefined` tira a escolha (o `init` seguinte diz o que valeu). */
  async definirEsforco(id: string, esforco: Esforco | undefined): Promise<void> {
    await this.exigir(id).consulta.definirEsforco(esforco);
  }

  /** Esvazia o fio ao vivo (capítulo novo): o que já aconteceu passa a vir da transcrição. */
  reiniciarJanela(id: string): void {
    const v = this.vivas.get(id);
    if (v) this.reiniciar(v);
  }

  /** Uma nota do Quadro no fio ao vivo (por exemplo, "começou sem o histórico"). */
  anotar(id: string, txt: string): void {
    const v = this.vivas.get(id);
    if (v) this.avisarFio(v, [this.acrescentar(v, { k: 'n', txt })]);
  }

  /** Encerra a consulta e espera o processo sair. false: não saiu, e a sessão continua aqui. */
  encerrar(id: string): Promise<boolean> {
    const v = this.vivas.get(id);
    if (!v) return Promise.resolve(true);
    // Um encerramento de cada vez por sessão: ociosidade, troca de conta e "Encerrar sessão" esperam o mesmo.
    v.encerramento ??= this.encerrarViva(v).finally(() => {
      v.encerramento = null;
    });
    return v.encerramento;
  }

  private async encerrarViva(v: Viva): Promise<boolean> {
    v.encerrando = true;
    v.entradaFechada = true;
    let saiu = false;
    try {
      saiu = await v.consulta.encerrar();
    } catch {
      saiu = false;
    }
    if (!saiu) {
      v.encerrando = false;
      return false;
    }
    let prazo: NodeJS.Timeout | undefined;
    await Promise.race([v.fim, new Promise<void>((ok) => (prazo = setTimeout(ok, 2000)))]);
    clearTimeout(prazo);
    this.finalizar(v, null);
    return true;
  }

  /** Espera o encerramento em curso (por ociosidade, por exemplo) terminar. Sem encerramento, volta na hora. */
  async esperarEncerramento(id: string): Promise<void> {
    await this.vivas.get(id)?.encerramento?.catch(() => false);
  }

  /** A entrada da sessão viva já foi fechada (um encerramento que não saiu): ela não recebe mais mensagem. */
  entradaFechada(id: string): boolean {
    return this.vivas.get(id)?.entradaFechada === true;
  }

  async encerrarTodas(): Promise<void> {
    await Promise.all(this.ids().map((id) => this.encerrar(id)));
  }
}
