// Contrato da API do Quadro. Só tipos: é importado pelo servidor e pela interface.

import type { ModeloDoQuadro, ModelosDaConta } from './modelos.ts';
import type { SegundoPlano, TarefaEmAndamento } from './segundoPlano.ts';
import type { AnexoDoFio } from './anexos.ts';
import type { GastoDaContaApi } from './contaApi.ts';

// ---------- contas e uso ----------

export type Conta = {
  /** O id do cadastro (iSessions ou `contas.json`); `padrao` para a pasta `~/.claude`. */
  id: string;
  nome: string;
  /** Duas letras para o avatar. */
  sigla: string;
  /** Sufixo do token de cor: 'azul' → var(--a-azul). */
  cor: string;
  /** Pasta de configuração (CLAUDE_CONFIG_DIR). */
  pasta: string;
  /** true para a pasta que o Claude Code usa sem configuração (~/.claude): só as conversas dela abrem no app do Claude. */
  app: boolean;
  /** Conta API (`compartilhado/contaApi.ts`): paga por uso, com a chave da API. A pasta dela é do Quadro. */
  api?: true;
};

export type UsoConta = {
  contaId: string;
  /** Quando a amostra foi lida. */
  lidoEm: string | null;
  /** Porcentagem usada da janela de 5 h. */
  h5: number | null;
  /** Porcentagem usada da semana. */
  semana: number | null;
  h5ZeraEm: string | null;
  semanaZeraEm: string | null;
  /** Janelas por modelo (a semana do Fable). */
  outras: { rotulo: string; uso: number }[];
  /** Esta máquina não tem fonte de limites (nem iSessions nem evento gravado das sessões). */
  semDados?: boolean;
};

/**
 * `gasto` só na conta API: o gasto do mês e o teto ficam no lugar dos medidores de 5 h e da semana (o `uso` dela é
 * sempre null), com a situação (sem chave, no teto, não lido) e o motivo de ela não poder gastar agora.
 */
export type ContaComUso = Conta & {
  uso: UsoConta | null;
  gasto?: GastoDaContaApi;
};

// ---------- quadro ----------

/**
 * Estado do cartão. `esperando` é "Precisa de você": só com algo a responder, e o motivo em `Assunto.precisa`.
 * `aguardando-mensagem`: o turno acabou sem pergunta, nada depende da pessoa.
 * `aguardando`: o assunto pendente que ainda não começou no Terminal.
 */
export type EstadoCartao = 'trabalhando' | 'esperando' | 'aguardando-mensagem' | 'parada' | 'aguardando';

export type OrigemSessao = 'interativa' | 'headless' | 'vazia' | 'pendente';

export type RepoRef = {
  /** 'dono/nome' com remoto; 'local:<raiz>' sem remoto; 'pasta:<cwd>' fora do git; 'sem-pasta'. */
  chave: string;
  nome: string;
  dono: string | null;
  /** Checkout principal do repositório, quando conhecido. */
  raiz: string | null;
};

export type Assunto = {
  /** Igual ao sessionId. */
  id: string;
  sessionId: string;
  titulo: string;
  tituloEditado: boolean;
  objetivo: string | null;
  objetivoEm: string | null;
  estado: EstadoCartao;
  /** Há um processo claude ligado a esta sessão. */
  processo: boolean;
  /** Conta em que o assunto está agora. */
  contaId: string;
  /** Todas as contas que têm cópia da transcrição. */
  contas: string[];
  repo: RepoRef;
  cwd: string | null;
  branch: string | null;
  maquina: string;
  pai: string | null;
  filhas: string[];
  /** Posição salva pela pessoa; null usa o layout automático. */
  pos: { x: number; y: number } | null;
  /** Cor que a pessoa deu ao assunto (compartilhado/cores.ts); nas filhas, a do assunto raiz. null: sem cor. */
  cor: import('./cores.ts').CorAssunto | null;
  /** A última coisa que aconteceu, em uma linha. */
  agora: string;
  primeiraData: string | null;
  ultimaData: string | null;
  mensagens: number;
  origem: OrigemSessao;
  /** PRs do assunto e das filhas. */
  prs: { total: number; mergeados: number };
  artefatos: number;
  antiga: boolean;
  /** A sessão foi aberta pelo Quadro: dá para conversar, aprovar e trocar de conta no lugar. */
  quadro: boolean;
  /** Pedidos de permissão esperando a pessoa (só nas sessões do Quadro). */
  aprovacoes: number;
  /**
   * Por que o assunto precisa da pessoa: um motivo por linha (pedido de permissão, pergunta do fim do turno,
   * sessão a retomar, limite da conta). Só com `estado: 'esperando'`; ausente nos outros, e em servidor de versão anterior.
   */
  precisa?: import('./precisa.ts').MotivoDoDono[];
  /** O assunto está passando, passou ou chegou de outra máquina. Com isto, a sessão fica travada aqui. */
  passagem?: PassagemAssunto | null;
  /** Filha do Quadro que só lê: roda na pasta do pai. O cartão oferece "Promover a escrever". */
  leitura?: boolean;
  /**
   * A sessão viva do Quadro está parada entre turnos esperando tarefa em segundo plano: o fim dela a acorda. O cartão
   * diz "Esperando 1 tarefa em segundo plano: <descrição>, há N min" (`compartilhado/segundoPlano.ts`).
   */
  segundoPlano?: SegundoPlano;
  /**
   * A sessão do Quadro não está viva e as tarefas em segundo plano que ela esperava foram interrompidas: o aviso espera
   * a próxima mensagem da pessoa (`compartilhado/interrompida.ts`). Com o motivo `reinicio` ou `teto`, o assunto fica
   * `esperando`, com o motivo `retomar`, e o cartão diz "Interrompida: retome".
   */
  interrompida?: import('./interrompida.ts').Interrompida;
  /**
   * O limite da conta na sessão do Quadro (`limiteDaConta.ts`): o turno foi cortado pelo limite (`cortado`, e depois
   * `zerou`). Nada troca de conta nem manda mensagem sozinho.
   */
  limite?: import('./limiteDaConta.ts').LimiteDoAssunto;
  /**
   * O que o assunto espera (`esperas.ts`): a resposta da pessoa, o CI ou a revisão de um PR dele, a janela da conta, a
   * tarefa em segundo plano. Montado só com o que o servidor já sabe. Ausente: nenhuma espera.
   */
  esperas?: import('./esperas.ts').Espera[];
  /**
   * Acordar quando a espera termina (`acordar.ts`): as acordadas que a pessoa armou, a contagem do dia e se está ligado.
   * Só na sessão que o Quadro abriu, em conta de assinatura. Ausente: não se arma nada neste assunto (sessão de fora,
   * conta API, desligado nas regras, ou servidor de versão anterior).
   */
  acordar?: import('./acordar.ts').AcordarDoAssunto;
  /**
   * Os PRs abertos do próprio assunto (sem as filhas), com os checks do commit da ponta e a revisão (`ci.ts`). O check
   * que falhou aparece no cartão ("CI falhou no PR #12") sem virar "Precisa de você". Ausente: nenhum PR aberto.
   */
  ci?: import('./ci.ts').CiDoPr[];
  /**
   * A conversa está arquivada no app do Claude (só no macOS, onde o app guarda o registro). Arquivada e parada,
   * some do quadro por padrão (`ocultos.arquivadas`); com processo vivo ou esperando a pessoa, continua à vista.
   */
  arquivada?: boolean;
  /** A issue do assunto, com a fonte do elo. null ou ausente: sem issue. */
  issue?: EloIssue | null;
  /** O que as sessões do Quadro mediram neste assunto. null ou ausente: nada medido. */
  medida?: MedidaAssunto | null;
  /** Só na interface, que junta os quadros: a máquina dona do cartão ('local' ou o id da pareada). */
  maquinaId?: string;
  /** Só na interface: a máquina do cartão não respondeu, e este é o último estado conhecido. */
  foraDoAr?: boolean;
};

/** O elo assunto ↔ issue. `fonte`: de onde veio (`compartilhado/elo.ts`). */
export type EloIssue = { repo: string; numero: number; url: string; fonte: import('./elo.ts').FonteElo };

export type TokensMedida = { entrada: number; saida: number; cacheLida: number; cacheCriada: number };

/** O total medido de um assunto (só ele, sem as filhas): a soma das linhas de `<dados>/medidas/<id>.jsonl`. */
export type MedidaAssunto = {
  turnos: number;
  /** Com o modelo trabalhando. */
  ativoMs: number;
  /** Em "Esperando você": pedido de permissão aberto e o intervalo entre turnos com a sessão viva. */
  esperandoMs: number;
  /** A soma do custo dos turnos que o trouxeram; null quando nenhum trouxe. */
  custoUsd: number | null;
  /** Turnos sem custo (a sessão não mandou `total_cost_usd`, ou caiu no meio). */
  semCusto: number;
  tokens: TokensMedida;
};

/**
 * `passando`: saindo daqui para `maquina`, à espera de o destino dizer se recebeu. `passado`: continuou em
 * `maquina`, e aqui é só leitura. `chegando`: veio de `maquina` e espera a confirmação da origem.
 */
export type PassagemAssunto = { situacao: 'passando' | 'passado' | 'chegando'; maquina: string; em: string };

export type Quadro = {
  geradoEm: string;
  simular: boolean;
  maquina: string;
  /**
   * true quando esta máquina não tem Terminal para o Quadro abrir (fora do macOS): "Abrir no terminal" e "Continuar
   * em outra conta" devolvem o comando para a pessoa copiar (`ResultadoAcao.copiar`).
   */
  semTerminal?: boolean;
  contas: ContaComUso[];
  assuntos: Assunto[];
  /** O que os filtros esconderam. `arquivadas`: conversas arquivadas no app do Claude que o filtro traria de volta. */
  ocultos: { headless: number; antigas: number; arquivadas: number };
  fechados: number;
  /** Período usado para esconder as antigas; null mostra todas. */
  dias: number | null;
  varredura: { total: number; lidos: number; concluida: boolean };
  /**
   * Cor que a pessoa deu ao fundo de cada grupo (a área do repositório), pela chave do repositório (`RepoRef.chave`);
   * só os grupos que têm cor. No quadro juntado vale a do servidor em que a pessoa está: a das outras máquinas é ignorada.
   */
  coresDosGrupos?: Record<string, import('./cores.ts').CorAssunto>;
  /** Esta máquina e as pareadas. Cada pareada traz o último quadro que respondeu; a interface junta tudo. */
  maquinas?: MaquinaInfo[];
};

// ---------- outras máquinas ----------

/** `simulada`: em QUADRO_SIMULAR=1 o túnel não é aberto. */
export type EstadoMaquina = 'ligada' | 'fora do ar' | 'simulada';

export type MaquinaInfo = {
  /** 'local' para esta máquina; nas pareadas, o nome do Host do ~/.ssh/config. */
  id: string;
  nome: string;
  local: boolean;
  estado: EstadoMaquina;
  /** Quando a máquina respondeu pela última vez. */
  vistoEm: string | null;
  host: string | null;
  /** Por que não está ligada. */
  motivo: string | null;
  /** O último quadro que a máquina devolveu (só em `Quadro.maquinas`). O token entre servidores nunca vem aqui. */
  quadro?: Quadro | null;
};

// ---------- PRs e progresso ----------

export type RefPr = { numero: number; repo: string; url: string };

export type SituacaoPr = 'rascunho' | 'aberto' | 'aprovado' | 'mergeado' | 'fechado' | 'desconhecido';
export type ChecksPr = 'passando' | 'falhando' | 'rodando' | 'sem';
export type TomPr = 'ok' | 'aviso' | 'ruim' | 'neutro' | 'feito';

export type StatusPr = RefPr & {
  titulo: string | null;
  situacao: SituacaoPr;
  checks: ChecksPr;
  /** Texto pronto para a interface: 'mergeado', 'checks falhando', 'aprovado'… */
  rotulo: string;
  tom: TomPr;
  /** Branch de origem do PR. */
  branch: string | null;
  /** O PR vem de um fork: "Fechar assunto" não apaga a branch dele. */
  deFork: boolean;
  /** Commit na ponta da branch do PR (`headRefOid`); null quando o gh não informou. */
  ponta: string | null;
  /** Sessões do assunto que abriram ou têm a branch deste PR. */
  sessoes: string[];
  /** As issues que o PR fecha (campo do GitHub) ou cita com Closes/Fixes/Refs, em `dono/nome`. */
  issues?: { repo: string; numero: number }[];
  /**
   * A contagem dos checks do commit da ponta, a decisão de revisão e desde quando ela está pedida. Ausentes quando o gh não
   * informou.
   */
  ci?: import('./ci.ts').ChecksDoCommit;
  revisao?: import('./ci.ts').RevisaoPr | null;
  revisaoDesde?: string | null;
};

export type EtapaProgresso = {
  id: 'objetivo' | 'conversas' | 'prs' | 'worktrees';
  rotulo: string;
  feito: boolean;
  detalhe: string;
};

export type Progresso = {
  etapas: EtapaProgresso[];
  feitas: number;
  total: number;
  prontoParaFechar: boolean;
  pendencias: string[];
};

// ---------- assunto aberto ----------

export type Artefato = { titulo: string; url: string; em: string | null; sessionId: string };

export type Capitulo = {
  indice: number;
  titulo: string;
  inicioEm: string | null;
  /** null quando a pessoa partiu o capítulo com "Novo capítulo" e a contagem não vale mais. */
  mensagens: number | null;
  /** Este capítulo começou numa compactação. */
  compactado: boolean;
  /** Este capítulo foi aberto pela pessoa ("Novo capítulo"). */
  manual: boolean;
};

export type TrocaConta = { de: string; para: string; em: string };

/** `alteracoes` null: o `git status` falhou ou demorou demais, e a pasta não foi conferida. */
export type WorktreeAssunto = { caminho: string; alteracoes: number | null; principal: boolean };

export type AssuntoDetalhe = {
  assunto: Assunto;
  raiz: Assunto;
  /** A raiz e todas as descendentes. */
  familia: Assunto[];
  conta: ContaComUso | null;
  /** Destinos de "Continuar em outra conta" e "Trocar de conta", na ordem do cadastro. */
  outrasContas: ContaComUso[];
  /**
   * As contas API desta máquina que não são a do assunto: destino de "Trocar de conta" à parte, com o aviso "paga por
   * uso (API)" e o gasto do mês. Nunca entram em `outrasContas` nem são sugeridas. Ausente em servidor de versão anterior.
   */
  contasApi?: ContaComUso[];
  prs: StatusPr[];
  /** Ainda há status de PR sendo consultado; a interface recarrega quando chegar o evento. */
  prsCarregando: boolean;
  progresso: Progresso;
  worktrees: WorktreeAssunto[];
  artefatos: Artefato[];
  capitulos: Capitulo[];
  trocas: TrocaConta[];
  /** A sessão do Quadro; null nas sessões abertas por fora (só leitura, até a pessoa clicar em "Continuar aqui"). */
  sessao: SessaoQuadro | null;
  /** Dá para criar uma filha bifurcando esta sessão (há transcrição e a pasta existe). */
  podeBifurcar: boolean;
  /**
   * O terminal de comandos do assunto ("Rodar no terminal"): um shell da pessoa na pasta do assunto, com o
   * comando de um bloco de código escrito sem Enter. Não conduz a conversa. null ou ausente: não há um aberto.
   */
  terminalDeComandos?: TerminalDoCartao | null;
  /**
   * Todos os terminais de comandos do assunto (pode haver mais de um, em abas), pelo número. Ausente em servidor de versão
   * anterior, que só tem o `terminalDeComandos` (o número 1).
   */
  terminaisDeComandos?: (TerminalDoCartao & { n: number })[];
  acoes: {
    /** Só as conversas da pasta ~/.claude abrem no app do Claude, e só no macOS. */
    abrirNoApp: boolean;
    emUso: boolean;
    motivoEmUso: string | null;
    /** false quando a pasta do assunto não existe mais. */
    podeRetomar: boolean;
    motivoRetomar: string | null;
    /**
     * "Continuar aqui": a conversa aberta por fora passa a ser conduzida pelo Quadro. `pode: false` leva o `motivo` (em
     * uso, pasta que não existe, conta fora da lista). Ausente: a conversa já é do Quadro ou ainda não gravou nada.
     */
    assumir?: { pode: boolean; motivo: string | null };
  };
};

export type EventoFio = { id: string; pos: number; em: string | null } & (
  /** `anexos`: os arquivos que a pessoa anexou à mensagem; `lote` é a marca deles na transcrição, que o servidor resolve. */
  | { k: 'u'; txt: string; origem: 'humano' | 'sdk' | 'terminal' | 'quadro'; cortado: boolean; lote?: string; anexos?: AnexoDoFio[] }
  | {
      k: 'a';
      txt: string;
      cortado: boolean;
      /** As decisões e os artefatos que a mensagem registrou, lidos do texto inteiro (antes do corte). */
      registros?: import('./abasDaConversa.ts').RegistrosDaMensagem;
    }
  | {
      k: 't';
      txt: string;
      ferramenta: string;
      /** Só ao vivo: como a ação terminou. */
      resultado?: 'ok' | 'erro';
      /** `TodoWrite` ou `update_plan`: a lista de tarefas inteira, como ficou depois desta ação. */
      tarefas?: ItemTarefa[];
      /** `TaskCreate`, `TaskUpdate` ou `TaskList`: a mudança de um item (ou a lista do `TaskList`). Some se a ação falhou. */
      tarefa?: MudancaTarefa;
      /** `AskUserQuestion`: a pergunta com as opções. */
      pergunta?: PerguntaComOpcoes;
      /** `AskUserQuestion` já respondido (só no fio lido da transcrição): o texto de cada pergunta e a resposta da pessoa. */
      respostas?: Record<string, string>;
      /** `Write`, `Edit` ou `MultiEdit`: o arquivo que a ação gravou, como a sessão o escreveu. Some se a ação falhou. */
      gravou?: string;
    }
  | { k: 'n'; txt: string }
  | { k: 'c'; txt: string }
  | { k: 'x'; txt: string; de: string; para: string }
  /** Pedido de permissão de uma sessão do Quadro. Só a pessoa responde. */
  | {
      k: 'p';
      /** O que o pedido quer fazer, com todos os campos inteiros, as quebras de linha e os caracteres escondidos à mostra. */
      txt: string;
      ferramenta: string;
      pedidoId: string;
      situacao: SituacaoPedido;
      /** Caracteres que não couberam em `txt`. O Quadro não deixa aprovar o que não mostra inteiro. */
      faltam?: number;
    }
  /** Fim de um turno (ou erro da sessão). */
  | { k: 'r'; txt: string; ok: boolean }
);

export type SituacaoPedido = 'pendente' | 'aprovado' | 'negado' | 'cancelado';

/** Um item da lista de tarefas que a sessão mantém (`TodoWrite` do Claude, `update_plan` do Codex). */
export type ItemTarefa = { texto: string; estado: 'pendente' | 'andamento' | 'feita' };

/**
 * As ferramentas de tarefa novas do Claude Code mandam um item por vez. `criar` (`TaskCreate`) leva o id que o
 * resultado deu (null enquanto ele não chega, ou se não veio); `mudar` (`TaskUpdate`) leva só o que mudou; `lista`
 * (`TaskList`) leva a lista que o resultado trouxe (null enquanto ele não chega).
 */
export type MudancaTarefa =
  | { op: 'criar'; id: string | null; texto: string }
  | { op: 'mudar'; id: string; texto: string | null; estado: ItemTarefa['estado'] | null; apagar: boolean }
  | { op: 'lista'; itens: (ItemTarefa & { id: string })[] | null };

/** A pergunta com opções de uma sessão (`AskUserQuestion`). Pode trazer mais de uma pergunta. */
export type PerguntaComOpcoes = {
  perguntas: { texto: string; titulo: string | null; varias: boolean; opcoes: { rotulo: string; descricao: string | null }[] }[];
};

/** Modos de permissão que o Quadro oferece. `default` pede permissão para comandos e escritas. */
/** `auto`: o modo automático do Claude Code (o classificador decide; o que ele não decide vem à pessoa). */
export type ModoPermissao = 'default' | 'acceptEdits' | 'plan' | 'auto';

/** O esforço de raciocínio que a pessoa pode escolher para uma sessão: os níveis do Claude Agent SDK (`compartilhado/esforcos.ts`). */
export type Esforco = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type Fio = {
  capitulo: number;
  eventos: EventoFio[];
  haAnteriores: boolean;
  /** Passe em `antes` para carregar os eventos anteriores. */
  proximoAntes: number | null;
  /** A página termina com os eventos ao vivo de uma sessão do Quadro: o evento SSE `fio` traz os próximos. */
  vivo: boolean;
  /**
   * Só quando o pedido traz `ancora=1` (o fio abre na última mensagem da pessoa): o capítulo em que ela está e o id do
   * evento, com o que o Claude fez depois dela (`depois`: textos, ações e pedidos de permissão; `mensagens`: só os
   * textos). Quando é do capítulo pedido, a página vai até ela, mesmo além do tamanho de sempre. null: a conversa não
   * tem mensagem da pessoa, ou ela está longe demais do fim (aí o fio abre no fim, como sempre).
   */
  ancora?: AncoraDoFio | null;
};

export type AncoraDoFio = { capitulo: number; id: string; depois: number; mensagens: number };

// ---------- ações ----------

export type ResultadoAcao = {
  ok: boolean;
  /** true quando o servidor está em QUADRO_SIMULAR=1 e nada foi executado. */
  simulado: boolean;
  mensagem: string;
  passos: string[];
  comando?: string;
  /**
   * O `comando` não foi executado pelo Quadro: é para a pessoa copiar e rodar num terminal. Acontece na máquina sem
   * Terminal para abrir (Linux) e quando a janela do Terminal não abriu. A interface mostra o comando com "Copiar".
   */
  copiar?: boolean;
  /**
   * A ação não foi feita porque pede a confirmação da pessoa (fechar um terminal de comandos com um programa
   * rodando na frente). A `mensagem` diz o que confirmar; repetir o pedido com `forcar` faz.
   */
  confirmar?: boolean;
  /** "Passar para outra máquina": tudo o que iria ao remoto. Vem com `confirmar`; a confirmação leva a `assinatura`. */
  passagem?: OQueVai;
  /** O número do terminal de comandos que a ação abriu. */
  terminal?: number;
  /** A ação não foi feita porque falta a resposta da pessoa: "Você confia nesta pasta?". */
  confianca?: import('./confianca.ts').PedidoDeConfianca;
};

/** `passou`: entrou e saiu em commits do meio. Não muda nada no fim, mas fica na história que vai para o remoto. */
export type ArquivoDaPassagem = { caminho: string; situacao: 'novo' | 'mudou' | 'apagado' | 'passou' };
export type OQueVai = {
  /** O que muda em relação ao que o remoto já tem: nos commits, na pasta ou só no meio do caminho. */
  arquivos: ArquivoDaPassagem[];
  /** Os commits que o remoto ainda não tem, do mais novo ao mais velho. O trabalho em andamento vira mais um. */
  commits: { commit: string; titulo: string }[];
  /** O Quadro não sabe o que o remoto já tem: tudo conta como novo. */
  semBase?: true;
  assinatura: string;
};

/**
 * `POST /api/assuntos/<id>/pergunta-ao-lado`: a resposta de uma pergunta sobre a conversa, feita numa bifurcação da
 * sessão que não grava nada e sai depois de responder. A resposta não entra no fio. `resposta` também vem com `ok: false`
 * quando houve texto antes do erro (o teto de turnos, por exemplo).
 */
export type ResultadoAoLado = ResultadoAcao & { resposta: string | null; custoUsd: number | null; modelo: string | null };

export type ItemFechamento = {
  tipo: 'worktree' | 'branch-local' | 'branch-remota';
  alvo: string;
  repo: string;
  acao: 'remover' | 'manter';
  motivo: string;
  comando: string | null;
};

export type PlanoFechamento = {
  assuntoId: string;
  itens: ItemFechamento[];
  avisos: string[];
  /** Confere que o que será executado é o que foi mostrado. */
  assinatura: string;
  simular: boolean;
  /** Sessões do Quadro vivas na família: enquanto o processo delas roda, o worktree fica. Arquivar as encerra. */
  sessoesVivas?: { id: string; titulo: string; emTurno: boolean; /** O terminal de comandos deste assunto está aberto. */ comandos?: boolean }[];
};

export type ResultadoFechamento = {
  simulado: boolean;
  /** false quando a situação mudou depois da simulação: nada foi feito e `plano` traz a lista nova. */
  executado: boolean;
  itens: (ItemFechamento & { resultado: 'feito' | 'falhou' | 'mantido' | 'simulado'; erro?: string })[];
  arquivado: boolean;
  plano?: PlanoFechamento;
};

// ---------- issues e PRs ----------

export type ItemGh = {
  tipo: 'issue' | 'pr';
  numero: number;
  titulo: string;
  url: string;
  criadoEm: string;
  dias: number;
  rascunho: boolean;
  /** Os rótulos da issue ou do PR, como o `gh` os deu. */
  rotulos?: string[];
};

/** Contagem por faixa de idade: até 7 dias, 8 a 30, 31 a 90, mais de 90. */
export type Faixas = [number, number, number, number];

export type RepoIssues = {
  nome: string;
  nomeCompleto: string;
  dono: string;
  pessoal: boolean;
  issues: number;
  prs: number;
  faixasIssues: Faixas;
  faixasPrs: Faixas;
  issueMaisAntiga: number | null;
  prMaisAntigo: number | null;
  /** Do mais antigo para o mais novo. */
  itens: ItemGh[];
  /** Há um checkout local deste repositório (necessário para "Abrir assunto"). */
  temCheckout: boolean;
};

export type PainelIssues = {
  geradoEm: string;
  totais: {
    issues: number;
    prs: number;
    issues30: number;
    prs30: number;
    issueMaisAntiga: (ItemGh & { repo: string }) | null;
    prMaisAntigo: (ItemGh & { repo: string }) | null;
  };
  repos: RepoIssues[];
  erro: string | null;
};

// ---------- sessões do Quadro ----------

/** Sessão aberta pelo próprio Quadro, pelo Claude Agent SDK. */
export type SessaoQuadro = {
  /** Há uma consulta do SDK viva neste servidor. Sem ela, a próxima mensagem retoma a sessão. */
  viva: boolean;
  emTurno: boolean;
  /** Pedidos de permissão esperando a pessoa. */
  aprovacoes: number;
  /** Modelo escolhido pela pessoa; null usa o padrão da conta. */
  modelo: string | null;
  /** Modelo que a sessão informou por último. */
  modeloEmUso: string | null;
  /**
   * Esforço escolhido pela pessoa; null usa o padrão da conta. Ausente em servidor de versão anterior, que não escolhe
   * o esforço: a tela desliga o seletor e diz para atualizar o Quadro daquela máquina.
   */
  esforco?: Esforco | null;
  /**
   * Esforço que a sessão informou no começo do turno (o `effort` do `init`, quando o Claude Code manda). Só ao vivo:
   * ausente ou null quando não se sabe. É o que de fato vale: o Claude Code rebaixa o nível que o modelo ou o limite da
   * organização não têm.
   */
  esforcoEmUso?: string | null;
  modo: ModoPermissao;
  /** Filha de leitura: roda na pasta do pai, sem as ferramentas de escrita e sem "aceitar edições". */
  leitura: boolean;
  /** O terminal do cartão; null ou ausente: o assunto está no fio. */
  terminal?: TerminalDoCartao | null;
  /**
   * As tarefas em segundo plano da sessão viva, também no meio de um turno: a lista que o sinal "em segundo plano" do
   * painel abre. Só ao vivo e só em memória. Ausente em servidor de versão anterior.
   */
  tarefas?: TarefaEmAndamento[];
  /**
   * A lista de modelos da conta do assunto, como em `OpcoesNovoAssunto.modelos`. Ausente sem leitura nenhuma e em
   * servidor de versão anterior: a tela usa a reserva fixa.
   */
  modelos?: ModelosDaConta;
  /** Os modelos vistos em uso nesta máquina nos últimos dias; a tela tira os que a lista já tem. */
  modelosVistos?: ModeloDoQuadro[];
};

/** O terminal do cartão: o `claude` interativo no lugar do fio (em simular, um programa que só repete). */
export type TerminalDoCartao = {
  /** O programa do terminal está rodando: é ele quem conduz a conversa, e o fio não manda mensagem. */
  vivo: boolean;
  /** O programa é o inofensivo do repositório, não o `claude`. */
  simulado: boolean;
  desde: string;
  /** Só com o terminal acabado: o código de saída do programa. */
  codigo?: number | null;
  /** O terminal nem começou. */
  erro?: string;
};

/** O começo da saída do terminal (evento `inicio` do SSE): a situação e se a tela tem de recomeçar do zero. */
export type InicioDoTerminal = TerminalDoCartao & { reinicio: boolean; cols: number; rows: number };

/** `semGit`: uma pasta comum, digitada em "Novo assunto": a sessão roda direto nela, sem branch nem worktree. */
export type RepoLocal = { chave: string; nome: string; raiz: string; semGit?: true };

/** Uma issue aberta que "Novo assunto" oferece. */
export type IssueParaAssunto = { numero: number; titulo: string };

/**
 * `GET /api/issues/ler?repo=&numero=`: o texto de uma issue aberta, como vai para a tela e, depois de mostrado, para a
 * sessão. É de quem o escreveu (`autor`), não da pessoa que usa o Quadro. `versao`: a marca do que foi mostrado.
 */
export type IssueLida = { repo: string; numero: number; titulo: string; autor: string | null; corpo: string; cortado: boolean; url: string; versao: string };

export type OpcoesNovoAssunto = {
  repos: RepoLocal[];
  /** As issues abertas de cada repositório (pela chave). Ausente em servidor de versão anterior. */
  issues?: Record<string, IssueParaAssunto[]>;
  /** Na ordem do cadastro. Quem escolhe é a pessoa. */
  contas: ContaComUso[];
  /** As contas API desta máquina, à parte: nunca vêm escolhidas. Ausente pelo par (a chave não viaja) e em servidor de versão anterior. */
  contasApi?: ContaComUso[];
  modos: ModoPermissao[];
  /** Os níveis de esforço que o servidor aceita. Ausente em servidor de versão anterior: lá não se escolhe. */
  esforcos?: Esforco[];
  /**
   * A lista de modelos de cada conta oferecida, pelo id da conta: a que o Claude Code dela respondeu na última sessão
   * que o Quadro abriu ou, sem leitura dela, a mais recente de outra conta desta máquina (`deOutraConta`). Ausente sem
   * leitura nenhuma e em servidor de versão anterior: a tela usa a reserva fixa (`MODELOS_DE_RESERVA`).
   */
  modelos?: Record<string, ModelosDaConta>;
  /** Os modelos vistos em uso nesta máquina nos últimos dias (do livro de custos); a tela tira os que a lista já tem. */
  modelosVistos?: ModeloDoQuadro[];
};

/** `issue`: o número de uma das `OpcoesNovoAssunto.issues` do repositório; a branch vira `tipo/<n>-nome`. */
export type PedidoNovoAssunto = {
  objetivo: string;
  /** A chave de um repositório de `OpcoesNovoAssunto.repos`, ou o caminho de uma pasta da máquina (`/…` ou `~/…`). */
  repo: string;
  contaId: string;
  modelo?: string | null;
  modo?: ModoPermissao;
  /** O esforço de raciocínio da sessão; sem ele (ou null), o padrão da conta. */
  esforco?: Esforco | null;
  issue?: number | null;
  /** A `versao` da issue que a tela mostrou: só com ela o texto da issue entra na sessão, e só se ainda for o mesmo. */
  issueVista?: string | null;
  /** A pessoa escolheu abrir a pasta sem a configuração do projeto: a sessão roda nela mesma, sem worktree. */
  semProjeto?: boolean;
};
export type PedidoFilha = { mensagem: string; escreve: boolean };
export type ResultadoCriacao = ResultadoAcao & { assuntoId?: string };

/** O que "Promover a escrever" faria com uma filha de leitura, antes de a pessoa confirmar. Nada é feito ao planejar. */
export type PlanoPromocao = {
  /** Dá para promover agora; senão, `motivo` diz por quê. */
  pode: boolean;
  motivo: string | null;
  /** Falta a pessoa dizer se confia no repositório: sem isso o Quadro não cria worktree nele. */
  confianca?: import('./confianca.ts').PedidoDeConfianca;
  /** A branch e o worktree próprios que a filha ganharia. */
  branch: string | null;
  worktree: string | null;
  /** A filha lê numa subpasta do pai (como `packages/api`): continua nela, no worktree novo. null: na raiz. */
  subpasta: string | null;
  /** De onde a branch nasce: a branch do pai e o commit atual dela (curto). */
  base: { branch: string; commit: string } | null;
  /** Alterações não commitadas no worktree do pai, que ficam nele. null: o `git status` do pai não respondeu. */
  alteracoesDoPai: number | null;
  /** O que uma promoção anterior, interrompida (o servidor caiu no meio), deixou e sai antes. Vazio: nada. */
  sobras: string[];
  passos: string[];
  /** Modo simular: confirmar só descreve. */
  simulado: boolean;
  /**
   * O que a pessoa confirma. Muda quando muda o que a promoção faria (o commit do pai, a branch, o worktree, a pasta
   * de projeto da cópia); a confirmação com outra assinatura não faz nada. null quando não dá para promover.
   */
  assinatura: string | null;
};

/** Resposta da confirmação. `plano`: a situação mudou desde que a pessoa viu o plano; nada foi feito, e este é o de agora. */
export type ResultadoPromocao = ResultadoAcao & { plano?: PlanoPromocao };

/** Dados do evento SSE `fio`: eventos novos ou alterados do fio ao vivo de um assunto. */
export type AvisoFio = { id: string; eventos: EventoFio[] };

export type Saude = {
  ok: boolean;
  simular: boolean;
  versao: string;
};

export type ErroApi = { erro: string };

// ---------- livro de custos ----------

/** De onde veio a linha: os turnos das sessões do Quadro ou as perguntas ao lado. */
export type FonteDeCusto = 'sessao' | 'pergunta';

/** O papel da execução: `filha` quando o assunto tem pai. */
export type PapelDeCusto = 'sessao' | 'filha' | 'pergunta';

/** Uma execução: um turno de sessão do Quadro ou uma pergunta ao lado. */
export type LinhaDeCusto = {
  fonte: FonteDeCusto;
  /** ISO do fim da execução (ou do que se sabe dela). */
  em: string;
  maquina: string;
  /** O nome da conta, quando se sabe. */
  conta: string | null;
  modelo: string | null;
  esforco: string | null;
  papel: PapelDeCusto;
  /** `repo` é `dono/nome` quando se sabe, ou só o nome curto. */
  issue: { repo: string; numero: number; url: string | null } | null;
  /** O id do assunto (sessões do Quadro). */
  assunto: string | null;
  /** O id da execução, quando há. */
  execucao: string | null;
  titulo: string;
  /** null: desconhecido (a execução não trouxe custo, morreu, ou ainda roda). Nunca vira 0. */
  custoUsd: number | null;
  tokens: TokensMedida | null;
  tempoMs: number | null;
  ok: boolean | null;
};

/** Uma soma: `custoUsd` só das linhas com custo conhecido (null quando nenhuma tem), e `semCusto` conta as outras. */
export type SomaDeCusto = {
  chave: string;
  rotulo: string;
  link: string | null;
  execucoes: number;
  custoUsd: number | null;
  semCusto: number;
  tokens: TokensMedida;
  tempoMs: number;
};

export type FonteLidaDeCusto = {
  fonte: FonteDeCusto;
  /** `desligada`: a variável desliga; `ausente`: a pasta ou o arquivo não existe nesta máquina. */
  estado: 'lida' | 'ausente' | 'desligada' | 'erro';
  linhas: number;
  origem: string;
  aviso?: string;
};

/** `GET /api/custos`: o livro de custos desta máquina. Semanas de segunda a domingo, no fuso da máquina. */
export type LivroDeCustos = {
  versao: 1;
  maquina: string;
  geradoEm: string;
  fuso: string;
  fontes: FonteLidaDeCusto[];
  total: SomaDeCusto;
  semana: {
    /** AAAA-MM-DD da segunda-feira desta semana e da anterior. */
    inicio: string;
    inicioAnterior: string;
    atual: SomaDeCusto;
    anterior: SomaDeCusto;
    /** A semana anterior só até o mesmo ponto (dia e hora) em que esta está agora. */
    anteriorAteAgora: SomaDeCusto;
  };
  porIssue: SomaDeCusto[];
  porConta: SomaDeCusto[];
  porModelo: SomaDeCusto[];
  /** Papel, modelo e esforço. */
  porPapelEModelo: SomaDeCusto[];
  /** Os últimos 14 dias e as últimas 8 semanas, do mais velho ao mais novo. */
  porDia: SomaDeCusto[];
  porSemana: SomaDeCusto[];
  /** Os 10 itens mais caros: a issue, ou o assunto ou a execução quando não há issue. */
  maisCaros: SomaDeCusto[];
  /** As linhas mais novas (até 200); o CSV leva todas. */
  linhas: LinhaDeCusto[];
  totalDeLinhas: number;
};

/** `POST /api/custos/exportar`: o CSV gravado na pasta de dados da máquina. */
export type CustosExportados = { maquina: string; arquivo: string; linhas: number };

// ---------- versão e avisos ----------

/** Como esta máquina volta a rodar o código novo depois de "Atualizar": `systemd` (serviço de usuário) ou `manual`. */
export type ReinicioDoQuadro = 'systemd' | 'manual';

/**
 * `GET /api/versao` (local e pelo par): a versão do Quadro desta máquina. `commit` é o que o processo carregou ao
 * subir; `checkout`, o que está na pasta agora (diferem depois de "Atualizar", até reiniciar). `atras`: quantos commits
 * a `origin/main` tem que o checkout não tem, pela última busca.
 */
export type VersaoDoQuadro = {
  maquina: string;
  simular: boolean;
  commit: string | null;
  checkout: string | null;
  /** A data do commit do checkout (ISO). */
  data: string | null;
  branch: string | null;
  atras: number | null;
  /** Arquivos com mudança local no checkout (o que `git status --porcelain` lista); null quando o git não respondeu. */
  alteracoes: number | null;
  /** A última busca (`git fetch origin main`) falhou: a primeira linha do erro. */
  erroBusca: string | null;
  reinicio: ReinicioDoQuadro;
  /** Por que "Atualizar" não serve agora (branch, mudança local, sem `origin`); null: pode. */
  impedimento: string | null;
  atualizando: boolean;
  /** O resultado da última atualização deste processo (some ao reiniciar). */
  ultima: { em: string; ok: boolean; mensagem: string } | null;
};

/**
 * Um aviso (`GET /api/avisos?desde=<seq>`, o evento SSE `aviso` e o arquivo `<dados>/avisos.jsonl`). `seq` só cresce nesta
 * máquina. `maquina`: o nome da máquina de onde veio (as pareadas entram pelo par).
 */
export type TipoAviso = 'assunto-esperando' | 'conta-api' | 'limite';
export type Aviso = {
  seq: number;
  em: string;
  tipo: TipoAviso;
  maquina: string;
  /** O que avisou, como `assunto:<id>`. */
  chave: string;
  titulo: string;
  texto: string;
  /** O id do assunto, quando é de um assunto (para abrir o cartão). */
  assuntoId?: string;
  /** Veio de uma máquina pareada: o id dela aqui (o cartão na interface é `<maquinaId>:<assuntoId>`). */
  maquinaId?: string;
};
export type ListaAvisos = { seq: number; avisos: Aviso[] };
