// Criar assunto e criar filha pelo quadro. O assunto ganha a branch `assunto/<nome>`, a partir
// da principal do remoto, e um worktree; a sessão é aberta pelo Claude Agent SDK, com o objetivo como
// primeira mensagem. A filha bifurca a sessão do pai e roda na pasta dele, só para leitura (sem as
// ferramentas de escrita); se vai escrever, ganha branch e worktree próprios. Em modo simular nada é criado nem aberto.

import { ehNomeDeModelo } from '../../compartilhado/modelos.ts';
import { randomUUID } from 'node:crypto';
import { nomeDaBranch, urlDaIssue } from '../../compartilhado/elo.ts';
import path from 'node:path';
import type { ContaComUso, Esforco, ModoPermissao, PedidoFilha, PedidoNovoAssunto, RepoLocal, ResultadoAcao } from '../../compartilhado/tipos.ts';
import type { Estado } from '../estado.ts';
import type { Rodar } from '../exec.ts';
import type { Registrar } from './registro.ts';
import { garantirWorktree } from './worktree.ts';
import { ehModoDoQuadro, MODO_PADRAO } from '../../compartilhado/modos.ts';
import { ehEsforco, ROTULO_ESFORCO } from '../../compartilhado/esforcos.ts';

export { MODOS_DO_QUADRO } from '../../compartilhado/modos.ts';
export const MAX_MENSAGEM = 100_000;
const MAX_OBJETIVO = 4000;
const ROTULO_MODO: Record<ModoPermissao, string> = {
  default: 'pedindo permissão para comandos e escritas',
  acceptEdits: 'aceitando edições de arquivo sem perguntar',
  plan: 'em modo de planejamento',
  auto: 'no modo automático (o classificador do Claude Code decide; o que ele não decide vem para você, e a guarda do Quadro vale antes)',
};

export type DepsNovoAssunto = {
  simular: boolean;
  rodar: Rodar;
  git: string;
  estado: Estado;
  registrar: Registrar;
  uuid?: () => string;
  agora?: () => Date;
  /** Abre a sessão do SDK e manda a primeira mensagem. Nunca é chamado em modo simular. */
  abrirSessao: (id: string, primeiraMensagem: string) => void | Promise<void>;
};

type Resultado = ResultadoAcao & { assuntoId?: string };
const recusa = (mensagem: string): Resultado => ({ ok: false, simulado: false, mensagem, passos: [] });
const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Nome da branch e do worktree: até cinco palavras do objetivo, sem acento, mais o começo do id. */
export function nomeDoAssunto(objetivo: string, id: string): string {
  const palavras = objetivo
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 5);
  const base = palavras.join('-').slice(0, 40).replace(/-+$/, '');
  return `${base || 'assunto'}-${id.replace(/[^a-z0-9]/gi, '').slice(0, 4).toLowerCase()}`;
}

export const lugarDoWorktree = (raiz: string, nome: string) => ({ branch: `assunto/${nome}`, caminho: path.join(raiz, '.claude', 'worktrees', `assunto-${nome}`) });

/** O lugar do assunto que nasce de uma issue: a branch `tipo/<n>-nome` e o worktree com o mesmo nome. */
function lugarDaIssue(repo: RepoLocal, issue: IssueEscolhida): { branch: string; caminho: string } {
  const branch = nomeDaBranch({ titulo: issue.titulo, numero: issue.numero, docs: /docs$/i.test(repo.nome) });
  return { branch, caminho: path.join(repo.raiz, '.claude', 'worktrees', branch.replace(/[^A-Za-z0-9._-]+/g, '-')) };
}

/**
 * A issue escolhida em "Novo assunto", como o servidor a leu (nada dela vem do pedido). `texto`: o bloco com o texto dela
 * (`blocoDaIssue`), só quando a pessoa o viu antes; ausente, a sessão só recebe o número.
 */
export type IssueEscolhida = { numero: number; titulo: string; texto?: string };
const descreverConta = (c: ContaComUso) => `na conta ${c.nome}`;

/** `semConfianca`: a pessoa não confia no repositório. A sessão roda na própria pasta: criar worktree roda hooks do git dela. */
export async function criarAssunto(d: DepsNovoAssunto, e: { pedido: PedidoNovoAssunto; repo: RepoLocal | null; conta: ContaComUso | null; issue?: IssueEscolhida | null; semConfianca?: boolean }): Promise<Resultado> {
  const objetivo = e.pedido.objetivo.trim();
  const modo = e.pedido.modo ?? MODO_PADRAO;
  const modelo = e.pedido.modelo?.trim() || undefined;
  // Sem esforço no pedido (ou null), o assunto nasce sem ele: vale o padrão da conta.
  const esforco = e.pedido.esforco ?? undefined;
  if (!objetivo) return recusa('Escreva o objetivo do assunto: ele é a primeira mensagem da sessão.');
  if (objetivo.length > MAX_OBJETIVO) return recusa(`O objetivo passa de ${MAX_OBJETIVO} caracteres.`);
  if (!e.repo) return recusa('Não achei esse repositório nesta máquina: escolha um da lista ou digite o caminho completo de uma pasta. Nada foi feito.');
  if (!e.conta) return recusa('Conta desconhecida. Nada foi feito.');
  if (!ehModoDoQuadro(modo)) return recusa('Modo de permissão desconhecido. Nada foi feito.');
  if (modelo && !ehNomeDeModelo(modelo)) return recusa('Nome de modelo inválido. Nada foi feito.');
  if (esforco !== undefined && !ehEsforco(esforco)) return recusa('Esforço desconhecido. Nada foi feito.');
  const pediuIssue = e.pedido.issue !== undefined && e.pedido.issue !== null;
  if (pediuIssue && (!e.issue || e.issue.numero !== e.pedido.issue)) return recusa('Não achei essa issue aberta neste repositório. Nada foi feito.');
  const issue = pediuIssue ? e.issue! : null;

  const id = (d.uuid ?? randomUUID)();
  // Pasta sem git ou sem confiança: a sessão roda nela mesma. Não há branch nem worktree a criar.
  const naPropria = e.repo.semGit || e.semConfianca;
  const { branch, caminho } = naPropria ? { branch: '', caminho: e.repo.raiz } : issue ? lugarDaIssue(e.repo, issue) : lugarDoWorktree(e.repo.raiz, nomeDoAssunto(objetivo, id));
  const origem = issue ? { tipo: 'issue' as const, repo: e.repo.chave, numero: issue.numero, url: urlDaIssue({ repo: e.repo.chave, numero: issue.numero }) } : null;
  const passos = [
    e.semConfianca ? `Usar a pasta ${caminho} como está, sem ler a configuração do projeto (você não marcou confiança nela)` : e.repo.semGit ? `Usar a pasta ${caminho} como está (ela não é um repositório git)` : `Criar o worktree ${caminho} com a branch ${branch}, a partir da branch principal do remoto`,
    ...(issue ? [`Ligar o assunto à issue #${issue.numero} (${issue.titulo})`] : []),
    `Criar o assunto com o objetivo "${objetivo}"`,
    `Abrir a sessão pelo Claude Agent SDK ${descreverConta(e.conta)}, nessa pasta, com ${modelo ? `o modelo ${modelo}` : 'o modelo padrão da conta'}, esforço ${esforco ? ROTULO_ESFORCO[esforco] : 'padrão da conta'}, ${ROTULO_MODO[modo]}`,
    issue?.texto ? 'Enviar o objetivo como primeira mensagem, com o texto da issue marcado como de outra pessoa' : 'Enviar o objetivo como primeira mensagem',
  ];
  const detalhe = { repo: e.repo.chave, caminho, branch, conta: e.conta.id, modelo: modelo ?? null, esforco: esforco ?? null, modo, issue: issue?.numero ?? null };
  if (d.simular) {
    await d.registrar({ acao: 'novo-assunto', alvo: e.repo.chave, resultado: 'simulado', simulado: true, detalhe });
    return { ok: true, simulado: true, mensagem: `Simulação: nada foi criado. O assunto abriria ${descreverConta(e.conta)}, ${branch ? `na branch ${branch}` : `na pasta ${caminho}`}.`, passos };
  }

  const git = (...args: string[]) => d.rodar(d.git, ['-C', e.repo!.raiz, ...args], { timeoutMs: 60_000 });
  const motivo = naPropria ? null : await garantirWorktree(git, { caminho, branch });
  if (motivo) {
    await d.registrar({ acao: 'novo-assunto', alvo: e.repo.chave, resultado: 'falhou', simulado: false, detalhe: { ...detalhe, erro: motivo } });
    return { ok: false, simulado: false, mensagem: motivo, passos };
  }
  const agora = (d.agora ?? (() => new Date()))();
  await d.estado.criarSessao(
    id,
    { objetivo, pendente: { cwd: caminho, repo: e.repo.chave, branch, contaId: e.conta.id, criadoEm: agora.toISOString() }, sdk: { cwd: caminho, modo, ...(modelo ? { modelo } : {}), ...(esforco ? { esforco } : {}), ...(e.semConfianca ? { semProjeto: true } : {}) }, ...(origem ? { origem } : {}) },
    agora,
  );
  try {
    await d.abrirSessao(id, issue?.texto ? `${objetivo}\n\n${issue.texto}` : objetivo);
  } catch (erro) {
    await d.registrar({ acao: 'novo-assunto', alvo: id, resultado: 'falhou', simulado: false, detalhe: { ...detalhe, erro: textoDoErro(erro) } });
    return { ok: false, simulado: false, mensagem: `O assunto foi criado, mas a sessão não abriu: ${textoDoErro(erro)}. Mande a mensagem de novo pelo painel.`, passos, assuntoId: id };
  }
  await d.registrar({ acao: 'novo-assunto', alvo: id, resultado: 'feito', simulado: false, detalhe });
  return { ok: true, simulado: false, mensagem: `Assunto criado ${descreverConta(e.conta)}${e.semConfianca ? ', na própria pasta e sem a configuração do projeto' : ''}. A sessão já recebeu o objetivo.`, passos, assuntoId: id };
}

export type PaiDaFilha = {
  id: string;
  /** Pasta em que a sessão do pai é retomada. */
  cwd: string;
  contaId: string;
  repoChave: string;
  branch: string | null;
  /** Checkout principal do repositório; necessário para a filha que escreve. */
  raiz: string | null;
  /** Modelo em uso no pai: a filha continua com ele, para levar o raciocínio. */
  modelo?: string;
  /** Esforço que a pessoa escolheu no pai: a filha nasce com ele (sem escolha, vale o da conta). */
  esforco?: Esforco;
};

export async function criarFilha(d: DepsNovoAssunto, e: { pai: PaiDaFilha; conta: ContaComUso | null; pedido: PedidoFilha }): Promise<Resultado> {
  const mensagem = e.pedido.mensagem.trim();
  if (!mensagem) return recusa('Diga qual é o foco da filha: é a primeira mensagem dela.');
  if (mensagem.length > MAX_MENSAGEM) return recusa('A mensagem é grande demais.');
  if (!e.conta) return recusa('A conta do assunto pai não está mais na lista. Nada foi feito.');
  if (e.pedido.escreve && !e.pai.raiz) return recusa('Não achei o checkout principal do repositório do pai para criar o worktree da filha. Nada foi feito.');

  const id = (d.uuid ?? randomUUID)();
  const proprio = e.pedido.escreve ? lugarDoWorktree(e.pai.raiz!, nomeDoAssunto(mensagem, id)) : null;
  const cwd = proprio?.caminho ?? e.pai.cwd;
  const branch = proprio?.branch ?? e.pai.branch ?? '';
  const passos = [
    ...(proprio ? [`Criar o worktree ${proprio.caminho} com a branch ${proprio.branch}, a partir da branch principal do remoto`] : []),
    `Criar a filha ligada ao assunto pai, na pasta ${cwd}`,
    `Abrir a sessão pelo Claude Agent SDK ${descreverConta(e.conta)}, bifurcando a sessão do pai (resume com forkSession)`,
    'Enviar a mensagem como primeira mensagem da filha',
  ];
  const detalhe = { pai: e.pai.id, cwd, branch, conta: e.conta.id, escreve: e.pedido.escreve };
  if (d.simular) {
    await d.registrar({ acao: 'nova-filha', alvo: e.pai.id, resultado: 'simulado', simulado: true, detalhe });
    return { ok: true, simulado: true, mensagem: `Simulação: nada foi criado. A filha bifurcaria a sessão do pai ${descreverConta(e.conta)}.`, passos };
  }

  if (proprio) {
    const git = (...args: string[]) => d.rodar(d.git, ['-C', e.pai.raiz!, ...args], { timeoutMs: 60_000 });
    const motivo = await garantirWorktree(git, proprio);
    if (motivo) {
      await d.registrar({ acao: 'nova-filha', alvo: e.pai.id, resultado: 'falhou', simulado: false, detalhe: { ...detalhe, erro: motivo } });
      return { ok: false, simulado: false, mensagem: motivo, passos };
    }
  }
  const agora = (d.agora ?? (() => new Date()))();
  await d.estado.criarSessao(
    id,
    {
      pai: e.pai.id,
      pendente: { cwd, repo: e.pai.repoChave, branch, contaId: e.conta.id, criadoEm: agora.toISOString() },
      sdk: { cwd, modo: proprio ? MODO_PADRAO : 'default', bifurcarDe: e.pai.id, ...(e.pai.modelo ? { modelo: e.pai.modelo } : {}), ...(e.pai.esforco ? { esforco: e.pai.esforco } : {}), ...(proprio ? { proprio: true } : { leitura: true }) },
    },
    agora,
  );
  try {
    await d.abrirSessao(id, mensagem);
  } catch (erro) {
    await d.registrar({ acao: 'nova-filha', alvo: id, resultado: 'falhou', simulado: false, detalhe: { ...detalhe, erro: textoDoErro(erro) } });
    return { ok: false, simulado: false, mensagem: `A filha foi criada, mas a sessão não abriu: ${textoDoErro(erro)}. Mande a mensagem de novo pelo painel.`, passos, assuntoId: id };
  }
  await d.registrar({ acao: 'nova-filha', alvo: id, resultado: 'feito', simulado: false, detalhe });
  return { ok: true, simulado: false, mensagem: `Filha criada ${descreverConta(e.conta)}${proprio ? `, com a branch ${proprio.branch}` : ', na pasta do pai'}.`, passos, assuntoId: id };
}
