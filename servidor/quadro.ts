import type { Assunto, ContaComUso, EstadoCartao, MedidaAssunto, Quadro, RefPr, RepoRef, StatusPr } from '../compartilhado/tipos.ts';
import { motivoDaPerguntaRegistrada, type MotivoDoDono } from '../compartilhado/precisa.ts';
import type { PerguntaAberta } from '../compartilhado/abasDaConversa.ts';
import { lerLimiteGravado, limiteDoCorte, limitePedeODono, motivoDoLimite, textoDoLimite } from '../compartilhado/limiteDaConta.ts';
import { escolherElo, issueDaBranch, urlDaIssue } from '../compartilhado/elo.ts';
import type { CiDoPr } from '../compartilhado/ci.ts';
import { acordadaNaTela, comecaComoMensagemDoQuadro, lerAcordarGravado, motivoDoNaoAcordou, PREFIXO_DO_QUADRO, type RegrasDeAcordar } from '../compartilhado/acordar.ts';
import { fimDoLimite } from '../compartilhado/limiteDaConta.ts';
import { montarEsperas, type EsperaDaSessao } from '../compartilhado/esperas.ts';
import { corValida } from '../compartilhado/cores.ts';
import { fraseDaInterrupcao, pedeRetomar, type MotivoDaInterrupcao } from '../compartilhado/interrompida.ts';
import { MOTIVO_ENCERRADA, MOTIVO_REINICIO, MOTIVO_TETO, retomadaPorFora } from './sessoes/interrompidas.ts';
import type { EstadoAssunto } from './estado.ts';
import { JANELA_ATIVA_MS, type ProcessoClaude } from './processos.ts';
import type { RepoInfo } from './repositorio.ts';
import { nomeDaPastaDeProjeto } from './retomada.ts';
import { encurtar } from './texto.ts';
import { FIM_DA_VEZ, origemDe, tituloDe, type ResumoSessao, type UltimoEvento } from './transcricao.ts';

export type EntradaQuadro = {
  sessoes: ResumoSessao[];
  estado: Readonly<Record<string, EstadoAssunto>>;
  contas: ContaComUso[];
  repoDe: (cwd: string | null) => RepoInfo;
  processos: ProcessoClaude[];
  statusPr: (r: RefPr) => StatusPr | undefined;
  agora: number;
  /**
   * `headless`: mostrar as sessões sem tela (`claude -p`). `dias`: esconder o que não tem atividade há mais dias (null
   * mostra tudo).
   * `arquivadas`: mostrar as conversas arquivadas no app do Claude (sem ele, ficam escondidas).
   */
  filtros: { headless: boolean; dias: number | null; arquivadas?: boolean };
  /** O app do Claude diz que a conversa desta sessão está arquivada (`appClaude.ts`). Sem isto, nenhuma está. */
  arquivada?: (id: string) => boolean;
  simular: boolean;
  maquina: string;
  varredura: { total: number; lidos: number; concluida: boolean };
  /** Sessões do Quadro vivas neste servidor: o estado exato, as aprovações pendentes e a última coisa que aconteceu. */
  vivas?: (id: string) => { estado: 'trabalhando' | 'esperando' | 'aguardando-mensagem'; aprovacoes: number; agora: string | null; emTurno?: boolean; segundoPlano?: { descricao: string; desde: string }[]; precisa?: MotivoDoDono[]; esperas?: readonly EsperaDaSessao[] } | undefined;
  /** O total medido de cada assunto (`medida.ts`). */
  medida?: (id: string) => MedidaAssunto | null;
  /**
   * Acordar quando a espera termina: as regras desta máquina como foram lidas por último, por que estão desligadas (quando
   * não foi escolha da pessoa) e o dia de hoje no fuso das regras. Sem isto, nenhum assunto ganha `acordar`.
   */
  acordar?: { regras: RegrasDeAcordar; motivo: string | null; dia: string };
};

export type AssuntoInterno = {
  assunto: Assunto;
  /** A cópia mais nova da transcrição; null no assunto pendente. */
  principal: ResumoSessao | null;
  copias: ResumoSessao[];
  salvo: EstadoAssunto;
  fechado: boolean;
  /** Por que não aparece no quadro (além de fechado). */
  oculto: 'headless' | 'vazia' | 'antiga' | 'arquivada' | null;
  /** PRs do próprio assunto (sem as filhas). */
  prs: RefPr[];
};

const DIA_MS = 24 * 3_600_000;

/** Só com motivo o campo vai: `esperando` sem motivo (servidor que não sabe dizer) fica como antes. */
const motivos = (m: MotivoDoDono[]): Pick<Assunto, 'precisa'> => (m.length ? { precisa: m } : {});

/** Sem gravar nada por mais tempo que isto, uma ação "em andamento" deve estar é esperando a pessoa (uma permissão, por exemplo). */
const JANELA_TAREFA_LONGA_MS = 60 * 60 * 1000;

/**
 * O estado do cartão de uma conversa de fora do Quadro é aproximado: sai da data da transcrição, dos processos e do último
 * evento. Uma suíte de testes longa ou um subagente passam minutos sem gravar nada na transcrição: com o processo vivo e a
 * vez ainda aberta (pedido sem resposta ou ação sem fim de vez), a conversa continua "trabalhando".
 */
type VivaNoQuadro = ReturnType<NonNullable<EntradaQuadro['vivas']>>;

/**
 * A sessão viva parada entre turnos esperando tarefa em segundo plano: o cartão mostra a espera. Sem sessão viva e com
 * tarefas que morreram com ela esperando o aviso, o "agora" do cartão diz isso no lugar da última frase. A sessão que
 * continuou por fora do Quadro (`ultimos`, das cópias da transcrição, com um turno terminado depois do aviso) já seguiu
 * sem ele: nem a faixa, nem o rótulo, nem o "Espera você".
 */
function esperaDoSegundoPlano(viva: VivaNoQuadro, salvo: EstadoAssunto, ultimos: UltimoEvento[]): Pick<Assunto, 'segundoPlano'> | Pick<Assunto, 'agora' | 'interrompida'> | Record<string, never> {
  const sp = viva?.segundoPlano;
  if (viva && sp?.length && !viva.emTurno && viva.aprovacoes === 0) return { segundoPlano: { n: sp.length, descricao: sp[0]!.descricao, desde: sp[0]!.desde } };
  const int = viva ? undefined : salvo.sdk?.avisoInterrompidas;
  if (!int?.tarefas.length || retomadaPorFora(int, ultimos)) return {};
  const n = int.tarefas.length;
  const motivo = int.motivo ? int.motivo[0]!.toUpperCase() + int.motivo.slice(1) : 'A sessão saiu';
  return {
    agora: `${motivo}: ${n === 1 ? '1 tarefa em segundo plano foi interrompida' : `${n} tarefas em segundo plano foram interrompidas`}. A próxima mensagem avisa a sessão.`,
    interrompida: { motivo: codigoDoMotivo(int.motivo), texto: int.motivo, tarefas: [...int.tarefas], em: int.em },
  };
}

function codigoDoMotivo(m: string): MotivoDaInterrupcao {
  return m === MOTIVO_REINICIO ? 'reinicio' : m === MOTIVO_TETO ? 'teto' : m === MOTIVO_ENCERRADA ? 'encerrada' : 'outro';
}

/**
 * A interrompida pelo reinício ou pelo teto, parada e sem o claude do terminal com ela, depende da pessoa: o
 * Quadro não retoma sozinho, e o cartão passa a "esperando", com o motivo `retomar` (conta em todo "precisa de você").
 */
function interrompidaPedeODono(a: Assunto): void {
  const i = a.interrompida;
  if (!i || !pedeRetomar(i) || a.estado !== 'parada' || a.processo) return;
  a.estado = 'esperando';
  a.precisa = [...(a.precisa ?? []), { tipo: 'retomar', texto: `retomar a sessão: ${fraseDaInterrupcao(i)}`, desde: i.em }];
}

/**
 * O limite da conta na sessão do Quadro (`compartilhado/limiteDaConta.ts`). O turno cortado pelo limite (gravado em
 * `sdk.semLimite`) põe o assunto em "Precisa de você", com o motivo `limite`, até a pessoa trocar de conta, mandar
 * mensagem ou clicar "Esperar até" (aí o cartão só diz a espera, e volta a pedir quando a janela zera). Com o turno
 * andando, nada.
 */
function limiteDoAssunto(i: AssuntoInterno, e: EntradaQuadro): void {
  const a = i.assunto;
  const sdk = i.salvo.sdk;
  if (!sdk || i.fechado || e.vivas?.(a.id)?.emTurno) return;
  const contaId = i.salvo.contaAtual ?? a.contaId;
  const conta = e.contas.find((c) => c.id === contaId);
  // Na conta API não há janela de assinatura (o teto dela é o do mês, `avisoDeTeto`).
  if (!conta || conta.api) return;
  const gravado = lerLimiteGravado(sdk.semLimite);
  const limite = gravado ? limiteDoCorte(gravado, { contaAtual: contaId, nome: conta.nome, agora: e.agora }) : null;
  if (!limite) return;
  a.limite = limite;
  if (limitePedeODono(limite)) {
    if (a.estado !== 'trabalhando') a.estado = 'esperando';
    a.precisa = [...(a.precisa ?? []), motivoDoLimite(limite, e.agora)];
  } else if (limite.fase === 'cortado') a.agora = textoDoLimite(limite, e.agora);
}

/**
 * O acordar do assunto (`compartilhado/acordar.ts`): só na sessão que o Quadro abriu, em conta de assinatura. As acordadas
 * que a pessoa armou vão para a tela, e a espera que terminou sem o Quadro acordar (`acordar.precisa`, um texto fixo do
 * Quadro) põe o assunto em "Precisa de você" até a próxima mensagem da pessoa.
 */
function acordarDoAssunto(i: AssuntoInterno, e: EntradaQuadro): void {
  const a = i.assunto;
  const sdk = i.salvo.sdk;
  if (!sdk || i.fechado) return;
  const g = lerAcordarGravado(i.salvo.acordar);
  if (g.precisa && !e.vivas?.(a.id)?.emTurno) {
    if (a.estado !== 'trabalhando') a.estado = 'esperando';
    a.precisa = [...(a.precisa ?? []), motivoDoNaoAcordou(g.precisa)];
  }
  const cfg = e.acordar;
  const conta = e.contas.find((c) => c.id === (i.salvo.contaAtual ?? a.contaId));
  if (!cfg || conta?.api) return;
  // Desligado nas regras e sem nada da pessoa neste assunto: a tela não mostra nada.
  if (!cfg.regras.ligado && !g.armadas?.length && !g.desligado) return;
  const corte = lerLimiteGravado(sdk.semLimite);
  const fim = corte ? fimDoLimite(corte) : null;
  a.acordar = {
    ligado: cfg.regras.ligado && !g.desligado,
    ...(g.desligado ? { desligadoAqui: true as const } : {}),
    ...(!cfg.regras.ligado && cfg.motivo ? { motivo: cfg.motivo } : {}),
    armadas: (g.armadas ?? []).map((x) => acordadaNaTela(x, fim === null ? null : new Date(fim).toISOString())),
    hoje: g.dia === cfg.dia ? (g.n ?? 0) : 0,
    teto: cfg.regras.tetoPorDia,
    correcoesMax: cfg.regras.correcoesMax,
  };
}

const PR_ABERTO: ReadonlySet<string> = new Set(['rascunho', 'aberto', 'aprovado']);

/**
 * As esperas do assunto (`compartilhado/esperas.ts`): os PRs abertos dele (sem os das filhas, que têm o cartão delas),
 * com os checks do commit da ponta e a revisão, e a lista do que ele espera. Só leitura: nada muda o estado nem o
 * "Precisa de você" (o CI vermelho aparece, e não pede a pessoa sozinho). O assunto que passou para outra máquina não
 * leva nada: quem diz é o cartão de lá.
 */
function esperasDoAssunto(i: AssuntoInterno, e: EntradaQuadro): void {
  const a = i.assunto;
  if (i.fechado || i.salvo.passado || i.salvo.passando) return;
  const ci: CiDoPr[] = [];
  for (const p of i.prs) {
    const s = e.statusPr(p);
    if (!s || !PR_ABERTO.has(s.situacao)) continue;
    ci.push({
      repo: p.repo,
      numero: p.numero,
      url: p.url,
      checks: s.checks,
      contagem: s.ci?.contagem ?? null,
      ...(s.ci?.cortada ? { cortada: true as const } : {}),
      desde: s.ci?.desde ?? null,
      ate: s.ci?.ate ?? null,
      commit: s.ponta,
      rascunho: s.situacao === 'rascunho',
      revisao: s.revisao ?? null,
      revisaoDesde: s.revisaoDesde ?? null,
    });
  }
  if (ci.length) a.ci = ci;
  // O horário que a pessoa marcou para acordar a sessão também é uma espera, com hora para acabar.
  const horario = a.acordar?.ligado ? a.acordar.armadas.find((x) => x.tipo === 'horario') : undefined;
  // As esperas que a sessão do Quadro registrou (bloco `espera`): da sessão viva, entre turnos, ou do resumo da
  // transcrição da sessão parada. Só aparecem: nada acorda por elas sem o clique da pessoa.
  const viva = e.vivas?.(a.id);
  const registradas = !i.salvo.sdk ? [] : viva ? (viva.emTurno ? [] : (viva.esperas ?? [])) : (i.principal?.esperas ?? []);
  const esperas = montarEsperas({ precisa: a.precisa, aprovacoes: a.aprovacoes, limite: a.limite, segundoPlano: a.segundoPlano, ci, ...(horario?.quando ? { horario: { quando: horario.quando, desde: horario.armadaEm } } : {}), ...(registradas.length ? { registradas } : {}) });
  if (esperas.length) a.esperas = esperas;
}

type UltimoNoCartao = { tipo: 'usuario' | 'claude' | 'acao' | null; stop: string | null; texto?: string; pergunta?: { texto: string } | null };
/** `perguntas`: as que a sessão registrou e ainda esperam a pessoa. */
type SessaoNoCartao = { mtimeMs: number; temProcesso: boolean; headless: boolean; ultimo?: UltimoNoCartao; perguntas?: readonly PerguntaAberta[] };

const vezAberta = (u: UltimoNoCartao | undefined): boolean => u !== undefined && (u.tipo === 'usuario' || u.tipo === 'acao') && !FIM_DA_VEZ.has(u.stop ?? '');

/**
 * "Trabalhando" só com prova de atividade: o turno aberto com o processo vivo (até 1 h sem gravar) ou, sem o processo à
 * vista (o `ps` pode não ter respondido), o turno aberto com a transcrição andando agora. A data do arquivo sozinha não
 * prova nada: o turno que fechou há 30 s não trabalha, e o `claude -p` vivo e parado há horas também não.
 */
export function estadoDoCartao(s: SessaoNoCartao, agora: number): EstadoCartao {
  const aberta = vezAberta(s.ultimo);
  if (!s.temProcesso) return aberta && agora - s.mtimeMs < JANELA_ATIVA_MS ? 'trabalhando' : 'parada';
  if (aberta) return agora - s.mtimeMs < JANELA_TAREFA_LONGA_MS ? 'trabalhando' : 'esperando';
  // A vez acabou: só precisa da pessoa se a última mensagem do Claude terminou perguntando ou se a sessão
  // registrou uma pergunta que ela ainda não respondeu.
  return (s.ultimo?.tipo === 'claude' && s.ultimo.pergunta) || s.perguntas?.length ? 'esperando' : 'aguardando-mensagem';
}

/** Por que a sessão de fora do Quadro (terminal, app) precisa da pessoa, quando `estadoDoCartao` diz `esperando`. */
function precisaDoTerminal(s: SessaoNoCartao, em: string | null): MotivoDoDono[] {
  const u = s.ultimo;
  if (vezAberta(u) && s.headless) return [{ tipo: 'permissao', texto: `conferir a sessão sem tela (o processo segue vivo, mas não grava nada há mais de 1 h${u?.texto ? ` desde ${u.texto}` : ''})`, desde: em }];
  if (vezAberta(u)) return [{ tipo: 'permissao', texto: `responder no terminal (parado há mais de 1 h${u?.texto ? ` em ${u.texto}` : ''}; talvez um pedido de permissão)`, desde: em }];
  // A pergunta registrada traz as opções: com ela, a pergunta lida do fim do texto (a mesma, em geral) não entra.
  if (s.perguntas?.length) return s.perguntas.map(motivoDaPerguntaRegistrada);
  if (u?.pergunta) return [{ tipo: 'pergunta', texto: u.pergunta.texto, desde: em }];
  return [];
}

/** Processo vivo, vez em andamento ou alguma coisa esperando a pessoa (um pedido de permissão, por exemplo): isto não some por estar arquivado. */
const emAndamento = (a: Assunto): boolean => a.processo || a.estado !== 'parada' || a.aprovacoes > 0;

function maisNova(a: ResumoSessao, b: ResumoSessao): ResumoSessao {
  if (a.mtimeMs !== b.mtimeMs) return a.mtimeMs > b.mtimeMs ? a : b;
  return a.tamanho >= b.tamanho ? a : b;
}

/**
 * A cópia que o quadro mostra: a mais nova. Só entre cópias iguais (logo depois de "Continuar em outra
 * conta" ou de "Promover a escrever") vale a conta registrada na troca e, dentro dela, a pasta de projeto
 * da pasta em que a sessão do Quadro roda; se a sessão foi retomada à mão em outro lugar, a cópia de lá é
 * a mais nova e é ela que aparece.
 */
function escolherPrincipal(copias: ResumoSessao[], contaAtual: string | undefined, pastaDoVinculo: string | null): ResumoSessao {
  const nova = copias.reduce((a, b) => maisNova(a, b));
  // A cópia guarda a data até o milissegundo: abaixo disso a diferença não diz qual é a mais nova.
  const iguais = copias.filter((c) => Math.abs(c.mtimeMs - nova.mtimeMs) < 1 && c.tamanho === nova.tamanho);
  const pontos = (c: ResumoSessao) => (contaAtual && c.contaId === contaAtual ? 2 : 0) + (pastaDoVinculo && c.pastaProjeto === pastaDoVinculo ? 1 : 0);
  return iguais.reduce((a, b) => (pontos(b) > pontos(a) ? b : a), nova);
}

function textoDoAgora(r: ResumoSessao): string {
  if (!r.ultimo.tipo || !r.ultimo.texto) return 'Sem mensagens ainda';
  // A acordada do Quadro não é fala da pessoa: o cartão diz quem falou.
  if (r.ultimo.tipo === 'usuario' && comecaComoMensagemDoQuadro(r.ultimo.texto)) return `Quadro: ${r.ultimo.texto.slice(PREFIXO_DO_QUADRO.length)}`;
  return r.ultimo.tipo === 'usuario' ? `Você: ${r.ultimo.texto}` : r.ultimo.texto;
}

function refDoRepo(info: RepoInfo): RepoRef {
  return { chave: info.chave, nome: info.nome, dono: info.dono, raiz: info.raiz };
}

/** A sessão mais recente de cada pasta: é a ela que se atribui um processo sem id na linha de comando. */
export function maisRecentePorCwd(sessoes: ResumoSessao[]): Map<string, string> {
  const melhor = new Map<string, ResumoSessao>();
  for (const s of sessoes) {
    if (!s.cwd) continue;
    const atual = melhor.get(s.cwd);
    if (!atual || maisNova(atual, s) === s) melhor.set(s.cwd, s);
  }
  return new Map([...melhor].map(([cwd, s]) => [cwd, s.sessionId]));
}

/** Todos os assuntos, inclusive os fechados e os ocultos (o painel abre qualquer um). */
export function montarAssuntos(e: EntradaQuadro): Map<string, AssuntoInterno> {
  const grupos = new Map<string, { principal: ResumoSessao; copias: ResumoSessao[] }>();
  for (const s of e.sessoes) {
    const g = grupos.get(s.sessionId);
    if (!g) grupos.set(s.sessionId, { principal: s, copias: [s] });
    else g.copias.push(s);
  }
  for (const [id, g] of grupos) {
    const sdk = e.estado[id]?.sdk;
    g.principal = escolherPrincipal(g.copias, e.estado[id]?.contaAtual, sdk ? nomeDaPastaDeProjeto(sdk.cwd) : null);
  }

  const recentes = maisRecentePorCwd([...grupos.values()].map((g) => g.principal));
  const comProcesso = new Set<string>();
  for (const p of e.processos) {
    if (p.sessionId && grupos.has(p.sessionId)) comProcesso.add(p.sessionId);
    else if (!p.sessionId && p.cwd) {
      const id = recentes.get(p.cwd);
      if (id) comProcesso.add(id);
    }
  }

  const limite = e.filtros.dias === null ? null : e.agora - e.filtros.dias * DIA_MS;
  const internos = new Map<string, AssuntoInterno>();

  for (const [id, g] of grupos) {
    const r = g.principal;
    const salvo = e.estado[id] ?? {};
    // Sessão aberta pelo Quadro: quem escreve nela é a pessoa, mesmo com o pedido chegando pelo SDK.
    const origem = salvo.sdk && origemDe(r) === 'headless' ? 'interativa' : origemDe(r);
    const temProcesso = comProcesso.has(id);
    const contasDoAssunto = [...new Set(g.copias.map((c) => c.contaId))];
    // Assunto que veio de outra máquina: a transcrição ainda fala da pasta de lá; aqui vale a pasta do vínculo.
    const deFora = salvo.sdk && salvo.passagens?.length ? salvo.sdk : null;
    // Filha promovida: até a sessão rodar no worktree novo, a transcrição ainda fala da pasta do pai.
    const promovida = !deFora && salvo.sdk && salvo.promocao && r.cwd !== salvo.sdk.cwd ? salvo.promocao : null;
    const cwd = deFora ? deFora.cwd : promovida ? promovida.cwd : r.cwd;
    const repo = e.repoDe(cwd);
    const ultimaAtividade = r.ultimaData ? Date.parse(r.ultimaData) : r.mtimeMs;
    const viva = salvo.sdk ? e.vivas?.(id) : undefined;
    const aproximado = estadoDoCartao({ mtimeMs: r.mtimeMs, temProcesso, headless: origem === 'headless', ultimo: r.ultimo, perguntas: r.perguntas }, e.agora);
    // A sessão do Quadro que fechou (por ociosidade, ou porque o servidor reiniciou) com uma pergunta registrada sem
    // resposta continua precisando da pessoa: o cartão não volta a "parada" enquanto ela não responde.
    const perguntasDaParada = salvo.sdk && !viva && !temProcesso ? (r.perguntas ?? []) : [];
    internos.set(id, {
      principal: r,
      copias: g.copias,
      salvo,
      fechado: Boolean(salvo.fechadoEm),
      oculto: null,
      prs: r.prs.map((p) => ({ numero: p.numero, repo: p.repo, url: p.url })),
      assunto: {
        id,
        sessionId: id,
        titulo: salvo.titulo ?? tituloAutomatico(r, salvo),
        tituloEditado: Boolean(salvo.titulo),
        objetivo: salvo.objetivo ?? null,
        objetivoEm: salvo.objetivoEm ?? null,
        // Sessão do Quadro: o estado é exato. Sem consulta viva nem processo, está parada (a próxima mensagem a retoma).
        estado: salvo.sdk ? (viva?.estado ?? (temProcesso ? aproximado : perguntasDaParada.length ? 'esperando' : 'parada')) : aproximado,
        ...motivos(
          salvo.sdk
            ? viva
              ? (viva.precisa ?? [])
              : temProcesso
                ? aproximado === 'esperando'
                  ? precisaDoTerminal({ mtimeMs: r.mtimeMs, temProcesso, headless: false, ultimo: r.ultimo, perguntas: r.perguntas }, r.ultimo.em)
                  : []
                : perguntasDaParada.map(motivoDaPerguntaRegistrada)
            : aproximado === 'esperando'
              ? precisaDoTerminal({ mtimeMs: r.mtimeMs, temProcesso, headless: origem === 'headless', ultimo: r.ultimo, perguntas: r.perguntas }, r.ultimo.em)
              : [],
        ),
        processo: temProcesso,
        contaId: r.contaId,
        contas: contasDoAssunto,
        repo: refDoRepo(repo),
        cwd,
        branch: deFora ? (salvo.pendente?.branch ?? r.gitBranch) : promovida ? promovida.branch : r.gitBranch,
        maquina: e.maquina,
        pai: null,
        filhas: [],
        pos: salvo.pos ?? null,
        cor: corValida(salvo.cor),
        agora: viva?.agora ?? textoDoAgora(r),
        primeiraData: r.primeiraData,
        ultimaData: r.ultimaData,
        mensagens: r.mensagens,
        origem,
        prs: { total: 0, mergeados: 0 },
        artefatos: r.artefatos.length,
        antiga: limite !== null && ultimaAtividade < limite,
        quadro: Boolean(salvo.sdk),
        aprovacoes: viva?.aprovacoes ?? 0,
        ...(salvo.sdk?.leitura ? { leitura: true } : {}),
        ...esperaDoSegundoPlano(viva, salvo, g.copias.map((c) => c.ultimo)),
      },
    });
  }

  // Assuntos criados pelo quadro cuja sessão ainda não gravou transcrição.
  for (const [id, salvo] of Object.entries(e.estado)) {
    if (!salvo.pendente || internos.has(id)) continue;
    const p = salvo.pendente;
    const viva = salvo.sdk ? e.vivas?.(id) : undefined;
    const info = e.repoDe(p.cwd);
    const [dono, nome] = p.repo.split('/');
    const repo: RepoRef = info.dono || info.raiz ? refDoRepo(info) : { chave: p.repo, nome: nome ?? p.repo, dono: dono ?? null, raiz: info.raiz };
    internos.set(id, {
      principal: null,
      copias: [],
      salvo,
      fechado: Boolean(salvo.fechadoEm),
      oculto: null,
      prs: [],
      assunto: {
        id,
        sessionId: id,
        titulo: salvo.titulo ?? (salvo.origem ? `Issue #${salvo.origem.numero}` : salvo.objetivo ? encurtar(salvo.objetivo, 70) : salvo.pai ? 'Nova filha' : 'Novo assunto'),
        tituloEditado: Boolean(salvo.titulo),
        objetivo: salvo.objetivo ?? null,
        objetivoEm: salvo.objetivoEm ?? null,
        estado: viva?.estado ?? (salvo.sdk ? 'parada' : 'aguardando'),
        ...motivos(viva?.precisa ?? []),
        processo: false,
        contaId: salvo.contaAtual ?? p.contaId,
        contas: [],
        repo,
        cwd: p.cwd,
        branch: p.branch || null,
        maquina: e.maquina,
        pai: null,
        filhas: [],
        pos: salvo.pos ?? null,
        cor: corValida(salvo.cor),
        agora: viva?.agora ?? (salvo.sdk ? 'A sessão ainda não respondeu' : 'Aguardando a sessão começar no Terminal'),
        primeiraData: p.criadoEm,
        ultimaData: p.criadoEm,
        mensagens: 0,
        origem: 'pendente',
        prs: { total: 0, mergeados: 0 },
        artefatos: 0,
        antiga: false,
        quadro: Boolean(salvo.sdk),
        aprovacoes: viva?.aprovacoes ?? 0,
        ...(salvo.sdk?.leitura ? { leitura: true } : {}),
        ...esperaDoSegundoPlano(viva, salvo, []),
      },
    });
  }

  // Passagem entre máquinas: quem passou mostra o assunto como da outra máquina, parado e só para leitura.
  for (const i of internos.values()) {
    const s = i.salvo;
    const a = i.assunto;
    if (s.passado) {
      a.passagem = { situacao: 'passado', maquina: s.passado.maquina, em: s.passado.em };
      a.maquina = s.passado.maquina;
      a.estado = 'parada';
      delete a.precisa;
      a.agora = `Continuou na máquina ${s.passado.maquina}`;
    } else if (s.passando) {
      a.passagem = { situacao: 'passando', maquina: s.passando.maquina, em: s.passando.em };
      a.estado = 'parada';
      delete a.precisa;
      a.agora = `Passagem para a máquina ${s.passando.maquina} em andamento: confira a passagem`;
    } else if (s.chegando) {
      a.passagem = { situacao: 'chegando', maquina: s.chegando.de, em: s.chegando.em };
      a.agora = `Chegou da máquina ${s.chegando.de}: esperando a confirmação da origem`;
    }
    // Passou (ou está passando) para outra máquina: quem retoma é a de lá.
    if (s.passado || s.passando) delete a.interrompida;
    else {
      interrompidaPedeODono(a);
      limiteDoAssunto(i, e);
      acordarDoAssunto(i, e);
    }
  }

  // Pai e filhas. Pai fechado ou que não existe: a filha aparece como raiz.
  for (const [id, i] of internos) {
    if (i.fechado) continue;
    const pai = i.salvo.pai;
    const alvo = pai ? internos.get(pai) : undefined;
    if (!pai || !alvo || alvo.fechado || pai === id) continue;
    let ciclo = false;
    for (let x: string | undefined = pai, passos = 0; x; x = internos.get(x)?.salvo.pai, passos += 1) {
      if (x === id || passos > internos.size) {
        ciclo = true;
        break;
      }
    }
    if (ciclo) continue;
    i.assunto.pai = pai;
    alvo.assunto.filhas.push(id);
  }

  // A cor é da família: as filhas mostram a do assunto raiz (a raiz nunca é trocada aqui).
  for (const i of internos.values()) {
    let raiz = i;
    for (let passos = 0; raiz.assunto.pai && passos < internos.size; passos += 1) raiz = internos.get(raiz.assunto.pai) ?? raiz;
    if (raiz !== i) i.assunto.cor = raiz.assunto.cor;
  }

  // PRs: cada assunto soma os das descendentes.
  const prsDaArvore = (id: string, vistos = new Set<string>()): Map<string, RefPr> => {
    const junto = new Map<string, RefPr>();
    const i = internos.get(id);
    if (!i || vistos.has(id)) return junto;
    vistos.add(id);
    for (const p of i.prs) junto.set(p.url, p);
    for (const f of i.assunto.filhas) for (const [url, p] of prsDaArvore(f, vistos)) junto.set(url, p);
    return junto;
  };
  for (const [id, i] of internos) {
    const prs = [...prsDaArvore(id).values()];
    i.assunto.prs = { total: prs.length, mergeados: prs.filter((p) => e.statusPr(p)?.situacao === 'mergeado').length };
  }

  // O elo com a issue: o que a pessoa escreveu, a origem, a branch `tipo/<n>-nome` e os PRs, nessa ordem.
  for (const i of internos.values()) {
    const a = i.assunto;
    const doGithub = /^[\w.-]+\/[\w.-]+$/.test(a.repo.chave);
    const n = doGithub ? issueDaBranch(a.branch) : null;
    const doPr = i.prs.flatMap((p) => e.statusPr(p)?.issues ?? [])[0];
    const elo = escolherElo({
      manual: Object.hasOwn(i.salvo, 'issue') ? i.salvo.issue : undefined,
      origem: i.salvo.origem ? { repo: i.salvo.origem.repo, numero: i.salvo.origem.numero } : undefined,
      branch: n === null ? undefined : { repo: a.repo.chave, numero: n },
      pr: doPr,
    });
    if (elo) a.issue = { ...elo, url: urlDaIssue(elo) };
    const medida = e.medida?.(a.id);
    if (medida) a.medida = medida;
    // Por último, com o `precisa` e o `limite` já fechados: o que o assunto espera.
    esperasDoAssunto(i, e);
  }

  // O que some do quadro. Pela origem e pela idade, o que a pessoa tocou nunca some.
  for (const i of internos.values()) {
    const a = i.assunto;
    if (e.arquivada?.(a.id)) a.arquivada = true;
    const tocado = Boolean(i.salvo.objetivo || i.salvo.titulo || i.salvo.pos || a.cor || i.salvo.pai || i.salvo.pendente || a.filhas.length);
    if (!tocado) {
      if (a.origem === 'vazia') i.oculto = 'vazia';
      else if (a.origem === 'headless' && !e.filtros.headless) i.oculto = 'headless';
      else if (a.antiga && !a.processo && a.estado !== 'trabalhando') i.oculto = 'antiga';
    }
    // Arquivar no app do Claude é um gesto da pessoa: vale também para o que ela tocou aqui. Só fica o que está
    // rodando ou esperando por ela. Vem por último, e assim a contagem é o que o filtro "Arquivadas" traz de volta.
    if (!i.oculto && a.arquivada && !e.filtros.arquivadas && !emAndamento(a)) i.oculto = 'arquivada';
  }

  return internos;
}

/** O quadro com os assuntos à vista e as contagens do que ficou escondido; o `app` completa o que falta. */
export type QuadroBase = Omit<Quadro, 'tarefas' | 'agentes'>;

/**
 * O título de um assunto sem título dado pela pessoa. É só a regra de exibição: nada gravado muda. O assunto criado pelo
 * Quadro (`pendente`) com objetivo tem como título o objetivo. O título que o Claude Code gravou e o nome do agente
 * continuam na frente, e a sessão aberta por fora continua com a primeira mensagem dela.
 */
function tituloAutomatico(r: ResumoSessao, salvo: EstadoAssunto): string {
  if (!r.tituloCustom && !r.nomeAgente && salvo.pendente && !salvo.pai && salvo.objetivo?.trim()) return encurtar(salvo.objetivo, 80);
  return tituloDe(r);
}

export function montarQuadro(e: EntradaQuadro): QuadroBase {
  const internos = [...montarAssuntos(e).values()];
  const abertos = internos.filter((i) => !i.fechado);
  const assuntos = abertos
    .filter((i) => !i.oculto)
    .map((i) => i.assunto)
    .sort((a, b) => (a.primeiraData ?? '').localeCompare(b.primeiraData ?? '') || a.id.localeCompare(b.id));
  return {
    geradoEm: new Date(e.agora).toISOString(),
    simular: e.simular,
    maquina: e.maquina,
    contas: e.contas,
    assuntos,
    ocultos: {
      headless: abertos.filter((i) => i.oculto === 'headless').length,
      antigas: abertos.filter((i) => i.oculto === 'antiga').length,
      arquivadas: abertos.filter((i) => i.oculto === 'arquivada').length,
    },
    fechados: internos.filter((i) => i.fechado).length,
    dias: e.filtros.dias,
    varredura: e.varredura,
  };
}
