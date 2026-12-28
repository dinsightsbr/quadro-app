// "Passar para outra máquina". Quem coordena é o servidor da máquina em que a pessoa está: ele fala com a origem e com
// o destino, que podem ser ele mesmo ou uma máquina pareada. A passagem tem duas fases, para que duas máquinas nunca
// sejam donas da mesma sessão, nem com resposta perdida:
//   1. a origem grava `passando` (a sessão fica travada lá) antes de enviar qualquer coisa: encerra a
//      sessão, faz o commit do trabalho em andamento e o push só da branch do assunto, sem --force, e só do que a
//      pessoa viu antes (`oQueVai.ts`): se a pasta ou a branch mudou, nada sai;
//   2. o destino recebe a transcrição e a pasta irmã, recria o worktree a partir da branch e registra o
//      assunto travado (`chegando`), sempre em "Pedir permissão"; a origem grava `passado`, e só então o destino é liberado.
// Falha ou silêncio não destrava ninguém: a origem só volta a ser dona se o destino responder que não
// recebeu. Credenciais nunca viajam: só vão os arquivos da sessão (`<id>.jsonl` e `<id>/`).

import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Conta, ModoPermissao, OQueVai, RepoLocal, ResultadoAcao } from '../../compartilhado/tipos.ts';
import { existe } from '../arquivos.ts';
import { ehEsforco } from '../../compartilhado/esforcos.ts';
import type { Estado, EstadoAssunto } from '../estado.ts';
import type { ResultadoComando, Rodar } from '../exec.ts';
import { MAQUINA_LOCAL, type GerenteDeMaquinas } from '../maquinas/gerente.ts';
import { ehUuid } from '../processos.ts';
import type { AssuntoInterno } from '../quadro.ts';
import type { RepoInfo } from '../repositorio.ts';
import { LIMITE_NOME_DE_PROJETO, nomeDaPastaDeProjeto } from '../retomada.ts';
import { copiarSessao } from './continuar.ts';
import type { Registrar } from './registro.ts';
import { lerOQueVai, lerOQueVaiDeFora } from './oQueVai.ts';
import { garantirWorktree } from './worktree.ts';

/** Erro com o status HTTP que a rota entre servidores devolve. */
export class ErroPassagem extends Error {
  readonly status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

/** Teto por arquivo recebido. */
const TETO_ARQUIVO = 2 * 1024 * 1024 * 1024;
const NOME_DO_MODO: Record<ModoPermissao, string> = { auto: 'Automático', default: 'Pedir permissão', acceptEdits: 'Aceitar edições', plan: 'Planejar' };

export type DescricaoSaida = {
  sessao: string;
  repo: string;
  branch: string;
  /** Nome da pasta do worktree na origem; o destino usa o mesmo nome dentro do clone dele. */
  worktree: string;
  /** Pasta de trabalho da sessão na origem (o caminho de lá). */
  pasta: string;
  titulo: string | null;
  objetivo: string | null;
  /** O modelo que a pessoa escolheu (vale sobre o da conta). */
  modelo: string | null;
  /** O modelo que a sessão informou da última vez. */
  modeloEmUso: string | null;
  /** O esforço que a pessoa escolheu; null ou ausente (a origem de versão anterior): o padrão da conta de lá. */
  esforco?: string | null;
  modo: ModoPermissao;
  /** Os commits e os arquivos que iriam ao remoto (a pessoa os vê antes de confirmar). */
  vai: OQueVai;
};
export type ArquivoDaSessao = { caminho: string; tamanho: number };
export type PedidoChegada = Omit<DescricaoSaida, 'vai'> & { contaId: string; de: string; tentativa: string };
/** `confianca`: falta a pessoa responder sobre o repositório. Só a ponta desta máquina a mostra na tela daqui. */
type Negativa = { ok: false; mensagem: string; confianca?: ResultadoAcao['confianca'] };
export type Resposta<T = object> = ({ ok: true } & T) | Negativa;
/** O que a origem sabe da passagem do assunto. */
export type Andamento = { situacao: 'passando' | 'passado' | null; maquina: string | null; tentativa: string | null };

/**
 * O que uma ponta da passagem sabe fazer. A local chama as funções; a remota, as rotas `/par/*` da outra máquina.
 * Cada tentativa de passagem tem um id (`tentativa`), sorteado por quem coordena: assim uma chegada de uma
 * tentativa anterior nunca conclui a atual, e uma resposta atrasada nunca age sobre a tentativa errada.
 */
export type Lado = {
  nome: string;
  // origem
  descrever(id: string): Promise<Resposta<{ descricao: DescricaoSaida }>>;
  /** `visto`: a assinatura do que a pessoa viu (`OQueVai`). Se o que sairia agora é outra coisa, nada sai. */
  preparar(id: string, para: string, tentativa: string, visto: string): Promise<Resposta<{ arquivos: ArquivoDaSessao[] }>>;
  ler(sessao: string, caminho: string): Promise<Readable>;
  /** Só leitura. null: a máquina não respondeu. */
  andamento(id: string): Promise<Andamento | null>;
  concluir(id: string, tentativa: string): Promise<void>;
  desfazer(id: string, tentativa: string): Promise<void>;
  // destino
  abrir(p: { sessao: string; repo: string; worktree: string; contaId: string; tentativa: string }): Promise<Resposta>;
  gravar(sessao: string, caminho: string, fluxo: Readable, tentativa: string): Promise<void>;
  retomar(p: PedidoChegada): Promise<Resposta>;
  confirmar(sessao: string, tentativa: string): Promise<void>;
  /** null: a máquina não respondeu (ou não chegou a vez da sessão no prazo), e "não sei" não vira "não recebeu". */
  situacao(sessao: string, tentativa: string): Promise<{ recebido: boolean } | null>;
  /** A origem `de` não tem passagem para cá: a chegada registrada dela não vale mais. */
  desistir(sessao: string, de: string): Promise<void>;
};

export type DepsPassagem = {
  simular: boolean;
  /** Nome desta máquina. */
  nome: string;
  pastaDados: string;
  rodar: Rodar;
  git: string;
  estado: Estado;
  registrar: Registrar;
  agora: () => Date;
  assunto: (id: string) => AssuntoInterno | null;
  viva: (id: string) => { emTurno: boolean; aprovacoes: number } | undefined;
  encerrar: (id: string) => Promise<boolean>;
  outroProcesso: (id: string) => Promise<string | null>;
  /** Outro motivo para a sessão não sair daqui agora (o terminal do cartão aberto, por exemplo); null: nenhum. */
  impedimento?: (id: string) => string | null;
  detectar: (cwd: string) => Promise<RepoInfo>;
  /** A pessoa confia no repositório desta pasta (`servidor/confianca.ts`)? Sem isso, nada sai daqui nem chega aqui. */
  confia: (pasta: string) => Promise<boolean>;
  /** A recusa com o que a pasta roda sozinha, para a tela perguntar. */
  perguntar?: (pasta: string) => Promise<ResultadoAcao>;
  contas: () => Conta[];
  reposLocais: () => RepoLocal[];
  atualizarIndice: () => Promise<unknown>;
  avisar: (id: string) => void;
  comTrava: <T>(id: string, fn: () => Promise<T>) => Promise<T>;
  maquinas: GerenteDeMaquinas;
  /** Quanto a pergunta "recebeu?" espera a vez da sessão neste destino antes de responder "não sei" (padrão 5 s). */
  prazoSituacaoMs?: number;
};

export type Passagem = ReturnType<typeof criarPassagem>;

const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const nao = (mensagem: string): Negativa => ({ ok: false, mensagem });
/** A linha que explica a falha de um comando do git. */
function linha(r: ResultadoComando): string {
  const linhas = (r.erro || r.saida).split('\n').map((l) => l.trim()).filter(Boolean);
  return (linhas.find((l) => /rejected|error|fatal/i.test(l)) ?? linhas[0] ?? 'sem detalhe').replace(/[.\s]+$/, '');
}

/** Por que a sessão deste assunto está travada nesta máquina, ou null. */
export function travaDePassagem(s: EstadoAssunto): string | null {
  if (s.passando) return `Este assunto está sendo passado para a máquina ${s.passando.maquina}. Use "Conferir passagem" antes de mexer na sessão aqui.`;
  if (s.passado) return `Este assunto continuou na máquina ${s.passado.maquina}: aqui ele é só para leitura.`;
  if (s.chegando) return `Este assunto chegou da máquina ${s.chegando.de} e ainda espera a confirmação da origem.`;
  return null;
}

/** Só `<sessao>.jsonl` e o que está dentro de `<sessao>/`, sem `..`, caminho absoluto nem barra invertida. */
function caminhoDaSessao(sessao: string, caminho: string): string {
  const aceito =
    ehUuid(sessao) &&
    typeof caminho === 'string' &&
    caminho.length <= 1000 &&
    !caminho.includes('\0') &&
    !caminho.includes('\\') &&
    !path.isAbsolute(caminho) &&
    (caminho === `${sessao}.jsonl` || caminho.startsWith(`${sessao}/`)) &&
    caminho.split('/').every((p) => p !== '' && p !== '.' && p !== '..');
  if (!aceito) throw new ErroPassagem(400, 'caminho de arquivo recusado');
  return caminho;
}

/** Os arquivos da sessão: a pasta irmã (só arquivos comuns, sem seguir link) e, por último, a transcrição. */
async function listar(arquivo: string, sessao: string): Promise<ArquivoDaSessao[]> {
  const base = path.dirname(arquivo);
  const lista: ArquivoDaSessao[] = [];
  async function pasta(rel: string): Promise<void> {
    const itens = await fs.readdir(path.join(base, rel), { withFileTypes: true });
    for (const item of itens.sort((a, b) => a.name.localeCompare(b.name))) {
      const caminho = `${rel}/${item.name}`;
      if (item.isDirectory()) await pasta(caminho);
      else if (item.isFile()) lista.push({ caminho, tamanho: (await fs.stat(path.join(base, caminho))).size });
    }
  }
  if ((await fs.lstat(path.join(base, sessao)).catch(() => null))?.isDirectory()) await pasta(sessao);
  lista.push({ caminho: `${sessao}.jsonl`, tamanho: (await fs.stat(arquivo)).size });
  return lista;
}

export function criarPassagem(d: DepsPassagem) {
  const git = (pasta: string, ...args: string[]) => d.rodar(d.git, ['-C', pasta, ...args], { timeoutMs: 180_000 });
  const oQueVai = (pasta: string, branch: string) => lerOQueVai((...args) => git(pasta, '--no-replace-objects', ...args), pasta, branch);
  const semConfianca = async (pasta: string, mensagem: string): Promise<Negativa> => {
    const { confianca } = (await d.perguntar?.(pasta)) ?? {};
    return { ...nao(mensagem), ...(confianca ? { confianca } : {}) };
  };
  const chegando = (sessao: string) => path.join(d.pastaDados, 'chegando', sessao);
  const registrar = (alvo: string, resultado: 'feito' | 'falhou' | 'simulado', detalhe: Record<string, unknown>) =>
    d.registrar({ acao: 'passar', alvo, resultado, simulado: resultado === 'simulado', detalhe }).catch(() => {});
  /** Esta máquina é dona da sessão agora (abriu ou recebeu, e não passou adiante). */
  const dona = (s: EstadoAssunto): boolean => Boolean(s.sdk) && !s.passado && !s.chegando && !s.passando;
  /** Destino: a tentativa aberta para cada sessão (só em memória). Arquivo e retomada de outra tentativa são recusados. */
  const abertas = new Map<string, string>();
  const prazoSituacao = d.prazoSituacaoMs ?? 5000;

  // ---------- esta máquina como origem ----------

  async function descreverLocal(id: string): Promise<Resposta<{ descricao: DescricaoSaida; cwd: string }>> {
    const i = d.assunto(id);
    if (!i) return nao('Assunto não encontrado.');
    const s = i.salvo;
    const trava = travaDePassagem(s) ?? d.impedimento?.(id) ?? null;
    if (trava) return nao(trava);
    if (!s.sdk) return nao('Só dá para passar assunto que o Quadro abriu, com worktree e branch próprios.');
    if (s.sdk.leitura) return nao('Esta filha é de leitura e roda na pasta do pai: passe o assunto pai.');
    // A conversa trazida para o Quadro ("Continuar aqui") roda numa pasta e numa branch que o Quadro não criou: não
    // viaja por aqui.
    if (s.sdk.assumida) return nao('Esta conversa foi aberta por fora e assumida pelo Quadro, sem worktree e branch próprios dele: ela não passa de máquina por aqui.');
    if (i.fechado) return nao('O assunto está arquivado.');
    if (!i.principal || !ehUuid(id) || path.basename(i.principal.arquivo) !== `${id}.jsonl`) {
      return nao('A sessão ainda não gravou a conversa: não há o que levar para a outra máquina.');
    }
    const viva = d.viva(id);
    if (viva && (viva.emTurno || viva.aprovacoes > 0)) {
      return nao('A sessão está no meio de um turno. Interrompa o turno (ou responda ao pedido de permissão) antes de passar o assunto.');
    }
    const cwd = s.sdk.cwd;
    if (!(await existe(cwd))) return nao(`A pasta do assunto não existe mais (${cwd}).`);
    const info = await d.detectar(cwd);
    if (!info.dono || !info.raiz) return nao('O repositório deste assunto não tem remoto origin: a outra máquina não teria de onde buscar a branch.');
    if (!info.ehWorktree) return nao('O assunto roda no checkout principal. Só dá para passar assunto com worktree e branch próprios.');
    // O commit e o push rodam os hooks do git do projeto.
    if (!(await d.confia(cwd))) return semConfianca(cwd, `Passar faz commit e push na pasta do assunto, e isso roda os hooks do git do projeto. No quadro da máquina ${d.nome}, você ainda não disse se confia em ${info.raiz}.`);
    const ramo = await git(cwd, 'symbolic-ref', '--quiet', '--short', 'HEAD');
    const branch = ramo.saida.trim();
    if (ramo.codigo !== 0 || !branch) return nao('O worktree do assunto não está numa branch.');
    const doAssunto = s.pendente?.branch;
    if (!doAssunto) return nao('Não sei qual é a branch deste assunto (o vínculo não a guarda): não vou empurrar a branch em que o worktree está.');
    if (branch !== doAssunto) {
      return nao(`O worktree está na branch ${branch}, mas a branch do assunto é ${doAssunto}. Volte para a ${doAssunto} (git switch ${doAssunto}) e passe de novo.`);
    }
    const padrao = await git(cwd, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD');
    const principal = padrao.codigo === 0 && padrao.saida.trim() ? padrao.saida.trim().replace(/^origin\//, '') : null;
    if (principal ? branch === principal : branch === 'main' || branch === 'master') {
      return nao(`A branch ${branch} é a principal do remoto: o Quadro nunca a empurra. O assunto precisa de uma branch própria.`);
    }
    const lido = await oQueVai(cwd, branch);
    if (!lido.ok) return nao(lido.mensagem);
    return {
      ok: true,
      cwd,
      descricao: {
        sessao: id,
        repo: info.chave,
        branch,
        worktree: path.basename(cwd),
        pasta: cwd,
        titulo: s.titulo ?? null,
        objetivo: s.objetivo ?? null,
        modelo: s.sdk.modelo ?? null,
        modeloEmUso: s.sdk.modeloEmUso ?? null,
        esforco: ehEsforco(s.sdk.esforco) ? s.sdk.esforco : null,
        modo: s.sdk.modo ?? 'default',
        vai: lido.vai,
      },
    };
  }

  const MUDOU = 'O que a passagem levaria mudou desde que você viu a lista. Confira de novo antes de passar.';

  async function prepararLocal(id: string, para: string, tentativa: string, visto: string): Promise<Resposta<{ arquivos: ArquivoDaSessao[] }>> {
    const r = await descreverLocal(id);
    if (!r.ok) return r;
    const { cwd, descricao } = r;
    if (descricao.vai.assinatura !== visto) return nao(`${MUDOU} Nada foi enviado e o assunto continua aqui.`);
    const { branch } = descricao;
    // Antes de qualquer envio: daqui em diante a sessão não abre nesta máquina.
    await d.estado.marcarPassando(id, para, d.agora(), tentativa);
    d.avisar(id);
    const desistir = async (motivo: string) => {
      await d.estado.desfazerPassagem(id);
      d.avisar(id);
      await registrar(id, 'falhou', { para, erro: motivo });
      return nao(`${motivo} Nada foi enviado e o assunto continua aqui.`);
    };
    const commitDe = async (ref: string) => (await git(cwd, 'rev-parse', '--verify', '--quiet', ref)).saida.trim();
    try {
      if (d.viva(id) && !(await d.encerrar(id))) return await desistir('O processo da sessão não saiu.');
      const ocupada = await d.outroProcesso(id);
      if (ocupada) return await desistir(ocupada);
      // A sessão já saiu: o que há agora é o que vai, e tem de ser o que a pessoa viu.
      const agora = await oQueVai(cwd, branch);
      if (!agora.ok) return await desistir(agora.mensagem);
      if (agora.vai.assinatura !== visto) return await desistir(MUDOU);
      let ponta = agora.ponta;
      if (agora.mudancas) {
        const adicionar = await git(cwd, 'add', '-A');
        if (adicionar.codigo !== 0) return await desistir(`O commit do trabalho em andamento falhou: ${linha(adicionar)}.`);
        // O que entrou no índice é o que está na pasta, e a pasta ainda é a que a pessoa viu.
        const depois = await oQueVai(cwd, branch);
        const igual = await git(cwd, 'diff', '--quiet', '--ignore-submodules=dirty');
        const arvore = (await git(cwd, 'write-tree')).saida.trim();
        if (!depois.ok || depois.vai.assinatura !== visto || igual.codigo !== 0 || !arvore) {
          await git(cwd, 'reset', '-q');
          return await desistir(MUDOU);
        }
        if (arvore !== (await commitDe('HEAD^{tree}'))) {
          const commit = await git(cwd, 'commit', '-m', 'wip: passagem do assunto para outra máquina');
          if (commit.codigo !== 0) return await desistir(`O commit do trabalho em andamento falhou: ${linha(commit)}.`);
          const pais = (await git(cwd, 'rev-list', '--parents', '-n', '1', 'HEAD')).saida.trim().split(' ');
          // Um hook do projeto pode pôr mais coisa no commit. Ele fica na branch, e a próxima lista o mostra.
          if (pais.length !== 2 || pais[1] !== agora.ponta || (await commitDe('HEAD^{tree}')) !== arvore) {
            return await desistir('Um hook do git do projeto mudou o commit do trabalho em andamento, e ele não é mais o que você viu. O commit ficou na branch: confira a lista de novo antes de passar.');
          }
          ponta = pais[0]!;
        }
      }
      if ((await commitDe(`refs/heads/${branch}`)) !== ponta) return await desistir(MUDOU);
      // Só a branch do assunto, no commit conferido, e nunca com --force: se o remoto recusa, a passagem para.
      const push = await git(cwd, 'push', '--no-follow-tags', '--recurse-submodules=no', 'origin', `${ponta}:refs/heads/${branch}`);
      if (push.codigo !== 0) return await desistir(`O push da branch ${branch} foi recusado: ${linha(push)}.`);
      await d.atualizarIndice();
      const arquivo = d.assunto(id)?.principal?.arquivo;
      if (!arquivo) return await desistir('A transcrição da sessão não está mais na pasta da conta.');
      return { ok: true, arquivos: await listar(arquivo, id) };
    } catch (e) {
      return desistir(`A preparação falhou: ${textoDoErro(e)}.`);
    }
  }

  const deVerdade: Lado = {
    nome: d.nome,
    async descrever(id) {
      const r = await descreverLocal(id);
      return r.ok ? { ok: true, descricao: r.descricao } : r;
    },
    preparar: (id, para, tentativa, visto) => d.comTrava(id, () => prepararLocal(id, para, tentativa, visto)),
    async ler(sessao, caminho) {
      caminhoDaSessao(sessao, caminho);
      if (!d.estado.obter(sessao).passando) throw new ErroPassagem(409, 'este assunto não está em passagem');
      const arquivo = d.assunto(sessao)?.principal?.arquivo;
      if (!arquivo) throw new ErroPassagem(404, 'transcrição não encontrada');
      // Só sai o que a lista da sessão tem: nada de link simbólico nem de caminho montado à mão.
      if (!(await listar(arquivo, sessao)).some((a) => a.caminho === caminho)) throw new ErroPassagem(400, 'caminho de arquivo recusado');
      return createReadStream(path.join(path.dirname(arquivo), caminho));
    },
    async andamento(id) {
      const s = d.estado.obter(id);
      const p = s.passando ? { situacao: 'passando' as const, ...s.passando } : s.passado ? { situacao: 'passado' as const, ...s.passado } : null;
      return p ? { situacao: p.situacao, maquina: p.maquina, tentativa: p.tentativa ?? null } : { situacao: null, maquina: null, tentativa: null };
    },
    async concluir(id, tentativa) {
      const s = d.estado.obter(id);
      if (s.passado?.tentativa === tentativa) return;
      if (s.passando?.tentativa !== tentativa) throw new ErroPassagem(409, 'este assunto não está em passagem nesta tentativa');
      await d.estado.concluirPassagem(id, d.nome, d.agora());
      await registrar(id, 'feito', { para: s.passando.maquina });
      d.avisar(id);
    },
    async desfazer(id, tentativa) {
      const s = d.estado.obter(id);
      if (s.passado) throw new ErroPassagem(409, 'a passagem já foi concluída');
      if (!s.passando) return;
      if (s.passando.tentativa !== tentativa) throw new ErroPassagem(409, 'a passagem em andamento é de outra tentativa');
      await d.estado.desfazerPassagem(id);
      d.avisar(id);
    },

    // ---------- esta máquina como destino ----------

    abrir: (p) =>
      d.comTrava(p.sessao, async () => {
        const destino = await conferirDestino(p);
        if (typeof destino === 'string') return nao(destino);
        if (!(await d.confia(destino.repo.raiz))) return semConfianca(destino.repo.raiz, semConfiancaAqui(destino.repo));
        // Caminho longo demais para o nome da pasta de projeto: recusa já aqui, antes de a origem parar.
        const longo = await caminhoLongo(p.sessao, destino.repo, p.worktree);
        if (longo) return nao(longo);
        // Uma chegada de outra tentativa não vale mais: a origem está passando de novo, então não passou aquela.
        if (d.estado.obter(p.sessao).chegando) {
          await d.estado.desistirChegada(p.sessao, d.nome, d.agora());
          d.avisar(p.sessao);
        }
        await fs.rm(chegando(p.sessao), { recursive: true, force: true });
        await fs.mkdir(chegando(p.sessao), { recursive: true });
        abertas.set(p.sessao, p.tentativa);
        return { ok: true };
      }),
    async gravar(sessao, caminho, fluxo, tentativa) {
      caminhoDaSessao(sessao, caminho);
      if (abertas.get(sessao) !== tentativa || !(await existe(chegando(sessao)))) throw new ErroPassagem(409, 'a passagem não foi aberta nesta máquina nesta tentativa');
      const alvo = path.join(chegando(sessao), caminho);
      await fs.mkdir(path.dirname(alvo), { recursive: true });
      let total = 0;
      try {
        await pipeline(
          fluxo,
          async function* (pedacos: AsyncIterable<Buffer>) {
            for await (const p of pedacos) {
              total += p.length;
              if (total > TETO_ARQUIVO) throw new ErroPassagem(413, 'arquivo grande demais');
              yield p;
            }
          },
          createWriteStream(`${alvo}.parte`, { flags: 'w', mode: 0o600 }),
        );
        await fs.rename(`${alvo}.parte`, alvo);
      } catch (e) {
        await fs.rm(`${alvo}.parte`, { force: true });
        throw e;
      }
    },
    retomar: (p) =>
      d.comTrava(p.sessao, async () => {
        if (abertas.get(p.sessao) !== p.tentativa) return nao('Esta tentativa de passagem não está aberta nesta máquina (ou já foi conferida): nada foi registrado.');
        const r = await retomarLocal(p);
        if (r.ok) abertas.delete(p.sessao);
        return r;
      }),
    async confirmar(sessao, tentativa) {
      const s = d.estado.obter(sessao);
      if (s.chegando?.tentativa === tentativa) {
        await d.estado.confirmarChegada(sessao);
        d.avisar(sessao);
        return;
      }
      if (dona(s) && s.passagens?.at(-1)?.tentativa === tentativa) return;
      throw new ErroPassagem(409, 'esta máquina não registrou a chegada desta tentativa');
    },
    situacao(sessao, tentativa) {
      // Na mesma trava do retomar: enquanto ele roda, a resposta espera. Se a vez não chega no prazo, "não sei",
      // e a pergunta enfileirada não faz nada quando enfim rodar.
      let desistiu = false;
      const vez = d.comTrava(sessao, async () => {
        if (desistiu) return null;
        const s = d.estado.obter(sessao);
        const ultima = s.passagens?.at(-1);
        const recebido = s.chegando?.tentativa === tentativa || (dona(s) && ultima?.para === d.nome && ultima.tentativa === tentativa);
        if (!recebido) await queimar(sessao, tentativa);
        return { recebido };
      });
      let relogio: NodeJS.Timeout | undefined;
      const prazo = new Promise<null>((ok) => {
        relogio = setTimeout(() => {
          desistiu = true;
          ok(null);
        }, prazoSituacao);
      });
      return Promise.race([vez, prazo]).finally(() => clearTimeout(relogio));
    },
    desistir: (sessao, de) =>
      d.comTrava(sessao, async () => {
        const s = d.estado.obter(sessao);
        if (s.chegando?.de === de) {
          await d.estado.desistirChegada(sessao, d.nome, d.agora());
          d.avisar(sessao);
        }
        // O que foi aberto e não chegou a ser registrado também não vale mais.
        abertas.delete(sessao);
        await fs.rm(chegando(sessao), { recursive: true, force: true });
      }),
  };

  // Em simulação, as rotas `/par/*` que agem (enviar, receber, commitar, retomar, destravar) recusam com todas as
  // letras; descrever, andamento e situacao continuam respondendo, sem mexer em nada.
  const recusarSimulado = async (): Promise<never> => {
    throw new ErroPassagem(409, `Simulação: a máquina ${d.nome} está em modo simular (QUADRO_SIMULAR=1) e só descreve: nada é enviado, recebido, commitado nem retomado nela.`);
  };
  const local: Lado = d.simular
    ? {
        ...deVerdade,
        preparar: recusarSimulado,
        ler: recusarSimulado,
        concluir: recusarSimulado,
        desfazer: recusarSimulado,
        abrir: recusarSimulado,
        gravar: recusarSimulado,
        retomar: recusarSimulado,
        confirmar: recusarSimulado,
        desistir: recusarSimulado,
      }
    : deVerdade;

  /** "Não recebi" é definitivo: a tentativa aberta e o que chegou dela saem, e um retomar atrasado é recusado. */
  async function queimar(sessao: string, tentativa: string): Promise<void> {
    if (d.simular) return;
    const aberta = abertas.get(sessao);
    if (aberta !== undefined && aberta !== tentativa) return;
    abertas.delete(sessao);
    await fs.rm(chegando(sessao), { recursive: true, force: true });
  }

  /** A conta e o clone do destino, ou o motivo da recusa. */
  async function conferirDestino(p: { sessao: string; repo: string; contaId: string }): Promise<string | { conta: Conta; repo: RepoLocal }> {
    if (!ehUuid(p.sessao)) return 'Sessão inválida.';
    const conta = d.contas().find((c) => c.id === p.contaId);
    if (!conta) return `Escolha uma conta da máquina ${d.nome}: a conta pedida não existe lá.`;
    const repo = d.reposLocais().find((r) => r.chave.toLowerCase() === p.repo.toLowerCase());
    if (!repo || !(await existe(repo.raiz))) {
      return `A máquina ${d.nome} não tem um clone de ${p.repo} entre as pastas das sessões. O Quadro não clona sozinho: clone o repositório lá e abra uma sessão nele.`;
    }
    if (dona(d.estado.obter(p.sessao))) return `A máquina ${d.nome} já é dona desta sessão.`;
    return { conta, repo };
  }

  /** Receber busca a branch do remoto e cria o worktree: os dois rodam programas da configuração do git daqui (o ssh, os filtros). */
  const semConfiancaAqui = (repo: RepoLocal) => `A máquina ${d.nome} ainda não tem a sua resposta sobre ${repo.raiz}, e receber o assunto busca a branch e cria um worktree nele. Responda "Você confia nesta pasta?" no quadro da ${d.nome} ou, no terminal dela, na pasta do Quadro: npm run confiar -- <pasta>`;

  /** Assunto que já esteve aqui volta para a pasta que tinha; senão, um worktree novo com o nome do de origem. */
  async function pastaDoWorktree(sessao: string, repo: RepoLocal, worktree: string): Promise<string> {
    const antiga = d.estado.obter(sessao).sdk?.cwd;
    return antiga && (await existe(antiga)) ? antiga : path.join(repo.raiz, '.claude', 'worktrees', worktree);
  }

  /** O Claude Code abrevia o nome da pasta de projeto acima de 200 caracteres, e aí não acha a conversa para retomar. */
  async function caminhoLongo(sessao: string, repo: RepoLocal, worktree: string): Promise<string | null> {
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(worktree) || worktree.startsWith('.')) return 'Nome de worktree inválido.';
    const caminho = await pastaDoWorktree(sessao, repo, worktree);
    if (nomeDaPastaDeProjeto(caminho).length <= LIMITE_NOME_DE_PROJETO) return null;
    return `O caminho do worktree na máquina ${d.nome} é longo demais (${caminho}): o Claude Code abrevia o nome da pasta de projeto e não acharia a conversa para retomar. Use um clone mais perto da raiz ou um nome de worktree mais curto.`;
  }

  async function retomarLocal(p: PedidoChegada): Promise<Resposta> {
    const destino = await conferirDestino(p);
    if (typeof destino === 'string') return nao(destino);
    const { conta, repo } = destino;
    if (!(await d.confia(repo.raiz))) return nao(semConfiancaAqui(repo));
    const longo = await caminhoLongo(p.sessao, repo, p.worktree);
    if (longo) return nao(longo);
    const transcricao = path.join(chegando(p.sessao), `${p.sessao}.jsonl`);
    if (!(await existe(transcricao))) return nao('A transcrição não chegou inteira.');
    // Com `core.hooksPath` dentro do repositório, os hooks do worktree novo são os da branch que chegou, que ninguém viu.
    const SEM_HOOKS = ['-c', 'core.hooksPath=/dev/null'];
    const noRepo = (...args: string[]) => git(repo.raiz, ...SEM_HOOKS, ...args);
    if ((await noRepo('check-ref-format', '--branch', p.branch)).codigo !== 0 || p.branch.startsWith('-')) return nao('Nome de branch inválido.');
    const busca = await noRepo('fetch', 'origin', p.branch);
    if (busca.codigo !== 0) return nao(`Não consegui buscar a branch ${p.branch} do remoto: ${linha(busca)}.`);
    const remota = `refs/remotes/origin/${p.branch}`;
    if ((await noRepo('rev-parse', '--verify', '--quiet', `refs/heads/${p.branch}`)).codigo !== 0) {
      const cria = await noRepo('branch', '--no-track', p.branch, remota);
      if (cria.codigo !== 0) return nao(`Não consegui criar a branch ${p.branch}: ${linha(cria)}.`);
    }
    const caminho = await pastaDoWorktree(p.sessao, repo, p.worktree);
    const motivo = await garantirWorktree(noRepo, { caminho, branch: p.branch });
    if (motivo) return nao(motivo);
    const avanca = await git(caminho, ...SEM_HOOKS, 'merge', '--ff-only', remota);
    if (avanca.codigo !== 0) return nao(`A branch ${p.branch} desta máquina não avança até a que chegou (há commits ou alterações só daqui): ${linha(avanca)}.`);
    // A pasta de projeto é a do caminho DAQUI: é nela que o Claude Code procura a conversa ao retomar.
    await copiarSessao({ origem: transcricao, destinoPasta: path.join(conta.pasta, 'projects', nomeDaPastaDeProjeto(caminho)) });
    const agora = d.agora();
    const nomeDeModelo = (v: unknown) => (typeof v === 'string' && /^[\w.:[\]-]{1,80}$/.test(v) ? v : null);
    const modelo = nomeDeModelo(p.modelo);
    const modeloEmUso = nomeDeModelo(p.modeloEmUso);
    // O esforço que veio só vale se for um nível que o SDK daqui aceita; senão, o assunto chega sem ele.
    const esforco = ehEsforco(p.esforco) ? p.esforco : null;
    const pastaDeOrigem = typeof p.pasta === 'string' && p.pasta && p.pasta.length <= 1000 && !p.pasta.includes('\0') ? p.pasta : null;
    await d.estado.registrarChegada(
      p.sessao,
      {
        de: p.de,
        para: d.nome,
        contaId: conta.id,
        tentativa: p.tentativa,
        ...(p.objetivo ? { objetivo: p.objetivo.slice(0, 4000) } : {}),
        ...(p.titulo ? { titulo: p.titulo.slice(0, 300) } : {}),
        pendente: { cwd: caminho, repo: repo.chave, branch: p.branch, contaId: conta.id, criadoEm: agora.toISOString() },
        // O modo não viaja: quem decide o que a sessão faz sem perguntar aqui é a pessoa, aqui.
        sdk: { cwd: caminho, modo: 'default', iniciada: true, proprio: true, ...(pastaDeOrigem ? { avisoChegada: { de: p.de, pasta: pastaDeOrigem } } : {}), ...(modelo ? { modelo } : {}), ...(modeloEmUso ? { modeloEmUso } : {}), ...(esforco ? { esforco } : {}) },
      },
      agora,
    );
    const modoDeLa = p.modo !== 'default' && Object.hasOwn(NOME_DO_MODO, p.modo) ? ` (na ${p.de} estava em «${NOME_DO_MODO[p.modo]}»)` : '';
    await d.estado
      .anotarNoFio(p.sessao, { em: agora.toISOString(), txt: `O assunto chegou da máquina ${p.de} em «${NOME_DO_MODO.default}»${modoDeLa}. A configuração do projeto que vale nele é a do checkout principal daqui, não a da branch que chegou. Para mudar o modo, use o seletor ao lado do campo de mensagem.` })
      .catch(() => {});
    await fs.rm(chegando(p.sessao), { recursive: true, force: true });
    await d.detectar(caminho).catch(() => {});
    await Promise.resolve(d.atualizarIndice()).catch(() => {});
    await registrar(p.sessao, 'feito', { de: p.de, conta: conta.id, caminho, branch: p.branch });
    d.avisar(p.sessao);
    return { ok: true };
  }

  // ---------- outra máquina como ponta ----------

  function remoto(maquinaId: string, nome: string): Lado {
    async function pedir<T>(caminho: string, corpo: unknown, prazoMs = 20_000): Promise<T> {
      const r = await d.maquinas.chamar(maquinaId, { metodo: 'POST', caminho, corpo, prazoMs });
      if (!r.ok) {
        // Com status HTTP, a outra máquina respondeu e recusou; sem ele, ela não respondeu.
        throw new ErroPassagem(r.status ?? 502, r.status === null ? `a máquina ${nome} não respondeu (${r.motivo})` : `a máquina ${nome} recusou: ${r.motivo.replace(/[.\s]+$/, '')}`);
      }
      return r.dados as T;
    }
    async function endereco(sessao: string, caminho: string, tentativa = ''): Promise<{ opcoes: http.RequestOptions; token: string }> {
      const a = await d.maquinas.acesso(maquinaId);
      if ('erro' in a) throw new ErroPassagem(a.status, a.erro);
      const consulta = `arquivo=${encodeURIComponent(caminho)}${tentativa ? `&tentativa=${encodeURIComponent(tentativa)}` : ''}`;
      return { opcoes: { socketPath: a.soquete, path: `/par/transcricao/${sessao}?${consulta}` }, token: a.token };
    }
    return {
      nome,
      descrever: (id) => pedir('/par/passagem/descrever', { id }, 120_000),
      preparar: (id, para, tentativa, visto) => pedir('/par/passagem/preparar', { id, para, tentativa, visto }, 300_000),
      async ler(sessao, caminho) {
        const { opcoes, token } = await endereco(sessao, caminho);
        return new Promise<Readable>((resolve, reject) => {
          const pedido = http.get({ ...opcoes, headers: { Host: '127.0.0.1', Authorization: `Bearer ${token}` } }, (res) => {
            if (res.statusCode === 200) return resolve(res);
            res.resume();
            reject(new ErroPassagem(res.statusCode ?? 502, `a máquina ${nome} recusou a leitura do arquivo`));
          });
          pedido.once('error', () => reject(new ErroPassagem(502, `a máquina ${nome} caiu durante a leitura`)));
        });
      },
      async andamento(id) {
        const r = await d.maquinas.chamar(maquinaId, { caminho: `/par/passagem/${id}/andamento`, prazoMs: 8000 });
        const a = r.ok ? (r.dados as Partial<Andamento> | null) : null;
        if (!a || (a.situacao !== null && a.situacao !== 'passando' && a.situacao !== 'passado')) return null;
        const textoOuNulo = (v: unknown) => (typeof v === 'string' && v ? v : null);
        return { situacao: a.situacao, maquina: textoOuNulo(a.maquina), tentativa: textoOuNulo(a.tentativa) };
      },
      async concluir(id, tentativa) {
        await pedir('/par/passagem/concluir', { id, tentativa });
      },
      async desfazer(id, tentativa) {
        await pedir('/par/passagem/desfazer', { id, tentativa });
      },
      abrir: (p) => pedir('/par/passagem/abrir', p),
      async gravar(sessao, caminho, fluxo, tentativa) {
        const { opcoes, token } = await endereco(sessao, caminho, tentativa);
        await new Promise<void>((resolve, reject) => {
          const pedido = http.request({ ...opcoes, method: 'POST', headers: { Host: '127.0.0.1', Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' } }, (res) => {
            res.resume();
            res.once('end', () => (res.statusCode === 200 ? resolve() : reject(new ErroPassagem(res.statusCode ?? 502, `a máquina ${nome} recusou o arquivo`))));
          });
          pedido.once('error', () => reject(new ErroPassagem(502, `a máquina ${nome} caiu durante o envio`)));
          fluxo.once('error', (e) => {
            pedido.destroy();
            reject(e);
          });
          fluxo.pipe(pedido);
        });
      },
      retomar: (p) => pedir('/par/retomar', p, 300_000),
      async confirmar(sessao, tentativa) {
        await pedir('/par/confirmar', { sessao, tentativa });
      },
      async situacao(sessao, tentativa) {
        // O prazo daqui fica maior que o do destino (5 s): quem responde "não sei" é ele, não o relógio daqui.
        const r = await d.maquinas.chamar(maquinaId, { caminho: `/par/passagem/${sessao}?tentativa=${encodeURIComponent(tentativa)}`, prazoMs: 8000 });
        const recebido = r.ok ? (r.dados as { recebido?: unknown } | null)?.recebido : undefined;
        return typeof recebido === 'boolean' ? { recebido } : null;
      },
      async desistir(sessao, de) {
        await pedir('/par/passagem/desistir', { sessao, de });
      },
    };
  }

  function lado(id: string): Lado | null {
    if (id === MAQUINA_LOCAL) return local;
    const nome = d.maquinas.nomeDe(id);
    return nome ? remoto(id, nome) : null;
  }

  // ---------- quem coordena ----------

  type Pontas = { id: string; de: string; para: string };
  const resultado = (ok: boolean, mensagem: string, passos: string[] = []): ResultadoAcao => ({ ok, simulado: false, mensagem, passos });

  /** O destino recebeu: a origem deixa de ser dona e, só depois, o destino é liberado. */
  async function finalizar(p: Pontas, origem: Lado, destino: Lado, passos: string[], tentativa: string): Promise<ResultadoAcao> {
    try {
      await origem.concluir(p.id, tentativa);
    } catch (e) {
      return resultado(false, `O assunto chegou na máquina ${destino.nome}, mas a ${origem.nome} não registrou que deixou de ser dona (${textoDoErro(e)}). Ele fica travado nas duas: use "Conferir passagem".`, passos);
    }
    try {
      await destino.confirmar(p.id, tentativa);
    } catch (e) {
      return resultado(false, `A máquina ${origem.nome} já passou o assunto, mas a ${destino.nome} não recebeu a confirmação (${textoDoErro(e)}). Ele fica travado lá: use "Conferir passagem".`, passos);
    }
    await registrar(p.id, 'feito', { de: origem.nome, para: destino.nome });
    // O quadro das outras máquinas mudou: busca já, em vez de esperar o próximo ciclo.
    await d.maquinas.atualizar().catch(() => {});
    return resultado(true, `O assunto continuou na máquina ${destino.nome}.`, passos);
  }

  /**
   * Depois de falha ou silêncio: pergunta à origem qual tentativa está em andamento e ao destino se recebeu
   * essa tentativa. Só a resposta "não recebi" devolve o assunto à origem; "não sei" deixa tudo travado.
   */
  async function conferir(p: Pontas, motivo?: string): Promise<ResultadoAcao> {
    const origem = lado(p.de);
    const destino = lado(p.para);
    if (!origem || !destino || p.de === p.para) return resultado(false, 'Máquina desconhecida.');
    if (d.simular) {
      return { ok: true, simulado: true, mensagem: `Simulação: nenhuma máquina foi consultada. A conferência perguntaria à ${origem.nome} como está a passagem e à ${destino.nome} se recebeu o assunto.`, passos: [] };
    }
    const prefixo = motivo ? `${motivo.replace(/[.\s]+$/, '')}. ` : '';
    const andamento = await origem.andamento(p.id).catch(() => null);
    if (andamento === null) {
      return resultado(false, `${prefixo}A máquina ${origem.nome} não respondeu como está a passagem. O assunto fica travado até a conferência: use "Conferir passagem" quando ela voltar.`);
    }
    if (andamento.situacao === null || andamento.maquina !== destino.nome) {
      // A origem não está passando o assunto para este destino: uma chegada registrada lá não vale.
      try {
        await destino.desistir(p.id, origem.nome);
      } catch (e) {
        return resultado(false, `${prefixo}Não há passagem deste assunto em andamento para a máquina ${destino.nome}: ele continua na máquina ${origem.nome}. A ${destino.nome} não respondeu ao pedido de esquecer a chegada (${textoDoErro(e)}); lá ele segue travado.`);
      }
      return resultado(!motivo, `${prefixo}Não há passagem deste assunto em andamento para a máquina ${destino.nome}: ele continua na máquina ${origem.nome}.`);
    }
    const tentativa = andamento.tentativa ?? '';
    const s = await destino.situacao(p.id, tentativa).catch(() => null);
    if (s === null) {
      return resultado(false, `${prefixo}A máquina ${destino.nome} não respondeu se recebeu o assunto. Ele fica travado, sem dono, até a conferência: use "Conferir passagem" quando ela voltar.`);
    }
    if (!s.recebido) {
      try {
        await origem.desfazer(p.id, tentativa);
      } catch (e) {
        return resultado(false, `${prefixo}A máquina ${destino.nome} não recebeu o assunto, mas não consegui destravar na ${origem.nome} (${textoDoErro(e)}). Use "Conferir passagem".`);
      }
      return resultado(false, `${prefixo}A máquina ${destino.nome} não recebeu o assunto: ele continua na máquina ${origem.nome}.`);
    }
    return finalizar(p, origem, destino, [], tentativa);
  }

  /** Uma passagem ou conferência por assunto de cada vez, neste Quadro. */
  const emAndamento = new Set<string>();
  async function sozinho(id: string, fn: () => Promise<ResultadoAcao>): Promise<ResultadoAcao> {
    if (emAndamento.has(id)) return resultado(false, 'Já há uma passagem ou conferência deste assunto em andamento neste Quadro. Espere terminar.');
    emAndamento.add(id);
    try {
      return await fn();
    } finally {
      emAndamento.delete(id);
    }
  }

  async function passar(p: Pontas & { contaDestino: string; visto?: string }): Promise<ResultadoAcao> {
    const origem = lado(p.de);
    const destino = lado(p.para);
    if (!origem || !destino) return resultado(false, 'Máquina desconhecida.');
    if (p.de === p.para) return resultado(false, 'A origem e o destino são a mesma máquina.');
    const tentativa = randomUUID();
    const passos = [
      `Encerrar a sessão do SDK na máquina ${origem.nome} e esperar o processo sair`,
      'Fazer um commit do trabalho em andamento e o push só da branch do assunto (nunca com --force)',
      `Enviar a transcrição e a pasta irmã da sessão ao servidor da máquina ${destino.nome}; credenciais nunca viajam`,
      `Recriar o worktree na máquina ${destino.nome} a partir da branch e deixar a sessão pronta para retomar na conta escolhida`,
      `Registrar no fio "Continuou na máquina ${destino.nome}"; na máquina ${origem.nome} o assunto fica só para leitura`,
    ];
    if (d.simular) {
      // Em simulação nenhum túnel abre: só dá para conferir o assunto quando a origem é esta máquina.
      if (p.de === MAQUINA_LOCAL) {
        const r = await local.descrever(p.id);
        if (!r.ok) return resultado(false, r.mensagem, passos);
      }
      await registrar(p.id, 'simulado', { de: origem.nome, para: destino.nome });
      return { ok: true, simulado: true, mensagem: `Simulação: nada foi encerrado, commitado, enviado nem retomado. O assunto continuaria na máquina ${destino.nome}.`, passos };
    }
    const negado = (de: Lado, r: Negativa, mensagem: string): ResultadoAcao => ({ ...resultado(false, mensagem, passos), ...(de === local && r.confianca ? { confianca: r.confianca } : {}) });
    let descricao: DescricaoSaida;
    try {
      const r = await origem.descrever(p.id);
      if (!r.ok) return negado(origem, r, r.mensagem);
      const vai = lerOQueVaiDeFora(r.descricao.vai);
      if (!vai) return resultado(false, `O Quadro da máquina ${origem.nome} é de uma versão que não mostra tudo o que a passagem leva. Atualize-o antes de passar. Nada foi feito.`, passos);
      descricao = { ...r.descricao, vai };
      if ((vai.arquivos.length || vai.commits.length) && p.visto !== vai.assinatura) {
        const mensagem = p.visto === undefined ? 'Isto vai para o remoto com a branch do assunto. Confira a lista antes de passar.' : MUDOU;
        return { ...resultado(false, `${mensagem} Nada foi feito.`, passos), confirmar: true, passagem: vai };
      }
      // O destino é consultado antes de a origem parar: máquina desligada ou sem o clone não custa nada.
      const aberto = await destino.abrir({ sessao: descricao.sessao, repo: descricao.repo, worktree: descricao.worktree, contaId: p.contaDestino, tentativa });
      if (!aberto.ok) return negado(destino, aberto, `${aberto.mensagem} Nada foi feito.`);
    } catch (e) {
      return resultado(false, `Não consegui começar a passagem: ${textoDoErro(e)}. Nada foi feito.`, passos);
    }
    let arquivos: ArquivoDaSessao[];
    try {
      const pronto = await origem.preparar(p.id, destino.nome, tentativa, descricao.vai.assinatura);
      if (!pronto.ok) return resultado(false, pronto.mensagem, passos);
      arquivos = pronto.arquivos;
    } catch (e) {
      // A origem pode ter se travado sem a resposta chegar: nada foi entregue, e a conferência resolve.
      return conferir(p, `A preparação da passagem na máquina ${origem.nome} falhou (${textoDoErro(e)})`);
    }
    try {
      for (const a of arquivos) await destino.gravar(descricao.sessao, a.caminho, await origem.ler(descricao.sessao, a.caminho), tentativa);
      const { vai: _vai, ...oAssunto } = descricao;
      const r = await destino.retomar({ ...oAssunto, contaId: p.contaDestino, de: origem.nome, tentativa });
      if (!r.ok) {
        // O destino recusou com todas as letras: ele não recebeu, e a origem volta a ser dona.
        await origem.desfazer(p.id, tentativa);
        await registrar(p.id, 'falhou', { de: origem.nome, para: destino.nome, erro: r.mensagem });
        return resultado(false, `${r.mensagem} O assunto continua na máquina ${origem.nome}.`, passos);
      }
    } catch (e) {
      return conferir(p, `A passagem parou no meio (${textoDoErro(e)})`);
    }
    return finalizar(p, origem, destino, passos, tentativa);
  }

  return {
    local,
    passar: (p: Pontas & { contaDestino: string; visto?: string }) => sozinho(p.id, () => passar(p)),
    // A conferência que o próprio `passar` chama depois de uma falha roda dentro da vez dele.
    conferir: (p: Pontas) => sozinho(p.id, () => conferir(p)),
  };
}
