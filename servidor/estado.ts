import fs from 'node:fs/promises';
import type { Esforco, ModoPermissao, TrocaConta } from '../compartilhado/tipos.ts';
import { corValida, type CorAssunto } from '../compartilhado/cores.ts';
import { gravarAtomico } from './arquivos.ts';

/** O que a pessoa fez com um assunto. Assunto sem nada aqui é só a sessão, como veio da transcrição. */
export type EstadoAssunto = {
  objetivo?: string;
  objetivoEm?: string;
  /** Título editado pela pessoa. */
  titulo?: string;
  /** Posição salva no quadro. */
  pos?: { x: number; y: number };
  /** Cor do cartão no quadro, uma da paleta. Nas filhas vale a do assunto raiz. */
  cor?: CorAssunto;
  /** Assunto do qual este é filha. */
  pai?: string;
  /** Fechado e arquivado. */
  fechadoEm?: string;
  /** Conta em que o assunto está agora, depois de "Continuar em outra conta". */
  contaAtual?: string;
  trocas?: TrocaConta[];
  origem?: { tipo: 'issue'; repo: string; numero: number; url: string };
  /**
   * A issue que a pessoa deu ao assunto no campo "Issue". Vence a origem, a branch e o PR. null: a pessoa tirou a
   * issue, e nada a traz de volta sozinho. Sem o campo, vale o elo automático.
   */
  issue?: { repo: string; numero: number } | null;
  /** Assunto criado pelo quadro cuja sessão ainda não gravou transcrição. */
  pendente?: Pendente;
  /** Sessão aberta pelo Quadro: o vínculo que permite retomá-la depois de reiniciar o servidor. */
  sdk?: VinculoSdk;
  /** Capítulos abertos pela pessoa ("Novo capítulo"): posição na transcrição e data. */
  capitulos?: { pos: number; em: string; titulo?: string }[];
  /** Títulos de capítulo editados pela pessoa, pela posição em que o capítulo começa. */
  titulosCapitulos?: Record<string, string>;
  /** Passagem para outra máquina em andamento: gravado antes de enviar qualquer coisa. A sessão fica travada aqui. */
  passando?: { maquina: string; em: string; tentativa?: string };
  /** O assunto continuou em outra máquina: aqui ele é só para leitura. */
  passado?: { maquina: string; em: string; tentativa?: string };
  /** Chegou de outra máquina e a origem ainda não confirmou que deixou de ser dona: travado. */
  chegando?: { de: string; em: string; tentativa?: string };
  /** As passagens entre máquinas, para o fio ("Continuou na máquina X"). `tentativa` é o id sorteado por quem coordenou. */
  passagens?: { de: string; para: string; em: string; tentativa?: string }[];
  /** A filha de leitura foi promovida: ganhou `branch` e o worktree `cwd`, nascidos do commit em que o pai estava. */
  promocao?: Promocao;
  /**
   * "Promover a escrever" em andamento: gravado antes de criar a branch e apagado na mesma gravação que a promove (ou
   * quando o desfazer tira tudo). Se o servidor cai no meio, o plano seguinte acha o que ela deixou.
   */
  promovendo?: Promovendo;
  /**
   * Notas do Quadro no fio que sobrevivem à sessão (a tarefa em segundo plano que passou do teto, as que o reinício
   * interrompeu): entram no fio pela data, como as trocas de conta. Só as últimas `MAX_NOTAS`.
   */
  notas?: NotaDoFio[];
  /**
   * Acordar quando a espera termina (`compartilhado/acordar.ts`): as acordadas que a pessoa armou, a contagem do dia, a
   * chave do assunto e o aviso de que o Quadro não acordou. Quem lê confere com `lerAcordarGravado`.
   */
  acordar?: import('../compartilhado/acordar.ts').AcordarGravado;
};

export type NotaDoFio = { em: string; txt: string };
/** Quantas notas do fio ficam por assunto. */
export const MAX_NOTAS = 50;

export type Promocao = { em: string; branch: string; cwd: string; de: { cwd: string; branch: string; commit: string } };

/** O que a promoção em andamento vai criar: a branch no `commit`, o worktree `caminho` e a cópia em `destinoPasta`. */
export type Promovendo = { em: string; branch: string; caminho: string; commit: string; raiz: string; pai: string; destinoPasta: string; destinoExistia: boolean };

export type Pendente = { cwd: string; repo: string; branch: string; contaId: string; criadoEm: string };

export type VinculoSdk = {
  /** Pasta em que a sessão roda (o worktree do assunto). */
  cwd: string;
  /** Modelo escolhido pela pessoa; sem ele vale o da configuração do Claude Code da conta. */
  modelo?: string;
  /** Modelo que a sessão informou: repetido nas retomadas e na troca de conta, para o raciocínio não se perder. */
  modeloEmUso?: string;
  /**
   * Esforço escolhido pela pessoa; sem ele vale o da configuração do Claude Code da conta. Quem lê confere com
   * `ehEsforco`: o arquivo pode ter sido editado à mão ou vir de uma versão com outros níveis.
   */
  esforco?: Esforco;
  modo?: ModoPermissao;
  /**
   * A pessoa respondeu "Abrir sem a configuração do projeto" nesta conversa: a pergunta não volta. Só guarda a resposta;
   * o que a sessão lê sai sempre da lista de confiança (`servidor/confianca.ts`).
   */
  semProjeto?: boolean;
  /** A sessão já respondeu alguma vez: há o que retomar. */
  iniciada?: boolean;
  /** Filha que ainda não começou: nasce retomando esta sessão com forkSession. */
  bifurcarDe?: string;
  /** Filha que escreve: tem worktree e branch próprios. */
  proprio?: boolean;
  /** Filha de leitura: roda na pasta do pai. O worktree e a branch são dele, e ela não tem as ferramentas de escrita. */
  leitura?: boolean;
  /**
   * "Continuar aqui" (`acoes/assumir.ts`): a sessão nasceu por fora do Quadro (o app do Claude, um terminal) e a pessoa a
   * trouxe. O worktree e a branch não são do Quadro, e quem a retomava por fora pode voltar: com a marca, o Quadro relê os
   * processos antes de cada mensagem e não a passa de máquina.
   */
  assumida?: { em: string };
  /** O objetivo mudou depois da última mensagem: a próxima mensagem da pessoa o leva para a sessão (e para a transcrição). */
  objetivoPendente?: boolean;
  /** O assunto chegou de outra máquina: a próxima mensagem avisa a sessão de que a máquina e a pasta mudaram. */
  avisoChegada?: { de: string; pasta: string };
  /** A filha foi promovida: a próxima mensagem avisa a sessão de que agora escreve em outra pasta e branch. */
  avisoPromocao?: { pasta: string; branch: string };
  /**
   * As tarefas em segundo plano vivas da sessão (gravadas a cada mudança): se o servidor reinicia com elas, a volta
   * sabe quais foram interrompidas.
   */
  segundoPlano?: { id: string; descricao: string; desde: string }[];
  /** Tarefas em segundo plano que morreram com a sessão: a próxima mensagem da pessoa avisa a sessão (`motivo`: o porquê). */
  avisoInterrompidas?: { motivo: string; tarefas: string[]; em: string };
  /**
   * A versão da instrução de registro que a sessão já recebeu (`VERSAO_DA_INSTRUCAO_DE_REGISTRO`):
   * no prompt de sistema, ao nascer, ou na frente de uma mensagem da pessoa. Sem a marca, ou com uma versão anterior, a
   * próxima mensagem da pessoa leva a instrução, uma vez.
   */
  registro?: number;
  /**
   * O último turno foi cortado pelo limite da conta (`compartilhado/limiteDaConta.ts`): a conta, a janela, a hora de
   * zerar e se a pessoa clicou "Esperar até". Sai com a próxima mensagem da pessoa ou com a troca de conta. Quem lê
   * confere com `lerLimiteGravado`.
   */
  semLimite?: import('../compartilhado/limiteDaConta.ts').LimiteGravado;
};

/** O que a pessoa fez com um grupo (a área de um repositório no quadro). A chave é a do repositório (`RepoRef.chave`). */
export type EstadoGrupo = {
  /** Cor do fundo do grupo, uma da paleta. */
  cor?: CorAssunto;
};

type EstadoArquivo = { v: 1; assuntos: Record<string, EstadoAssunto>; grupos?: Record<string, EstadoGrupo> };

/** Um caminho inteiro do Linux (4096) com o prefixo `local:` ou `pasta:`. */
const CHAVE_DE_GRUPO_MAXIMA = 4200;

/**
 * Chave de um grupo do quadro: a do repositório ('dono/nome', 'local:<raiz>', 'pasta:<cwd>' ou 'sem-pasta'). O grupo
 * pode ser de outra máquina, e por isso só o formato é conferido: um texto de uma linha, com `/` ou `:` (nome solto,
 * como `__proto__`, não é chave de grupo).
 */
export function chaveDeGrupoValida(v: unknown): v is string {
  return typeof v === 'string' && v.length <= CHAVE_DE_GRUPO_MAXIMA && v.trim() !== '' && !/[\u0000-\u001f\u007f]/.test(v) && (v === 'sem-pasta' || /[/:]/.test(v));
}

/**
 * O mapa dos assuntos sem protótipo: o id vem do pedido (`/api/assuntos/constructor`, o `id` do corpo de uma rota do
 * par), e num objeto comum `assuntos['constructor']` acha a função Object e `assuntos['__proto__'] ??= {}` acha o
 * protótipo de todo objeto (e a escrita seguinte mexeria nele). Sem protótipo, os dois são ids como os outros
 * (`rotas.propriedades.test.ts` manda ids assim).
 */
function semPrototipo(d: EstadoArquivo): EstadoArquivo {
  return { ...d, assuntos: Object.assign(Object.create(null) as Record<string, EstadoAssunto>, d.assuntos) };
}

/** `grupos` editado à mão ou de outra versão: fica só o que tem chave de grupo e é um objeto. O resto do arquivo vale. */
function limparGrupos(d: EstadoArquivo): EstadoArquivo {
  const g: unknown = d.grupos;
  if (g === undefined) return d;
  const bons = g && typeof g === 'object' && !Array.isArray(g) ? Object.entries(g).filter(([chave, v]) => chaveDeGrupoValida(chave) && v && typeof v === 'object' && !Array.isArray(v)) : [];
  if (bons.length > 0) d.grupos = Object.fromEntries(bons) as Record<string, EstadoGrupo>;
  else delete d.grupos;
  return d;
}

/** Tira do fio a passagem que a chegada registrada empilhou (a última com a mesma tentativa, ou a mesma origem e hora). */
function tirarChegada(s: EstadoAssunto, para: string): void {
  const c = s.chegando;
  if (!c || !s.passagens) return;
  for (let i = s.passagens.length - 1; i >= 0; i -= 1) {
    const p = s.passagens[i]!;
    const mesma = c.tentativa ? p.tentativa === c.tentativa : p.de === c.de && p.em === c.em;
    if (mesma && p.para === para) {
      s.passagens.splice(i, 1);
      break;
    }
  }
  if (s.passagens.length === 0) delete s.passagens;
}

export class ErroEstado extends Error {}

const VERSAO = 1;

function valido(d: unknown): d is EstadoArquivo {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return false;
  const e = d as { v?: unknown; assuntos?: unknown };
  return e.v === VERSAO && !!e.assuntos && typeof e.assuntos === 'object' && !Array.isArray(e.assuntos);
}

/** Estado do quadro em `estado.json`, com gravação atômica e uma alteração de cada vez. */
export class Estado {
  private dados: EstadoArquivo;
  private readonly arquivo: string;
  private fila: Promise<unknown> = Promise.resolve();

  private constructor(arquivo: string, dados: EstadoArquivo) {
    this.arquivo = arquivo;
    this.dados = semPrototipo(dados);
  }

  static async abrir(arquivo: string): Promise<Estado> {
    let texto: string;
    try {
      texto = await fs.readFile(arquivo, 'utf8');
    } catch {
      return new Estado(arquivo, { v: VERSAO, assuntos: {} });
    }
    try {
      const dados: unknown = JSON.parse(texto);
      if (valido(dados)) return new Estado(arquivo, limparGrupos(dados));
    } catch {
      // cai no tratamento de arquivo corrompido
    }
    // Não dá para ler: guarda uma cópia ao lado (nada se perde) e começa vazio.
    await fs.copyFile(arquivo, `${arquivo}.corrompido-${Date.now()}`);
    return new Estado(arquivo, { v: VERSAO, assuntos: {} });
  }

  todos(): Readonly<Record<string, EstadoAssunto>> {
    return this.dados.assuntos;
  }

  obter(id: string): EstadoAssunto {
    return structuredClone(this.dados.assuntos[id] ?? {});
  }

  /** Aplica a alteração numa cópia, grava e só então troca o estado em memória. */
  private alterar(fn: (assuntos: Record<string, EstadoAssunto>, dados: EstadoArquivo) => void): Promise<void> {
    const passo = this.fila.then(async () => {
      // O structuredClone devolve o mapa com protótipo de novo: tira outra vez antes de mexer.
      const novo = semPrototipo(structuredClone(this.dados));
      fn(novo.assuntos, novo);
      for (const [id, a] of Object.entries(novo.assuntos)) {
        if (Object.keys(a).length === 0) delete novo.assuntos[id];
      }
      // Sem nenhum grupo com cor, o arquivo fica como era antes de os grupos existirem.
      for (const [chave, g] of Object.entries(novo.grupos ?? {})) {
        if (Object.keys(g).length === 0) delete novo.grupos![chave];
      }
      if (novo.grupos && Object.keys(novo.grupos).length === 0) delete novo.grupos;
      await gravarAtomico(this.arquivo, `${JSON.stringify(novo, null, 2)}\n`);
      this.dados = novo;
    });
    this.fila = passo.catch(() => {});
    return passo;
  }

  fixarObjetivo(id: string, texto: string, agora: Date): Promise<void> {
    const objetivo = texto.trim();
    return this.alterar((a) => {
      const s = (a[id] ??= {});
      if (objetivo) {
        s.objetivo = objetivo;
        s.objetivoEm = agora.toISOString();
      } else {
        delete s.objetivo;
        delete s.objetivoEm;
      }
    });
  }

  editarTitulo(id: string, titulo: string | null): Promise<void> {
    const t = (titulo ?? '').trim();
    return this.alterar((a) => {
      const s = (a[id] ??= {});
      if (t) s.titulo = t;
      else delete s.titulo;
    });
  }

  mover(itens: { id: string; x: number; y: number }[]): Promise<void> {
    return this.alterar((a) => {
      for (const i of itens) {
        if (!Number.isFinite(i.x) || !Number.isFinite(i.y)) throw new ErroEstado('posição inválida');
        (a[i.id] ??= {}).pos = { x: Math.round(i.x), y: Math.round(i.y) };
      }
    });
  }

  /** Cor do assunto no quadro; null tira a cor. */
  definirCor(id: string, cor: CorAssunto | null): Promise<void> {
    return this.alterar((a) => {
      if (cor !== null && !corValida(cor)) throw new ErroEstado('cor desconhecida');
      const s = (a[id] ??= {});
      if (cor) s.cor = cor;
      else delete s.cor;
    });
  }

  /** A cor de cada grupo que tem uma, pela chave do repositório. Cor que não é da paleta não aparece. */
  coresDosGrupos(): Record<string, CorAssunto> {
    const cores: Record<string, CorAssunto> = {};
    for (const [chave, g] of Object.entries(this.dados.grupos ?? {})) {
      const cor = corValida(g.cor);
      if (cor) cores[chave] = cor;
    }
    return cores;
  }

  /** Cor do fundo de um grupo (a área do repositório `chave`) no quadro; null tira a cor. */
  definirCorDoGrupo(chave: string, cor: CorAssunto | null): Promise<void> {
    return this.alterar((_assuntos, dados) => {
      if (!chaveDeGrupoValida(chave)) throw new ErroEstado('chave de grupo inválida');
      if (cor !== null && !corValida(cor)) throw new ErroEstado('cor desconhecida');
      const grupos = (dados.grupos ??= {});
      if (cor) grupos[chave] = { ...grupos[chave], cor };
      else if (Object.hasOwn(grupos, chave)) delete grupos[chave]!.cor;
    });
  }

  limparPosicoes(): Promise<void> {
    return this.alterar((a) => {
      for (const s of Object.values(a)) delete s.pos;
    });
  }

  /** Liga (ou, com null, desliga) um assunto como filha de outro. A posição salva da filha é limpa. */
  definirPai(id: string, pai: string | null): Promise<void> {
    return this.alterar((a) => {
      if (pai === id) throw new ErroEstado('um assunto não pode ser filha de si mesmo');
      for (let x = pai, passos = 0; x; x = a[x]?.pai ?? null, passos += 1) {
        if (x === id || passos > 10_000) throw new ErroEstado('isso criaria um ciclo: o assunto de destino já é descendente deste');
      }
      const s = (a[id] ??= {});
      if (pai) s.pai = pai;
      else delete s.pai;
      delete s.pos;
    });
  }

  /** A issue do assunto, dada pela pessoa: `null` é "sem issue"; `undefined` volta ao elo automático. */
  definirIssue(id: string, issue: { repo: string; numero: number } | null | undefined): Promise<void> {
    return this.alterar((a) => {
      const s = (a[id] ??= {});
      if (issue === undefined) delete s.issue;
      else s.issue = issue === null ? null : { repo: issue.repo, numero: issue.numero };
    });
  }

  fechar(id: string, agora: Date): Promise<void> {
    return this.alterar((a) => {
      (a[id] ??= {}).fechadoEm = agora.toISOString();
    });
  }

  reabrir(id: string): Promise<void> {
    return this.alterar((a) => {
      if (a[id]) delete a[id].fechadoEm;
    });
  }

  registrarTroca(id: string, de: string, para: string, agora: Date): Promise<void> {
    return this.alterar((a) => {
      const s = (a[id] ??= {});
      s.contaAtual = para;
      (s.trocas ??= []).push({ de, para, em: agora.toISOString() });
    });
  }

  /** Assunto ou filha criados pelo Quadro, com a sessão que o próprio Quadro abre. */
  criarSessao(id: string, d: { objetivo?: string; pai?: string; pendente: Pendente; sdk: VinculoSdk; origem?: EstadoAssunto['origem'] }, agora: Date): Promise<void> {
    return this.alterar((a) => {
      const s = (a[id] ??= {});
      if (d.origem) s.origem = d.origem;
      if (d.objetivo) {
        s.objetivo = d.objetivo;
        s.objetivoEm = agora.toISOString();
      }
      if (d.pai) s.pai = d.pai;
      s.pendente = d.pendente;
      s.sdk = d.sdk;
      s.contaAtual = d.pendente.contaId;
    });
  }

  /**
   * "Continuar aqui": o vínculo de uma sessão aberta por fora, que passa a ser conduzida pelo Quadro. Retoma na pasta
   * dada, no modo `default` (o Quadro pergunta o que a sessão pedir), na conta em que a transcrição está. A conversa que
   * já tem vínculo não muda: o vínculo de quem o Quadro abriu nunca é trocado por aqui.
   */
  assumirSessao(id: string, d: { cwd: string; contaId: string }, agora: Date): Promise<void> {
    return this.alterar((a) => {
      const s = (a[id] ??= {});
      if (s.sdk) throw new ErroEstado('esta conversa já é uma sessão do Quadro');
      s.sdk = { cwd: d.cwd, modo: 'default', iniciada: true, assumida: { em: agora.toISOString() } };
      s.contaAtual = d.contaId;
    });
  }

  /**
   * Desfaz o `assumirSessao` quando a sessão não chegou a abrir: tira o vínculo e a conta que ele gravou, e só o vínculo
   * de conversa assumida (o de uma sessão que o Quadro abriu fica como está). `contaAntes`: a conta gravada antes.
   */
  soltarAssumida(id: string, contaAntes: string | undefined): Promise<void> {
    return this.alterar((a) => {
      const s = a[id];
      if (!s?.sdk?.assumida) return;
      delete s.sdk;
      if (contaAntes === undefined) delete s.contaAtual;
      else s.contaAtual = contaAntes;
    });
  }

  /** Muda campos do vínculo da sessão; `undefined` apaga o campo. Assunto sem sessão do Quadro não muda. */
  /** Uma nota do Quadro no fio do assunto, que fica depois de a sessão sair. */
  anotarNoFio(id: string, nota: NotaDoFio): Promise<void> {
    return this.alterar((a) => {
      const s = (a[id] ??= {});
      s.notas = [...(s.notas ?? []), nota].slice(-MAX_NOTAS);
    });
  }

  /**
   * Muda o `acordar` do assunto: a função recebe o que está gravado (como veio do arquivo) e devolve o novo; vazio
   * apaga o campo. Só assunto que já existe no estado (o do Quadro) muda.
   */
  mudarAcordar(id: string, fn: (antes: unknown) => import('../compartilhado/acordar.ts').AcordarGravado): Promise<void> {
    return this.alterar((a) => {
      const s = a[id];
      if (!s) return;
      const novo = fn(s.acordar);
      if (Object.keys(novo).length) s.acordar = novo;
      else delete s.acordar;
    });
  }

  atualizarSessao(id: string, parcial: Partial<VinculoSdk>): Promise<void> {
    return this.alterar((a) => {
      const sdk = a[id]?.sdk as Record<string, unknown> | undefined;
      if (!sdk) return;
      for (const [campo, valor] of Object.entries(parcial)) {
        if (valor === undefined) delete sdk[campo];
        else sdk[campo] = valor;
      }
    });
  }

  /**
   * "Promover a escrever": a filha de leitura passa a rodar no worktree próprio, com as ferramentas de escrita.
   * Tudo numa gravação só, a última da promoção: até aqui a filha continua só lendo.
   */
  promover(id: string, p: Omit<Promocao, 'em'> & { em: Date }): Promise<void> {
    return this.alterar((a) => {
      const s = a[id];
      if (!s?.sdk) throw new ErroEstado('esta conversa não é uma sessão do Quadro');
      if (!s.sdk.leitura) throw new ErroEstado('esta filha já escreve');
      const { leitura: _l, bifurcarDe: _b, ...resto } = s.sdk;
      s.sdk = { ...resto, cwd: p.cwd, proprio: true, iniciada: true, avisoPromocao: { pasta: p.de.cwd, branch: p.branch } };
      if (s.pendente) s.pendente = { ...s.pendente, cwd: p.cwd, branch: p.branch };
      s.promocao = { em: p.em.toISOString(), branch: p.branch, cwd: p.cwd, de: p.de };
      delete s.promovendo;
    });
  }

  /** Marca a promoção em andamento, ou tira a marca (null). */
  marcarPromovendo(id: string, p: Promovendo | null): Promise<void> {
    return this.alterar((a) => {
      if (p) (a[id] ??= {}).promovendo = p;
      else if (a[id]) delete a[id].promovendo;
    });
  }

  /** "Novo capítulo": marca a posição da transcrição em que ele começa. */
  marcarCapitulo(id: string, pos: number, agora: Date): Promise<void> {
    return this.alterar((a) => {
      const lista = ((a[id] ??= {}).capitulos ??= []);
      if (!lista.some((c) => c.pos === pos)) lista.push({ pos, em: agora.toISOString() });
    });
  }

  /** A primeira mensagem depois de "Novo capítulo" dá o título dele. */
  titularCapituloAberto(id: string, titulo: string): Promise<void> {
    const t = titulo.replace(/\s+/g, ' ').trim().slice(0, 80);
    return this.alterar((a) => {
      const ultimo = a[id]?.capitulos?.at(-1);
      if (ultimo && !ultimo.titulo && t) ultimo.titulo = t;
    });
  }

  /** Título editado pela pessoa para o capítulo que começa em `inicio`; vazio volta ao original. */
  titularCapitulo(id: string, inicio: number, titulo: string): Promise<void> {
    const t = titulo.trim();
    return this.alterar((a) => {
      const s = (a[id] ??= {});
      const titulos = (s.titulosCapitulos ??= {});
      if (t) titulos[String(inicio)] = t;
      else delete titulos[String(inicio)];
      if (Object.keys(titulos).length === 0) delete s.titulosCapitulos;
    });
  }

  // ---------- passagem entre máquinas ----------

  /** A origem se trava antes de enviar qualquer coisa. */
  marcarPassando(id: string, maquina: string, agora: Date, tentativa: string): Promise<void> {
    return this.alterar((a) => {
      (a[id] ??= {}).passando = { maquina, em: agora.toISOString(), tentativa };
    });
  }

  /** Só quando o destino respondeu que não recebeu: a origem volta a ser dona. */
  desfazerPassagem(id: string): Promise<void> {
    return this.alterar((a) => {
      if (a[id]) delete a[id].passando;
    });
  }

  /** O destino recebeu: a origem deixa de ser dona e o fio registra a passagem. */
  concluirPassagem(id: string, de: string, agora: Date): Promise<void> {
    return this.alterar((a) => {
      const s = a[id];
      if (!s?.passando) return;
      const em = agora.toISOString();
      const tentativa = s.passando.tentativa;
      s.passado = { maquina: s.passando.maquina, em, ...(tentativa ? { tentativa } : {}) };
      (s.passagens ??= []).push({ de, para: s.passando.maquina, em, ...(tentativa ? { tentativa } : {}) });
      delete s.passando;
    });
  }

  /** O destino registra o assunto que chegou, travado até a origem confirmar. */
  registrarChegada(
    id: string,
    d: { de: string; para: string; contaId: string; tentativa: string; objetivo?: string; titulo?: string; pendente: Pendente; sdk: VinculoSdk },
    agora: Date,
  ): Promise<void> {
    return this.alterar((a) => {
      const s = (a[id] ??= {});
      const em = agora.toISOString();
      // Repetir a chegada da mesma tentativa (a resposta anterior se perdeu) não duplica a passagem no fio;
      // a chegada de outra tentativa sai do fio antes de a nova entrar.
      if (s.chegando?.tentativa !== d.tentativa) {
        if (s.chegando) tirarChegada(s, d.para);
        (s.passagens ??= []).push({ de: d.de, para: d.para, em, tentativa: d.tentativa });
      }
      s.chegando = { de: d.de, em, tentativa: d.tentativa };
      delete s.passado;
      delete s.passando;
      delete s.fechadoEm;
      // O modelo e o esforço são os de quem passou o assunto: o que não veio é apagado, para o de uma estada antiga aqui não vencer.
      const { modelo: _m, modeloEmUso: _u, esforco: _e, ...resto } = s.sdk ?? ({} as Partial<VinculoSdk>);
      s.sdk = { ...(resto as VinculoSdk), ...d.sdk };
      s.pendente = d.pendente;
      s.contaAtual = d.contaId;
      if (d.objetivo) {
        s.objetivo = d.objetivo;
        s.objetivoEm ??= em;
      }
      if (d.titulo) s.titulo = d.titulo;
    });
  }

  confirmarChegada(id: string): Promise<void> {
    return this.alterar((a) => {
      if (a[id]) delete a[id].chegando;
    });
  }

  /**
   * A chegada registrada aqui não vale mais (a origem não passou o assunto nesta tentativa): ela sai do fio, e
   * esta máquina fica só para leitura, apontando para a origem. Nunca vira dona por causa disso.
   */
  desistirChegada(id: string, nome: string, agora: Date): Promise<void> {
    return this.alterar((a) => {
      const s = a[id];
      if (!s?.chegando) return;
      tirarChegada(s, nome);
      s.passado = { maquina: s.chegando.de, em: agora.toISOString() };
      delete s.chegando;
    });
  }
}
