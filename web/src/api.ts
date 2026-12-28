import { abrirFluxo, type FonteDeEventos } from './comum/fluxo.ts';
import { pedirApi } from './comum/pedirApi.ts';
import { conferirSessao } from './entrada/sessao.ts';
import { manterFonte } from './reconectar.ts';
import { lerAbasDaConversa, type AbasDaConversa } from '../../compartilhado/abasDaConversa.ts';
import type {
  Assunto,
  AssuntoDetalhe,
  AvisoFio,
  ErroApi,
  IssueLida,
  MaquinaInfo,
  Esforco,
  ModoPermissao,
  OpcoesNovoAssunto,
  PedidoFilha,
  PedidoNovoAssunto,
  ResultadoCriacao,
  Fio,
  PainelIssues,
  PlanoFechamento,
  PlanoPromocao,
  Quadro,
  ResultadoAcao,
  ResultadoAoLado,
  ResultadoFechamento,
  ResultadoPromocao,
  ListaAvisos,
  VersaoDoQuadro,
} from '../../compartilhado/tipos.ts';
import type { AnexoDoFio } from '../../compartilhado/anexos.ts';
import type { ContasApi } from '../../compartilhado/contaApi.ts';
import type { RepoDeConfianca, RespostaDeConfiar } from '../../compartilhado/confianca.ts';
import { guardarParada } from './comum/confianca.ts';
import { idGlobal, juntarQuadros, LOCAL, partirId, prefixarDetalhe } from './quadro/juntar.ts';

/** `arquivadas`: mostrar também as conversas arquivadas no app do Claude. */
export type FiltrosQuadro = { headless: boolean; dias: number | 'todas'; arquivadas: boolean };
type Ok = { ok: true };

async function pedir<T>(caminho: string, corpo?: unknown): Promise<T> {
  const r = await pedirApi(
    `/api${caminho}`,
    corpo === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) },
  );
  const dados: unknown = await r.json().catch(() => null);
  conferirSessao(r.status, dados);
  if (!r.ok) throw new Error((dados as ErroApi | null)?.erro ?? `o servidor respondeu ${r.status}`);
  return dados as T;
}

/** Pedido que é de outra máquina vai pelo repasse do servidor local (`/api/m/<maquina>/…`): quem executa é o servidor dela. */
const naMaquina = (maquina: string | null | undefined): string => (maquina && maquina !== LOCAL ? `/m/${encodeURIComponent(maquina)}` : '');
const assunto = (id: string) => {
  const p = partirId(id);
  return `${naMaquina(p.maquina)}/assuntos/${encodeURIComponent(p.id)}`;
};
/** A máquina de um assunto que não é desta (o id da interface é `<máquina>:<id>`); null: é daqui. */
export function maquinaDoAssunto(id: string): string | null {
  const m = partirId(id).maquina;
  return m && m !== LOCAL ? m : null;
}
/**
 * As ações de terminal ("Abrir no terminal" e "Continuar em outra conta"). Num assunto de outra máquina, a janela
 * abre nesta (por ssh): o pedido vai para o servidor local, que fala com a outra, e não pelo repasse. O host do ssh
 * é o do pareamento, guardado no servidor: daqui só vão a máquina, o assunto e a conta.
 */
const terminalDe = (id: string) => {
  const p = partirId(id);
  return p.maquina && p.maquina !== LOCAL ? `/maquinas/${encodeURIComponent(p.maquina)}/assuntos/${encodeURIComponent(p.id)}` : assunto(id);
};
/** O assunto criado em outra máquina volta com o id que o quadro usa. */
const criado = (maquina: string | null | undefined) => (r: ResultadoCriacao): ResultadoCriacao => (r.assuntoId ? { ...r, assuntoId: idGlobal(maquina, r.assuntoId) } : r);

/**
 * O quadro desta máquina com os das máquinas pareadas, já num quadro só, e a versão dele; null quando o servidor
 * diz que não mudou desde a leitura que deu `versao` (304, sem corpo: nada a baixar nem a comparar).
 */
async function quadroSeMudou(f: FiltrosQuadro, versao: string | null): Promise<{ quadro: Quadro; versao: string | null } | null> {
  const r = await pedirApi(`/api/quadro?headless=${f.headless ? 1 : 0}&dias=${f.dias}&arquivadas=${f.arquivadas ? 1 : 0}`, { cache: 'no-store', headers: versao ? { 'If-None-Match': versao } : {} });
  const nova = r.headers.get('ETag');
  if (r.status === 304 || (versao !== null && nova === versao)) return null;
  const dados: unknown = await r.json().catch(() => null);
  conferirSessao(r.status, dados);
  if (!r.ok) throw new Error((dados as ErroApi | null)?.erro ?? `o servidor respondeu ${r.status}`);
  return { quadro: juntarQuadros(dados as Quadro), versao: nova };
}

const contaApi = (id: string) => `/contas-api/${encodeURIComponent(id)}`;

/**
 * As contas API: só do quadro desta máquina (as rotas são locais, nunca pelo repasse). A chave só vai do navegador para o
 * servidor e nunca volta: a leitura diz só se está configurada.
 */
const apiContasApi = {
  contasApi: () => pedir<ContasApi>('/contas-api'),
  conectarContaApi: (d: { nome: string; tetoUsd: number; chave?: string }) => pedir<ResultadoAcao>('/contas-api', d),
  alterarContaApi: (id: string, d: { nome?: string; tetoUsd?: number }) => pedir<ResultadoAcao>(contaApi(id), d),
  gravarChaveDaContaApi: (id: string, chave: string) => pedir<ResultadoAcao>(`${contaApi(id)}/chave`, { chave }),
  apagarChaveDaContaApi: (id: string) => pedir<ResultadoAcao>(`${contaApi(id)}/chave/apagar`, {}),
  removerContaApi: (id: string) => pedir<ResultadoAcao>(`${contaApi(id)}/remover`, {}),
};

const numeroDoTerminal = (t: number): { t?: number } => (t === 1 ? {} : { t });

export const api = {
  ...apiContasApi,
  quadroSeMudou,
  detalhe: (id: string) => pedir<AssuntoDetalhe>(assunto(id)).then((d) => prefixarDetalhe(partirId(id).maquina, d)),
  /** As abas Decisões e Artefatos da conversa: só leitura. */
  abas: (id: string): Promise<AbasDaConversa> => pedir<unknown>(`${assunto(id)}/abas`).then(lerAbasDaConversa),
  /**
   * O caminho dos bytes de um artefato, para o visor e para "Abrir em janela" (que pedem um bilhete: comum/bytes.tsx). A
   * rota é só do quadro da máquina do assunto: o documento sai com a política dele (sandbox, sem rede).
   */
  urlDoArtefato: (id: string, caminho: string) => `/api${assunto(id)}/artefato?c=${encodeURIComponent(caminho)}`,
  /** O texto de um artefato em Markdown (a rota o entrega como texto puro). */
  textoDoArtefato: async (id: string, caminho: string): Promise<string> => {
    const r = await pedirApi(`/api${assunto(id)}/artefato?c=${encodeURIComponent(caminho)}`);
    if (!r.ok) throw new Error(((await r.json().catch(() => null)) as ErroApi | null)?.erro ?? `o servidor respondeu ${r.status}`);
    return r.text();
  },
  /** `ancora`: a página vai até a última mensagem da pessoa, e a resposta diz onde ela está (o fio abre nela). */
  fio: (id: string, capitulo?: number, antes?: number, ancora = false) => {
    const q = new URLSearchParams();
    if (capitulo !== undefined) q.set('capitulo', String(capitulo));
    if (antes !== undefined) q.set('antes', String(antes));
    if (ancora) q.set('ancora', '1');
    return pedir<Fio>(`${assunto(id)}/fio?${q}`);
  },
  fixarObjetivo: (id: string, objetivo: string) => pedir<Ok>(`${assunto(id)}/objetivo`, { objetivo }),
  editarTitulo: (id: string, titulo: string) => pedir<Ok>(`${assunto(id)}/titulo`, { titulo }),
  definirPai: (id: string, pai: string | null) => {
    if (pai !== null && partirId(pai).maquina !== partirId(id).maquina) return Promise.reject(new Error('Assuntos de máquinas diferentes não podem ser ligados como pai e filha.'));
    return pedir<Ok>(`${assunto(id)}/pai`, { pai: pai === null ? null : partirId(pai).id });
  },
  /** Cada máquina guarda as posições dos cartões dela. */
  mover: async (itens: { id: string; x: number; y: number }[]): Promise<Ok> => {
    const porMaquina = new Map<string, { id: string; x: number; y: number }[]>();
    for (const i of itens) {
      const p = partirId(i.id);
      const lista = porMaquina.get(p.maquina ?? LOCAL) ?? [];
      lista.push({ ...i, id: p.id });
      porMaquina.set(p.maquina ?? LOCAL, lista);
    }
    await Promise.all([...porMaquina].map(([maquina, lista]) => pedir<Ok>(`${naMaquina(maquina)}/posicoes`, { itens: lista })));
    return { ok: true };
  },
  limparPosicoes: () => pedir<Ok>('/posicoes/limpar', {}),
  definirCor: (id: string, cor: Assunto['cor']) => pedir<Ok>(`${assunto(id)}/cor`, { cor }),
  /** O campo "Issue": o texto (`#12`, `dono/nome#12` ou o link), null para "sem issue" ou 'automatico'. */
  definirIssue: (id: string, issue: string | null | 'automatico') => pedir<Ok>(`${assunto(id)}/issue`, issue === 'automatico' ? { automatico: true } : { issue }),
  /** A cor do grupo (a área do repositório) fica sempre no servidor desta máquina, mesmo quando o grupo só tem cartões de outra. */
  definirCorDoGrupo: (chave: string, cor: Assunto['cor']) => pedir<Ok>('/regioes/cor', { chave, cor }),
  continuar: (id: string, contaId: string) => pedir<ResultadoAcao>(`${terminalDe(id)}/continuar`, { contaId }),
  /**
   * "Continuar aqui" numa conta escolhida: a conversa de fora é copiada para essa conta, na máquina dela, e o Quadro passa
   * a conduzir a cópia.
   */
  continuarAqui: (id: string, contaId: string) => pedir<ResultadoAcao>(`${assunto(id)}/continuar-aqui`, { contaId }),
  /** "Continuar aqui" no lugar: a conversa aberta por fora passa a ser conduzida pelo Quadro da máquina dela. */
  assumir: (id: string) => pedir<ResultadoAcao>(`${assunto(id)}/assumir`, {}),
  abrirNoTerminal: (id: string) => pedir<ResultadoAcao>(`${terminalDe(id)}/abrir-terminal`, {}),
  abrirNoApp: (id: string) => pedir<ResultadoAcao>(`${assunto(id)}/abrir-app`, {}),
  simularFechar: (id: string) => pedir<PlanoFechamento>(`${assunto(id)}/fechar/simular`, {}),
  confirmarFechar: (id: string, assinatura: string) => pedir<ResultadoFechamento>(`${assunto(id)}/fechar/confirmar`, { assinatura }),
  arquivo: () => pedir<Assunto[]>('/arquivo'),
  reabrir: (id: string) => pedir<Ok>(`${assunto(id)}/reabrir`, {}),
  issues: (atualizar = false) => pedir<PainelIssues>(`/issues${atualizar ? '?atualizar=1' : ''}`),
  /** O autor e o texto de uma issue, para mostrar antes de ela entrar numa sessão. */
  lerIssue: (maquina: string, repo: string, numero: number) => pedir<IssueLida>(`${naMaquina(maquina)}/issues/ler?repo=${encodeURIComponent(repo)}&numero=${numero}`),
  opcoesNovoAssunto: (maquina?: string | null) => pedir<OpcoesNovoAssunto>(`${naMaquina(maquina)}/novo-assunto`),
  criarAssunto: (p: PedidoNovoAssunto, maquina?: string | null) => pedir<ResultadoCriacao>(`${naMaquina(maquina)}/assuntos`, p).then(criado(maquina)),
  criarFilha: (id: string, p: PedidoFilha) => pedir<ResultadoCriacao>(`${assunto(id)}/filha`, p).then(criado(partirId(id).maquina)),
  /**
   * `anexos`: os ids dos arquivos já guardados para esta mensagem (só em assunto desta máquina). `semProjeto`: a pessoa
   * escolheu abrir a pasta sem a configuração do projeto. A mensagem que para na pergunta sobre a pasta fica guardada, e a
   * caixa aparece na conversa.
   */
  enviarMensagem: async (id: string, texto: string, anexos: string[] = [], semProjeto = false) => {
    const r = await pedir<ResultadoAcao>(`${assunto(id)}/mensagem`, { texto, ...(anexos.length ? { anexos } : {}), ...(semProjeto ? { semProjeto } : {}) });
    if (r.confianca) guardarParada({ id, texto, anexos, pedido: r.confianca });
    return r;
  },
  // "Você confia nesta pasta?": só do servidor desta máquina, nunca pelo repasse.
  confianca: () => pedir<RepoDeConfianca[]>('/confianca'),
  confiar: (pasta: string, versao: string) => pedir<RespostaDeConfiar>('/confianca', { pasta, versao }),
  tirarConfianca: (id: string) => pedir<ResultadoAcao>('/confianca/tirar', { id }),
  /**
   * Anexos no chat: o arquivo sobe em bytes, com o nome num cabeçalho (o servidor confere o tamanho e o tipo pelo
   * conteúdo). A recusa do servidor vira erro com o motivo, para a ficha mostrar.
   */
  enviarAnexo: async (id: string, arquivo: Blob, nome: string, sinal?: AbortSignal): Promise<{ ok: boolean; simulado: boolean; mensagem?: string; anexo?: AnexoDoFio }> => {
    const r = await pedirApi(`/api${assunto(id)}/anexos`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Quadro-Nome': encodeURIComponent(nome) }, body: arquivo, ...(sinal ? { signal: sinal } : {}) });
    const dados = (await r.json().catch(() => null)) as ({ ok: boolean; simulado: boolean; mensagem?: string; anexo?: AnexoDoFio } & ErroApi) | null;
    if (!r.ok || !dados) throw new Error(dados?.erro ?? `o servidor respondeu ${r.status}`);
    return dados;
  },
  anexosPendentes: (id: string) => pedir<{ anexos: AnexoDoFio[] }>(`${assunto(id)}/anexos`),
  descartarAnexo: (id: string, anexoId: string) => pedir<{ ok: boolean }>(`${assunto(id)}/anexos/${encodeURIComponent(anexoId)}/descartar`, {}),
  urlDoAnexo: (id: string, anexoId: string) => `/api${assunto(id)}/anexos/${encodeURIComponent(anexoId)}`,
  /** A pergunta ao lado: a resposta volta aqui e não entra no fio. Demora o que a bifurcada demorar (até 3 min). */
  perguntarAoLado: (id: string, pergunta: string) => pedir<ResultadoAoLado>(`${assunto(id)}/pergunta-ao-lado`, { pergunta }),
  interromper: (id: string) => pedir<Ok>(`${assunto(id)}/interromper`, {}),
  /** "Não precisa mais": pede ao Claude Code da sessão para parar uma tarefa em segundo plano. */
  pararTarefa: (id: string, tarefaId: string) => pedir<ResultadoAcao>(`${assunto(id)}/tarefas-em-segundo-plano/${encodeURIComponent(tarefaId)}/parar`, {}),
  responderPermissao: (id: string, pedidoId: string, aprovar: boolean) => pedir<Ok>(`${assunto(id)}/permissoes/${encodeURIComponent(pedidoId)}`, { aprovar }),
  trocarConta: (id: string, contaId: string) => pedir<ResultadoAcao>(`${assunto(id)}/trocar-conta`, { contaId }),
  /** "Esperar até HH:MM": só registra que a pessoa decidiu esperar o limite da conta voltar; `false` desfaz. */
  esperarLimite: (id: string, esperar: boolean) => pedir<ResultadoAcao>(`${assunto(id)}/limite/esperar`, { esperar }),
  /**
   * Acordar quando a espera termina: a pessoa arma a acordada de uma espera, cancela (`chave`; `aviso` dispensa o "o
   * Quadro não acordou") e liga ou desliga no assunto. A mensagem que o Quadro manda é de texto fixo.
   */
  armarAcordada: (id: string, p: { tipo: 'ci' | 'revisao'; repo: string; numero: number } | { tipo: 'janela' } | { tipo: 'horario'; hora: string }) => pedir<ResultadoAcao>(`${assunto(id)}/acordar`, p),
  desarmarAcordada: (id: string, chave: string) => pedir<ResultadoAcao>(`${assunto(id)}/acordar/desarmar`, { chave }),
  ligarAcordar: (id: string, ligado: boolean) => pedir<ResultadoAcao>(`${assunto(id)}/acordar/ligar`, { ligado }),
  /** O modelo, o esforço e o modo da sessão, cada um só se vier; `null` no modelo e no esforço volta ao padrão da conta. */
  configurarSessao: (id: string, c: { modelo?: string | null; modo?: ModoPermissao; esforco?: Esforco | null }) => pedir<Ok>(`${assunto(id)}/sessao`, c),
  encerrarSessao: (id: string) => pedir<ResultadoAcao>(`${assunto(id)}/encerrar`, {}),
  /** "Promover a escrever": o plano só confere e descreve; `promover` é a confirmação. */
  planoPromocao: (id: string) => pedir<PlanoPromocao>(`${assunto(id)}/promover/plano`, {}),
  promover: (id: string, assinatura: string) => pedir<ResultadoPromocao>(`${assunto(id)}/promover`, { assinatura }),
  novoCapitulo: (id: string) => pedir<Ok>(`${assunto(id)}/capitulos`, {}),
  // Terminal do cartão: roda no servidor da máquina do assunto (pelo repasse, quando é de outra).
  abrirTerminal: (id: string, cols: number, rows: number) => pedir<ResultadoAcao>(`${assunto(id)}/terminal`, { cols, rows }),
  entradaTerminal: (id: string, dados: string) => pedir<Ok>(`${assunto(id)}/terminal/entrada`, { dados }),
  tamanhoTerminal: (id: string, cols: number, rows: number) => pedir<Ok>(`${assunto(id)}/terminal/tamanho`, { cols, rows }),
  encerrarTerminal: (id: string) => pedir<ResultadoAcao>(`${assunto(id)}/terminal/encerrar`, {}),
  /** A saída do terminal (SSE). `desde`: o último pedaço que a tela já tem. */
  saidaDoTerminal: (id: string, desde: string | null) => abrirFluxo(`/api${assunto(id)}/terminal/saida${desde ? `?desde=${encodeURIComponent(desde)}` : ''}`),
  // "Rodar no terminal": o terminal de comandos do assunto. O servidor escreve o comando na linha do shell, sem Enter;
  // o Enter vai pelas teclas da pessoa (`entradaComandos`). O terminal de comandos (até 4 por assunto). O número do
  // terminal (`t`) só vai no pedido do segundo em diante.
  escreverComando: (id: string, comando: string, cols: number, rows: number, t = 1) => pedir<ResultadoAcao>(`${assunto(id)}/comandos/terminal`, { comando, cols, rows, ...numeroDoTerminal(t) }),
  /** Abre um terminal de comandos sem escrever nada nele; sem `t`, o próximo número livre do assunto (vem em `terminal`). */
  abrirComandos: (id: string, cols: number, rows: number, t?: number) => pedir<ResultadoAcao>(`${assunto(id)}/comandos/terminal/abrir`, { cols, rows, ...(t ? { t } : {}) }),
  entradaComandos: (id: string, dados: string, t = 1) => pedir<Ok>(`${assunto(id)}/comandos/terminal/entrada`, { dados, ...numeroDoTerminal(t) }),
  tamanhoComandos: (id: string, cols: number, rows: number, t = 1) => pedir<Ok>(`${assunto(id)}/comandos/terminal/tamanho`, { cols, rows, ...numeroDoTerminal(t) }),
  /** Fecha o terminal `t`. Com um programa rodando na frente, a resposta vem com `confirmar`; `forcar` fecha assim mesmo. */
  encerrarComandos: (id: string, t = 1, forcar = false) => pedir<ResultadoAcao>(`${assunto(id)}/comandos/terminal/encerrar`, { ...numeroDoTerminal(t), ...(forcar ? { forcar: true } : {}) }),
  saidaDosComandos: (id: string, desde: string | null, t = 1) => {
    const consulta = [t !== 1 ? `t=${t}` : '', desde ? `desde=${encodeURIComponent(desde)}` : ''].filter(Boolean).join('&');
    return abrirFluxo(`/api${assunto(id)}/comandos/terminal/saida${consulta ? `?${consulta}` : ''}`);
  },
  tituloCapitulo: (id: string, indice: number, titulo: string) => pedir<Ok>(`${assunto(id)}/capitulos/${indice}/titulo`, { titulo }),
  // Outras máquinas
  maquinas: () => pedir<MaquinaInfo[]>('/maquinas'),
  parear: (p: { host: string; soquete: string; codigo: string }) => pedir<ResultadoAcao>('/maquinas', p),
  esquecerMaquina: (id: string) => pedir<ResultadoAcao>(`/maquinas/${encodeURIComponent(id)}/esquecer`, {}),
  /** O código de pareamento desta máquina (é ela quem dá o token). */
  codigoDePareamento: () => pedir<{ codigo: string; expiraEm: number; soquete: string | null }>('/maquinas/codigo', {}),
  /**
   * Quem coordena a passagem é sempre o servidor local, mesmo quando o assunto sai de outra máquina. `visto`: a assinatura
   * da lista que a pessoa conferiu.
   */
  passar: (id: string, para: string, contaDestino: string, visto?: string) => {
    const p = partirId(id);
    return pedir<ResultadoAcao>('/passar', { id: p.id, de: p.maquina ?? LOCAL, para, contaDestino, ...(visto ? { visto } : {}) });
  },
  conferirPassagem: (id: string, de: string, para: string) => pedir<ResultadoAcao>('/passar/conferir', { id: partirId(id).id, de, para }),
  // A versão e "Atualizar" de outra máquina vão pelo repasse: quem roda é o servidor de lá.
  versao: (maquina: string | null, buscar = false) => pedir<VersaoDoQuadro>(`${naMaquina(maquina)}/versao${buscar ? '?buscar=1' : ''}`),
  atualizarQuadro: (maquina: string | null) => pedir<ResultadoAcao>(`${naMaquina(maquina)}/versao/atualizar`, {}),
  avisos: (desde = 0) => pedir<ListaAvisos>(`/avisos?desde=${desde}`),
};

export type EventoServidor = 'quadro' | 'assunto' | 'issues' | 'fio' | 'aviso';
export type { AvisoFio };
type Ouvinte = (evento: EventoServidor, dados: unknown) => void;

function ligar(url: string, aoReceber: Ouvinte): FonteDeEventos {
  const fonte = abrirFluxo(url);
  for (const evento of ['quadro', 'assunto', 'issues', 'fio', 'aviso'] as const) {
    fonte.addEventListener(evento, (e) => {
      let dados: unknown = null;
      try {
        dados = JSON.parse(e.data);
      } catch {
        // evento sem dados
      }
      aoReceber(evento, dados);
    });
  }
  return fonte;
}

/** Quem escuta os eventos também recebe os da máquina do assunto aberto (`observarMaquina`). */
const ouvintes = new Set<Ouvinte>();
let observada: { maquina: string; fonte: { fechar(): void } } | null = null;

/** Escuta os eventos do servidor (SSE). A ligação que cai volta sozinha (comum/fluxo.ts). */
export function ouvirEventos(aoReceber: Ouvinte): () => void {
  const fonte = ligar('/api/eventos', aoReceber);
  // Fechada de vez: o servidor recusou. Uma pergunta só diz se foi a sessão que acabou (aí a página vai para a entrada).
  fonte.onerror = () => void (fonte.readyState === 2 && pedir('/saude').catch(() => {}));
  ouvintes.add(aoReceber);
  return () => {
    ouvintes.delete(aoReceber);
    fonte.close();
  };
}

/**
 * O assunto aberto é de outra máquina: os eventos ao vivo dele (o fio e o estado) vêm do servidor de lá,
 * pelo repasse, e chegam aos mesmos ouvintes com o id que o quadro usa. O quadro inteiro continua vindo
 * só do servidor local.
 */
export function observarMaquina(maquina: string | null): void {
  if ((observada?.maquina ?? null) === maquina) return;
  observada?.fonte.fechar();
  observada = null;
  if (!maquina) return;
  const avisar = (evento: EventoServidor, dados: unknown) => {
    for (const fn of [...ouvintes]) fn(evento, dados);
  };
  // O repasse responde 502 com a máquina fora do ar, e aí a fonte fecha de vez: ela é recriada com
  // espera, e ao voltar o painel relê o assunto aberto (o `assunto` sem id recarrega o que está na tela).
  const fonte = manterFonte({
    criar: () =>
      ligar(`/api/m/${encodeURIComponent(maquina)}/eventos`, (evento, dados) => {
        if (evento !== 'assunto' && evento !== 'fio') return;
        const id = (dados as { id?: unknown } | null)?.id;
        avisar(evento, typeof id === 'string' ? { ...(dados as object), id: idGlobal(maquina, id) } : dados);
      }),
    aoReabrir: () => avisar('assunto', { id: null }),
  });
  observada = { maquina, fonte };
}
