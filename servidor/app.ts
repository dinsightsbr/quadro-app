// Junta as peças: índice das sessões, estado do quadro, processos, limites, git e gh.
// Tudo o que a API oferece passa por aqui. Ações que mexem fora do Quadro respeitam cfg.simular.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  Assunto,
  AssuntoDetalhe,
  Conta,
  ContaComUso,
  EventoFio,
  Fio,
  IssueLida,
  PainelIssues,
  PlanoFechamento,
  Quadro,
  RefPr,
  ResultadoAcao,
  ResultadoAoLado,
  ResultadoFechamento,
  Saude,
  StatusPr,
  WorktreeAssunto,
  Esforco,
  ModoPermissao,
  OpcoesNovoAssunto,
  PedidoFilha,
  PedidoNovoAssunto,
  PlanoPromocao,
  ResultadoPromocao,
  RepoLocal,
  ResultadoCriacao,
  TerminalDoCartao,
} from '../compartilhado/tipos.ts';
import { blocoDaIssue, lerIssue } from './acoes/textoDaIssue.ts';
import { acharClaude } from './acoes/binario.ts';
import { continuarEmOutraConta, continuarSemJanela, copiarSessao } from './acoes/continuar.ts';
import { criarTerminalRemoto, type LadoTerminal, type TerminalRemoto } from './acoes/terminalRemoto.ts';
import { executarFechamento, simularFechamento, type EntradaFechar } from './acoes/fechar.ts';
import { modoNaLeitura } from '../compartilhado/modos.ts';
import { ehEsforco, ESFORCOS_DO_QUADRO } from '../compartilhado/esforcos.ts';
import { criarAssunto as acaoCriarAssunto, criarFilha as acaoCriarFilha, MAX_MENSAGEM, MODOS_DO_QUADRO, type IssueEscolhida } from './acoes/novoAssunto.ts';
import { planejarPromocao, planoPublico, promoverFilha, type FilhaParaPromover } from './acoes/promover.ts';
import { criarRegistro } from './acoes/registro.ts';
import { abrirTerminal, comandoRetomar, type AbrirTerminal } from './acoes/terminal.ts';
import { RegistroDoApp } from './appClaude.ts';
import { acrescentarLinha, existe, fecharPastaDeDados, limparTemporarios } from './arquivos.ts';
import { expandirTil, type Config } from './config.ts';
import { CONTA_PADRAO, lerContasComAvisos } from './contas.ts';
import { comApi, AVISO_PAGA_POR_USO, emDolares, recusaDaChave, situacaoDoGasto, TETO_PADRAO_USD, textoDoGasto, type ContasApi as ContasApiDaTela, type GastoDaContaApi } from '../compartilhado/contaApi.ts';
import { pastaDeChaves } from './contas/guardado.ts';
import { apagarChave, arquivoDaChave, ErroDaChave, estadoDaChave, gravarChave } from './contas/chaveApi.ts';
import { ContasApi, ErroContaApi, MAX_CONTAS_API, type ContaApiGravada } from './contas/contasApi.ts';
import { ErroEstado, Estado, type NotaDoFio } from './estado.ts';
import { CacheTtl, rodar, type Rodar } from './exec.ts';
import { capitulosDoAssunto, faixaDe } from './capitulos.ts';
import { contarDoClaude, lerFio, lerHistoria, MAX_ATE_A_ANCORA, type PaginaFio } from './fio.ts';
import { criarGh } from './gh.ts';
import { IndiceSessoes } from './indice.ts';
import { Issues, issuesParaNovoAssunto } from './issues.ts';
import { comUso } from './contas/uso.ts';
import { FUSO } from './fuso.ts';
import { criarLeitorDeUso, type AmostraUso } from './limites.ts';
import { amostraDoEvento, ARQUIVO_USO, gravarAmostra } from './contas/usoPorEvento.ts';
import { lerLimiteGravado, limiteDoCorte, textoDoLimite } from '../compartilhado/limiteDaConta.ts';
import { lerRefIssue } from '../compartilhado/elo.ts';
import { LivroDeMedidas, Medidor, mesDe } from './medida.ts';
import { ehUuid, lerProcessos, PROC_DO_LINUX, psFalhou, sessaoEmUso, type LeituraProcessos, type ProcessoClaude, type UsoDaSessao } from './processos.ts';
import { calcularProgresso } from './progresso.ts';
import { Prs } from './prs.ts';
import { maisRecentePorCwd, montarAssuntos, montarQuadro, type AssuntoInterno, type EntradaQuadro, type QuadroBase } from './quadro.ts';
import { mesmoValor } from './versao.ts';
import { Repositorios, type RepoInfo } from './repositorio.ts';
import { pastaDeRetomada } from './retomada.ts';
import { GerenteSessoes, type Abertura, type AvisoSessao } from './sessoes/gerente.ts';
import { interrompidasNaPartida, MOTIVO_ENCERRADA, MOTIVO_TETO, NOTA_RETOMADA_POR_FORA, prefixoDasInterrompidas, registrarInterrompidas, retomadaPorFora } from './sessoes/interrompidas.ts';
import type { UltimoEvento } from './transcricao.ts';
import { FERRAMENTAS_AO_LADO, MAX_PERGUNTA_AO_LADO, MAX_TURNOS_AO_LADO, PerguntasAoLado, TETO_USD_AO_LADO } from './sessoes/perguntaAoLado.ts';
import { abrirConsultaSdk, type AbrirConsulta, type MensagemSdk } from './sessoes/sdk.ts';
import { ehIdDeTarefa } from '../compartilhado/segundoPlano.ts';
import { criarPassagem, travaDePassagem, type Passagem } from './acoes/passar.ts';
import { conferirAssumir, intrusoNaAssumida, JA_E_DO_QUADRO, NOTA_SAIU_DA_FRENTE, notaDeAssumida, retomadaPorForaNaViva, usoQueImpedeAssumir, type ConferenciaDeAssumir } from './acoes/assumir.ts';
import { criarGerenteDeMaquinas, type GerenteDeMaquinas } from './maquinas/gerente.ts';
import type { Ligacao } from './maquinas/par.ts';
import { ligacaoPorTunel } from './maquinas/tunel.ts';
import { ambienteDoTerminal, claudeDoSdk, comandoDoClaude, comandoSimulado, type ProgramaDoTerminal } from './terminal/comando.ts';
import { assuntoDoTerminalDeComandos, criarTerminaisDeComandos } from './terminal/comandos.ts';
import { ErroLimiteDeTerminais, ErroTerminalAberto, GerenteTerminais, MAX_TERMINAIS, type AssinaturaDoTerminal, type AvisoTerminal } from './terminal/gerente.ts';
import { abrirPty, tamanhoValido, type AbrirPty, type OpcoesPty } from './terminal/pty.ts';
import type { ListaAvisos, VersaoDoQuadro } from '../compartilhado/tipos.ts';
import { criarAtualizador } from './atualizar.ts';
import { criarGuardaDeModelos } from './sessoes/modelos.ts';
import { ehNomeDeModelo, modelosVistos, type ModeloDoQuadro, type ModelosDaConta } from '../compartilhado/modelos.ts';
import { avisosRecebidos, CaixaDeAvisos, pendenciasDoQuadro } from './avisos.ts';
import type { CustosExportados, LivroDeCustos } from '../compartilhado/tipos.ts';
import { exportarCsv, LeitorDeCustos, type ContextoDeCusto } from './custos.ts';
import { criarCi } from './ci/runs.ts';
import type { CiDaMaquina } from '../compartilhado/ci.ts';
import { criarCadastro, type ServicoCadastro } from './cadastro/cadastro.ts';
import { criarClonesConhecidos } from './cadastro/clonesConhecidos.ts';
import { criarAnexos } from './anexos.ts';
import { comBlocoDosAnexos, type AnexoDoFio } from '../compartilhado/anexos.ts';
import { LEMBRETE_DE_REGISTRO, VERSAO_DA_INSTRUCAO_DE_REGISTRO, type AbasDaConversa } from '../compartilhado/abasDaConversa.ts';
import { lerAcordarGravado, lerMensagemDoQuadro } from '../compartilhado/acordar.ts';
import { carregarRegrasDeAcordar, type RegrasLidasDeAcordar } from './acordar/regras.ts';
import { criarAcordar, type Acordar, type PedidoDeArmar } from './acordar/servico.ts';
import { diaNoFuso } from './acordar/tempo.ts';
import { lerArtefato, type ArtefatoLido } from './abas/arquivo.ts';
import { LeitorDasAbas } from './abas/leitor.ts';
import { artefatosDosMarcos, decisoesDosMarcos, extrator, type Marco } from './abas/montar.ts';
import type { RepoDeConfianca, RespostaDeConfiar } from '../compartilhado/confianca.ts';
import { abrirConfianca, arquivoDaConfianca, oQueRodaSozinho, rodarComConfianca } from './confianca.ts';
import type { ConfigDoProjeto } from './sessoes/sdk.ts';

export const VERSAO = '0.1.0';
const INTERVALO_MS = 5000;
/** Os modelos "vistos em uso": os do livro de custos dos últimos dias, relidos de fundo no máximo a cada 10 minutos. */
const VISTOS_DE_DIAS = 7;
const VISTOS_VALEM_MS = 10 * 60_000;
/** A API leva até isto de vistos; a tela tira os que a lista da conta já tem e mostra poucos. */
const MAX_VISTOS_NA_API = 20;
const EVENTOS_POR_PAGINA = 60;

/** Erro com o status HTTP que a rota deve devolver. */
export class ErroApp extends Error {
  readonly status: number;
  /** O que vai junto no corpo da resposta de erro (só dados que a tela usa, nunca segredo). */
  readonly extra: Record<string, unknown> | undefined;
  constructor(status: number, mensagem: string, extra?: Record<string, unknown>) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

/** `arquivadas`: mostrar também as conversas arquivadas no app do Claude; sem ele, ficam escondidas. */
export type Filtros = { headless: boolean; dias: number | null; arquivadas?: boolean };
/** Tudo o que existe, sem esconder nada pelos filtros: é o que as ações e o aviso de mudança olham. */
const TUDO: Filtros = { headless: true, dias: null, arquivadas: true };
export type Ouvinte = (evento: 'quadro' | 'assunto' | 'issues' | 'fio' | 'aviso', dados: unknown) => void;

export type App = {
  saude(): Saude;
  /**
   * O CI à vista: os runs em fila e em andamento dos repositórios com assunto
   * vivo nesta máquina (`gh run list`, só leitura, na fila de fundo, com cache de 2 min e meio).
   */
  ci(): Promise<CiDaMaquina>;
  /** A versão do Quadro desta máquina. `buscar`: roda antes o `git fetch origin main` (no máximo a cada 5 min). */
  versao(o: { buscar: boolean }): Promise<VersaoDoQuadro>;
  /** "Atualizar" o Quadro desta máquina (`servidor/atualizar.ts`). `por`: o quadro daqui ou outra máquina. */
  atualizar(por: string): Promise<ResultadoAcao>;
  /** Os avisos depois de `desde` (`servidor/avisos.ts`). `soDestaMaquina`: para o par, sem os que vieram de outras. */
  avisos(desde: number, o?: { soDestaMaquina?: boolean }): ListaAvisos;
  filtrosPadrao(): Filtros;
  quadro(f: Filtros): Quadro;
  detalhe(id: string): Promise<AssuntoDetalhe | null>;
  /** `ancora`: a página vai até a última mensagem da pessoa, e a resposta diz onde ela está. */
  fio(id: string, o: { capitulo?: number; antes?: number; ancora?: boolean }): Promise<Fio | null>;
  fixarObjetivo(id: string, objetivo: string): Promise<void>;
  editarTitulo(id: string, titulo: string): Promise<void>;
  definirPai(id: string, pai: string | null): Promise<void>;
  /** A conferência da passada: o quadro mudou desde o último aviso? Se mudou, avisa a tela (evento `quadro`). */
  conferirMudanca(): void;
  mover(itens: { id: string; x: number; y: number }[]): Promise<void>;
  limparPosicoes(): Promise<void>;
  /** Cor do assunto no quadro (uma da paleta); null tira a cor. */
  definirCor(id: string, cor: Assunto['cor']): Promise<void>;
  /**
   * O campo "Issue" do assunto: o texto que a pessoa escreveu (`#12`, `dono/nome#12` ou o link), null para "sem issue" ou
   * undefined para voltar ao elo automático (origem, branch e PR).
   */
  definirIssue(id: string, texto: string | null | undefined): Promise<void>;
  /** Cor do fundo de um grupo (a área do repositório `chave`); null tira a cor. O grupo pode ser de outra máquina. */
  definirCorDoGrupo(chave: string, cor: Assunto['cor']): Promise<void>;
  continuar(id: string, contaId: string): Promise<ResultadoAcao>;
  /**
   * "Continuar aqui": a conversa aberta por fora passa a ser conduzida pelo Quadro (grava o vínculo e reabre com
   * `resume`), só com ninguém mais nela.
   */
  assumir(id: string): Promise<ResultadoAcao>;
  /**
   * "Continuar aqui" numa conta que a pessoa escolheu: a conversa aberta por fora é copiada para essa conta
   * (a cópia de sempre de "Continuar em outra conta") e o Quadro passa a conduzir a cópia, com as conferências do
   * `assumir`.
   */
  continuarAqui(id: string, contaId: string): Promise<ResultadoAcao>;
  abrirNoTerminal(id: string): Promise<ResultadoAcao>;
  abrirNoApp(id: string): Promise<ResultadoAcao>;
  simularFechar(id: string): Promise<PlanoFechamento>;
  confirmarFechar(id: string, assinatura: string): Promise<ResultadoFechamento>;
  arquivo(): Assunto[];
  reabrir(id: string): Promise<void>;
  issues(forcar: boolean): Promise<PainelIssues>;
  /** O texto de uma issue aberta (`gh issue view`), para a tela mostrar antes de "Novo assunto" o mandar à sessão. */
  lerIssue(repo: string, numero: number): Promise<IssueLida>;
  /** O livro de custos desta máquina: só leitura das medidas das sessões e das perguntas ao lado. */
  custos(): Promise<LivroDeCustos>;
  /** O CSV do livro de custos, gravado em `<dados>/custos/` (nunca sobrescreve). */
  exportarCustos(): Promise<CustosExportados>;
  /** "Clonar lá": o clone de um repositório que falta aqui, para receber um assunto de outra máquina. Vale pelo repasse. */
  cadastro: ServicoCadastro;
  // Conversa no cartão: só para as sessões que o próprio Quadro abre.
  /** `deFora` (o par): sem as contas API, que só se usam pelo quadro desta máquina. */
  opcoesNovoAssunto(o?: { deFora?: boolean }): OpcoesNovoAssunto;
  criarAssunto(p: PedidoNovoAssunto, o?: { deFora?: boolean }): Promise<ResultadoCriacao>;
  criarFilha(paiId: string, p: PedidoFilha, o?: { deFora?: boolean }): Promise<ResultadoCriacao>;
  /**
   * As contas API: sessões pagas pela chave da API, com teto de gasto por mês.
   * Tudo aqui é só do quadro desta máquina (rotas `local`): a chave entra por `criar` ou `gravarChave`, vai para o
   * arquivo dela e não volta em resposta nenhuma. Em simular, nada é gravado: só descreve.
   */
  contasApi: {
    lista(): ContasApiDaTela;
    criar(d: { nome: unknown; tetoUsd?: unknown; chave?: unknown }): Promise<ResultadoAcao>;
    alterar(id: string, d: { nome?: unknown; tetoUsd?: unknown }): Promise<ResultadoAcao>;
    gravarChave(id: string, chave: unknown): Promise<ResultadoAcao>;
    apagarChave(id: string): Promise<ResultadoAcao>;
    remover(id: string): Promise<ResultadoAcao>;
  };
  /**
   * "Você confia nesta pasta?" (`servidor/confianca.ts`): a lista, a resposta e a volta atrás. Só do quadro desta máquina.
   * Uma ação que precisa da resposta volta com `confianca` e nada feito.
   */
  confianca: {
    lista(): RepoDeConfianca[];
    /** `versao`: a marca do que a caixa mostrou. Se a pasta mudou, nada é gravado, e o que há agora volta. */
    confiar(pasta: string, versao: string): Promise<RespostaDeConfiar>;
    tirar(id: string): Promise<ResultadoAcao>;
  };
  /**
   * `anexos`: os ids dos arquivos que esperam esta mensagem; com eles, o texto pode vir vazio. `semProjeto`: a pessoa
   * escolheu abrir sem a configuração do projeto, e a pergunta não volta nesta conversa.
   */
  enviarMensagem(id: string, texto: string, anexos?: string[], o?: { deFora?: boolean; semProjeto?: boolean }): Promise<ResultadoAcao>;
  /**
   * Anexos no chat: só do quadro desta máquina, só de assunto que o Quadro conduz. O arquivo fica na pasta de anexos do
   * assunto, na pasta de dados, até a mensagem sair (ou a pessoa tirar). Em simular nada é gravado.
   */
  anexos: {
    /** Antes de ler o corpo: a recusa (com o status), a descrição do que seria feito (simular) ou null (pode receber). */
    podeReceber(id: string): { status: number; erro: string } | { simulado: ResultadoAcao } | null;
    guardar(id: string, nome: string, dados: Buffer): Promise<AnexoDoFio | { status: number; erro: string }>;
    pendentes(id: string): Promise<AnexoDoFio[]>;
    descartar(id: string, anexoId: string): Promise<{ ok: boolean }>;
    ler(id: string, anexoId: string): Promise<{ nome: string; imagem: string | null; dados: Buffer } | null>;
  };
  /**
   * A pergunta ao lado: uma pergunta sobre a conversa, respondida por uma bifurcação da sessão que só lê, não grava nada
   * e sai depois de responder. Não interrompe a sessão, não entra na fila nem no fio dela e não muda o cartão. Em
   * simular, só descreve.
   */
  perguntarAoLado(id: string, pergunta: string): Promise<ResultadoAoLado>;
  interromper(id: string): Promise<void>;
  /**
   * "Não precisa mais": para uma tarefa em segundo plano da sessão viva, pelo `stopTask` do Claude Agent SDK, com o clique
   * da pessoa. O Quadro não mata processo: quem para é o Claude Code da sessão.
   */
  pararTarefa(id: string, tarefaId: string): Promise<ResultadoAcao>;
  responderPermissao(id: string, pedidoId: string, aprovar: boolean): Promise<void>;
  /**
   * O modelo, o modo e o esforço da sessão do assunto, cada um só se vier. Ficam gravados no assunto e, com a sessão
   * viva, valem a partir do próximo turno. `esforco: null` volta ao padrão da conta.
   */
  configurarSessao(id: string, c: { modelo?: string | null; modo?: ModoPermissao; esforco?: Esforco | null }): Promise<void>;
  encerrarSessao(id: string): Promise<ResultadoAcao>;
  trocarConta(id: string, contaId: string, o?: { deFora?: boolean }): Promise<ResultadoAcao>;
  /**
   * "Esperar até HH:MM": a pessoa decidiu esperar o limite da conta voltar. Só registra a espera à vista (`false` a
   * desfaz): nada é agendado, trocado nem enviado.
   */
  esperarLimite(id: string, esperar: boolean): Promise<ResultadoAcao>;
  /**
   * Acordar quando a espera termina (`servidor/acordar/servico.ts`): a pessoa arma, cancela e desliga por assunto; o
   * `passo` confere as esperas armadas e manda a mensagem de texto fixo. Em simular, só descreve.
   */
  acordar: {
    armar(id: string, p: PedidoDeArmar): Promise<ResultadoAcao>;
    desarmar(id: string, chave: string): Promise<ResultadoAcao>;
    ligar(id: string, ligado: boolean): Promise<ResultadoAcao>;
    passo(): Promise<void>;
  };
  /** "Promover a escrever": o que seria feito com a filha de leitura, sem mudar nada. */
  planoPromocao(id: string): Promise<PlanoPromocao>;
  /** Promove a filha de leitura a filha que escreve, com worktree e branch próprios, se o plano é o que a pessoa viu (`assinatura`). */
  promover(id: string, assinatura: string): Promise<ResultadoPromocao>;
  novoCapitulo(id: string): Promise<void>;
  tituloCapitulo(id: string, indice: number, titulo: string): Promise<void>;
  /**
   * Terminal do cartão: o `claude` interativo no lugar do fio, no servidor da máquina do assunto. Só um conduz a conversa
   * de cada vez: abrir encerra antes a sessão do SDK, e com o terminal vivo o fio não manda mensagem.
   */
  terminal: {
    abrir(id: string, tamanho: { cols: number; rows: number }): Promise<ResultadoAcao>;
    /** As teclas da pessoa. Nunca são gravadas nem registradas. */
    entrada(id: string, dados: string): void;
    tamanho(id: string, cols: number, rows: number): void;
    /** "Encerrar terminal" e "Voltar ao fio": encerra o programa e o assunto volta ao fio. */
    encerrar(id: string): Promise<ResultadoAcao>;
    /** A saída, a partir do último pedaço que a tela tem (`desde`); null: o assunto não tem terminal. */
    assinar(id: string, desde: string | null, ouvinte: (a: AvisoTerminal) => void): AssinaturaDoTerminal | null;
  };
  /**
   * "Rodar no terminal" (servidor/terminal/comandos.ts): o terminal de comandos do assunto, um shell da pessoa na pasta
   * do assunto com o comando de um bloco de código de uma mensagem do Claude escrito na linha, **sem Enter**. Ele não
   * conduz a conversa (o fio continua mandando mensagem), e o servidor nunca manda o Enter.
   */
  comandos: {
    /** Abre o shell (se não houver um aberto) e escreve `comando` na linha dele, sem Enter. `n`: o terminal (padrão 1). */
    escrever(id: string, comando: string, tamanho: { cols: number; rows: number }, n?: number): Promise<ResultadoAcao>;
    /** Abre um terminal de comandos sem escrever nada; sem `n`, o próximo número livre do assunto. */
    abrir(id: string, tamanho: { cols: number; rows: number }, n?: number): Promise<ResultadoAcao>;
    /** As teclas da pessoa (o Enter é dela). Nunca são gravadas nem registradas. */
    entrada(id: string, dados: string, n?: number): void;
    tamanho(id: string, cols: number, rows: number, n?: number): void;
    /** Fecha o terminal `n`; com um programa rodando na frente e sem `forcar`, só pede a confirmação. */
    encerrar(id: string, o?: { n?: number; forcar?: boolean }): Promise<ResultadoAcao>;
    assinar(id: string, desde: string | null, ouvinte: (a: AvisoTerminal) => void, n?: number): AssinaturaDoTerminal | null;
  };
  /**
   * As abas Decisões e Artefatos da conversa: o que a sessão registrou, o que a pessoa respondeu e os arquivos de se ver
   * que a sessão gravou na pasta do assunto. Só leitura; null: o assunto não existe.
   */
  abasDaConversa(id: string): Promise<AbasDaConversa | null>;
  /**
   * Os bytes de um artefato da conversa, para o visor da aba. Só um caminho que a conversa listou, dentro da pasta do
   * assunto depois de resolver os links, de extensão da lista e até o teto (`servidor/abas/arquivo.ts`).
   */
  artefato(id: string, caminho: string): Promise<ArtefatoLido>;
  // Outras máquinas.
  maquinas: GerenteDeMaquinas;
  /** O quadro desta máquina com o último quadro de cada máquina pareada. Nunca espera a rede. */
  quadroComMaquinas(f: Filtros): Quadro;
  /** Passar um assunto para outra máquina: as operações desta ponta e a coordenação. */
  passagem: Passagem;
  /**
   * "Abrir no terminal" e "Continuar em outra conta" de um assunto de outra máquina: a janela abre aqui, por ssh
   * (`abrir`, `continuar`). `local` é o lado desta máquina quando é outra que pede (`/par/terminal/*`).
   */
  terminalRemoto: TerminalRemoto & { local: LadoTerminal };
  /** Uma passada: relê o que mudou nas transcrições, nos processos e nos limites e avisa quem escuta. */
  ciclo(): Promise<void>;
  /** Começa a repetir o ciclo a cada 5 segundos. */
  iniciar(): void;
  aoMudar(fn: Ouvinte): () => void;
  parar(): Promise<void>;
};

const recusa = (mensagem: string): ResultadoAcao => ({ ok: false, simulado: false, mensagem, passos: [] });
const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function arvore(internos: Map<string, AssuntoInterno>, raizId: string): AssuntoInterno[] {
  const lista: AssuntoInterno[] = [];
  const vistos = new Set<string>();
  const fila = [raizId];
  while (fila.length) {
    const id = fila.shift()!;
    const i = internos.get(id);
    if (!i || vistos.has(id)) continue;
    vistos.add(id);
    lista.push(i);
    fila.push(...i.assunto.filhas);
  }
  return lista;
}

/** A raiz da família de um assunto: é dela o objetivo que as filhas herdam. */
function raizDe(internos: Map<string, AssuntoInterno>, i: AssuntoInterno): AssuntoInterno {
  let raiz = i;
  for (let n = 0; raiz.assunto.pai && n < 1000; n += 1) {
    const pai = internos.get(raiz.assunto.pai);
    if (!pai) break;
    raiz = pai;
  }
  return raiz;
}

/**
 * A pasta de onde retomar. Assunto que veio de outra máquina vale a pasta daqui, e a filha promovida, o worktree
 * dela: nos dois casos a transcrição ainda fala da pasta de antes.
 */
function pastaDoAssunto(i: AssuntoInterno): string | null {
  if (i.salvo.sdk && (i.salvo.passagens?.length || i.salvo.promocao)) return i.salvo.sdk.cwd;
  return i.principal ? pastaDeRetomada(i.principal) : i.assunto.cwd;
}

export async function criarApp(
  cfg: Config,
  sobrepor: Partial<{
    rodar: Rodar;
    agora: () => number;
    /** O prazo do status dos PRs em cache (padrão 3 min). */
    ttlDosPrsMs: number;
    home: string;
    abrirConsulta: AbrirConsulta;
    env: NodeJS.ProcessEnv;
    // Outras máquinas.
    ligar: (m: { host: string; soquete: string }) => Ligacao;
    prazoSituacaoMs: number;
    // Terminal do cartão.
    abrirPty: AbrirPty;
    /** O terminal roda o programa inofensivo do repositório mesmo fora do modo simular (`npm run demo`). */
    terminalSimulado: boolean;
    prazosDoTerminal: OpcoesPty['prazos'];
    // Terminal de comandos: a espera do prompt antes de escrever o comando na linha.
    escritaDoComando: { quietoMs?: number; maxMs?: number };
  }> = {},
): Promise<App> {
  const agora = sobrepor.agora ?? Date.now;
  // Em que repositórios a pessoa confia. Todo git do Quadro passa pela regra dela; só o "Atualizar", que roda no checkout
  // do próprio Quadro, fica de fora.
  const confianca = await abrirConfianca({ arquivo: arquivoDaConfianca(cfg.pastaDados), agora });
  if (confianca.aviso) console.error(`Aviso: ${confianca.aviso}`);
  const rodarSemRegra = sobrepor.rodar ?? rodar;
  const rodarCmd = rodarComConfianca({ rodar: rodarSemRegra, git: cfg.bin.git, confia: confianca.confia });
  const home = sobrepor.home ?? os.homedir();
  const pastaCache = path.join(cfg.pastaDados, 'cache');

  let { contas, apelidos } = await lerContasComAvisos(cfg, home);
  let amostras = new Map<string, AmostraUso>();
  /** Há arquivo de leituras de uso nesta máquina? Sem ele, os limites ficam "sem dados". */
  let temFonteDeUso = true;
  let processos: ProcessoClaude[] = [];
  /** A última leitura dos processos está completa? Sem isso, "Fechar assunto" não remove worktree. */
  let processosConfiaveis = false;
  /** O primeiro ciclo já descobriu o repositório das pastas das sessões? */
  let reposDescobertos = false;
  // A pasta de dados em 0700 antes de qualquer arquivo dela.
  const avisoDaPasta = await fecharPastaDeDados(cfg.pastaDados);
  if (avisoDaPasta) console.error(`Aviso: ${avisoDaPasta}`);
  // O temporário que um processo deixou ao cair no meio de uma gravação atômica.
  const sobras = await limparTemporarios(cfg.pastaDados);
  if (sobras.length) console.error(`Tirei ${sobras.length} temporário(s) de gravações que um processo deixou ao cair: ${sobras.slice(0, 5).join(', ')}`);
  const estado = await Estado.abrir(path.join(cfg.pastaDados, 'estado.json'));
  // As tarefas em segundo plano que as sessões tinham quando o servidor de antes parou morreram com ele: o fio de cada
  // assunto ganha a nota, e a próxima mensagem da pessoa avisa a sessão. Em simular, nada muda.
  if (!cfg.simular) {
    const interrompidas = await interrompidasNaPartida(estado, new Date(agora()).toISOString()).catch((e: unknown) => {
      console.error(`Aviso: não consegui registrar as tarefas em segundo plano interrompidas pelo reinício: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    });
    if (interrompidas.length) console.error(`O reinício interrompeu tarefas em segundo plano de ${interrompidas.length} sessão(ões) do Quadro: o fio de cada uma diz quais.`);
  }
  // A medida da execução: um arquivo por assunto em <dados>/medidas, só de acréscimo.
  const livroDeMedidas = await LivroDeMedidas.abrir(path.join(cfg.pastaDados, 'medidas'));
  const medidor = new Medidor(livroDeMedidas);
  // As contas API: o registro do Quadro, à parte das contas de assinatura. `contas` continua só com as de
  // assinatura.
  const contasApi = await ContasApi.abrir({ arquivo: path.join(cfg.pastaDados, 'contas-api.json'), pasta: path.join(cfg.pastaDados, 'contas-api'), agora });
  if (contasApi.aviso()) console.error(`Aviso: ${contasApi.aviso()}`);
  const indice = new IndiceSessoes({ contas: () => [...contas, ...contasApi.contas()], arquivoCache: path.join(pastaCache, 'indice.json') });
  await indice.carregarCache();
  // O registro do app do Claude (a marca de arquivada) é lido nas passadas, nunca aqui: a primeira leitura é grande.
  const registroApp = new RegistroDoApp({ pasta: cfg.pastaRegistroApp });
  const repos = new Repositorios(rodarCmd, cfg.bin.git);
  // "Clonar lá": os clones que o Quadro trouxe da lista do cadastro entram nos repositórios conhecidos (só a leitura de
  // sempre, `git rev-parse` e `remote get-url`, na partida e depois de cada clone).
  const clonesConhecidos = criarClonesConhecidos(path.join(cfg.pastaDados, 'clones.json'));
  await clonesConhecidos.carregar();
  const gh = criarGh(rodarCmd, cfg.bin.gh);
  // O push com o CI do commit anterior ainda rodando vira uma nota no fio dos assuntos donos do PR.
  const prs = new Prs({ gh, arquivoCache: path.join(pastaCache, 'prs.json'), agora, ...(sobrepor.ttlDosPrsMs ? { ttlMs: sobrepor.ttlDosPrsMs } : {}), aoEmpurrar: (ref) => void aoEmpurrarNoPr(ref).catch(() => {}) });
  await prs.carregar();
  const issues = new Issues({ gh, agora, repos: () => reposLocais().flatMap((r) => (r.chave.includes(':') ? [] : [r.chave])) });
  const registrar = criarRegistro(path.join(cfg.pastaDados, 'acoes.log'), () => new Date(agora()));
  const abrir: AbrirTerminal = (comando) =>
    abrirTerminal({ rodar: rodarCmd, simular: cfg.simular, terminal: cfg.terminal, osascript: cfg.bin.osascript }, comando);
  /** Só no macOS o Quadro tem Terminal para abrir (pelo `osascript`) e app do Claude. Fora dele, o comando volta para a pessoa copiar. */
  const temTerminal = cfg.plataforma === 'darwin';
  /** No Linux, a pasta (e, sem o `ps`, a linha de comando) de cada processo sai do `/proc`. */
  const proc = cfg.plataforma === 'linux' ? PROC_DO_LINUX : null;
  const alteracoes = new CacheTtl<number | null>(8000, agora);

  const ouvintes = new Set<Ouvinte>();
  const emitir: Ouvinte = (evento, dados) => {
    for (const fn of ouvintes) {
      try {
        fn(evento, dados);
      } catch {
        // um ouvinte quebrado não derruba os outros
      }
    }
  };

  // Outras máquinas: a ligação de verdade é um túnel `ssh -N -L`, aberto sob demanda e nunca em modo simular.
  const maquinas = await criarGerenteDeMaquinas({
    arquivo: cfg.arquivoMaquinas,
    nome: cfg.maquina,
    soquete: cfg.soquete,
    simular: cfg.simular,
    agora,
    ligar: sobrepor.ligar ?? ((m) => ligacaoPorTunel({ ssh: cfg.bin.ssh, host: m.host, soqueteRemoto: m.soquete, pastaDados: cfg.pastaDados })),
    aoMudar: () => emitir('quadro', { em: new Date(agora()).toISOString() }),
  });

  /** Primeira mensagem de uma filha que ainda não respondeu: se a bifurcação falhar, ela recomeça com isto. */
  const primeiras = new Map<string, string>();
  /** O servidor está parando: a sessão que sai com tarefa em segundo plano viva fica para a partida seguinte avisar. */
  let parando = false;
  // A lista de modelos de cada conta: a última leitura boa do Claude Code, que vem de carona quando uma sessão do
  // Quadro abre. Só leitura; em memória e em `<dados>/cache/modelos.json` (`0600`).
  const modelosDasContas = criarGuardaDeModelos({ arquivo: path.join(pastaCache, 'modelos.json'), agora });
  await modelosDasContas.carregar();
  const gerente = new GerenteSessoes({
    modelos: { lida: (contaId, l) => void modelosDasContas.anotar(contaId, l), versao: (contaId, v) => modelosDasContas.anotarVersao(contaId, v) },
    abrir: sobrepor.abrirConsulta ?? abrirConsultaSdk,
    env: sobrepor.env ?? process.env,
    agora,
    ...(cfg.sdkClaude ? { claude: cfg.sdkClaude } : {}),
    ociosaMs: cfg.ociosaMs,
    ...(cfg.tetoSegundoPlanoMs ? { tetoSegundoPlanoMs: cfg.tetoSegundoPlanoMs } : {}),
    avisar: (a) => aoAvisoDaSessao(a),
    medir: (e) => medidor.registrar(e),
    uso: (contaId, m) => aoUsoDaSessao(contaId, m),
  });
  // A pergunta ao lado: consultas à parte, fora do gerente (não mudam o cartão nem a fila da sessão). Do que acontece
  // nelas só fica o custo, em `<dados>/perguntas-ao-lado/livro.jsonl` (`0600`), sem a pergunta nem a resposta.
  const livroDasPerguntas = path.join(cfg.pastaDados, 'perguntas-ao-lado', 'livro.jsonl');
  let gravandoPergunta: Promise<unknown> = Promise.resolve();
  const perguntas = new PerguntasAoLado({
    abrir: sobrepor.abrirConsulta ?? abrirConsultaSdk,
    env: sobrepor.env ?? process.env,
    agora,
    ...(cfg.sdkClaude ? { claude: cfg.sdkClaude } : {}),
    registrar: (l) => {
      gravandoPergunta = gravandoPergunta.then(() => acrescentarLinha(livroDasPerguntas, `${JSON.stringify(l)}\n`)).catch(() => {});
    },
  });

  // Terminal do cartão: em simular e na demonstração roda o programa inofensivo do repositório, nunca o `claude`.
  const terminalSimulado = cfg.simular || sobrepor.terminalSimulado === true;
  const terminais = new GerenteTerminais({
    abrirPty: sobrepor.abrirPty ?? abrirPty,
    python: cfg.bin.python,
    agora,
    ...(sobrepor.prazosDoTerminal ? { prazos: sobrepor.prazosDoTerminal } : {}),
    // O terminal de comandos (`comando:<assunto>`) avisa o assunto dele: o painel relê e mostra (ou tira) a gaveta.
    avisar: (id) => emitir('assunto', { id: assuntoDoTerminalDeComandos(id) ?? id }),
  });
  // "Rodar no terminal": o shell da pessoa na pasta do assunto, com o comando escrito e sem Enter.
  const comandos = criarTerminaisDeComandos({
    terminais,
    max: MAX_TERMINAIS,
    simulado: terminalSimulado,
    programaSimulado: comandoSimulado,
    env: sobrepor.env ?? process.env,
    registrar,
    ...(sobrepor.escritaDoComando ? { escrita: sobrepor.escritaDoComando } : {}),
  });
  // Anexos no chat: `<dados>/anexos/<assunto>/`, fora do repositório e do worktree.
  const anexos = criarAnexos({ raiz: path.join(cfg.pastaDados, 'anexos'), agora });
  // "Atualizar" o Quadro desta máquina. O npm roda com a pasta do node deste servidor no PATH: sob o systemd, o PATH
  // não tem o do nvm, e o npm e o build são scripts `#!/usr/bin/env node`.
  const atualizador = criarAtualizador({
    pasta: cfg.atualizar.pasta,
    maquina: cfg.maquina,
    simular: cfg.simular,
    reinicio: cfg.atualizar.reinicio,
    rodar: rodarSemRegra,
    bin: { git: cfg.bin.git, npm: cfg.bin.npm, systemctl: cfg.bin.systemctl },
    envNpm: { PATH: [path.dirname(process.execPath), process.env.PATH ?? ''].filter(Boolean).join(path.delimiter) },
    registrar,
    agora,
    // Reiniciar derruba as sessões do SDK e os terminais deste servidor: no meio de um turno, não.
    ocupado: () => {
      const turnos = gerente.ids().filter((id) => gerente.viva(id)?.emTurno).length;
      const vivos = terminais.vivos().length;
      if (!turnos && !vivos) return null;
      const partes = [turnos ? `${turnos} ${turnos === 1 ? 'sessão do Quadro está' : 'sessões do Quadro estão'} no meio de um turno` : '', vivos ? `${vivos} ${vivos === 1 ? 'terminal do cartão está aberto' : 'terminais do cartão estão abertos'}` : ''];
      return partes.filter(Boolean).join(' e ');
    },
  });
  /**
   * Os modelos vistos em uso nesta máquina nos últimos dias: saem do livro de custos, que já guarda o modelo de cada
   * execução. Nenhuma leitura a mais de transcrição. Relido de fundo, no máximo a cada 10 minutos; quem pede leva o que
   * já se sabe.
   */
  let emUso: { em: number; ids: string[] } = { em: 0, ids: [] };
  let lendoEmUso = false;
  function vistosEmUso(): ModeloDoQuadro[] {
    return modelosVistos(idsEmUso(), [], MAX_VISTOS_NA_API);
  }
  function idsEmUso(): string[] {
    if (!lendoEmUso && agora() - emUso.em > VISTOS_VALEM_MS) {
      lendoEmUso = true;
      void (async () => {
        const desde = new Date(agora() - VISTOS_DE_DIAS * 86_400_000).toISOString();
        const { linhas } = await leitorDeCustos.linhasGuardadas(await contextoDeCusto());
        const ids = new Set<string>();
        for (const l of linhas) if (l.modelo && l.em >= desde) ids.add(l.modelo);
        emUso = { em: agora(), ids: [...ids].sort() };
      })()
        .catch(() => {
          emUso = { em: agora(), ids: emUso.ids };
        })
        .finally(() => {
          lendoEmUso = false;
        });
    }
    return emUso.ids;
  }
  /** O que a tela recebe para o seletor de modelo da conta: a lista (se há leitura) e os vistos em uso que ela não tem. */
  function modelosParaATela(contaId: string | null | undefined): { modelos?: ModelosDaConta; modelosVistos?: ModeloDoQuadro[] } {
    const m = modelosDasContas.daConta(contaId);
    if (!m) return {};
    const vistos = vistosEmUso();
    return { modelos: m, ...(vistos.length ? { modelosVistos: vistos } : {}) };
  }

  // Os avisos: o que passou a precisar da pessoa, no evento `aviso` e em <dados>/avisos.jsonl.
  const caixa = await CaixaDeAvisos.abrir({ arquivo: path.join(cfg.pastaDados, 'avisos.jsonl'), maquina: cfg.maquina, agora, emitir: (a) => emitir('aviso', a) });
  let remotasLidasEm = 0;
  /** Uma leitura de cada vez: a passada não espera por ela. */
  let lendoAvisos = false;
  const AVISOS_REMOTOS_MS = 30_000;
  async function observarAvisos(q: Quadro): Promise<void> {
    // Durante a primeira varredura o quadro vai enchendo: o ponto de partida só é marcado com ele inteiro.
    if (q.varredura.concluida) caixa.observar('assuntos', pendenciasDoQuadro(q));
    if (lendoAvisos) return;
    lendoAvisos = true;
    try {
      // As máquinas pareadas (só as ligadas; em simular, nenhuma): o que avisaram desde a última leitura.
      if (!cfg.simular && agora() - remotasLidasEm >= AVISOS_REMOTOS_MS) {
        remotasLidasEm = agora();
        await Promise.all(
          maquinas
            .lista()
            .filter((m) => !m.local && m.estado === 'ligada')
            .map(async (m) => {
              const r = await maquinas.chamar(m.id, { caminho: `/par/api/avisos?desde=${caixa.cursorDe(m.id) ?? 0}`, prazoMs: 4000 });
              const lista = r.ok ? avisosRecebidos(r.dados) : null;
              if (lista) caixa.receber(m.id, lista);
            }),
        );
      }
    } catch {
      // Ler a outra máquina falhou: tenta na próxima vez.
    } finally {
      lendoAvisos = false;
    }
  }

  const TERMINAL_ABERTO = 'O terminal deste assunto está aberto e é ele quem conduz a conversa. Volte ao fio (o que encerra o terminal) antes.';
  /** Só um conduz a conversa de cada vez: com o terminal vivo, nada mais abre nem mexe na sessão. */
  const terminalAberto = (id: string): string | null => (terminais.vivo(id) ? TERMINAL_ABERTO : null);

  function quadroCompleto(f: Filtros): Quadro {
    const base: QuadroBase = montarQuadro(entrada(f));
    return {
      ...base,
      ...(temTerminal ? {} : { semTerminal: true }),
      coresDosGrupos: estado.coresDosGrupos(),
    };
  }

  /**
   * A pasta para o `CLAUDE_CONFIG_DIR`; null para `~/.claude`: ela é a que o Claude Code usa sem a variável, e com a variável
   * ele procuraria outro login.
   */
  const pastaDeConfig = (c: Conta): string | null => (c.app && c.pasta === path.join(home, '.claude') ? null : c.pasta);
  const contasComUso = (): ContaComUso[] => comUso(contas, amostras, { temFonte: temFonteDeUso, agora: agora() });
  // ---------- contas API ----------
  const envDasChaves = sobrepor.env ?? process.env;
  /** A conta pelo id, de assinatura ou API. Só para o que a pessoa escolheu: nenhuma escolha automática passa por aqui. */
  const contaDe = (id: string | null | undefined): Conta | undefined => contas.find((c) => c.id === id) ?? contasApi.contas().find((c) => c.id === id);
  // A situação da chave de cada conta (se há um arquivo bem guardado; o conteúdo não é lido), por 2 s: o quadro é montado a toda hora.
  type SituacaoDaChave = ReturnType<typeof estadoDaChave>;
  const chavesLidas = new Map<string, { em: number; s: SituacaoDaChave }>();
  const chaveDa = (id: string, fresca = false): SituacaoDaChave => {
    const lida = chavesLidas.get(id);
    if (!fresca && lida && Math.abs(agora() - lida.em) < 2000) return lida.s;
    const s = estadoDaChave(id, envDasChaves);
    chavesLidas.set(id, { em: agora(), s });
    return s;
  };
  /**
   * O gasto do mês da conta API, pelas medidas, com a situação dela (sem chave, no teto, não lido) e o motivo de não
   * poder gastar. Leitura que falhou é "não sei", e "não sei" não gasta. `fresca`: relê o arquivo da chave agora.
   */
  const gastoDaApi = (c: ContaApiGravada, fresca = false): GastoDaContaApi => {
    const g = livroDeMedidas.gastoDaConta(c.id, agora());
    const chave = chaveDa(c.id, fresca);
    return situacaoDoGasto({
      nome: c.nome,
      mes: g?.mes ?? mesDe(agora()),
      gastoUsd: g?.custoUsd ?? 0,
      semCusto: g?.semCusto ?? 0,
      tetoUsd: c.tetoUsd,
      chave: chave.configurada,
      motivoDaChave: chave.motivo,
      falha: g ? null : 'as medidas das sessões não se leram inteiras ou não se gravaram',
    });
  };
  const contasApiComGasto = (): ContaComUso[] => {
    const gravadas = new Map(contasApi.todas().map((g) => [g.id, g]));
    return contasApi.contas().map((c) => ({ ...c, uso: null, gasto: gastoDaApi(gravadas.get(c.id)!) }));
  };
  /** As contas que o quadro mostra: as de assinatura, com o uso, e as API, com o gasto. As listas de escolha não usam esta. */
  const contasDoQuadro = (): ContaComUso[] => [...contasComUso(), ...contasApiComGasto()];
  const SO_DAQUI = (nome: string) => `A conta ${comApi(nome)} só se usa pelo quadro da máquina dela (${cfg.maquina}): a chave não viaja, e pelo par nada gasta nela.`;
  /**
   * Por que a conta API não pode abrir sessão nem receber mensagem agora (sem chave, chave recusada, teto do mês ou
   * gasto desconhecido); null quando pode e para conta de assinatura. Sempre com o arquivo da chave relido na hora.
   */
  function recusaDaContaApi(c: Conta | null | undefined): string | null {
    if (!c?.api) return null;
    const gravada = contasApi.obter(c.id);
    if (!gravada) return `A conta ${comApi(c.nome)} não está mais no registro do Quadro.`;
    return gastoDaApi(gravada, true).motivo;
  }
  const SEM_TERMINAL_NA_API = (nome: string) => `A conta ${nome} é uma conta API: o Quadro não a abre em terminal, porque o gasto de lá não entraria no teto dela. Conduza pelo fio, ou troque de conta antes.`;

  const repoDe = (cwd: string | null): RepoInfo =>
    repos.emCache(cwd) ?? { chave: `pasta:${cwd}`, nome: path.basename(cwd ?? '') || 'pasta', dono: null, raiz: null, topo: null, ehWorktree: false };
  // As regras de acordar como foram lidas por último: o quadro é montado a toda hora, e quem decide (armar, o passo)
  // relê o arquivo antes.
  let regrasDeAcordar: RegrasLidasDeAcordar = await carregarRegrasDeAcordar(cfg.arquivoRegrasAcordar);
  const lerRegrasDeAcordar = async (): Promise<RegrasLidasDeAcordar> => (regrasDeAcordar = await carregarRegrasDeAcordar(cfg.arquivoRegrasAcordar));
  const entrada = (filtros: Filtros): EntradaQuadro => ({
    sessoes: indice.sessoes(),
    estado: estado.todos(),
    contas: contasDoQuadro(),
    repoDe,
    processos,
    statusPr: (r) => prs.status(r),
    agora: agora(),
    filtros,
    simular: cfg.simular,
    maquina: cfg.maquina,
    vivas: (id) => gerente.viva(id),
    medida: (id) => livroDeMedidas.totais(id),
    arquivada: (id) => registroApp.arquivada(id),
    acordar: { regras: regrasDeAcordar.regras, motivo: regrasDeAcordar.motivo, dia: diaNoFuso(agora(), FUSO) },
    // Até o git dizer de que repositório é cada pasta, os cartões ficam agrupados por pasta e as áreas
    // ainda vão mudar: a leitura só conta como concluída depois dessa primeira descoberta. O mesmo vale para a
    // primeira leitura do registro do app: até ela terminar, as arquivadas ainda estão no quadro.
    varredura: { ...indice.progresso(), concluida: indice.progresso().concluida && reposDescobertos && registroApp.concluida() },
  });
  const todos = (): Map<string, AssuntoInterno> => montarAssuntos(entrada(TUDO));

  // O CI à vista: os runs dos repositórios com assunto vivo (processo, turno ou espera) ou com PR aberto, os mais
  // movimentados primeiro. Só é lido quando a tela pede.
  const ciDaMaquina = criarCi({
    gh,
    agora,
    maquina: cfg.maquina,
    repos: () => {
      const quantos = new Map<string, number>();
      for (const i of montarAssuntos(entrada({ headless: true, dias: cfg.dias })).values()) {
        const a = i.assunto;
        if (i.fechado || (i.oculto && i.oculto !== 'headless') || a.passagem?.situacao === 'passado') continue;
        if (!a.processo && a.estado === 'parada' && !a.ci?.length) continue;
        quantos.set(a.repo.chave, (quantos.get(a.repo.chave) ?? 0) + 1);
      }
      return [...quantos].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([repo]) => repo);
    },
  });
  // O livro de custos: lê, nunca grava, as medidas das sessões.
  const leitorDeCustos = new LeitorDeCustos({ pastaDados: cfg.pastaDados });
  const contextoDeCusto = async (): Promise<ContextoDeCusto> => {
    await livroDeMedidas.esperar();
    const mapa = todos();
    const nomes = new Map([...contas, ...contasApi.contas()].map((c) => [c.id, c.nome]));
    return {
      maquina: cfg.maquina,
      agora: agora(),
      nomeDaConta: (id) => nomes.get(id) ?? id,
      assunto: (id) => {
        const a = mapa.get(id)?.assunto;
        return a ? { titulo: a.titulo, pai: a.pai, issue: a.issue ? { repo: a.issue.repo, numero: a.issue.numero, url: a.issue.url } : null } : null;
      },
    };
  };
  const exigir = (id: string): { internos: Map<string, AssuntoInterno>; i: AssuntoInterno } => {
    const internos = todos();
    const i = internos.get(id);
    if (!i) throw new ErroApp(404, 'assunto não encontrado');
    return { internos, i };
  };

  // O último quadro avisado, com as headless de todos os dias. A comparação para no primeiro valor diferente e não
  // serializa nada (servidor/versao.ts): com 1.600 sessões, o JSON de 1,5 MB a cada passada custava mais.
  let ultimoAvisado: Quadro | null = null;
  /** Devolve o quadro inteiro que acabou de montar (a passada o reaproveita para os avisos). */
  function avisarSeMudou(): Quadro {
    const q = quadroCompleto(TUDO);
    if (ultimoAvisado && mesmoValor({ ...q, geradoEm: '' }, { ...ultimoAvisado, geradoEm: '' })) return q;
    ultimoAvisado = q;
    emitir('quadro', { em: q.geradoEm });
    return q;
  }

  // Durante a primeira varredura (minutos, com muitos GB), o quadro vai enchendo aos poucos.
  let avisoAgendado: NodeJS.Timeout | null = null;
  const agendarAviso = () => {
    avisoAgendado ??= setTimeout(() => {
      avisoAgendado = null;
      avisarSeMudou();
    }, 1500);
  };
  indice.aoLerArquivo = (r) => {
    void repos.detectar(r.cwd).catch(() => {});
    agendarAviso();
  };

  async function atualizarProcessos(): Promise<void> {
    const leitura = await lerProcessos(rodarCmd, { ps: cfg.bin.ps, lsof: cfg.bin.lsof }, proc);
    processos = leitura.processos;
    processosConfiaveis = leitura.confiavel;
  }

  /**
   * Antes de o Quadro abrir uma sessão: outro processo do Claude Code já está com ela (o terminal, por
   * exemplo)? Relê os processos na hora. Devolve o motivo da recusa ou null. Sem o `ps`, a resposta é "não sei",
   * e "não sei" não vira "está livre".
   */
  async function outroProcesso(id: string): Promise<string | null> {
    const noTerminal = terminalAberto(id);
    if (noTerminal) return noTerminal;
    const leitura = await lerProcessos(rodarCmd, { ps: cfg.bin.ps, lsof: cfg.bin.lsof }, proc);
    processos = leitura.processos;
    processosConfiaveis = leitura.confiavel;
    if (psFalhou(leitura)) return 'Não consegui conferir os processos do Claude Code (o ps não respondeu). Sem saber se a sessão está aberta em outro lugar, o Quadro não a abre. Tente de novo.';
    const p = leitura.processos.find((x) => x.sessionId === id);
    if (p) return `O processo ${p.pid} do Claude Code está com esta sessão aberta (no terminal, por exemplo). Feche-o antes: duas instâncias na mesma sessão se atropelam.`;
    return pastaOcupada(id, leitura);
  }

  /**
   * A trava por pasta: antes de abrir ou retomar uma sessão que escreve, nenhum outro `claude` pode estar com a pasta de
   * trabalho no worktree dela (uma troca de conta feita à mão deixa dois processos na mesma pasta). Sai da mesma leitura
   * de processos de `outroProcesso`. Não contam: a filha de leitura que o Quadro conhece (não grava), a pergunta ao lado em
   * curso (só lê) e o processo de um worktree aninhado (os worktrees dos assuntos ficam dentro do checkout principal).
   * Processo sem pasta lida é "não sei", e "não sei" não é "livre". A filha de leitura não passa por aqui: ela roda na
   * pasta do pai de propósito, sem as ferramentas de escrita.
   */
  async function pastaOcupada(id: string, leitura: LeituraProcessos, vinculo?: { cwd: string; leitura?: boolean }): Promise<string | null> {
    // `vinculo`: a pasta de uma conversa que ainda não tem vínculo ("Continuar aqui" confere antes de gravar).
    const sdk = vinculo ?? estado.obter(id).sdk;
    if (!sdk || sdk.leitura) return null;
    const outros = leitura.processos.filter((x) => x.sessionId !== id);
    if (!outros.length) return null;
    const topo = (await repos.detectar(sdk.cwd).catch(() => null))?.topo ?? sdk.cwd;
    const dentro = (pasta: string) => [topo, sdk.cwd].some((base) => pasta === base || pasta.startsWith(`${base.replace(/\/+$/, '')}/`));
    // As perguntas ao lado em curso neste worktree: cada uma é um `claude` sem sessão na linha de comando, que só lê.
    let aoLado = Object.entries(estado.todos()).filter(([outro, s]) => s.sdk && dentro(s.sdk.cwd) && perguntas.emCurso(outro)).length;
    for (const x of outros) {
      const conhecido = x.sessionId ? estado.obter(x.sessionId).sdk : undefined;
      if (conhecido?.leitura) continue;
      const pasta = x.cwd ?? conhecido?.cwd ?? null;
      if (pasta === null) {
        return `Não consegui ler a pasta de trabalho do processo ${x.pid} do Claude Code (o lsof não respondeu por ele). Sem saber se ele está na pasta deste assunto, o Quadro não abre a sessão: "não sei" não é "livre". Tente de novo.`;
      }
      if (!dentro(pasta)) continue;
      // Dentro do caminho, mas em outro worktree (um aninhado): não é a mesma pasta de trabalho.
      const topoDele = (await repos.detectar(pasta).catch(() => null))?.topo;
      if (topoDele && topoDele !== topo && topoDele !== sdk.cwd) continue;
      if (!x.sessionId && aoLado > 0) {
        aoLado -= 1;
        continue;
      }
      return `O processo ${x.pid} do Claude Code está com a pasta de trabalho na pasta deste assunto (${topo})${x.sessionId ? ', em outra conversa' : ''}. Dois processos do Claude Code na mesma pasta se atropelam: feche-o, ou espere ele terminar, antes de abrir esta sessão.`;
    }
    return null;
  }

  /** Uma ação de cada vez por assunto: trocar de conta, mandar mensagem, encerrar e abrir no terminal não se cruzam. */
  const travas = new Map<string, Promise<unknown>>();
  function comTrava<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const vez = (travas.get(id) ?? Promise.resolve()).then(fn, fn);
    const cauda = vez.catch(() => {});
    travas.set(id, cauda);
    void cauda.then(() => {
      if (travas.get(id) === cauda) travas.delete(id);
    });
    return vez;
  }
  // As fontes de uso: o history.jsonl de cada iSessions e o uso.jsonl do Quadro (o rate_limit_event oficial).
  const arquivoUso = path.join(cfg.pastaDados, ARQUIVO_USO);
  const lerAmostras = criarLeitorDeUso([...cfg.pastasISessions.map((p) => path.join(p, 'history.jsonl')), arquivoUso]);
  async function atualizarLimites(): Promise<void> {
    const lidas = await lerAmostras([...contas.map((c) => c.id), ...apelidos.keys()]);
    // A mesma pasta com outro id no iSessions: vale a leitura mais nova.
    for (const [apelido, id] of apelidos) {
      const a = lidas.get(apelido);
      const atual = lidas.get(id);
      if (a && (!atual || Date.parse(a.fetchedAt) > Date.parse(atual.fetchedAt))) lidas.set(id, a);
    }
    amostras = lidas;
    temFonteDeUso = lidas.temFonte;
  }

  let prsEmCurso = false;
  /** `visiveis`: os assuntos à vista que a passada já montou (sem eles, monta de novo). */
  function atualizarPrsVisiveis(visiveis?: AssuntoInterno[]): void {
    if (prsEmCurso) return;
    const refs = (visiveis ?? [...montarAssuntos(entrada({ headless: false, dias: cfg.dias })).values()].filter((i) => !i.fechado && !i.oculto)).flatMap((i) => i.prs);
    if (!prs.pendentes(refs).length) return;
    prsEmCurso = true;
    void prs
      .garantir(refs)
      .then((mudou) => {
        if (mudou) avisarSeMudou();
      })
      .catch(() => {})
      .finally(() => {
        prsEmCurso = false;
      });
  }

  /**
   * O aviso das tarefas interrompidas de uma sessão que continuou por fora do Quadro (outro programa a retomou com
   * `claude -p --resume`) já não vale: a transcrição tem um turno terminado depois dele. Sai do estado, com uma nota no
   * fio, para a próxima mensagem não o levar. O cartão já o esconde sozinho (`quadro.ts`). Em simular, nada muda.
   */
  async function limparInterrompidasRetomadasPorFora(): Promise<void> {
    if (cfg.simular) return;
    const comAviso = Object.entries(estado.todos()).filter(([, s]) => s.sdk?.avisoInterrompidas?.tarefas.length);
    if (!comAviso.length) return;
    const ids = new Set(comAviso.map(([id]) => id));
    const ultimos = new Map<string, UltimoEvento[]>();
    for (const r of indice.sessoes()) if (ids.has(r.sessionId)) ultimos.set(r.sessionId, [...(ultimos.get(r.sessionId) ?? []), r.ultimo]);
    let limpou = 0;
    for (const [id, s] of comAviso) {
      if (!retomadaPorFora(s.sdk?.avisoInterrompidas, ultimos.get(id) ?? [])) continue;
      await estado.atualizarSessao(id, { avisoInterrompidas: undefined });
      await estado.anotarNoFio(id, { em: new Date(agora()).toISOString(), txt: NOTA_RETOMADA_POR_FORA });
      limpou += 1;
    }
    if (limpou) {
      console.error(`O aviso das tarefas interrompidas saiu de ${limpou} sessão(ões) que continuaram por fora do Quadro: o fio de cada uma diz.`);
      avisarSeMudou();
    }
  }

  let ultimoSalvar = 0;
  async function ciclo(): Promise<void> {
    ({ contas, apelidos } = await lerContasComAvisos(cfg, home));
    // O registro do app entra na mesma espera: lê um arquivo por vez, cedendo a vez, e o servidor já está atendendo.
    const [r] = await Promise.all([indice.atualizar(), atualizarProcessos(), atualizarLimites(), registroApp.atualizar()]);
    await limparInterrompidasRetomadasPorFora().catch((e: unknown) => console.error(`Aviso: não consegui conferir as sessões interrompidas que continuaram por fora: ${textoDoErro(e)}`));
    await sairDaFrenteNasAssumidas().catch((e: unknown) => console.error(`Aviso: não consegui conferir as conversas assumidas que alguém retomou por fora: ${textoDoErro(e)}`));
    // O git só é chamado para pasta ainda desconhecida e, quando o prazo do cache vence, para as dos
    // assuntos à vista. Refazer centenas de pastas antigas a cada dez minutos pesaria na máquina.
    const visiveis = [...montarAssuntos(entrada({ headless: false, dias: cfg.dias })).values()].filter((i) => !i.fechado && !i.oculto);
    const aVista = new Set(visiveis.map((i) => i.assunto.cwd));
    await repos.detectarVarios(
      indice
        .sessoes()
        .map((s) => s.cwd)
        .filter((cwd) => aVista.has(cwd) || repos.emCache(cwd) === undefined),
    );
    // Assunto que veio de outra máquina (e filha promovida): a transcrição fala da pasta de antes, e o repositório é o da pasta do vínculo.
    await repos.detectarVarios(
      Object.values(estado.todos()).flatMap((s) => (s.sdk && (s.passagens?.length || s.promocao) && repos.emCache(s.sdk.cwd) === undefined ? [s.sdk.cwd] : [])),
    );
    reposDescobertos = true;
    // Os avisos não seguram a passada: as outras máquinas respondem no tempo delas.
    void observarAvisos(avisarSeMudou());
    // Acordar quando a espera termina: só as esperas que a pessoa armou, e nunca em simular.
    void lerRegrasDeAcordar()
      .then(() => acordar.passo())
      .catch(() => {});
    if (r.mudou && agora() - ultimoSalvar > 30_000) {
      ultimoSalvar = agora();
      await indice.salvarCache().catch(() => {});
    }
    atualizarPrsVisiveis(visiveis);
    await prs.salvar().catch(() => {});
    // As outras máquinas respondem no tempo delas: o ciclo local não espera por nenhuma.
    void maquinas.atualizar().catch(() => {});
  }

  // ---------- PRs, worktrees e uso da sessão ----------

  const consultando = (ref: RefPr): StatusPr => ({
    ...ref,
    titulo: null,
    situacao: 'desconhecido',
    checks: 'sem',
    rotulo: 'consultando…',
    tom: 'neutro',
    branch: null,
    deFork: false,
    ponta: null,
    sessoes: [],
  });

  const consultas = new Set<string>();
  /** PRs do assunto e das filhas: os das linhas pr-link e os achados pela branch. O que falta é buscado em segundo plano. */
  function statusDaArvore(membros: AssuntoInterno[], id: string, buscar = true): { status: StatusPr[]; carregando: boolean; semConsulta: number } {
    const porUrl = new Map<string, { ref: RefPr; sessoes: Set<string> }>();
    const juntar = (p: RefPr, sessao: string) => {
      const x = porUrl.get(p.url) ?? { ref: { numero: p.numero, repo: p.repo, url: p.url }, sessoes: new Set<string>() };
      x.sessoes.add(sessao);
      porUrl.set(p.url, x);
    };
    const faltam: { repo: string; branch: string }[] = [];
    let nuncaBuscada = false;
    /** Branches cuja busca de PRs falhou: "não sei" é pendência, não "nenhum PR". */
    let semConsulta = 0;
    for (const m of membros) {
      const a = m.assunto;
      for (const p of m.prs) juntar(p, a.id);
      if (!a.repo.dono || !a.branch) continue;
      const achados = prs.porBranchEmCache(a.repo.chave, a.branch);
      for (const p of achados?.refs ?? []) juntar(p, a.id);
      if (achados?.falhou) semConsulta += 1;
      if (!achados) nuncaBuscada = true;
      if (!achados || achados.vencido) faltam.push({ repo: a.repo.chave, branch: a.branch });
    }
    const refs = [...porUrl.values()].map((x) => x.ref);
    // "Carregando" é só o que ainda não se sabe. O que venceu é atualizado em silêncio, sem piscar na tela.
    const carregando = nuncaBuscada || refs.some((r) => !prs.status(r));
    if (buscar && (faltam.length > 0 || prs.pendentes(refs).length > 0) && !consultas.has(id)) {
      consultas.add(id);
      void (async () => {
        const novos = (await Promise.all(faltam.map((f) => prs.porBranch(f.repo, f.branch)))).flatMap((r) => r.refs);
        await prs.garantir([...refs, ...novos]);
      })()
        .catch(() => {})
        .finally(() => {
          consultas.delete(id);
          emitir('assunto', { id });
          avisarSeMudou();
        });
    }
    const status = [...porUrl.values()]
      .map(({ ref, sessoes }) => ({ ...(prs.status(ref) ?? consultando(ref)), sessoes: [...sessoes] }))
      .sort((a, b) => a.repo.localeCompare(b.repo) || a.numero - b.numero);
    return { status, carregando, semConsulta };
  }

  /**
   * O mesmo, mas esperando o gh responder, e sem confiar no cache: antes de fechar um assunto, as
   * buscas por branch e os status que não estão mergeados (inclusive os fechados) são refeitos.
   */
  async function statusFresco(membros: AssuntoInterno[], id: string): Promise<StatusPr[]> {
    const buscas = membros.map((m) => (m.assunto.repo.dono && m.assunto.branch ? prs.porBranch(m.assunto.repo.chave, m.assunto.branch, { forcar: true }) : null));
    const novos = (await Promise.all(buscas)).flatMap((r) => r?.refs ?? []);
    await prs.garantir([...membros.flatMap((m) => m.prs), ...novos], { forcar: true });
    return statusDaArvore(membros, id, false).status;
  }

  async function worktreesDe(membros: AssuntoInterno[]): Promise<WorktreeAssunto[]> {
    const vistos = new Map<string, WorktreeAssunto>();
    for (const m of membros) {
      if (!m.assunto.cwd) continue;
      const info = await repos.detectar(m.assunto.cwd);
      if (!info.topo || vistos.has(info.topo)) continue;
      let n = alteracoes.obter(info.topo);
      if (n === undefined) {
        // --no-optional-locks: só leitura, sem atualizar o índice do repositório da pessoa.
        // Se o git falha ou passa do tempo, a pasta fica "não conferida" (null): não dá para dizer que está tudo commitado.
        const r = await rodarCmd(cfg.bin.git, ['--no-optional-locks', '-C', info.topo, 'status', '--porcelain', '--untracked-files=normal'], { timeoutMs: 15_000 });
        n = r.codigo === 0 ? r.saida.split('\n').filter(Boolean).length : null;
        alteracoes.definir(info.topo, n);
      }
      vistos.set(info.topo, { caminho: info.topo, alteracoes: n, principal: info.topo === info.raiz });
    }
    return [...vistos.values()];
  }

  function usoDaSessao(i: AssuntoInterno, internos: Map<string, AssuntoInterno>): UsoDaSessao {
    const r = i.principal;
    if (!r) return { emUso: false, motivo: null };
    const recentes = maisRecentePorCwd([...internos.values()].flatMap((x) => (x.principal ? [x.principal] : [])));
    const maisRecenteDoCwd = r.cwd ? recentes.get(r.cwd) === r.sessionId : false;
    return sessaoEmUso({ sessionId: r.sessionId, cwd: r.cwd, mtimeMs: r.mtimeMs, maisRecenteDoCwd }, processos, agora());
  }

  // ---------- leitura ----------

  /** O terminal do assunto como a tela o vê; null: o assunto está no fio. */
  function terminalDoCartao(id: string): TerminalDoCartao | null {
    const s = terminais.situacao(id);
    if (!s) return null;
    return { vivo: s.vivo, simulado: s.simulado, desde: s.desde, ...(s.vivo ? {} : { codigo: s.codigo ?? null }), ...(s.erro ? { erro: s.erro } : {}) };
  }

  async function detalhe(id: string): Promise<AssuntoDetalhe | null> {
    const internos = todos();
    const i = internos.get(id);
    if (!i) return null;
    const raiz = raizDe(internos, i);
    const membros = arvore(internos, id);
    const viva = i.salvo.sdk ? gerente.viva(id) : undefined;
    const { status, carregando, semConsulta } = statusDaArvore(membros, id);
    const worktrees = await worktreesDe(membros);
    const lista = contasDoQuadro();
    const a = i.assunto;
    const uso = usoDaSessao(i, internos);
    const pastaRetomada = pastaDoAssunto(i);
    const pastaExiste = pastaRetomada ? await existe(pastaRetomada) : false;
    // "Continuar aqui": só a conversa de fora que já gravou algo. O uso vem da última passada; o clique relê na hora.
    const planoAssumir = !i.salvo.sdk && i.principal ? await planoDeAssumir(i) : null;
    const assumirNaTela: AssuntoDetalhe['acoes']['assumir'] = !planoAssumir
      ? undefined
      : !planoAssumir.pode
        ? { pode: false, motivo: planoAssumir.motivo }
        : uso.emUso
          ? { pode: false, motivo: `A conversa está em uso (${uso.motivo ?? 'há um processo do Claude Code com ela'}). O Quadro só passa a conduzi-la com ninguém mais nela e a transcrição parada há mais de 2 minutos.` }
          : { pode: true, motivo: null };
    return {
      assunto: a,
      raiz: raiz.assunto,
      familia: arvore(internos, raiz.assunto.id).map((m) => m.assunto),
      conta: lista.find((c) => c.id === a.contaId) ?? null,
      outrasContas: lista.filter((c) => !c.api && c.id !== a.contaId),
      // As contas API vão à parte: pagam por uso.
      contasApi: lista.filter((c) => c.api && c.id !== a.contaId),
      prs: status,
      prsCarregando: carregando,
      progresso: calcularProgresso({
        objetivoFixado: Boolean(a.objetivo ?? raiz.assunto.objetivo),
        conversas: membros.map((m) => m.assunto.estado),
        prs: status.map((s) => s.situacao),
        worktrees,
        aprovacoesPendentes: membros.reduce((n, m) => n + m.assunto.aprovacoes, 0),
        consultasFalhas: semConsulta,
      }),
      worktrees,
      artefatos: membros.flatMap((m) => (m.principal?.artefatos ?? []).map((x) => ({ ...x, sessionId: m.assunto.id }))),
      capitulos: capitulosDoAssunto(i.principal, i.salvo).map(({ inicio: _inicio, ...c }) => c),
      trocas: i.salvo.trocas ?? [],
      sessao: i.salvo.sdk
        ? {
            viva: Boolean(viva),
            emTurno: viva?.emTurno ?? false,
            aprovacoes: viva?.aprovacoes ?? 0,
            modelo: i.salvo.sdk.modelo ?? null,
            modeloEmUso: viva?.modeloEmUso ?? i.salvo.sdk.modeloEmUso ?? null,
            esforco: ehEsforco(i.salvo.sdk.esforco) ? i.salvo.sdk.esforco : null,
            esforcoEmUso: viva?.esforcoEmUso ?? null,
            modo: viva?.modo ?? i.salvo.sdk.modo ?? 'default',
            leitura: Boolean(i.salvo.sdk.leitura),
            terminal: terminalDoCartao(id),
            tarefas: viva ? gerente.tarefasDe(id) : [],
            // A lista de modelos da conta do assunto, como o Claude Code dela respondeu; sem leitura nenhuma, não vai.
            ...modelosParaATela(a.contaId),
          }
        : null,
      podeBifurcar: Boolean(i.principal) && pastaExiste,
      terminalDeComandos: comandos.situacao(id),
      terminaisDeComandos: comandos.situacoes(id),
      acoes: {
        // O app do Claude só existe no macOS, e só lê a pasta da conta padrão.
        abrirNoApp: temTerminal && a.contaId === CONTA_PADRAO && Boolean(i.principal),
        emUso: uso.emUso,
        motivoEmUso: uso.motivo,
        podeRetomar: pastaExiste,
        motivoRetomar: pastaExiste ? null : pastaRetomada ? `a pasta ${pastaRetomada} não existe mais` : 'a sessão não registrou a pasta de trabalho',
        ...(assumirNaTela ? { assumir: assumirNaTela } : {}),
      },
    };
  }

  async function fio(id: string, o: { capitulo?: number; antes?: number; ancora?: boolean }): Promise<Fio | null> {
    const i = todos().get(id);
    if (!i) return null;
    const r = i.principal;
    const caps = capitulosDoAssunto(r, i.salvo);
    const ultimo = caps.length - 1;
    if (ultimo < 0) return { capitulo: 0, eventos: [], haAnteriores: false, proximoAntes: null, vivo: false };
    const capitulo = o.capitulo ?? ultimo;
    if (!caps[capitulo]) return null;
    const noFim = capitulo === ultimo && o.antes === undefined;
    // Sessão viva do Quadro: a transcrição conta o que veio antes da janela ao vivo, e o gerente, o resto.
    const vivo = i.salvo.sdk ? gerente.fio(id) : undefined;
    let pagina: PaginaFio = { eventos: [], haAnteriores: false, proximoAntes: null };
    // A âncora: a última mensagem da pessoa, para o fio abrir nela. Na sessão do Quadro todo pedido é dela (o que chega
    // "pelo SDK" é o que ela escreveu no painel); na aberta por fora, o pedido do SDK é automático.
    const comAncora = o.ancora === true && o.antes === undefined;
    // A acordada do Quadro não é mensagem da pessoa: o fio não abre nela.
    const doDono = (e: EventoFio): boolean => e.k === 'u' && e.origem !== 'quadro' && (i.salvo.sdk ? lerMensagemDoQuadro(e.txt) === null : e.origem !== 'sdk');
    const aoVivo = noFim && vivo ? vivo.eventos : [];
    const noVivo = comAncora ? aoVivo.findLastIndex(doDono) : -1;
    // Conversa sem nenhum pedido da pessoa (um `claude -p`, por exemplo): nada a procurar.
    const semDono = !i.salvo.sdk && r !== null && r.prompts.humano + r.prompts.terminal === 0;
    const procurar = comAncora && noVivo < 0 && !semDono;
    let ancora: Fio['ancora'] = comAncora ? null : undefined;
    if (r) {
      const tamanho = Math.max(vivo ? await fs.stat(r.arquivo).then((s) => s.size, () => r.consumido) : r.consumido, r.consumido);
      const faixa = faixaDe(caps, capitulo, tamanho)!;
      const opcoes = { limite: EVENTOS_POR_PAGINA, antes: o.antes, ...(procurar ? { ancora: doDono, maxAncora: Math.max(1, MAX_ATE_A_ANCORA - aoVivo.length) } : {}) };
      pagina = vivo ? await lerHistoria(r.arquivo, faixa, { ...opcoes, desde: vivo.desde }) : await lerFio(r.arquivo, faixa, opcoes);
      if (procurar) {
        const vivos = contarDoClaude(aoVivo);
        if (pagina.ancora) ancora = { capitulo, id: pagina.ancora.id, depois: pagina.ancora.depois + vivos.depois, mensagens: pagina.ancora.mensagens + vivos.mensagens };
        else {
          // Não é deste capítulo: os anteriores, do mais novo para o mais velho, até o teto de eventos lidos.
          let lidos = (pagina.lidos ?? 0) + aoVivo.length;
          const conta = { depois: (pagina.depois ?? 0) + vivos.depois, mensagens: (pagina.mensagens ?? 0) + vivos.mensagens };
          for (let c = capitulo - 1; c >= 0 && lidos < MAX_ATE_A_ANCORA; c -= 1) {
            const p = await lerFio(r.arquivo, faixaDe(caps, c, tamanho)!, { limite: 1, ancora: doDono, maxAncora: MAX_ATE_A_ANCORA - lidos });
            if (p.ancora) {
              ancora = { capitulo: c, id: p.ancora.id, depois: p.ancora.depois + conta.depois, mensagens: p.ancora.mensagens + conta.mensagens };
              break;
            }
            lidos += p.lidos ?? 0;
            conta.depois += p.depois ?? 0;
            conta.mensagens += p.mensagens ?? 0;
          }
        }
      }
    }
    if (noVivo >= 0) ancora = { capitulo, id: aoVivo[noVivo]!.id, ...contarDoClaude(aoVivo.slice(noVivo + 1)) };
    // Sessão do Quadro: o pedido que chega "pelo SDK" é o que a pessoa escreveu no painel.
    // A acordada é reconhecida pelo prefixo e pela forma fixa, inteira: aparece como "Quadro".
    const eventos: EventoFio[] = i.salvo.sdk
      ? pagina.eventos.map((e) => {
          if (e.k !== 'u') return e;
          const doQuadro = lerMensagemDoQuadro(e.txt);
          if (doQuadro !== null) return { ...e, txt: doQuadro, origem: 'quadro' as const };
          return e.origem === 'sdk' ? { ...e, origem: 'humano' as const } : e;
        })
      : [...pagina.eventos];
    // As mensagens com anexos: a marca do lote na transcrição vira as fichas. Na linha grande demais para ler (a imagem
    // vai dentro dela), o texto também vem do lote. Lote que este assunto não conhece fica sem fichas.
    const marcados = eventos.flatMap((e) => (e.k === 'u' && e.lote && !e.anexos ? [e.lote] : []));
    if (marcados.length) {
      const lotes = await anexos.lotes(id, marcados).catch(() => new Map<string, never>());
      for (const [n, e] of eventos.entries()) {
        const l = e.k === 'u' && e.lote && !e.anexos ? lotes.get(e.lote) : undefined;
        if (e.k === 'u' && l) eventos[n] = { ...e, anexos: l.anexos, ...(e.cortado && e.txt.startsWith('Mensagem longa') ? { txt: l.texto, cortado: l.cortado } : {}) };
      }
    }
    const ate = noFim ? '9999' : (eventos.at(-1)?.em ?? '');
    if (noFim && vivo) eventos.push(...vivo.eventos);
    const erro = noFim && !vivo && i.salvo.sdk ? gerente.ultimoErro(id) : undefined;
    if (erro) eventos.push({ id: `erro:${erro.em}`, pos: 0, em: erro.em, k: 'r', txt: erro.txt, ok: false });
    // As trocas de conta entram no fio pela data, na página em que caem.
    const nome = (contaId: string) => contaDe(contaId)?.nome ?? contaId;
    const desde = pagina.haAnteriores ? (eventos[0]?.em ?? '') : capitulo === 0 ? '' : (caps[capitulo]!.inicioEm ?? '');
    // As passagens entre máquinas e a promoção da filha entram do mesmo jeito.
    const promocao = i.salvo.promocao;
    const marcos = [
      ...(i.salvo.trocas ?? []).map((t) => ({ em: t.em, de: t.de, para: t.para, txt: `Continuou na conta ${nome(t.para)}` })),
      ...(i.salvo.passagens ?? []).map((p) => ({ em: p.em, de: p.de, para: p.para, txt: `Continuou na máquina ${p.para}` })),
      ...(promocao
        ? [{ em: promocao.em, de: i.assunto.contaId, para: i.assunto.contaId, txt: `Promovida: agora escreve em ${promocao.branch}, criada no commit ${promocao.de.commit.slice(0, 7)} da branch ${promocao.de.branch}` }]
        : []),
    ].sort((a, b) => a.em.localeCompare(b.em));
    for (const t of marcos) {
      if (t.em < desde || t.em >= ate) continue;
      let onde = eventos.findIndex((e) => (e.em ?? '') > t.em);
      if (onde < 0) onde = eventos.length;
      const pos = eventos[onde]?.pos ?? eventos.at(-1)?.pos ?? 0;
      eventos.splice(onde, 0, { id: `x:${t.em}`, pos, em: t.em, k: 'x', txt: t.txt, de: t.de, para: t.para });
    }
    // As notas do Quadro que sobrevivem à sessão (tarefas em segundo plano interrompidas) também.
    for (const n of i.salvo.notas ?? []) {
      if (n.em < desde || n.em >= ate) continue;
      let onde = eventos.findIndex((e) => (e.em ?? '') > n.em);
      if (onde < 0) onde = eventos.length;
      eventos.splice(onde, 0, eventoDaNota(n, eventos[onde]?.pos ?? eventos.at(-1)?.pos ?? 0));
    }
    return { capitulo, eventos, haAnteriores: pagina.haAnteriores, proximoAntes: pagina.proximoAntes, vivo: Boolean(noFim && vivo), ...(ancora !== undefined ? { ancora } : {}) };
  }

  // ---------- as abas da conversa ----------

  const leitorDasAbas = new LeitorDasAbas();

  /** Os marcos da conversa inteira: a transcrição (até onde a sessão viva começa) e os eventos ao vivo. */
  async function marcosDaConversa(i: AssuntoInterno): Promise<Marco[]> {
    const doQuadro = Boolean(i.salvo.sdk);
    const vivo = doQuadro ? gerente.fio(i.assunto.id) : undefined;
    let marcos: Marco[] = i.principal ? [...(await leitorDasAbas.marcos(i.principal.arquivo, doQuadro))] : [];
    if (!vivo) return marcos;
    // Sessão viva do Quadro: o que veio depois de ela abrir está nos eventos ao vivo (como no fio).
    marcos = marcos.filter((m) => (m.em ?? '') < vivo.desde);
    // `registradas`: a transcrição pode ter deixado uma pergunta registrada sem resposta; a mensagem da pessoa ao vivo
    // a fecha.
    const tirar = extrator({ doDono: (e) => e.k === 'u', registradas: marcos.some((m) => m.t === 'registrada') });
    for (const e of vivo.eventos) marcos.push(...tirar(e));
    return marcos;
  }

  /** A pasta do assunto nesta máquina: onde a sessão roda (`cwd`) e a raiz do worktree dela (o topo do git, ou a própria pasta). */
  async function pastaDasAbas(i: AssuntoInterno): Promise<{ cwd: string; raiz: string } | null> {
    const cwd = i.salvo.sdk?.cwd ?? pastaDoAssunto(i);
    if (!cwd) return null;
    const info = await repos.detectar(cwd);
    return { cwd, raiz: info.topo ?? cwd };
  }

  async function abasDaConversa(id: string): Promise<AbasDaConversa | null> {
    const i = todos().get(id);
    if (!i) return null;
    const marcos = await marcosDaConversa(i);
    return { decisoes: decisoesDosMarcos(marcos), artefatos: artefatosDosMarcos(marcos, await pastaDasAbas(i)) };
  }

  const RECUSAS_DO_ARTEFATO = {
    fora: [404, 'O artefato não está na pasta do assunto.'],
    tipo: [415, 'Este tipo de arquivo não abre na aba Artefatos.'],
    falta: [404, 'O arquivo do artefato não existe mais na pasta do assunto.'],
    grande: [413, 'O arquivo é grande demais para abrir na aba Artefatos.'],
  } as const;

  async function artefato(id: string, caminho: string): Promise<ArtefatoLido> {
    const i = todos().get(id);
    if (!i) throw new ErroApp(404, 'assunto não encontrado');
    const pasta = await pastaDasAbas(i);
    // Só o que a conversa listou: a rota não é um leitor de arquivos da pasta.
    const listado = pasta ? artefatosDosMarcos(await marcosDaConversa(i), pasta).some((a) => a.caminho === caminho) : false;
    if (!pasta || !listado) throw new ErroApp(404, 'Este arquivo não é um artefato desta conversa.');
    const lido = await lerArtefato(pasta.raiz, caminho);
    if ('erro' in lido) throw new ErroApp(RECUSAS_DO_ARTEFATO[lido.erro][0], RECUSAS_DO_ARTEFATO[lido.erro][1]);
    return lido;
  }

  // ---------- estado do quadro ----------

  async function alterar(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (e) {
      if (e instanceof ErroEstado) throw new ErroApp(409, e.message);
      throw e;
    }
    avisarSeMudou();
  }

  // ---------- a confiança no repositório ----------

  const depsDaConfianca = { rodar: rodarCmd, git: cfg.bin.git, home };
  /** A ação espera a resposta da pessoa: nada foi feito, e vai junto o que a pasta roda sozinha. */
  async function pedirConfianca(pasta: string, onde: 'pasta' | 'conversa' | 'worktree' = 'pasta'): Promise<ResultadoAcao> {
    const ha = await oQueRodaSozinho(depsDaConfianca, pasta);
    if (!ha) return recusa(`A pasta ${pasta} não existe mais. Nada foi feito.`);
    const mensagem = {
      pasta: `Você ainda não disse se confia em ${ha.repo}. Nada foi feito.`,
      conversa: `Você ainda não disse se confia em ${ha.repo}. Abra a conversa e responda acima do campo de mensagem. Nada foi enviado.`,
      worktree: `Isto roda os hooks do git de ${ha.repo}, e você ainda não disse se confia nele. Nada foi feito.`,
    }[onde];
    return { ...recusa(mensagem), confianca: { ...ha, ...(onde === 'worktree' ? { soConfiando: true } : {}) } };
  }

  /**
   * As pastas cuja branch veio de outra máquina, pelo topo do worktree: a dos assuntos que chegaram e a das filhas
   * promovidas a partir deles.
   */
  async function pastasQueVieramDeFora(): Promise<Set<string>> {
    const topo = async (cwd: string) => (await confianca.lugar(cwd))?.raiz ?? null;
    const salvos = Object.values(estado.todos());
    const deFora = new Set<string>();
    for (const s of salvos) {
      const raiz = s.sdk && s.passagens?.length ? await topo(s.sdk.cwd) : null;
      if (raiz) deFora.add(raiz);
    }
    const promovidas = deFora.size ? salvos.flatMap((s) => (s.promocao ? [s.promocao] : [])).sort((a, b) => a.em.localeCompare(b.em)) : [];
    for (const p of promovidas) {
      const [de, para] = [await topo(p.de.cwd), await topo(p.cwd)];
      if (de && para && deFora.has(de)) deFora.add(para);
    }
    return deFora;
  }

  /**
   * O que uma sessão nesta pasta lê da configuração do projeto. Na branch que veio de outra máquina, a configuração é a do
   * checkout principal daqui: a branch pode trazer hooks que ninguém viu.
   */
  async function projetoDa(pasta: string): Promise<ConfigDoProjeto> {
    const lugar = await confianca.lugar(pasta);
    if (!lugar || !confianca.temId(lugar.id)) return { confia: false };
    if (!(await pastasQueVieramDeFora()).has(lugar.raiz)) return { confia: true };
    return lugar.principal && lugar.principal !== lugar.raiz ? { confia: true, raiz: lugar.principal } : { confia: false };
  }
  /** O `claude` de um terminal nesta pasta abre sem a configuração do projeto? A linha de comando não aponta outra raiz. */
  const semOProjeto = async (pasta: string): Promise<boolean> => {
    const p = await projetoDa(pasta);
    return !p.confia || p.raiz !== undefined;
  };

  const daConfianca: App['confianca'] = {
    lista: () => confianca.lista(),
    async confiar(pasta, versao) {
      if (!path.isAbsolute(pasta) || pasta.includes('\0')) throw new ErroApp(400, 'o campo "pasta" precisa ser um caminho absoluto');
      const ha = await oQueRodaSozinho(depsDaConfianca, pasta);
      if (!ha) throw new ErroApp(404, 'A pasta não existe mais.');
      if (ha.versao !== versao) return { ok: false, simulado: false, mensagem: 'A pasta mudou desde que a pergunta abriu. Nada foi gravado: confira o que há nela agora.', confianca: ha };
      if (cfg.simular) return { ok: true, simulado: true, mensagem: `Simulação: nada foi gravado. ${ha.repo} passaria a ser de confiança.` };
      const lugar = await confianca.confiar(pasta);
      if (!lugar) throw new ErroApp(404, 'A pasta não existe mais.');
      await registrar({ acao: 'confiar', alvo: lugar.id, resultado: 'feito', simulado: false, detalhe: { itens: ha.itens.length + ha.mais } }).catch(() => {});
      alteracoes.limpar();
      return { ok: true, simulado: false, mensagem: `Você confia em ${ha.repo}. Dá para rever em Máquinas.` };
    },
    async tirar(id) {
      if (!confianca.temId(id)) throw new ErroApp(404, 'este repositório não está na lista');
      const passos = ['Tirar o repositório da lista de confiança', 'Encerrar as sessões paradas dele: a próxima mensagem as reabre sem a configuração do projeto'];
      if (cfg.simular) return { ok: true, simulado: true, mensagem: 'Simulação: nada foi gravado.', passos };
      await confianca.tirar(id);
      await registrar({ acao: 'confiar-tirar', alvo: id, resultado: 'feito', simulado: false, detalhe: {} }).catch(() => {});
      let trabalhando = 0;
      for (const sessao of gerente.ids()) {
        const cwd = estado.obter(sessao).sdk?.cwd;
        if (!cwd || !gerente.projeto(sessao)?.confia || (await confianca.lugar(cwd))?.id !== id) continue;
        const saiu = await comTrava(sessao, async () => (paradaEntreTurnos(sessao) ? gerente.encerrar(sessao) : false)).catch(() => false);
        if (!saiu && gerente.viva(sessao)) trabalhando += 1;
      }
      alteracoes.limpar();
      avisarSeMudou();
      return { ok: true, simulado: false, mensagem: `O repositório saiu da lista de confiança.${trabalhando ? ` ${trabalhando === 1 ? 'Uma sessão dele está trabalhando e só muda' : `${trabalhando} sessões dele estão trabalhando e só mudam`} na primeira mensagem depois de parar.` : ''}`, passos };
    },
  };

  // ---------- ações ----------

  type Retomada ={ i: AssuntoInterno; pasta: string; pastaConta: string | null };
  /**
   * As conferências de "Abrir no terminal" e "Abrir no app", sem efeito nenhum: a recusa, ou de onde e em que
   * conta retomar. Valem iguais para a janela daqui, para o comando que volta para copiar e para o pedido de
   * outra máquina.
   */
  async function conferirRetomada(id: string, desktop: boolean): Promise<{ recusa: string } | Retomada> {
    const { i } = exigir(id);
    const a = i.assunto;
    if (desktop && !temTerminal) return { recusa: 'Não há app do Claude nesta máquina: ele só existe no macOS. Use "Abrir no terminal".' };
    if (gerente.viva(id)) return { recusa: 'A sessão está viva no Quadro: encerre-a antes de abrir em outro lugar (duas instâncias na mesma sessão se atropelam).' };
    const noTerminal = terminalAberto(id);
    if (noTerminal) return { recusa: noTerminal };
    if (desktop && (a.contaId !== CONTA_PADRAO || !i.principal)) return { recusa: 'Só as conversas da pasta ~/.claude abrem no app do Claude.' };
    // Retoma na pasta dona da pasta de projeto em que a transcrição está (a sessão pode ter terminado em outra).
    const travada = travaDePassagem(i.salvo);
    if (travada) return { recusa: travada };
    if (!i.principal) return { recusa: 'A sessão deste assunto ainda não começou: mande a mensagem pelo painel.' };
    const pasta = pastaDoAssunto(i);
    if (!pasta || !(await existe(pasta))) return { recusa: `A pasta do assunto não existe mais${pasta ? ` (${pasta})` : ''}.` };
    const conta = contaDe(a.contaId);
    if (!conta) return { recusa: 'A conta deste assunto não está mais entre as cadastradas.' };
    if (conta.api) return { recusa: SEM_TERMINAL_NA_API(conta.nome) };
    return { i, pasta, pastaConta: pastaDeConfig(conta) };
  }

  async function retomar(id: string, desktop: boolean): Promise<ResultadoAcao> {
    const c = await conferirRetomada(id, desktop);
    if ('recusa' in c) return recusa(c.recusa);
    const { pasta, pastaConta } = c;
    const acao = desktop ? 'abrir-app' : 'abrir-terminal';
    try {
      const comando = comandoRetomar({ cwd: pasta, pastaConta, sessionId: id, claude: cfg.bin.claude, desktop, semProjeto: await semOProjeto(pasta) });
      if (!temTerminal) {
        // Linux: não há Terminal para o Quadro abrir. O comando volta para a pessoa copiar e rodar num terminal da máquina.
        const passos = [`Mostrar o comando para você copiar (esta máquina não tem Terminal para o Quadro abrir): ${comando}`];
        await registrar({ acao, alvo: id, resultado: cfg.simular ? 'simulado' : 'feito', simulado: cfg.simular, detalhe: { comando, copiar: true } });
        if (cfg.simular) {
          return { ok: true, simulado: true, mensagem: 'Simulação: nada foi aberto. Esta máquina não tem Terminal para o Quadro abrir: ele mostraria o comando para você copiar.', passos, comando };
        }
        return { ok: true, simulado: false, mensagem: 'Esta máquina não tem Terminal para o Quadro abrir. Copie o comando e rode num terminal daqui para retomar a conversa.', passos, comando, copiar: true };
      }
      const r = await abrir(comando);
      await registrar({ acao, alvo: id, resultado: r.simulado ? 'simulado' : 'feito', simulado: r.simulado, detalhe: { comando } });
      const onde = desktop ? 'no app do Claude' : `no ${cfg.terminal}`;
      return {
        ok: true,
        simulado: r.simulado,
        mensagem: r.simulado ? `Simulação: nada foi aberto. O comando abriria a conversa ${onde}.` : `Conversa aberta ${onde}.`,
        passos: [`Abrir o ${cfg.terminal} com: ${comando}`],
        comando,
      };
    } catch (e) {
      await registrar({ acao, alvo: id, resultado: 'falhou', simulado: false, detalhe: { erro: textoDoErro(e) } });
      return recusa(`Não foi possível abrir: ${textoDoErro(e)}`);
    }
  }

  async function continuar(id: string, contaId: string): Promise<ResultadoAcao> {
    await atualizarProcessos();
    const { internos, i } = exigir(id);
    const travada = travaDePassagem(i.salvo) ?? terminalAberto(id);
    if (travada) return recusa(travada);
    if (!i.principal) return recusa('A sessão deste assunto ainda não começou: não há conversa para copiar.');
    const destino = contaDe(contaId);
    const contaOrigem = contaDe(i.principal!.contaId);
    if (!destino || !contaOrigem) throw new ErroApp(400, 'conta desconhecida');
    // "Continuar em outra conta" abre a conversa num terminal: com conta API de um lado, só a troca no lugar (pelo fio).
    const contaApiNaTroca = [destino, contaOrigem].find((c) => c.api);
    if (contaApiNaTroca) return recusa(`${SEM_TERMINAL_NA_API(contaApiNaTroca.nome)} Para mudar a conta de uma sessão do Quadro, use "Trocar de conta" no painel.`);
    const pastaDaConversa = pastaDeRetomada(i.principal);
    const r = await continuarEmOutraConta(
      { simular: cfg.simular, estado, registrar, abrir: temTerminal ? abrir : null, claude: cfg.bin.claude, agora: () => new Date(agora()) },
      { assuntoId: id, sessao: i.principal, contaOrigem, destino, pastaConta: pastaDeConfig(destino), emUso: usoDaSessao(i, internos), semProjeto: pastaDaConversa ? await semOProjeto(pastaDaConversa) : true },
    );
    if (r.ok && !r.simulado) await ciclo().catch(() => {});
    return r;
  }

  // ---------- "Continuar aqui" (acoes/assumir.ts) ----------

  /** As conferências de "Continuar aqui" que não dependem de processo, sem efeito nenhum (a tela e o clique). */
  async function planoDeAssumir(i: AssuntoInterno, para?: string): Promise<ConferenciaDeAssumir> {
    const r = i.principal;
    const conta = r ? contaDe(r.contaId) : undefined;
    const pasta = r ? pastaDeRetomada(r) : null;
    const destino = para === undefined ? undefined : contaDe(para);
    return conferirAssumir({
      ...(para === undefined ? {} : { destino: { pedido: true as const, conta: destino } }),
      doQuadro: Boolean(i.salvo.sdk),
      sessao: r ? { sessionId: r.sessionId, arquivo: r.arquivo, pastaProjeto: r.pastaProjeto } : null,
      passagem: travaDePassagem(i.salvo),
      conta,
      pasta,
      pastaExiste: pasta ? await existe(pasta) : false,
    });
  }

  /**
   * A conversa aberta por fora passa a ser do Quadro: grava o vínculo `sdk` e reabre a sessão com `resume`, na conta e
   * na pasta em que ela já estava. Só com ninguém mais nela: os processos e a data da transcrição são lidos na hora, e
   * "não sei" recusa. Nada é copiado. Se a sessão não abre, o vínculo sai e a conversa continua como estava.
   */
  const assumir = (id: string): Promise<ResultadoAcao> => comTrava(id, () => assumirComTrava(id));
  /**
   * "Continuar aqui" numa conta que a pessoa escolheu: o mesmo `assumir`, com a conversa copiada antes para essa conta
   * (`copiarSessao`, a cópia de "Continuar em outra conta": entre contas desta máquina, sem sobrescrever o que é mais
   * novo). O Quadro conduz a cópia; a transcrição de origem não é tocada.
   */
  const continuarAqui = (id: string, contaId: string): Promise<ResultadoAcao> => comTrava(id, () => assumirComTrava(id, contaId));
  async function assumirComTrava(id: string, para?: string): Promise<ResultadoAcao> {
    // A transcrição pode ter sido gravada depois da última passada: o índice é relido antes de decidir.
    await indice.atualizar().catch(() => {});
    const { i } = exigir(id);
    // Já é do Quadro (um segundo clique, outra aba): nada muda, e a resposta diz que o campo já vale.
    if (i.salvo.sdk) return { ok: true, simulado: false, mensagem: JA_E_DO_QUADRO, passos: [] };
    if (i.fechado) return recusa('O assunto está arquivado.');
    const plano = await planoDeAssumir(i, para);
    if (!plano.pode) return recusa(plano.motivo);
    const { conta, pasta } = plano;
    const origem = plano.copiarDe;
    const noTerminal = terminalAberto(id);
    if (noTerminal) return recusa(noTerminal);
    // Ninguém mais com a conversa: os processos e a data da transcrição, lidos agora, e a trava por pasta de sempre.
    const leitura = await lerProcessos(rodarCmd, { ps: cfg.bin.ps, lsof: cfg.bin.lsof }, proc);
    processos = leitura.processos;
    processosConfiaveis = leitura.confiavel;
    const mtimeMs = await fs.stat(i.principal!.arquivo).then(
      (s) => s.mtimeMs,
      () => null,
    );
    const emUso = usoQueImpedeAssumir({ sessionId: id, leitura, mtimeMs, agora: agora() }) ?? (await pastaOcupada(id, leitura, { cwd: pasta }));
    if (emUso) {
      await registrar({ acao: 'assumir', alvo: id, resultado: 'recusado', simulado: cfg.simular, detalhe: { conta: conta.id, motivo: 'em-uso' } }).catch(() => {});
      return recusa(emUso);
    }
    const sessao = i.principal!;
    const destinoDaCopia = origem ? path.join(conta.pasta, 'projects', sessao.pastaProjeto) : null;
    const passos = [
      ...(origem ? [`Copiar ${path.basename(sessao.arquivo)} e a pasta irmã da sessão da conta ${origem.nome} para a mesma pasta de projeto da conta ${conta.nome} (a transcrição de origem não é tocada)`] : []),
      `Gravar no Quadro que esta conversa passa a ser conduzida por ele (conta ${conta.nome}, pasta ${pasta})`,
      origem ? `Reabrir a sessão pelo Claude Agent SDK (resume), na conta ${conta.nome} e na mesma pasta` : 'Reabrir a sessão pelo Claude Agent SDK (resume), na mesma conta e na mesma pasta; nada é copiado',
    ];
    const deOnde = origem ? { de: origem.id } : {};
    if (cfg.simular) {
      await registrar({ acao: 'assumir', alvo: id, resultado: 'simulado', simulado: true, detalhe: { conta: conta.id, pasta, ...deOnde } }).catch(() => {});
      return { ok: true, simulado: true, mensagem: `Simulação: nada foi gravado, copiado nem aberto. A conversa continuaria aqui, na conta ${conta.nome}.`, passos };
    }
    const contaAntes = i.salvo.contaAtual;
    let copiados = 0;
    if (origem && destinoDaCopia) {
      // A cópia de sempre de "Continuar em outra conta": entre contas desta máquina, sem sobrescrever o que é mais novo.
      try {
        copiados = (await copiarSessao({ origem: sessao.arquivo, destinoPasta: destinoDaCopia })).copiados.length;
      } catch (e) {
        await registrar({ acao: 'assumir', alvo: id, resultado: 'falhou', simulado: false, detalhe: { conta: conta.id, pasta, ...deOnde, erro: textoDoErro(e) } }).catch(() => {});
        return recusa(`Não consegui copiar a conversa para a conta ${conta.nome}: ${textoDoErro(e)}. A conversa continua como estava, aberta por fora.`);
      }
    }
    try {
      await estado.assumirSessao(id, { cwd: pasta, contaId: conta.id }, new Date(agora()));
    } catch (e) {
      return recusa(`A conversa não veio para o Quadro: ${textoDoErro(e)}.`);
    }
    try {
      // A cópia acabou de entrar na conta escolhida: o índice a enxerga antes de a sessão abrir.
      if (origem) await indice.atualizar().catch(() => {});
      // O caminho de sempre das sessões do Quadro: com o vínculo gravado, a abertura é a retomada (resume).
      gerente.abrir(await abertura(id, exigir(id).i));
    } catch (e) {
      await estado.soltarAssumida(id, contaAntes).catch(() => {});
      await registrar({ acao: 'assumir', alvo: id, resultado: 'falhou', simulado: false, detalhe: { conta: conta.id, pasta, ...deOnde, erro: textoDoErro(e) } }).catch(() => {});
      emitir('assunto', { id });
      avisarSeMudou();
      return recusa(`Não consegui reabrir a sessão: ${e instanceof ErroApp ? e.message : textoDoErro(e)} A conversa continua como estava, aberta por fora.${origem ? ` A cópia que foi para a conta ${conta.nome} ficou lá.` : ''}`);
    }
    // A conta de antes fica no histórico de trocas do assunto, como em "Continuar em outra conta".
    if (origem) await estado.registrarTroca(id, origem.id, conta.id, new Date(agora())).catch(() => {});
    // Depois de a sessão abrir, nada do que falhar aqui vira "não foi".
    await notaNoFio(id, notaDeAssumida(conta.nome, origem?.nome)).catch(() => {});
    await registrar({ acao: 'assumir', alvo: id, resultado: 'feito', simulado: false, detalhe: { conta: conta.id, pasta, ...deOnde, ...(origem ? { copiados } : {}) } }).catch(() => {});
    emitir('assunto', { id });
    avisarSeMudou();
    return {
      ok: true,
      simulado: false,
      mensagem: origem
        ? `A conversa foi copiada para a conta ${conta.nome} e continua aqui: a sessão foi reaberta pelo Quadro, e o campo de mensagem já vale. Nada foi enviado.`
        : `A conversa continua aqui: a sessão foi reaberta pelo Quadro na conta ${conta.nome}, e o campo de mensagem já vale. Nada foi enviado.`,
      passos,
    };
  }

  /**
   * A conversa assumida com a sessão viva no Quadro: por que não mandar nada a ela agora (outro processo a retomou por
   * fora, ou o `ps` não respondeu); null: só o Quadro está nela, ou a conversa não é assumida. Relê os processos na hora.
   */
  async function intrusoNaViva(id: string): Promise<string | null> {
    if (!estado.obter(id).sdk?.assumida) return null;
    const leitura = await lerProcessos(rodarCmd, { ps: cfg.bin.ps, lsof: cfg.bin.lsof }, proc);
    processos = leitura.processos;
    processosConfiaveis = leitura.confiavel;
    return intrusoNaAssumida({ sessionId: id, leitura });
  }

  /** A sessão do Quadro está viva e parada entre turnos: sem turno, sem pedido de permissão e sem tarefa em segundo plano. */
  function paradaEntreTurnos(id: string): boolean {
    const v = gerente.viva(id);
    return Boolean(v && !v.emTurno && v.aprovacoes === 0 && v.segundoPlano.length === 0);
  }

  /**
   * A conversa assumida que outro processo retomou por fora com a sessão do Quadro viva e parada entre turnos (a passada
   * viu dois processos com a sessão): o Quadro sai da frente. A sessão dele é encerrada, como na ociosidade, com uma nota
   * no fio. Sem isso, o processo parado do Quadro ficaria com a conversa de antes na memória, e a mensagem seguinte da
   * pessoa, mandada depois de o de fora sair, gravaria por cima do turno dele (um ramo na transcrição). A próxima mensagem
   * reabre com `resume`, já com o que o de fora gravou, e só com ele fora (`outroProcesso`). No meio de um turno do
   * Quadro não há o que fazer daqui: quem entrou por fora é que não esperou. Sem o `ps`, nada muda.
   */
  async function sairDaFrenteNasAssumidas(): Promise<void> {
    if (cfg.simular || !processosConfiaveis) return;
    for (const [id, s] of Object.entries(estado.todos())) {
      if (!s.sdk?.assumida || !paradaEntreTurnos(id)) continue;
      if (!retomadaPorForaNaViva({ sessionId: id, processos })) continue;
      // Outra ação do assunto está no meio (e pode ser ela a chamar esta passada): fica para a passada seguinte.
      if (travas.has(id)) continue;
      await comTrava(id, async () => {
        // Dentro da trava do assunto: uma mensagem da pessoa pode ter começado um turno enquanto a passada esperava a vez.
        if (!paradaEntreTurnos(id)) return;
        if (!(await gerente.encerrar(id))) return;
        await notaNoFio(id, NOTA_SAIU_DA_FRENTE).catch(() => {});
        await registrar({ acao: 'assumir-sair-da-frente', alvo: id, resultado: 'feito', simulado: false }).catch(() => {});
        emitir('assunto', { id });
      });
    }
  }

  // ---------- o terminal de outra máquina na sessão desta, por ssh (acoes/terminalRemoto.ts) ----------

  const SO_DESCREVE = `Simulação: a máquina ${cfg.maquina} está em modo simular (QUADRO_SIMULAR=1) e só descreve: ela conferiria a sessão e devolveria a pasta, a conta e o caminho do claude para a outra máquina abrir o terminal por ssh, mas nada é entregue, copiado nem registrado nela.`;
  const SEM_CLAUDE = `Não achei o Claude Code na máquina ${cfg.maquina} (procurei em ~/.local/bin, no PATH do servidor do Quadro e nos lugares de instalação conhecidos). Instale com: npm install -g @anthropic-ai/claude-code. Se ele já está noutro lugar, defina QUADRO_CLAUDE com o caminho absoluto.`;
  /** O `claude` desta máquina com caminho absoluto: o ssh sem shell de login não tem o PATH da pessoa. */
  const claudeDaqui = () => acharClaude({ configurado: cfg.bin.claude, path: (sobrepor.env ?? process.env).PATH, home });

  // Clonar aqui um repositório do GitHub, para receber um assunto que vem de outra máquina.
  const cadastro = criarCadastro({
    rodar: rodarCmd,
    simular: cfg.simular,
    maquina: cfg.maquina,
    home,
    bin: { git: cfg.bin.git, gh: cfg.bin.gh },
    registrar,
    aoClonar: async (pasta) => {
      await clonesConhecidos.adicionar(pasta);
      await repos.detectar(pasta);
      avisarSeMudou();
    },
  });

  /**
   * O lado desta máquina quando é outra (a que tem o Terminal) que abre a janela: as conferências de sempre e, em
   * "continuar", a cópia entre as contas daqui e o registro da conta nova. Devolve dados, nunca uma linha de
   * shell. Em modo simular esta máquina não entrega nem copia nada: recusa e só descreve.
   */
  const terminalDoPar: LadoTerminal = {
    retomar: (id, pedidoPor) =>
      comTrava(id, async () => {
        if (cfg.simular) throw new ErroApp(409, SO_DESCREVE);
        const c = await conferirRetomada(id, false);
        if ('recusa' in c) return { ok: false, mensagem: c.recusa };
        if (!c.i.principal) return { ok: false, mensagem: 'A sessão deste assunto ainda não começou: não há conversa para retomar pelo terminal de outra máquina.' };
        const claude = await claudeDaqui();
        if (!claude) return { ok: false, mensagem: SEM_CLAUDE };
        await registrar({ acao: 'abrir-terminal', alvo: id, resultado: 'feito', simulado: false, detalhe: { pedidoPor } });
        return { ok: true, dados: { pasta: c.pasta, pastaConta: c.pastaConta, sessionId: id, claude, confia: !(await semOProjeto(c.pasta)) } };
      }),
    async continuar(id, contaId, pedidoPor) {
      if (cfg.simular) throw new ErroApp(409, SO_DESCREVE);
      await atualizarProcessos();
      const { internos, i } = exigir(id);
      const travada = travaDePassagem(i.salvo);
      if (travada) return { ok: false, mensagem: travada };
      if (gerente.viva(id)) return { ok: false, mensagem: 'A sessão está viva no Quadro: use "Trocar de conta" no cartão, ou encerre-a antes de continuar em outra conta.' };
      if (!i.principal) return { ok: false, mensagem: 'A sessão deste assunto ainda não começou: não há conversa para copiar.' };
      const destino = contas.find((c) => c.id === contaId);
      const contaOrigem = contas.find((c) => c.id === i.principal!.contaId);
      if (!destino || !contaOrigem) throw new ErroApp(400, 'conta desconhecida');
      // Antes de copiar: sem o caminho do claude daqui, a outra máquina não teria como montar o comando.
      const claude = await claudeDaqui();
      if (!claude) return { ok: false, mensagem: SEM_CLAUDE };
      const r = await continuarSemJanela(
        { estado, registrar, agora: () => new Date(agora()), pedidoPor },
        { assuntoId: id, sessao: i.principal, contaOrigem, destino, emUso: usoDaSessao(i, internos) },
      );
      if (!r.ok) return r;
      await ciclo().catch(() => {});
      return { ok: true, dados: { pasta: r.pasta, pastaConta: pastaDeConfig(destino), sessionId: i.principal.sessionId, claude, confia: !(await semOProjeto(r.pasta)) } };
    },
  };
  const terminalRemoto = criarTerminalRemoto({ simular: cfg.simular, maquinas, abrir: temTerminal ? abrir : null, terminal: cfg.terminal, ssh: cfg.bin.ssh, registrar });

  type Vivas = NonNullable<PlanoFechamento['sessoesVivas']>;
  async function entradaFechar(id: string): Promise<{ e: EntradaFechar; membros: AssuntoInterno[]; sessoesVivas: Vivas }> {
    const { internos } = exigir(id);
    const membros = arvore(internos, id);
    const daFamilia = new Set(membros.map((m) => m.assunto.id));
    // Assuntos abertos e à vista, de fora da família: o worktree e a branch que eles usam ficam. A conversa
    // arquivada no app continua contando como vizinha: sair do quadro não libera a pasta nem a branch dela.
    const vizinhos = [...montarAssuntos(entrada({ headless: false, dias: cfg.dias, arquivadas: true })).values()]
      .filter((x) => !x.fechado && !x.oculto && !daFamilia.has(x.assunto.id))
      .map((x) => ({ titulo: x.assunto.titulo, cwd: x.salvo.sdk?.cwd ?? x.assunto.cwd, gitBranch: x.assunto.branch }));
    const sessoesVivas: Vivas = membros.flatMap((m) => {
      const v = gerente.viva(m.assunto.id);
      const shell = comandos.vivo(m.assunto.id);
      // O terminal do cartão e o de comandos são processos deste servidor dentro do worktree, como a sessão do SDK.
      return v || terminais.vivo(m.assunto.id) || shell ? [{ id: m.assunto.id, titulo: m.assunto.titulo, emTurno: v?.emTurno ?? false, ...(shell ? { comandos: true } : {}) }] : [];
    });
    const status = await statusFresco(membros, id);
    await atualizarProcessos();
    // Além do processo dentro da pasta, vale o que o Quadro sabe da sessão: id num processo ou transcrição recém-gravada.
    // A sessão viva do Quadro conta como em uso mesmo que o `ps` não a mostre. A filha de leitura roda na pasta do pai:
    // a pasta e a branch não são dela.
    const sessoes = membros.map((m) => ({
      sessionId: m.assunto.id,
      cwd: m.assunto.cwd,
      gitBranch: m.assunto.branch,
      emUso: gerente.viva(m.assunto.id)
        ? 'a sessão está viva no Quadro (encerre-a para o worktree poder sair)'
        : terminais.vivo(m.assunto.id)
          ? 'o terminal do cartão está aberto (encerre-o para o worktree poder sair)'
          : comandos.vivo(m.assunto.id)
            ? 'o terminal de comandos está aberto (encerre-o para o worktree poder sair)'
            : usoDaSessao(m, internos).motivo,
      ...(m.salvo.sdk?.leitura ? { emprestada: true } : {}),
    }));
    return { e: { assuntoId: id, sessoes, prs: status, vizinhos }, membros, sessoesVivas };
  }
  const depsFechar = () => ({ rodar: rodarCmd, git: cfg.bin.git, gh, processos, processosConfiaveis, simular: cfg.simular, registrar, ...(cfg.simular ? {} : { confia: confianca.confia }) });

  async function confirmarFechar(id: string, assinatura: string): Promise<ResultadoFechamento> {
    const { e, membros, sessoesVivas } = await entradaFechar(id);
    const r = await executarFechamento(depsFechar(), e, assinatura);
    if (r.plano) r.plano.sessoesVivas = sessoesVivas;
    if (r.executado && !r.simulado) {
      // Assunto no arquivo não fica com processo rodando: as sessões da família saem com ele.
      for (const v of sessoesVivas) await comTrava(v.id, async () => (await terminais.encerrar(v.id)) && (await gerente.encerrar(v.id))).catch(() => false);
      // O shell do terminal de comandos também sai: ele roda dentro da pasta do assunto.
      for (const m of membros) await comandos.encerrar(m.assunto.id).catch(() => null);
      const quando = new Date(agora());
      for (const m of membros) await estado.fechar(m.assunto.id, quando);
      // A pasta de anexos de cada assunto fechado sai com ele. O que não sair fica dito no registro.
      let anexosApagados = 0;
      const anexosQueFicaram: string[] = [];
      for (const m of membros) {
        await anexos.apagar(m.assunto.id).then(
          (n) => (anexosApagados += n),
          () => anexosQueFicaram.push(m.assunto.id),
        );
      }
      await registrar({
        acao: 'arquivar',
        alvo: id,
        resultado: 'feito',
        simulado: false,
        detalhe: { assuntos: membros.map((m) => m.assunto.id), ...(anexosApagados ? { anexosApagados } : {}), ...(anexosQueFicaram.length ? { anexosQueFicaram } : {}) },
      });
      r.arquivado = true;
      alteracoes.limpar();
      avisarSeMudou();
    }
    return r;
  }

  async function painelIssues(forcar: boolean): Promise<PainelIssues> {
    const painel = await issues.obter(forcar);
    const comCheckout = new Set<string>();
    for (const s of indice.sessoes()) {
      const info = repos.emCache(s.cwd);
      if (info?.raiz && info.dono) comCheckout.add(info.chave.toLowerCase());
    }
    return { ...painel, repos: painel.repos.map((r) => ({ ...r, temCheckout: comCheckout.has(r.nomeCompleto.toLowerCase()) })) };
  }

  // ---------- conversa no cartão: sessões abertas pelo Quadro ----------

  const SO_LEITURA = 'Esta conversa foi aberta por fora do Quadro: aqui ela é só para leitura até você clicar em "Continuar aqui", que a faz receber mensagem pelo Quadro. Também dá para usar "Abrir no terminal" ou "Continuar em outra conta".';

  /** Checkouts principais conhecidos pelas pastas das sessões. */
  function reposLocais(): RepoLocal[] {
    const porChave = new Map<string, RepoLocal>();
    for (const s of indice.sessoes()) {
      const info = repos.emCache(s.cwd);
      if (info?.raiz && !porChave.has(info.chave)) porChave.set(info.chave, { chave: info.chave, nome: info.nome, raiz: info.raiz });
    }
    // Os clones de "Clonar lá", ainda sem sessão: só os que o git confirmou com origin, no checkout principal.
    for (const pasta of clonesConhecidos.pastas()) {
      const info = repos.emCache(pasta);
      if (info?.raiz && info.dono && !info.ehWorktree && !porChave.has(info.chave)) porChave.set(info.chave, { chave: info.chave, nome: info.nome, raiz: info.raiz });
    }
    return [...porChave.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }

  /** Como abrir a sessão de um assunto do Quadro: nova, retomada (resume) ou bifurcada do pai. */
  async function abertura(id: string, i: AssuntoInterno, contaId?: string): Promise<Abertura> {
    const sdk = i.salvo.sdk;
    if (!sdk) throw new ErroApp(409, SO_LEITURA);
    // Duas máquinas nunca escrevem na mesma sessão: passando, passado ou chegando, ela não abre aqui.
    const travada = travaDePassagem(i.salvo);
    if (travada) throw new ErroApp(409, travada);
    const conta = contaDe(contaId ?? i.salvo.contaAtual ?? i.assunto.contaId);
    if (!conta) throw new ErroApp(409, 'A conta deste assunto não está mais entre as cadastradas.');
    // Conta API: sem chave, com o teto do mês atingido ou sem saber o gasto, nenhuma sessão abre nela.
    const semGastar = recusaDaContaApi(conta);
    if (semGastar) throw new ErroApp(409, semGastar);
    if (!(await existe(sdk.cwd))) throw new ErroApp(409, `A pasta do assunto não existe mais (${sdk.cwd}).`);
    const modelo = sdk.modelo ?? sdk.modeloEmUso;
    // O esforço só vai se for um nível que este SDK aceita: o que estiver gravado de outro jeito fica de fora (vale o da conta).
    const esforco = ehEsforco(sdk.esforco) ? sdk.esforco : null;
    // A pasta de anexos do assunto: a única da pasta de dados que a sessão lê. Sem conseguir criá-la, a sessão abre sem
    // ela (e pede permissão para ler o anexo, como qualquer arquivo de fora).
    const pastaDeAnexos = await anexos.garantirPasta(id).catch(() => null);
    const base = {
      assuntoId: id,
      pastaConta: pastaDeConfig(conta),
      contaId: conta.id,
      ...(conta.api ? { api: true } : {}),
      cwd: sdk.cwd,
      projeto: await projetoDa(sdk.cwd),
      modo: sdk.modo ?? ('default' as const),
      ...(modelo ? { modelo } : {}),
      ...(esforco ? { esforco } : {}),
      ...(sdk.leitura ? { leitura: true } : {}),
      ...(pastaDeAnexos ? { pastasAdicionais: [pastaDeAnexos] } : {}),
      // As perguntas registradas que a conversa deixou sem resposta: a sessão reaberta continua esperando por elas.
      ...(i.principal?.perguntas?.length ? { perguntas: i.principal.perguntas } : {}),
      ...(i.principal?.esperas?.length ? { esperas: i.principal.esperas } : {}),
    };
    if (sdk.iniciada || i.principal) return { ...base, tipo: 'retomar' };
    if (sdk.bifurcarDe) return { ...base, tipo: 'bifurcar', de: sdk.bifurcarDe };
    return { ...base, tipo: 'nova' };
  }

  function aoAvisoDaSessao(a: AvisoSessao): void {
    if (a.tipo === 'fio') {
      emitir('fio', { id: a.id, eventos: a.eventos });
      agendarAviso(); // a última coisa que aconteceu aparece no cartão
    } else if (a.tipo === 'estado' || a.tipo === 'recarregar') {
      emitir('assunto', { id: a.id });
      if (a.tipo === 'estado') avisarSeMudou();
    } else if (a.tipo === 'inicio') {
      if (a.modelo && estado.obter(a.id).sdk?.modeloEmUso !== a.modelo) void estado.atualizarSessao(a.id, { modeloEmUso: a.modelo }).catch(() => {});
    } else if (a.tipo === 'respondeu') {
      primeiras.delete(a.id);
      void estado.atualizarSessao(a.id, { iniciada: true, bifurcarDe: undefined }).catch(() => {});
    } else if (a.tipo === 'segundoPlano') {
      // Gravadas a cada mudança: se o servidor reinicia com elas vivas, a partida seguinte sabe quais foram interrompidas.
      void estado.atualizarSessao(a.id, { segundoPlano: a.tarefas.length ? a.tarefas : undefined }).catch(() => {});
    } else if (a.tipo === 'limite') {
      void aoCorteDoLimite(a).catch((e: unknown) => console.error(`Aviso: não consegui gravar o turno cortado pelo limite: ${textoDoErro(e)}`));
    } else void aoTerminarSessao(a.id, a.erro, a.semResposta, a.tarefas, a.teto).catch(() => {});
  }

  // ---------- o limite da conta na sessão ----------

  /**
   * O `rate_limit_event` de uma sessão do Quadro vira uma amostra no `uso.jsonl` (`usoPorEvento.ts`),
   * e o uso das contas é relido logo depois (no máximo uma releitura por segundo). Só o evento com as janelas grava:
   * o que não as traz não vira amostra (uma amostra pela metade esconderia a leitura boa de antes).
   */
  let relendoUso = false;
  function aoUsoDaSessao(contaId: string, m: MensagemSdk): void {
    if (cfg.simular) return;
    const amostra = amostraDoEvento(m, contaId, agora());
    if (!amostra) return;
    void gravarAmostra(arquivoUso, amostra)
      .then(() => {
        if (relendoUso) return;
        relendoUso = true;
        setTimeout(() => {
          relendoUso = false;
          if (!parando) void atualizarLimites().then(avisarSeMudou, () => {});
        }, 1000).unref();
      })
      .catch(() => {});
  }

  /**
   * O turno foi cortado pelo limite: fica gravado no assunto (`sdk.semLimite`), e o cartão passa a "Sem limite na <conta>
   * até HH:MM". Nada é trocado nem reenviado: a troca e a espera são cliques da pessoa.
   */
  async function aoCorteDoLimite(a: Extract<AvisoSessao, { tipo: 'limite' }>): Promise<void> {
    const conta = contaDe(a.conta ?? estado.obter(a.id).contaAtual);
    if (!conta || conta.api || !estado.obter(a.id).sdk) return;
    await estado.atualizarSessao(a.id, { semLimite: { conta: conta.id, ate: a.zeraEm, janela: a.janela, em: a.em } });
    await registrar({ acao: 'limite-cortou', alvo: a.id, resultado: 'feito', simulado: false, detalhe: { conta: conta.id, janela: a.janela, zeraEm: a.zeraEm } }).catch(() => {});
    emitir('assunto', { id: a.id });
    avisarSeMudou();
  }

  /**
   * "Esperar até HH:MM": só registra a espera à vista. O assunto sai de "Precisa de você" até a janela zerar, e aí
   * volta a pedir a pessoa. Nada é agendado nem enviado.
   */
  const esperarLimite = (id: string, esperar: boolean): Promise<ResultadoAcao> =>
    comTrava(id, async () => {
      const { i } = exigir(id);
      const sdk = i.salvo.sdk;
      if (!sdk) return recusa(SO_LEITURA);
      const gravado = lerLimiteGravado(sdk.semLimite);
      const conta = contaDe(i.salvo.contaAtual ?? i.assunto.contaId);
      const limite = gravado && conta ? limiteDoCorte(gravado, { contaAtual: conta.id, nome: conta.nome, agora: agora() }) : null;
      if (!gravado || !limite) return recusa('Este assunto não está parado pelo limite da conta.');
      if (limite.fase === 'zerou') return recusa(`${textoDoLimite(limite, agora())}. Não há o que esperar.`);
      const passos = [esperar ? 'Marcar no assunto que você decidiu esperar o limite voltar (o cartão sai de "Precisa de você" até lá)' : 'Tirar a marca de espera (o cartão volta a "Precisa de você")'];
      if (cfg.simular) return { ok: true, simulado: true, mensagem: 'Simulação: nada foi gravado.', passos };
      const { esperar: _antes, ...resto } = gravado;
      await estado.atualizarSessao(id, { semLimite: esperar ? { ...resto, esperar: true } : resto });
      await registrar({ acao: 'limite-esperar', alvo: id, resultado: 'feito', simulado: false, detalhe: { conta: gravado.conta, esperar, ate: gravado.ate } }).catch(() => {});
      emitir('assunto', { id });
      avisarSeMudou();
      const depois = { ...limite, esperando: esperar };
      return { ok: true, simulado: false, mensagem: esperar ? `${textoDoLimite(depois, agora())}. O Quadro avisa quando voltar; nada é enviado sozinho.` : `${textoDoLimite(depois, agora())}.`, passos };
    });

  // ---------- acordar quando a espera termina ----------

  /** Uma nota do Quadro no fio do assunto, que fica depois de a sessão sair. */
  async function notaNoFio(id: string, txt: string): Promise<void> {
    const nota = { em: new Date(agora()).toISOString(), txt };
    await estado.anotarNoFio(id, nota);
    emitir('fio', { id, eventos: [eventoDaNota(nota)] });
  }

  /**
   * A acordada vai à sessão pelo caminho da mensagem da pessoa: espera o encerramento em curso, e a sessão parada só é
   * retomada depois de conferidos os processos (uma instância por sessão e a trava por pasta). Vai só o texto fixo: o
   * que espera a próxima mensagem da pessoa (o objetivo novo, os avisos, a instrução de registro) continua esperando.
   */
  async function entregarAcordada(id: string, i: AssuntoInterno, paraASessao: string, noFio: string): Promise<'processo' | 'falhou' | null> {
    try {
      await gerente.esperarEncerramento(id);
      if (!gerente.viva(id)) {
        if (await outroProcesso(id)) return 'processo';
        gerente.abrir(await abertura(id, i));
        terminais.esquecer(id);
      } else if (await intrusoNaViva(id)) return 'processo'; // a conversa assumida que alguém retomou por fora
      gerente.enviar(id, paraASessao, undefined, noFio, true);
      // Um turno novo: o corte pelo limite do turno anterior deixa de valer, como na mensagem da pessoa.
      if (estado.obter(id).sdk?.semLimite) await estado.atualizarSessao(id, { semLimite: undefined });
      return null;
    } catch {
      return 'falhou';
    }
  }

  const acordar: Acordar = criarAcordar({
    simular: cfg.simular,
    agora,
    fuso: () => FUSO,
    regras: lerRegrasDeAcordar,
    gravados: () => Object.entries(estado.todos()).flatMap(([id, s]): [string, unknown][] => (s.acordar ? [[id, s.acordar]] : [])),
    assunto: (id) => todos().get(id),
    mudar: (id, fn) => estado.mudarAcordar(id, (antes) => fn(lerAcordarGravado(antes))),
    comTrava,
    conta: contaDe,
    viva: (id) => gerente.viva(id),
    travado: (id, i) => (travaDePassagem(i.salvo) ? 'passagem' : terminalAberto(id) ? 'terminal' : null),
    statusPr: (r) => prs.status(r),
    garantirPrs: (refs) => prs.garantir(refs),
    entregar: entregarAcordada,
    marcarEspera: async (id) => {
      const gravado = lerLimiteGravado(estado.obter(id).sdk?.semLimite);
      if (gravado && !gravado.esperar) await estado.atualizarSessao(id, { semLimite: { ...gravado, esperar: true } });
    },
    nota: notaNoFio,
    registrar: (r) => registrar(r as Parameters<typeof registrar>[0]),
    mudou: (id) => {
      emitir('assunto', { id });
      avisarSeMudou();
    },
  });

  /** O push com o CI do commit anterior ainda rodando: os assuntos do Quadro, abertos, que têm o PR entre os deles. */
  async function aoEmpurrarNoPr(ref: RefPr): Promise<void> {
    if (cfg.simular || parando) return;
    const donos = [...todos().values()].filter((i) => i.salvo.sdk && !i.fechado && !i.salvo.passado && i.prs.some((p) => p.url === ref.url)).map((i) => i.assunto.id);
    await acordar.aoEmpurrar(ref, donos);
  }

  /** Uma nota do Quadro que ficou no estado.json, como evento do fio. */
  const eventoDaNota = (n: NotaDoFio, pos = 0): EventoFio => ({ id: `nota:${n.em}`, pos, em: n.em, k: 'n', txt: n.txt });

  async function aoTerminarSessao(id: string, erro: string | null, semResposta: boolean, tarefas: string[] = [], teto: string | null = null): Promise<void> {
    // A sessão saiu com tarefa em segundo plano viva: ela morreu com o processo. Com o servidor parando, fica a lista
    // gravada, e a partida seguinte avisa ("o Quadro reiniciou").
    if (!parando) {
      const nota = await registrarInterrompidas(estado, id, { motivo: teto ? MOTIVO_TETO : MOTIVO_ENCERRADA, tarefas, em: new Date(agora()).toISOString(), notaDoFio: teto }).catch(() => null);
      if (nota) emitir('fio', { id, eventos: [eventoDaNota(nota)] });
    }
    const sdk = estado.obter(id).sdk;
    const primeira = primeiras.get(id);
    primeiras.delete(id);
    // Filha com worktree próprio: o Claude Code procura a conversa do pai pela pasta e pode não achá-la a
    // partir do worktree novo. Aí ela recomeça como sessão nova, e o fio avisa que veio sem o histórico.
    if (erro && semResposta && sdk?.bifurcarDe && sdk.proprio && primeira !== undefined) {
      await estado.atualizarSessao(id, { bifurcarDe: undefined });
      try {
        const { internos, i } = exigir(id);
        gerente.abrir(await abertura(id, i));
        gerente.anotar(id, 'O Claude Code não achou a conversa do pai a partir do worktree novo. Esta filha começou sem o histórico: só com o objetivo e o pedido.');
        const objetivo = raizDe(internos, i).assunto.objetivo;
        gerente.enviar(id, objetivo ? `Objetivo do assunto: ${objetivo}\n\n${primeira}` : primeira);
      } catch {
        // não reabriu: o erro da primeira tentativa continua no fio
      }
    }
    emitir('assunto', { id });
    avisarSeMudou();
  }

  // ---------- contas API: a tela Contas (rotas locais) ----------

  const telaDasContasApi = (): ContasApiDaTela => {
    const pasta = pastaDeChaves(envDasChaves);
    const sessoes = indice.sessoes();
    const porId = new Map(contasApi.contas().map((c) => [c.id, c]));
    return {
      disponivel: pasta !== null,
      motivo: pasta ? null : 'A pasta de chaves está desligada nesta máquina (QUADRO_CHAVES=0 ou sem HOME): não há onde guardar a chave de uma conta API.',
      simular: cfg.simular,
      tetoPadraoUsd: TETO_PADRAO_USD,
      maximo: MAX_CONTAS_API,
      contas: contasApi.todas().map((g) => {
        const c = porId.get(g.id)!;
        return { id: g.id, nome: g.nome, sigla: c.sigla, cor: c.cor, criadaEm: g.criadaEm, gasto: gastoDaApi(g, true), motivoDaChave: chaveDa(g.id).motivo, arquivoDaChave: arquivoDaChave(g.id, envDasChaves), conversas: sessoes.filter((s) => s.contaId === g.id).length };
      }),
    };
  };
  /** Grava ou apaga a chave; o erro vem sem o valor (`ErroDaChave` só diz a forma, a pasta ou o código do sistema). */
  const comAChave = <T,>(f: () => T): { ok: true; valor: T } | { ok: false; motivo: string } => {
    try {
      return { ok: true, valor: f() };
    } catch (e) {
      if (e instanceof ErroDaChave) return { ok: false, motivo: e.message };
      return { ok: false, motivo: 'erro ao mexer no arquivo da chave' };
    }
  };
  const feitoNaApi = (mensagem: string, passos: string[] = []): ResultadoAcao => ({ ok: true, simulado: false, mensagem, passos });
  const simuladoNaApi = (mensagem: string, passos: string[]): ResultadoAcao => ({ ok: true, simulado: true, mensagem: `Simulação: ${mensagem}`, passos });
  /** Erro do registro vira 400 com a mensagem dele (que nunca traz a chave); o resto sobe. */
  const erroDaApi = (e: unknown): never => {
    if (e instanceof ErroContaApi) throw new ErroApp(400, e.message);
    throw e;
  };
  const exigirContaApi = (id: string): ContaApiGravada => {
    const c = contasApi.obter(id);
    if (!c) throw new ErroApp(404, 'conta API desconhecida');
    return c;
  };
  /** Depois de mexer numa conta API: a situação da chave é relida e o quadro, avisado. */
  const aoMudarContaApi = (id: string): void => {
    chavesLidas.delete(id);
    avisarSeMudou();
  };
  // No acoes.log vão a conta, o teto e se veio chave (sim ou não): nunca o valor, nem o tamanho dele.
  const acoesDasContasApi: App['contasApi'] = {
    lista: telaDasContasApi,
    criar: async (d) => {
      const comChave = d.chave !== undefined && d.chave !== null && d.chave !== '';
      if (comChave) {
        const forma = recusaDaChave(d.chave);
        if (forma) throw new ErroApp(400, forma);
      }
      if (cfg.simular) {
        return simuladoNaApi('nada foi gravado. A conta API seria criada.', [
          'Gravar a conta (nome e teto do mês) em contas-api.json, na pasta de dados (0600)',
          'Criar a pasta de configuração da conta, vazia e sem login (0700)',
          ...(comChave ? ['Gravar a chave no arquivo da conta, na pasta de chaves (0600 em pasta 0700)'] : []),
        ]);
      }
      const c = await contasApi.criar({ nome: d.nome, tetoUsd: d.tetoUsd }).catch(erroDaApi);
      if (comChave) {
        const r = comAChave(() => gravarChave(c.id, d.chave as string, envDasChaves));
        if (!r.ok) {
          // Sem a chave guardada, a conta não fica pela metade: sai de novo, e a pessoa vê por quê.
          await contasApi.remover(c.id).catch(() => {});
          await registrar({ acao: 'conta-api-criar', alvo: c.id, resultado: 'falhou', simulado: false, detalhe: { erro: r.motivo } }).catch(() => {});
          throw new ErroApp(400, `A conta não foi criada: ${r.motivo}.`);
        }
      }
      await registrar({ acao: 'conta-api-criar', alvo: c.id, resultado: 'feito', simulado: false, detalhe: { tetoUsd: c.tetoUsd, comChave } }).catch(() => {});
      aoMudarContaApi(c.id);
      return feitoNaApi(`Conta ${comApi(c.nome)} ${comChave ? 'conectada' : 'criada, ainda sem chave'}, com teto de ${emDolares(c.tetoUsd)} por mês. Ela nunca é escolhida sozinha: você a escolhe no "Novo assunto" ou em "Trocar de conta".`);
    },
    alterar: async (id, d) => {
      exigirContaApi(id);
      if (cfg.simular) return simuladoNaApi('nada foi gravado. O nome ou o teto da conta API mudaria.', ['Gravar o nome e o teto novos em contas-api.json']);
      const c = await contasApi.alterar(id, d).catch(erroDaApi);
      await registrar({ acao: 'conta-api-alterar', alvo: id, resultado: 'feito', simulado: false, detalhe: { tetoUsd: c.tetoUsd } }).catch(() => {});
      aoMudarContaApi(id);
      return feitoNaApi(`Conta ${comApi(c.nome)}: teto de ${emDolares(c.tetoUsd)} por mês (${textoDoGasto(gastoDaApi(c))}).`);
    },
    gravarChave: async (id, chave) => {
      const c = exigirContaApi(id);
      const forma = recusaDaChave(chave);
      if (forma) throw new ErroApp(400, forma);
      if (cfg.simular) return simuladoNaApi('nada foi gravado. A chave iria para o arquivo da conta.', ['Gravar a chave no arquivo da conta, na pasta de chaves (0600 em pasta 0700), no lugar da anterior']);
      const r = comAChave(() => gravarChave(id, chave as string, envDasChaves));
      await registrar({ acao: 'conta-api-chave', alvo: id, resultado: r.ok ? 'feito' : 'falhou', simulado: false, detalhe: r.ok ? {} : { erro: r.motivo } }).catch(() => {});
      aoMudarContaApi(id);
      if (!r.ok) throw new ErroApp(400, `A chave não foi gravada: ${r.motivo}.`);
      return feitoNaApi(`Chave da conta ${comApi(c.nome)} gravada. As sessões já abertas seguem com a chave de antes até serem encerradas.`);
    },
    apagarChave: async (id) => {
      const c = exigirContaApi(id);
      if (cfg.simular) return simuladoNaApi('nada foi apagado. O arquivo da chave sairia e as sessões da conta seriam encerradas.', ['Apagar o arquivo da chave da conta, na pasta de chaves', 'Encerrar as sessões do Quadro abertas nessa conta']);
      const r = comAChave(() => apagarChave(id, envDasChaves));
      // Sem a chave, a conta para de gastar: as sessões vivas dela (que ainda têm a chave no ambiente) saem também.
      let encerradas = 0;
      if (r.ok) {
        for (const [assuntoId, i] of todos()) {
          if ((i.salvo.contaAtual ?? i.assunto.contaId) !== id || !gerente.viva(assuntoId)) continue;
          if (await gerente.encerrar(assuntoId).catch(() => false)) encerradas += 1;
        }
      }
      await registrar({ acao: 'conta-api-chave-apagar', alvo: id, resultado: r.ok ? 'feito' : 'falhou', simulado: false, detalhe: r.ok ? { havia: r.valor, encerradas } : { erro: r.motivo } }).catch(() => {});
      aoMudarContaApi(id);
      if (!r.ok) throw new ErroApp(400, `A chave não foi apagada: ${r.motivo}.`);
      return feitoNaApi(r.valor ? `Chave da conta ${comApi(c.nome)} apagada${encerradas ? `, e ${encerradas} ${encerradas === 1 ? 'sessão dela foi encerrada' : 'sessões dela foram encerradas'}` : ''}. A conta não abre sessão até ganhar outra chave.` : `A conta ${comApi(c.nome)} já estava sem chave.`);
    },
    remover: async (id) => {
      const c = exigirContaApi(id);
      const conversas = indice.sessoes().filter((s) => s.contaId === id).length;
      if (conversas > 0) return recusa(`A conta ${comApi(c.nome)} tem ${conversas} ${conversas === 1 ? 'conversa' : 'conversas'} na pasta dela: o Quadro não a remove, para não sumir com elas do quadro. Para ela parar de gastar, apague a chave.`);
      if (cfg.simular) return simuladoNaApi('nada foi removido. A conta API sairia da lista, com a chave dela.', ['Apagar o arquivo da chave da conta', 'Tirar a conta de contas-api.json e remover a pasta de configuração vazia']);
      const r = comAChave(() => apagarChave(id, envDasChaves));
      if (!r.ok) throw new ErroApp(400, `A conta não foi removida: ${r.motivo}.`);
      await contasApi.remover(id).catch(erroDaApi);
      await registrar({ acao: 'conta-api-remover', alvo: id, resultado: 'feito', simulado: false, detalhe: {} }).catch(() => {});
      aoMudarContaApi(id);
      return feitoNaApi(`Conta ${comApi(c.nome)} removida, com a chave dela.`);
    },
  };

  const depsNovo = () => ({
    simular: cfg.simular,
    rodar: rodarCmd,
    git: cfg.bin.git,
    estado,
    registrar,
    agora: () => new Date(agora()),
    abrirSessao: async (id: string, mensagem: string) => {
      const { i } = exigir(id);
      await repos.detectar(i.salvo.sdk?.cwd ?? null).catch(() => {});
      if (i.salvo.sdk?.bifurcarDe) primeiras.set(id, mensagem);
      gerente.abrir(await abertura(id, i));
      gerente.enviar(id, mensagem);
      // A sessão que nasce agora recebe a instrução de registro no prompt de sistema: a mensagem seguinte não a repete.
      await estado.atualizarSessao(id, { registro: VERSAO_DA_INSTRUCAO_DE_REGISTRO }).catch(() => {});
    },
  });

  /** As issues abertas que "Novo assunto" oferece para um repositório do GitHub. */
  const issuesDoRepo = (chave: string) => (/^[\w.-]+\/[\w.-]+$/.test(chave) ? issuesParaNovoAssunto(issues.atual(), chave) : []);

  /**
   * Uma pasta digitada (`/…` ou `~/…`): o checkout principal, se é de um repositório git, ou ela mesma. `{ erro }`: o
   * caminho não existe ou não é pasta. null: não é um caminho.
   */
  async function repoDaPasta(pedido: string): Promise<RepoLocal | { erro: string } | null> {
    const digitada = expandirTil(pedido.trim(), home);
    if (!path.isAbsolute(digitada) || digitada.includes('\0')) return null;
    const pasta = await fs.realpath(digitada).catch(() => null);
    if (!pasta) return { erro: `A pasta ${digitada} não existe em ${cfg.maquina}. Nada foi feito.` };
    if (!(await fs.stat(pasta)).isDirectory()) return { erro: `${digitada} é um arquivo, não uma pasta. Nada foi feito.` };
    const info = await repos.detectar(pasta).catch(() => null);
    return info?.raiz ? { chave: info.chave, nome: info.nome, raiz: info.raiz } : { chave: `pasta:${pasta}`, nome: path.basename(pasta) || pasta, raiz: pasta, semGit: true };
  }

  async function criarAssunto(p: PedidoNovoAssunto, o: { deFora?: boolean } = {}): Promise<ResultadoCriacao> {
    // Conta API: só pelo quadro desta máquina, com chave e abaixo do teto do mês (em simular, a chave e o gasto não são conferidos: só descreve).
    const daApi = contasApi.contas().find((c) => c.id === p.contaId);
    if (daApi) {
      const motivo = o.deFora ? SO_DAQUI(daApi.nome) : cfg.simular ? null : recusaDaContaApi(daApi);
      if (motivo) return recusa(motivo);
    }
    const achado = reposLocais().find((r) => r.chave === p.repo) ?? (await repoDaPasta(p.repo));
    if (achado && 'erro' in achado) return recusa(achado.erro);
    const repo = achado && (await existe(achado.raiz)) ? achado : null;
    // Em simular nada roda na pasta: a pergunta fica para quando for de verdade.
    const semConfianca = repo !== null && !cfg.simular && !(await confianca.confia(repo.raiz));
    if (repo && semConfianca && p.semProjeto !== true) return pedirConfianca(repo.raiz);
    // Do pedido só vêm o número e a marca do que a tela mostrou: a issue é lida de novo aqui.
    let issue: IssueEscolhida | null = null;
    if (p.issue !== undefined && p.issue !== null && repo) {
      const lida = await lerIssue(gh, repo.chave, p.issue);
      if ('erro' in lida) return recusa(`${lida.erro} Nada foi feito.`);
      if (p.issueVista && p.issueVista !== lida.versao) return recusa(`O texto da issue #${p.issue} mudou depois que você a abriu. Leia de novo antes de criar o assunto. Nada foi feito.`);
      issue = { numero: lida.numero, titulo: lida.titulo, ...(p.issueVista ? { texto: blocoDaIssue(lida) } : {}) };
    }
    const r = await acaoCriarAssunto(depsNovo(), { pedido: p, repo, conta: contasDoQuadro().find((c) => c.id === p.contaId) ?? null, issue, ...(semConfianca ? { semConfianca } : {}) });
    avisarSeMudou();
    return r;
  }

  /** A filha bifurca a sessão do pai (qualquer assunto com transcrição) e é uma sessão do Quadro. */
  async function criarFilha(paiId: string, p: PedidoFilha, o: { deFora?: boolean } = {}): Promise<ResultadoCriacao> {
    const { i } = exigir(paiId);
    const sessao = i.principal;
    if (!sessao) return recusa('A sessão deste assunto ainda não gravou a conversa: não há o que bifurcar.');
    // A filha nasce na conta da conversa do pai: se é conta API, vale o mesmo que para uma sessão nova nela.
    const daApi = contasApi.contas().find((c) => c.id === sessao.contaId);
    if (daApi) {
      const motivo = o.deFora ? SO_DAQUI(daApi.nome) : cfg.simular ? null : recusaDaContaApi(daApi);
      if (motivo) return recusa(motivo);
    }
    const travada = travaDePassagem(i.salvo) ?? terminalAberto(paiId);
    if (travada) return recusa(travada);
    const cwd = pastaDoAssunto(i);
    if (!cwd || !(await existe(cwd))) return recusa(`A pasta do assunto não existe mais${cwd ? ` (${cwd})` : ''}.`);
    const info = await repos.detectar(cwd);
    // A filha que escreve ganha worktree. A de leitura não cria nada: abre com o que a confiança na pasta do pai deixar.
    if (p.escreve && info.raiz && !cfg.simular && !(await confianca.confia(info.raiz))) return pedirConfianca(info.raiz, 'worktree');
    const modelo = gerente.viva(paiId)?.modeloEmUso ?? i.salvo.sdk?.modelo ?? i.salvo.sdk?.modeloEmUso;
    // A filha nasce com o esforço que a pessoa escolheu no pai (sem escolha, vale o da conta nela também).
    const esforco = ehEsforco(i.salvo.sdk?.esforco) ? i.salvo.sdk.esforco : null;
    const r = await acaoCriarFilha(depsNovo(), {
      pai: { id: paiId, cwd, contaId: sessao.contaId, repoChave: i.assunto.repo.chave, branch: i.assunto.branch, raiz: info.raiz, ...(modelo ? { modelo } : {}), ...(esforco ? { esforco } : {}) },
      conta: contasDoQuadro().find((c) => c.id === sessao.contaId) ?? null,
      pedido: p,
    });
    avisarSeMudou();
    return r;
  }

  /**
   * A pergunta ao lado. Fora da trava do assunto de propósito: a sessão pode estar no meio de um turno, de uma troca de
   * conta ou com o terminal aberto, e a pergunta não espera nem atrapalha nada disso (a bifurcada só lê a transcrição e
   * não grava). A trava dela é outra: uma pergunta de cada vez por assunto.
   */
  async function perguntarAoLado(id: string, pergunta: string): Promise<ResultadoAoLado> {
    const nada = { resposta: null, custoUsd: null, modelo: null };
    const nao = (mensagem: string): ResultadoAoLado => ({ ...recusa(mensagem), ...nada });
    const { i } = exigir(id);
    const sessao = i.principal;
    if (!sessao) return nao('A sessão deste assunto ainda não gravou a conversa: ainda não há sobre o que perguntar.');
    const travada = travaDePassagem(i.salvo);
    if (travada) return nao(travada);
    const t = pergunta.trim();
    if (!t) return nao('A pergunta está vazia.');
    if (t.length > MAX_PERGUNTA_AO_LADO) return nao('A pergunta é grande demais.');
    if (perguntas.emCurso(id)) return nao('Já há uma pergunta ao lado deste assunto esperando resposta: espere ela chegar.');
    const cwd = pastaDoAssunto(i);
    if (!cwd || !(await existe(cwd))) return nao(`A pasta do assunto não existe mais${cwd ? ` (${cwd})` : ''}.`);
    const conta = contaDe(sessao.contaId);
    if (!conta) return nao('A conta da conversa deste assunto não está mais na lista.');
    // O custo da pergunta ao lado fica no livro dela, fora das medidas: na conta API ele não entraria no teto.
    if (conta.api) return nao(`A pergunta ao lado fica desligada na conta ${comApi(conta.nome)}: o gasto dela não entraria no teto da conta. Pergunte pelo fio.`);
    const modelo = gerente.viva(id)?.modeloEmUso ?? i.salvo.sdk?.modelo ?? i.salvo.sdk?.modeloEmUso ?? undefined;
    if (cfg.simular) {
      return {
        ok: true,
        simulado: true,
        mensagem: 'Simulação: a pergunta ao lado não foi feita. Em modo simular nenhuma sessão do SDK é aberta.',
        passos: [
          `Bifurcar a sessão ${sessao.sessionId.slice(0, 8)} na conta ${conta.nome} (resume com forkSession, sem gravar a bifurcação)`,
          `Só com ${FERRAMENTAS_AO_LADO.join(', ')}, no modo Planejar, até ${MAX_TURNOS_AO_LADO} turnos e US$ ${TETO_USD_AO_LADO}${modelo ? `, no modelo ${modelo}` : ''}`,
          'Mostrar a resposta ao lado do fio, sem mexer na sessão principal, e encerrar a bifurcação',
        ],
        ...nada,
      };
    }
    let r: Awaited<ReturnType<PerguntasAoLado['perguntar']>>;
    try {
      r = await perguntas.perguntar({ assuntoId: id, sessao: sessao.sessionId, pastaConta: pastaDeConfig(conta), contaId: conta.id, cwd, projeto: await projetoDa(cwd), pergunta: t, ...(modelo ? { modelo } : {}) });
    } catch (e) {
      return nao(`Não perguntei: ${(e as Error).message}.`);
    }
    // No acoes.log, só que houve a pergunta, o resultado e o custo: a pergunta e a resposta são conversa da pessoa.
    await registrar({ acao: 'pergunta-ao-lado', alvo: id, resultado: r.ok ? 'feito' : 'falhou', simulado: false, detalhe: { conta: conta.id, custoUsd: r.custoUsd, caracteres: t.length } }).catch(() => {});
    return {
      ok: r.ok,
      simulado: false,
      mensagem: r.ok ? 'Resposta ao lado: não entrou na conversa.' : `A pergunta ao lado não respondeu: ${r.erro}.`,
      passos: [],
      resposta: r.resposta,
      custoUsd: r.custoUsd,
      modelo: r.modelo,
    };
  }

  // ---------- anexos no chat ----------

  /** Por que este assunto não recebe anexo agora (as mesmas recusas da mensagem, fora o terminal: anexar não manda nada). */
  function recusaDoAnexo(id: string): { status: number; erro: string } | null {
    const i = todos().get(id);
    if (!i) return { status: 404, erro: 'assunto não encontrado' };
    if (!i.salvo.sdk) return { status: 409, erro: SO_LEITURA };
    const travada = travaDePassagem(i.salvo);
    return travada ? { status: 409, erro: travada } : null;
  }
  const anexosDoApp: App['anexos'] = {
    podeReceber: (id) => {
      const nao = recusaDoAnexo(id);
      if (nao) return nao;
      if (!cfg.simular) return null;
      return {
        simulado: {
          ok: true,
          simulado: true,
          mensagem: 'Simulação: o anexo não foi guardado. Em modo simular nada é gravado.',
          passos: ['Conferir o tamanho e o tipo pelo conteúdo recebido', `Guardar o arquivo em ${path.join(cfg.pastaDados, 'anexos', id)} (pasta 0700, arquivo 0600, com nome gerado pelo Quadro)`],
        },
      };
    },
    guardar: (id, nome, dados) =>
      comTrava(id, async () => {
        const nao = recusaDoAnexo(id) ?? (cfg.simular ? { status: 409, erro: 'Em modo simular nada é gravado.' } : null);
        if (nao) return nao;
        const r = await anexos.guardar(id, nome, dados);
        // No acoes.log, só o tamanho e a classe: o nome e o conteúdo são da pessoa.
        if (!('erro' in r)) await registrar({ acao: 'anexo-guardar', alvo: id, resultado: 'feito', simulado: false, detalhe: { bytes: r.tamanho, classe: r.classe } }).catch(() => {});
        return r;
      }),
    pendentes: async (id) => {
      exigir(id);
      return cfg.simular ? [] : anexos.pendentes(id);
    },
    descartar: (id, anexoId) =>
      comTrava(id, async () => {
        exigir(id);
        return { ok: cfg.simular ? false : await anexos.descartar(id, anexoId) };
      }),
    ler: async (id, anexoId) => (todos().has(id) ? anexos.ler(id, anexoId) : null),
  };

  const enviarMensagem: App['enviarMensagem'] = (id, texto, idsDosAnexos = [], o = {}) => comTrava(id, () => enviarComTrava(id, texto, idsDosAnexos, o.deFora === true, o.semProjeto === true));
  async function enviarComTrava(id: string, texto: string, idsDosAnexos: string[], deFora: boolean, semProjeto: boolean): Promise<ResultadoAcao> {
    const { internos, i } = exigir(id);
    if (!i.salvo.sdk) return recusa(SO_LEITURA);
    const contaDaSessao = contaDe(i.salvo.contaAtual ?? i.assunto.contaId);
    if (contaDaSessao?.api && deFora) return recusa(SO_DAQUI(contaDaSessao.nome));
    const travada = travaDePassagem(i.salvo) ?? terminalAberto(id);
    if (travada) return recusa(travada);
    const t = texto.trim();
    if (!t && idsDosAnexos.length === 0) return recusa('A mensagem está vazia.');
    if (t.length > MAX_MENSAGEM) return recusa('A mensagem é grande demais.');
    if (cfg.simular) {
      return {
        ok: true,
        simulado: true,
        mensagem: 'Simulação: a mensagem não foi enviada. Em modo simular nenhuma sessão do SDK é aberta.',
        passos: ['Retomar a sessão pelo Claude Agent SDK, se ela não estiver viva (resume, na conta e na pasta do assunto)', 'Enviar a mensagem para a sessão'],
      };
    }
    // Conta API no teto do mês (ou sem chave, ou sem saber o gasto): mensagem nova não entra, com a sessão viva ou não.
    // O turno que já está andando termina.
    const semGastar = recusaDaContaApi(contaDaSessao);
    if (semGastar) return recusa(semGastar);
    // A conversa que já existia e ainda não tem resposta sobre a pasta pergunta antes da primeira mensagem.
    if (!i.salvo.sdk.semProjeto && (await existe(i.salvo.sdk.cwd)) && !(await confianca.confia(i.salvo.sdk.cwd))) {
      if (!semProjeto) return pedirConfianca(i.salvo.sdk.cwd, 'conversa');
      await estado.atualizarSessao(id, { semProjeto: true });
    }
    // Os anexos são conferidos antes de qualquer coisa abrir: se um deles não está mais guardado, nada é enviado.
    const preparo = idsDosAnexos.length ? await anexos.preparar(id, idsDosAnexos).catch(() => ({ status: 500, erro: 'Não consegui ler os anexos desta mensagem.' })) : null;
    if (preparo && 'erro' in preparo) return recusa(preparo.erro);
    try {
      // Sessão saindo (por ociosidade, por exemplo): a mensagem espera a saída e retoma a sessão.
      await gerente.esperarEncerramento(id);
      if (!gerente.viva(id)) {
        const motivo = await outroProcesso(id);
        if (motivo) return recusa(motivo);
        gerente.abrir(await abertura(id, i));
        // O fio voltou a conduzir: a última tela do terminal que acabou não tem mais por que ficar na memória.
        terminais.esquecer(id);
      } else {
        // Conversa assumida: quem a retomava por fora pode ter voltado com a sessão do Quadro viva. Com dois processos
        // nela (ou sem o ps), a mensagem não vai: nunca dois escritores na mesma transcrição.
        const intruso = await intrusoNaViva(id);
        if (intruso) return recusa(intruso);
        // A resposta sobre a pasta mudou com a sessão aberta: parada entre turnos, ela reabre com a configuração de agora.
        if (paradaEntreTurnos(id) && JSON.stringify(gerente.projeto(id)) !== JSON.stringify(await projetoDa(i.salvo.sdk.cwd))) {
          if (!(await gerente.encerrar(id))) return recusa('O processo da sessão não saiu para reabrir com a resposta nova sobre a pasta. Tente de novo em instantes.');
          gerente.abrir(await abertura(id, exigir(id).i));
        }
      }
      // O objetivo mudou desde a última mensagem: ele vai junto, para ficar também na transcrição.
      const pendente = i.salvo.sdk.objetivoPendente === true;
      const objetivo = pendente ? raizDe(internos, i).assunto.objetivo : null;
      // Chegou de outra máquina: a primeira mensagem avisa que a máquina e a pasta de trabalho mudaram.
      const chegada = i.salvo.sdk.avisoChegada;
      const aviso = chegada
        ? `Aviso: esta conversa veio da máquina ${chegada.de} e agora roda na máquina ${cfg.maquina}. A pasta de trabalho agora é ${i.salvo.sdk.cwd} (antes era ${chegada.pasta}). Caminhos da máquina ${chegada.de} não valem aqui.\n\n`
        : '';
      // Filha promovida: a primeira mensagem avisa que agora ela escreve, em outra pasta e outra branch.
      const promovida = i.salvo.sdk.avisoPromocao;
      const avisoPromocao = promovida
        ? `Aviso: esta conversa foi promovida e agora pode escrever. A pasta de trabalho agora é ${i.salvo.sdk.cwd}, um worktree próprio na branch ${promovida.branch}, criado no commit em que o pai estava. Antes ela só lia, na pasta do pai (${promovida.pasta}): não escreva lá, e as alterações não commitadas do pai não estão aqui.\n\n`
        : '';
      // Tarefas em segundo plano que morreram com a sessão (reinício, teto, encerramento): a sessão confere antes de seguir.
      const interrompidas = prefixoDasInterrompidas(i.salvo.sdk.avisoInterrompidas);
      const corpo = (interrompidas + aviso + avisoPromocao + (!pendente ? t : objetivo ? `O objetivo do assunto agora é: ${objetivo}\n\n${t}` : `O objetivo do assunto foi retirado.\n\n${t}`)).trimEnd();
      // A sessão que já existia antes da instrução de registro (ou de uma versão anterior dela) a recebe uma vez, na
      // frente desta mensagem: um texto fixo, que o fio não mostra como fala da pessoa.
      const semInstrucao = (estado.obter(id).sdk?.registro ?? 0) < VERSAO_DA_INSTRUCAO_DE_REGISTRO;
      const paraASessao = semInstrucao ? `${LEMBRETE_DE_REGISTRO}${corpo}` : corpo;
      if (!preparo) gerente.enviar(id, paraASessao, undefined, corpo);
      else {
        // O bloco dos caminhos vai no começo da mensagem; o fio mostra só o que a pessoa escreveu, com as fichas.
        gerente.enviar(id, comBlocoDosAnexos(preparo.bloco, paraASessao), { noFio: corpo, lote: preparo.lote, lista: preparo.anexos, blocos: preparo.blocos });
        // Depois de a mensagem sair, nada do que falhar aqui vira "não foi": os anexos só deixariam de aparecer no fio relido.
        await anexos.confirmar(id, preparo.lote, idsDosAnexos, corpo).catch(() => {});
        await registrar({ acao: 'anexos-enviar', alvo: id, resultado: 'feito', simulado: false, detalhe: { quantos: preparo.anexos.length, bytes: preparo.anexos.map((a) => a.tamanho), naMensagem: preparo.blocos.length } }).catch(() => {});
      }
      // A mensagem da pessoa abre um turno novo: o corte pelo limite do turno anterior deixa de valer.
      if (i.salvo.sdk.semLimite) await estado.atualizarSessao(id, { semLimite: undefined });
      // E o aviso de que o Quadro não acordou a sessão, com a acordada da janela: a pessoa já seguiu.
      await acordar.aoMensagemDoDono(id).catch(() => {});
      if (pendente || chegada || promovida || interrompidas || semInstrucao) {
        await estado.atualizarSessao(id, { objetivoPendente: undefined, avisoChegada: undefined, avisoPromocao: undefined, avisoInterrompidas: undefined, ...(semInstrucao ? { registro: VERSAO_DA_INSTRUCAO_DE_REGISTRO } : {}) });
      }
    } catch (e) {
      return recusa(e instanceof ErroApp ? e.message : `Não consegui enviar a mensagem: ${textoDoErro(e)}`);
    }
    if (i.salvo.capitulos?.length) {
      await estado.titularCapituloAberto(id, t || 'Mensagem com anexos');
      emitir('assunto', { id });
    }
    return { ok: true, simulado: false, mensagem: 'Mensagem enviada.', passos: [] };
  }

  async function interromper(id: string): Promise<void> {
    exigir(id);
    if (!gerente.viva(id)) throw new ErroApp(409, 'A sessão não está aberta: não há turno para interromper.');
    await gerente.interromper(id);
  }

  /**
   * "Não precisa mais": a pessoa clicou para parar uma tarefa em segundo plano da sessão. Vai ao Claude Code da
   * sessão pelo `stopTask` do SDK (o pedido de controle de parar tarefa); o servidor não sinaliza processo nenhum. Só
   * uma tarefa que a sessão viva informou. O `acoes.log` leva o id da tarefa, nunca a descrição (texto do modelo).
   */
  async function pararTarefa(id: string, tarefaId: string): Promise<ResultadoAcao> {
    exigir(id);
    const recusa = (mensagem: string): ResultadoAcao => ({ ok: false, simulado: false, mensagem, passos: [] });
    if (!ehIdDeTarefa(tarefaId)) throw new ErroApp(400, 'tarefa inválida');
    const passos = ['Pedir ao Claude Code da sessão para parar a tarefa (stopTask do SDK)'];
    if (cfg.simular) return { ok: true, simulado: true, mensagem: 'Simulação: o Quadro pediria ao Claude Code da sessão para parar a tarefa em segundo plano.', passos };
    if (!gerente.viva(id)) return recusa('A sessão não está aberta: não há tarefa em segundo plano rodando por ela.');
    let parou: boolean;
    try {
      parou = await gerente.pararTarefa(id, tarefaId);
    } catch (e) {
      await registrar({ acao: 'tarefa-parar', alvo: id, resultado: 'falhou', simulado: false, detalhe: { tarefa: tarefaId } });
      return recusa(`O Claude Code não parou a tarefa: ${(e instanceof Error ? e.message : String(e)).split('\n')[0]}. Dá para pedir à sessão, por mensagem, que a encerre.`);
    }
    if (!parou) return recusa('Essa tarefa não está mais rodando em segundo plano (já terminou, ou a sessão foi reaberta).');
    await registrar({ acao: 'tarefa-parar', alvo: id, resultado: 'feito', simulado: false, detalhe: { tarefa: tarefaId } });
    emitir('assunto', { id });
    return { ok: true, simulado: false, mensagem: 'Pedido de parar enviado: o Claude Code encerra a tarefa e a sessão recebe o aviso.', passos };
  }

  /** A resposta da pessoa a um pedido de permissão. O Quadro nunca responde sozinho. */
  async function responderPermissao(id: string, pedidoId: string, aprovar: boolean): Promise<void> {
    exigir(id);
    const r = gerente.responder(id, pedidoId, aprovar);
    if (r === 'cortado') throw new ErroApp(403, 'Este pedido não coube inteiro na tela: ele não se aprova pelo Quadro. Negue, ou responda no terminal da sessão.');
    if (!r) throw new ErroApp(409, 'Este pedido de permissão não está mais pendente.');
    await registrar({ acao: 'permissao', alvo: id, resultado: 'feito', simulado: false, detalhe: { pedidoId, resposta: aprovar ? 'aprovado' : 'negado' } });
  }

  async function configurarSessao(id: string, c: { modelo?: string | null; modo?: ModoPermissao; esforco?: Esforco | null }): Promise<void> {
    const { i } = exigir(id);
    if (!i.salvo.sdk) throw new ErroApp(409, SO_LEITURA);
    // O esforço é conferido antes de qualquer gravação: um nível ruim não deixa o modo e o modelo do mesmo pedido pela metade.
    if (c.esforco !== undefined && c.esforco !== null && !ehEsforco(c.esforco)) throw new ErroApp(400, `esforço desconhecido (é ${ESFORCOS_DO_QUADRO.join(', ')} ou null para o padrão da conta)`);
    if (c.modo !== undefined) {
      if (!MODOS_DO_QUADRO.includes(c.modo)) throw new ErroApp(400, 'modo de permissão desconhecido');
      if (i.salvo.sdk.leitura && modoNaLeitura(c.modo) !== c.modo) throw new ErroApp(409, 'Esta filha é de leitura: roda na pasta do pai e não aceita edições nem o modo automático. Para escrever, crie uma filha com "vai escrever".');
      await estado.atualizarSessao(id, { modo: c.modo });
      if (gerente.viva(id)) await gerente.definirModo(id, c.modo);
    }
    if (c.modelo !== undefined) {
      const modelo = c.modelo?.trim() || undefined;
      if (modelo && !ehNomeDeModelo(modelo)) throw new ErroApp(400, 'nome de modelo inválido');
      await estado.atualizarSessao(id, { modelo });
      if (gerente.viva(id)) await gerente.definirModelo(id, modelo);
    }
    if (c.esforco !== undefined) {
      // Gravado no assunto (como o modelo): a próxima abertura da sessão leva `--effort`. Com a sessão viva, vai também
      // pelo SDK e vale a partir do próximo turno; null tira a escolha.
      const esforco = c.esforco ?? undefined;
      await estado.atualizarSessao(id, { esforco });
      if (gerente.viva(id)) {
        try {
          await gerente.definirEsforco(id, esforco);
        } catch (e) {
          emitir('assunto', { id });
          throw new ErroApp(409, `O esforço ficou gravado e vale a partir da próxima retomada da sessão, mas a sessão viva não aceitou a troca agora: ${textoDoErro(e)}`);
        }
      }
    }
    emitir('assunto', { id });
  }

  const encerrarSessao = (id: string): Promise<ResultadoAcao> => comTrava(id, () => encerrarComTrava(id));
  async function encerrarComTrava(id: string): Promise<ResultadoAcao> {
    exigir(id);
    // Com o terminal aberto, quem conduz a conversa é ele: "encerrar" encerra o que estiver vivo.
    if (terminais.vivo(id)) return encerrarTerminalComTrava(id);
    if (!gerente.viva(id)) return { ok: true, simulado: false, mensagem: 'A sessão já estava parada.', passos: [] };
    const saiu = await gerente.encerrar(id);
    await atualizarProcessos().catch(() => {});
    avisarSeMudou();
    return saiu
      ? { ok: true, simulado: false, mensagem: 'Sessão encerrada. A próxima mensagem a retoma.', passos: [] }
      : recusa('O processo da sessão não saiu. Tente de novo em instantes.');
  }

  /**
   * Trocar de conta no lugar, sempre a pedido da pessoa: encerra a consulta, espera o processo sair, copia a
   * transcrição (o mesmo código de "Continuar em outra conta") e retoma na conta nova, com o mesmo modelo.
   */
  const trocarConta = (id: string, contaId: string, o: { deFora?: boolean } = {}): Promise<ResultadoAcao> => comTrava(id, () => trocarComTrava(id, contaId, o.deFora === true));
  async function trocarComTrava(id: string, contaId: string, deFora: boolean): Promise<ResultadoAcao> {
    const { i } = exigir(id);
    if (!i.salvo.sdk) return recusa(SO_LEITURA);
    const travada = travaDePassagem(i.salvo) ?? terminalAberto(id);
    if (travada) return recusa(travada);
    const origem = contaDe(i.salvo.contaAtual ?? i.assunto.contaId);
    const destino = contaDe(contaId);
    if (!destino || !origem) throw new ErroApp(400, 'conta desconhecida');
    if (destino.id === origem.id) return recusa(`O assunto já está na conta ${destino.nome}.`);
    // Para a conta API (ou saindo dela) só pelo quadro desta máquina; e só entra nela com chave e abaixo do teto do mês.
    const daApi = [destino, origem].find((c) => c.api);
    if (daApi && deFora) return recusa(SO_DAQUI(daApi.nome));
    if (destino.api && !cfg.simular) {
      const motivo = recusaDaContaApi(destino);
      if (motivo) return recusa(motivo);
    }
    const viva = gerente.viva(id);
    if (viva && (viva.emTurno || viva.aprovacoes > 0)) {
      return recusa('A sessão está no meio de um turno. Interrompa o turno (ou responda ao pedido de permissão) antes de trocar de conta.');
    }
    const modelo = viva?.modeloEmUso ?? i.salvo.sdk.modeloEmUso;
    const passos = [
      'Encerrar a consulta do SDK e esperar o processo do Claude Code sair',
      `Copiar a transcrição e a pasta irmã da sessão para a mesma pasta de projeto da conta ${destino.nome}`,
      `Retomar a sessão com resume no ambiente da conta ${destino.nome}${destino.api ? ` (${AVISO_PAGA_POR_USO}: com a chave da API dela, até o teto de ${emDolares(contasApi.obter(destino.id)?.tetoUsd ?? TETO_PADRAO_USD)} por mês)` : ''}${modelo ? `, com o mesmo modelo (${modelo})` : ''}`,
      `Registrar no fio "Continuou na conta ${destino.nome}"`,
    ];
    const detalhe = { de: origem.id, para: destino.id };
    if (cfg.simular) {
      await registrar({ acao: 'trocar-conta', alvo: id, resultado: 'simulado', simulado: true, detalhe });
      return { ok: true, simulado: true, mensagem: `Simulação: nada foi encerrado nem copiado. A sessão continuaria na conta ${destino.nome}.`, passos };
    }
    const falha = async (mensagem: string): Promise<ResultadoAcao> => {
      await registrar({ acao: 'trocar-conta', alvo: id, resultado: 'falhou', simulado: false, detalhe: { ...detalhe, erro: mensagem } });
      return { ok: false, simulado: false, mensagem, passos };
    };
    if (!(await gerente.encerrar(id))) return falha('O processo da sessão não saiu. Nada foi copiado e a conta não mudou.');
    const ocupada = await outroProcesso(id);
    if (ocupada) return falha(`${ocupada} Nada foi copiado e a conta não mudou.`);
    try {
      await indice.atualizar();
      const sessao = exigir(id).i.principal;
      let copiados = 0;
      if (sessao) {
        if (!ehUuid(sessao.sessionId) || path.basename(sessao.arquivo) !== `${sessao.sessionId}.jsonl` || !sessao.pastaProjeto || /[/\\]|^\.\.?$/.test(sessao.pastaProjeto)) {
          return await falha('A transcrição desta sessão tem um nome que o Quadro não reconhece. Nada foi copiado e a conta não mudou.');
        }
        copiados = (await copiarSessao({ origem: sessao.arquivo, destinoPasta: path.join(destino.pasta, 'projects', sessao.pastaProjeto) })).copiados.length;
      }
      if (modelo) await estado.atualizarSessao(id, { modeloEmUso: modelo });
      await indice.atualizar();
      // A troca só é gravada depois de a sessão reabrir na conta nova: "falhou" quer dizer "a conta não mudou".
      gerente.abrir(await abertura(id, exigir(id).i, destino.id));
      try {
        await estado.registrarTroca(id, origem.id, destino.id, new Date(agora()));
      } catch (e) {
        await gerente.encerrar(id);
        throw e;
      }
      // O corte pelo limite era da conta de antes: na conta nova o assunto não está mais "sem limite".
      await estado.atualizarSessao(id, { semLimite: undefined }).catch(() => {});
      await registrar({ acao: 'trocar-conta', alvo: id, resultado: 'feito', simulado: false, detalhe: { ...detalhe, copiados } });
      avisarSeMudou();
      emitir('assunto', { id });
      return { ok: true, simulado: false, mensagem: `A sessão continua na conta ${destino.nome}${sessao ? ', com o histórico copiado' : ''}.`, passos };
    } catch (e) {
      avisarSeMudou();
      return falha(`Não foi possível trocar para a conta ${destino.nome}: ${e instanceof ErroApp ? e.message : textoDoErro(e)}. A conta não mudou.`);
    }
  }

  // ---------- terminal do cartão: o `claude` interativo no lugar do fio ----------

  const SEM_TERMINAL = 'O terminal deste assunto não está aberto.';
  const TAMANHO_INVALIDO = 'o tamanho do terminal precisa de "cols" e "rows" inteiros, de 1 a 1000';

  /**
   * Abre o terminal: `claude --resume` na conta, na pasta e no modelo do assunto. A sessão do SDK sai antes, pelo
   * mesmo caminho de "Encerrar sessão", tudo dentro da trava do assunto. O que passa pelo terminal não é registrado.
   */
  const abrirTerminalDoCartao = (id: string, t: { cols: number; rows: number }): Promise<ResultadoAcao> => comTrava(id, () => abrirTerminalComTrava(id, t));
  async function abrirTerminalComTrava(id: string, t: { cols: number; rows: number }): Promise<ResultadoAcao> {
    if (!tamanhoValido(t.cols, t.rows)) throw new ErroApp(400, TAMANHO_INVALIDO);
    exigir(id);
    if (terminais.vivo(id)) return { ok: true, simulado: terminalSimulado, mensagem: 'O terminal deste assunto já está aberto.', passos: [] };
    // A transcrição de uma sessão recém-criada pode ainda não ter sido lida.
    await indice.atualizar().catch(() => {});
    const { i } = exigir(id);
    const sdk = i.salvo.sdk;
    if (!sdk) return recusa('Só os assuntos que o Quadro conduz têm terminal no cartão. Para esta sessão, use "Abrir no terminal".');
    const travada = travaDePassagem(i.salvo);
    if (travada) return recusa(travada);
    if (i.fechado) return recusa('O assunto está arquivado.');
    if (!i.principal) return recusa('A conversa ainda não foi gravada: mande a primeira mensagem pelo fio antes de abrir o terminal.');
    const conta = contaDe(i.salvo.contaAtual ?? i.assunto.contaId);
    if (!conta) return recusa('A conta deste assunto não está mais entre as cadastradas.');
    if (conta.api) return recusa(SEM_TERMINAL_NA_API(conta.nome));
    if (!terminalSimulado && !(await existe(sdk.cwd))) return recusa(`A pasta do assunto não existe mais (${sdk.cwd}).`);
    if (terminais.vivos().length >= MAX_TERMINAIS) {
      return recusa(`Já há ${MAX_TERMINAIS} terminais abertos neste servidor, que é o limite (cada um é um Claude Code inteiro na memória). Encerre um deles antes de abrir outro.`);
    }
    const viva = gerente.viva(id);
    if (viva && (viva.emTurno || viva.aprovacoes > 0)) {
      return recusa('A sessão está no meio de um turno. Interrompa o turno (ou responda ao pedido de permissão) antes de abrir o terminal.');
    }
    const modelo = sdk.modelo ?? viva?.modeloEmUso ?? sdk.modeloEmUso ?? null;
    // Só caminho absoluto: sem `claude` achado, o terminal não abre (nada é procurado pelo nome com a pasta do assunto como pasta atual).
    const claude = terminalSimulado ? null : ((await claudeDaqui()) ?? claudeDoSdk());
    if (!terminalSimulado && (!claude || !path.isAbsolute(claude))) {
      return recusa('Não achei o claude nesta máquina: nem o de QUADRO_CLAUDE, nem em ~/.local/bin, nem no PATH do servidor, nem o do pacote do SDK. Instale o Claude Code ou aponte QUADRO_CLAUDE para o caminho dele.');
    }
    let programa: ProgramaDoTerminal;
    try {
      programa = terminalSimulado
        ? comandoSimulado()
        : comandoDoClaude({ claude: claude ?? cfg.bin.claude, sessionId: id, modelo, ...(sdk.modo ? { modo: sdk.modo } : {}), leitura: Boolean(sdk.leitura), semProjeto: await semOProjeto(sdk.cwd) });
    } catch (e) {
      return recusa(`Não dá para abrir o terminal: ${textoDoErro(e)}.`);
    }
    // Só um conduz a conversa de cada vez: a sessão do SDK sai antes, e nenhum outro processo pode estar com a sessão.
    await gerente.esperarEncerramento(id);
    if (gerente.viva(id) && !(await gerente.encerrar(id))) return recusa('O processo da sessão não saiu. O terminal não foi aberto; tente de novo em instantes.');
    if (!terminalSimulado) {
      const ocupada = await outroProcesso(id);
      if (ocupada) return recusa(`${ocupada} O terminal não foi aberto.`);
    }
    // Houve esperas desde que a sessão saiu: se ela voltou a abrir nesse meio, o terminal não abre.
    if (gerente.viva(id)) return recusa('A sessão voltou a abrir enquanto o terminal era preparado. Tente de novo.');
    try {
      terminais.abrir({
        id,
        ...programa,
        // O programa inofensivo não roda na pasta da pessoa nem na conta dela.
        cwd: terminalSimulado ? os.tmpdir() : sdk.cwd,
        env: ambienteDoTerminal(sobrepor.env ?? process.env, terminalSimulado || pastaDeConfig(conta) === null ? null : { id: conta.id, pasta: conta.pasta }),
        cols: t.cols,
        rows: t.rows,
        simulado: terminalSimulado,
      });
    } catch (e) {
      if (e instanceof ErroLimiteDeTerminais || e instanceof ErroTerminalAberto) return recusa(e.message);
      throw e;
    }
    await registrar({ acao: 'terminal-abrir', alvo: id, resultado: terminalSimulado ? 'simulado' : 'feito', simulado: terminalSimulado, detalhe: { conta: conta.id, modelo, leitura: Boolean(sdk.leitura) } });
    avisarSeMudou();
    return {
      ok: true,
      simulado: terminalSimulado,
      mensagem: terminalSimulado
        ? 'Terminal simulado aberto: ele só repete o que você digita. O claude não foi aberto.'
        : 'Terminal aberto: o claude interativo conduz a conversa. Para mandar mensagem pelo fio, volte ao fio.',
      passos: ['Encerrar a sessão do SDK deste assunto, se estiver viva', terminalSimulado ? 'Rodar o programa inofensivo do repositório no lugar do claude' : `Rodar ${['claude', ...programa.args].join(' ')} na pasta e na conta do assunto`],
    };
  }

  const encerrarTerminalDoCartao = (id: string): Promise<ResultadoAcao> => comTrava(id, () => encerrarTerminalComTrava(id));
  async function encerrarTerminalComTrava(id: string): Promise<ResultadoAcao> {
    exigir(id);
    const s = terminais.situacao(id);
    if (!s) return { ok: true, simulado: false, mensagem: 'O terminal já estava fechado.', passos: [] };
    if (!(await terminais.encerrar(id))) return recusa('O processo do terminal não saiu. Tente de novo em instantes.');
    if (s.vivo) {
      await registrar({ acao: 'terminal-encerrar', alvo: id, resultado: s.simulado ? 'simulado' : 'feito', simulado: s.simulado, detalhe: {} });
      await atualizarProcessos().catch(() => {});
    }
    avisarSeMudou();
    return { ok: true, simulado: s.simulado, mensagem: s.vivo ? 'Terminal encerrado. A próxima mensagem do fio retoma a conversa de onde parou.' : 'De volta ao fio.', passos: [] };
  }

  // ---------- terminal de comandos: "Rodar no terminal" (servidor/terminal/comandos.ts) ----------

  const SEM_COMANDOS = 'O terminal de comandos deste assunto não está aberto.';

  /**
   * Escreve na linha do terminal de comandos do assunto, **sem Enter**, o comando de um bloco de código de uma mensagem
   * do Claude; abre o shell na pasta do assunto se não houver um. O texto é do modelo (dado de fora): a conferência
   * (uma linha, sem caractere de controle) é do `comandos.escrever`. Fica fora da trava do assunto: não mexe na sessão,
   * e não espera a mensagem que está sendo enviada.
   */
  async function escreverComando(id: string, comando: string, t: { cols: number; rows: number }, n = 1): Promise<ResultadoAcao> {
    const pasta = await pastaDosComandos(id, t);
    return typeof pasta === 'string' ? comandos.escrever(id, pasta, comando, t, n) : pasta;
  }

  /** O botão "Terminal" e o "+" das abas: abre um shell da pessoa na pasta do assunto, sem escrever nada nele. */
  async function abrirTerminalDeComandos(id: string, t: { cols: number; rows: number }, n?: number): Promise<ResultadoAcao> {
    const pasta = await pastaDosComandos(id, t);
    return typeof pasta === 'string' ? comandos.abrir(id, pasta, t, n) : pasta;
  }

  /** A pasta em que o terminal de comandos do assunto abre, ou a recusa (arquivado, em passagem, sem pasta). */
  async function pastaDosComandos(id: string, t: { cols: number; rows: number }): Promise<string | ResultadoAcao> {
    if (!tamanhoValido(t.cols, t.rows)) throw new ErroApp(400, TAMANHO_INVALIDO);
    const { i } = exigir(id);
    if (i.fechado) return recusa('O assunto está arquivado.');
    const travada = travaDePassagem(i.salvo);
    if (travada) return recusa(travada);
    const pasta = i.salvo.sdk?.cwd ?? pastaDoAssunto(i);
    if (!pasta || !path.isAbsolute(pasta)) return recusa('A sessão não registrou a pasta de trabalho: não há onde abrir o terminal de comandos.');
    if (!terminalSimulado && !(await existe(pasta))) return recusa(`A pasta do assunto não existe mais (${pasta}).`);
    return pasta;
  }

  // ---------- promover a filha de leitura (acoes/promover.ts) ----------

  const depsPromover = () => ({ simular: cfg.simular, rodar: rodarCmd, git: cfg.bin.git, estado, registrar, agora: () => new Date(agora()) });

  /** O que o quadro sabe da filha para a promoção: a sessão, se está trabalhando, a transcrição, a conta e o repositório. */
  async function filhaParaPromover(id: string): Promise<FilhaParaPromover> {
    const { i } = exigir(id);
    const sdk = i.salvo.sdk ?? null;
    const viva = gerente.viva(id);
    const info = sdk ? await repos.detectar(sdk.cwd).catch(() => null) : null;
    return {
      id,
      titulo: i.assunto.titulo,
      sdk,
      temPai: Boolean(i.salvo.pai),
      trabalhando: Boolean(viva && (viva.emTurno || viva.aprovacoes > 0)),
      travada: travaDePassagem(i.salvo) ?? terminalAberto(id),
      transcricao: i.principal ? { arquivo: i.principal.arquivo, pastaProjeto: i.principal.pastaProjeto, contaId: i.principal.contaId } : null,
      conta: contaDe(i.salvo.contaAtual ?? i.assunto.contaId) ?? null,
      raiz: info?.raiz ?? null,
      promovendo: i.salvo.promovendo ?? null,
      ...(info?.raiz && !cfg.simular && !(await confianca.confia(info.raiz)) ? { semConfianca: true } : {}),
    };
  }

  async function planoPromocao(id: string): Promise<PlanoPromocao> {
    const f = await filhaParaPromover(id);
    const plano = planoPublico(await planejarPromocao(depsPromover(), f));
    const pede = f.semConfianca && !plano.pode && f.sdk?.leitura && f.raiz ? (await pedirConfianca(f.raiz, 'worktree')).confianca : undefined;
    return { ...plano, ...(pede ? { confianca: pede } : {}) };
  }

  /** Um de cada vez por assunto, como mensagem, troca de conta e encerrar: nada abre a sessão no meio da promoção. */
  const promover = (id: string, assinatura: string): Promise<ResultadoPromocao> =>
    comTrava(id, async () => {
      const ganchos = {
        encerrar: () => gerente.encerrar(id),
        outroProcesso: () => outroProcesso(id),
        reler: async () => {
          await indice.atualizar();
          return filhaParaPromover(id);
        },
      };
      const r = await promoverFilha(depsPromover(), await filhaParaPromover(id), ganchos, assinatura);
      if (r.ok && !r.simulado) {
        await indice.atualizar().catch(() => {});
        const novo = estado.obter(id).sdk?.cwd;
        if (novo) await repos.detectar(novo).catch(() => {});
        alteracoes.limpar();
      }
      avisarSeMudou();
      emitir('assunto', { id });
      return r;
    });

  /** "Novo capítulo": marca onde a transcrição está agora. O que a sessão viva já mostrou passa a vir da transcrição. */
  async function novoCapitulo(id: string): Promise<void> {
    exigir(id);
    if (gerente.viva(id)?.emTurno) throw new ErroApp(409, 'Espere o turno terminar (ou interrompa) para abrir um capítulo novo.');
    await indice.atualizar().catch(() => {});
    const { i } = exigir(id);
    if (!i.principal) throw new ErroApp(409, 'A conversa ainda não começou: não há o que separar em capítulos.');
    const tamanho = (await fs.stat(i.principal.arquivo)).size;
    await estado.marcarCapitulo(id, tamanho, new Date(agora()));
    gerente.reiniciarJanela(id);
    emitir('assunto', { id });
  }

  async function tituloCapitulo(id: string, qual: number, titulo: string): Promise<void> {
    const { i } = exigir(id);
    const cap = capitulosDoAssunto(i.principal, i.salvo)[qual];
    if (!cap) throw new ErroApp(404, 'capítulo não encontrado');
    await estado.titularCapitulo(id, cap.inicio, titulo.slice(0, 120));
    emitir('assunto', { id });
  }

  // ---------- passar para outra máquina ----------

  const passagem = criarPassagem({
    simular: cfg.simular,
    nome: cfg.maquina,
    pastaDados: cfg.pastaDados,
    rodar: rodarCmd,
    git: cfg.bin.git,
    estado,
    registrar,
    agora: () => new Date(agora()),
    assunto: (id) => todos().get(id) ?? null,
    viva: (id) => gerente.viva(id),
    encerrar: (id) => gerente.encerrar(id),
    outroProcesso,
    impedimento: terminalAberto,
    detectar: (cwd) => repos.detectar(cwd),
    confia: confianca.confia,
    perguntar: (pasta) => pedirConfianca(pasta, 'worktree'),
    contas: () => contas,
    reposLocais,
    atualizarIndice: () => indice.atualizar(),
    avisar: (id) => {
      alteracoes.limpar();
      emitir('assunto', { id });
      avisarSeMudou();
    },
    comTrava,
    maquinas,
    ...(sobrepor.prazoSituacaoMs ? { prazoSituacaoMs: sobrepor.prazoSituacaoMs } : {}),
  });

  let temporizador: NodeJS.Timeout | null = null;
  let rodando = false;
  const passada = async () => {
    if (rodando) return;
    rodando = true;
    try {
      await ciclo();
    } catch (e) {
      console.error(`[quadro] o ciclo falhou: ${textoDoErro(e)}`);
    } finally {
      rodando = false;
    }
  };

  return {
    versao: (o) => atualizador.versao({ buscar: o.buscar }),
    atualizar: (por) => atualizador.atualizar(por),
    avisos: (desde, o) => caixa.desde(desde, o),
    ci: () => ciDaMaquina.ler(),
    saude: () => ({ ok: true, simular: cfg.simular, versao: VERSAO }),
    filtrosPadrao: () => ({ headless: false, dias: cfg.dias, arquivadas: false }),
    quadro: quadroCompleto,
    maquinas,
    passagem,
    terminalRemoto: { ...terminalRemoto, local: terminalDoPar },
    quadroComMaquinas: (f) => ({ ...quadroCompleto(f), maquinas: maquinas.quadros(`headless=${f.headless ? 1 : 0}&dias=${f.dias ?? 'todas'}&arquivadas=${f.arquivadas ? 1 : 0}`) }),
    detalhe,
    fio,
    fixarObjetivo: (id, objetivo) =>
      alterar(async () => {
        const { internos, i } = exigir(id);
        await estado.fixarObjetivo(id, objetivo, new Date(agora()));
        if (objetivo.trim() === (i.assunto.objetivo ?? '')) return;
        // As sessões do Quadro da família (as filhas herdam o objetivo) recebem o novo com a próxima mensagem de cada uma.
        for (const m of arvore(internos, id)) if (m.salvo.sdk) await estado.atualizarSessao(m.assunto.id, { objetivoPendente: true });
      }),
    editarTitulo: (id, titulo) => alterar(() => (exigir(id), estado.editarTitulo(id, titulo))),
    definirPai: (id, pai) =>
      alterar(() => {
        exigir(id);
        if (pai !== null) exigir(pai);
        return estado.definirPai(id, pai);
      }),
    mover: (itens) => {
      const conhecidos = todos();
      return alterar(() => estado.mover(itens.filter((i) => conhecidos.has(i.id))));
    },
    limparPosicoes: () => alterar(() => estado.limparPosicoes()),
    definirCor: (id, cor) => alterar(() => (exigir(id), estado.definirCor(id, cor))),
    definirIssue: (id, texto) =>
      alterar(() => {
        const { i } = exigir(id);
        if (texto === undefined || texto === null) return estado.definirIssue(id, texto);
        const ref = lerRefIssue(texto, i.assunto.repo.chave);
        if (!ref) throw new ErroApp(400, 'Não entendi a issue: escreva #12, dono/repositório#12 ou o link dela.');
        return estado.definirIssue(id, ref);
      }),
    // Sem conferir se o grupo existe aqui: no quadro juntado ele pode ser só de outra máquina, e a cor fica neste servidor.
    definirCorDoGrupo: (chave, cor) => alterar(() => estado.definirCorDoGrupo(chave, cor)),
    continuar,
    assumir,
    continuarAqui,
    abrirNoTerminal: (id) => comTrava(id, () => retomar(id, false)),
    abrirNoApp: (id) => comTrava(id, () => retomar(id, true)),
    simularFechar: async (id) => {
      const { e, sessoesVivas } = await entradaFechar(id);
      return { ...(await simularFechamento(depsFechar(), e)), sessoesVivas };
    },
    confirmarFechar,
    arquivo: () =>
      [...todos().values()]
        .filter((i) => i.fechado)
        .sort((a, b) => (b.salvo.fechadoEm ?? '').localeCompare(a.salvo.fechadoEm ?? ''))
        .map((i) => i.assunto),
    reabrir: (id) => alterar(() => (exigir(id), estado.reabrir(id))),
    issues: painelIssues,
    lerIssue: async (repo, numero) => {
      const lida = await lerIssue(gh, repo, numero);
      if ('erro' in lida) throw new ErroApp(502, lida.erro);
      return lida;
    },
    custos: async () => {
      return leitorDeCustos.livroMontado(await contextoDeCusto());
    },
    exportarCustos: async () => {
      // Grava só na pasta de dados do Quadro (também em simular: é o arquivo do próprio Quadro, como o estado.json).
      const ctx = await contextoDeCusto();
      const { linhas } = await leitorDeCustos.ler(ctx);
      const arquivo = await exportarCsv(cfg.pastaDados, linhas, agora());
      return { maquina: cfg.maquina, arquivo, linhas: linhas.length };
    },
    cadastro,
    opcoesNovoAssunto: (o: { deFora?: boolean } = {}) => {
      // As contas na ordem do cadastro: quem escolhe é a pessoa.
      const lista = contasComUso();
      const locais = reposLocais();
      // A lista vem do que já se sabe; o que falta é buscado de fundo (com o cache de sempre) para o pedido seguinte.
      void issues.obter().catch(() => {});
      const comIssues = Object.fromEntries(locais.map((r) => [r.chave, issuesDoRepo(r.chave)] as const).filter(([, l]) => l.length > 0));
      // As contas API vão à parte, e só para o quadro desta máquina.
      const daApi = o.deFora ? [] : contasApiComGasto();
      // A lista de modelos de cada conta oferecida (a dela, ou a mais recente desta máquina); sem leitura nenhuma, nada vai.
      const porConta = Object.fromEntries([...lista, ...daApi].flatMap((c) => ((m) => (m ? [[c.id, m] as const] : []))(modelosDasContas.daConta(c.id))));
      const vistos = Object.keys(porConta).length ? vistosEmUso() : [];
      return {
        repos: locais,
        issues: comIssues,
        contas: lista,
        ...(daApi.length ? { contasApi: daApi } : {}),
        modos: [...MODOS_DO_QUADRO],
        esforcos: [...ESFORCOS_DO_QUADRO],
        ...(Object.keys(porConta).length ? { modelos: porConta } : {}),
        ...(vistos.length ? { modelosVistos: vistos } : {}),
      };
    },
    criarAssunto,
    criarFilha,
    contasApi: acoesDasContasApi,
    confianca: daConfianca,
    enviarMensagem,
    anexos: anexosDoApp,
    perguntarAoLado,
    interromper,
    pararTarefa,
    esperarLimite,
    acordar: { armar: acordar.armar, desarmar: acordar.desarmar, ligar: acordar.ligar, passo: () => lerRegrasDeAcordar().then(() => acordar.passo()) },
    responderPermissao,
    configurarSessao,
    encerrarSessao,
    trocarConta,
    planoPromocao,
    promover,
    novoCapitulo,
    tituloCapitulo,
    terminal: {
      abrir: abrirTerminalDoCartao,
      entrada: (id, dados) => {
        if (!terminais.entrada(id, dados)) throw new ErroApp(409, SEM_TERMINAL);
      },
      tamanho: (id, cols, rows) => {
        if (!tamanhoValido(cols, rows)) throw new ErroApp(400, TAMANHO_INVALIDO);
        if (!terminais.tamanho(id, cols, rows)) throw new ErroApp(409, SEM_TERMINAL);
      },
      encerrar: encerrarTerminalDoCartao,
      assinar: (id, desde, ouvinte) => terminais.assinar(id, desde, ouvinte),
    },
    comandos: {
      escrever: escreverComando,
      abrir: abrirTerminalDeComandos,
      entrada: (id, dados, n) => {
        if (!comandos.entrada(id, dados, n)) throw new ErroApp(409, SEM_COMANDOS);
      },
      tamanho: (id, cols, rows, n) => {
        if (!tamanhoValido(cols, rows)) throw new ErroApp(400, TAMANHO_INVALIDO);
        if (!comandos.tamanho(id, cols, rows, n)) throw new ErroApp(409, SEM_COMANDOS);
      },
      encerrar: (id, o) => comandos.encerrar(id, o),
      assinar: (id, desde, ouvinte, n) => comandos.assinar(id, desde, ouvinte, n),
    },
    abasDaConversa,
    artefato,
    ciclo,
    conferirMudanca: avisarSeMudou,
    iniciar: () => {
      if (temporizador) return;
      // O commit que este processo carregou, lido na partida (antes de qualquer "Atualizar" mudar a pasta).
      void atualizador.iniciar().catch(() => {});
      void repos.detectarVarios(clonesConhecidos.pastas()).then(avisarSeMudou, () => {});
      void passada();
      temporizador = setInterval(() => void passada(), INTERVALO_MS);
    },
    aoMudar: (fn) => {
      ouvintes.add(fn);
      return () => ouvintes.delete(fn);
    },
    parar: async () => {
      parando = true;
      // O temporizador primeiro: nenhuma passada nova pode abrir túnel depois de eles fecharem.
      if (temporizador) clearInterval(temporizador);
      temporizador = null;
      // As sessões do Quadro são processos que este servidor iniciou: saem com ele e voltam sob demanda.
      await gerente.encerrarTodas();
      // As perguntas ao lado em curso também: a bifurcada não grava nada, e quem perguntou recebe o erro.
      await perguntas.encerrarTodas();
      await gravandoPergunta;
      // O fim de cada sessão também é uma medida, e ainda pode estar indo para o arquivo.
      await livroDeMedidas.esperar();
      // A lista de modelos que uma sessão acabou de trazer termina de ir para o arquivo.
      await modelosDasContas.gravado();
      // Os terminais do cartão também: reiniciar o servidor encerra o `claude` deles, e o assunto volta ao fio.
      await terminais.encerrarTodos();
      // Os túneis também são processos deste servidor.
      await maquinas.parar();
      if (avisoAgendado) clearTimeout(avisoAgendado);
      avisoAgendado = null;
      ouvintes.clear();
      await caixa.gravado();
      await indice.salvarCache().catch(() => {});
      await prs.salvar().catch(() => {});
    },
  };
}
