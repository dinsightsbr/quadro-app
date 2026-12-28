import path from 'node:path';
import type { EstadoCartao, EtapaProgresso, Progresso, SituacaoPr } from '../compartilhado/tipos.ts';

export type EntradaProgresso = {
  objetivoFixado: boolean;
  /** Estado da conversa principal e de cada filha. */
  conversas: EstadoCartao[];
  /** Situação de cada PR do assunto e das filhas. */
  prs: SituacaoPr[];
  /** Pastas do assunto com a contagem de alterações não commitadas (null: o `git status` falhou, a pasta não foi conferida). */
  worktrees: { caminho: string; alteracoes: number | null }[];
  /** Pedidos de permissão sem resposta; numa conversa de fora do Quadro não há como saber, e vem 0. */
  aprovacoesPendentes: number;
  /** Branches cuja busca de PRs no GitHub falhou: sem ela não dá para dizer que não há PR aberto. */
  consultasFalhas?: number;
};

const n = (qtd: number, um: string, varios: string) => `${qtd} ${qtd === 1 ? um : varios}`;

const ROTULO_ESTADO: [EstadoCartao, string, string][] = [
  ['trabalhando', 'trabalhando', 'trabalhando'],
  ['esperando', 'esperando você', 'esperando você'],
  ['parada', 'parada', 'paradas'],
  ['aguardando', 'aguardando a sessão', 'aguardando a sessão'],
];

const ROTULO_PR: [SituacaoPr, string, string][] = [
  ['mergeado', 'mergeado', 'mergeados'],
  ['fechado', 'fechado', 'fechados'],
  ['aprovado', 'aprovado', 'aprovados'],
  ['aberto', 'aberto', 'abertos'],
  ['rascunho', 'rascunho', 'rascunhos'],
  ['desconhecido', 'com status desconhecido', 'com status desconhecido'],
];

function contar<T extends string>(itens: T[], rotulos: [T, string, string][]): string {
  return rotulos
    .map(([chave, um, varios]) => [itens.filter((i) => i === chave).length, um, varios] as const)
    .filter(([qtd]) => qtd > 0)
    .map(([qtd, um, varios]) => n(qtd, um, varios))
    .join(', ');
}

/**
 * O progresso é calculado, não declarado. "Pronto para fechar" exige: todos os PRs mergeados ou fechados, nenhuma
 * conversa trabalhando, nenhuma aprovação pendente e as pastas limpas.
 * Quem decide que o objetivo foi cumprido é a pessoa; o quadro nunca fecha sozinho.
 * "Não sei" conta como pendência: busca no GitHub que falhou e pasta que não deu para conferir.
 */
export function calcularProgresso(e: EntradaProgresso): Progresso {
  const trabalhando = e.conversas.filter((c) => c === 'trabalhando').length;
  const abertos = e.prs.filter((s) => s === 'aberto' || s === 'rascunho' || s === 'aprovado').length;
  const desconhecidos = e.prs.filter((s) => s === 'desconhecido').length;
  const falhas = e.consultasFalhas ?? 0;
  const sujos = e.worktrees.filter((w) => (w.alteracoes ?? 0) > 0);
  const naoConferidas = e.worktrees.filter((w) => w.alteracoes === null);
  const alteracoes = sujos.reduce((s, w) => s + (w.alteracoes ?? 0), 0);
  const detalhePastas = [sujos.length ? n(alteracoes, 'alteração não commitada', 'alterações não commitadas') : '', naoConferidas.length ? n(naoConferidas.length, 'pasta não conferida', 'pastas não conferidas') : ''];

  const etapas: EtapaProgresso[] = [
    { id: 'objetivo', rotulo: 'Objetivo fixado', feito: e.objetivoFixado, detalhe: e.objetivoFixado ? 'fixado' : 'ainda não fixado' },
    {
      id: 'conversas',
      rotulo: 'Nenhuma conversa trabalhando',
      feito: trabalhando === 0,
      detalhe: contar(e.conversas, ROTULO_ESTADO) || 'nenhuma conversa',
    },
    {
      id: 'prs',
      rotulo: 'PRs mergeados ou fechados',
      feito: abertos === 0 && desconhecidos === 0 && falhas === 0,
      detalhe: [contar(e.prs, ROTULO_PR) || (falhas ? '' : 'nenhum PR'), falhas ? 'não consegui consultar o GitHub' : ''].filter(Boolean).join(' · '),
    },
    {
      id: 'worktrees',
      rotulo: 'Pastas sem alteração pendente',
      feito: sujos.length === 0 && naoConferidas.length === 0,
      detalhe: e.worktrees.length === 0 ? 'nenhuma pasta para conferir' : detalhePastas.filter(Boolean).join(', ') || 'tudo commitado',
    },
  ];

  const pendencias: string[] = [];
  for (const w of sujos) pendencias.push(`${n(w.alteracoes ?? 0, 'alteração não commitada', 'alterações não commitadas')} em ${path.basename(w.caminho)}`);
  for (const w of naoConferidas) pendencias.push(`não consegui conferir a pasta ${path.basename(w.caminho)} (o git status falhou ou demorou demais)`);
  if (trabalhando) pendencias.push(`${n(trabalhando, 'conversa', 'conversas')} ainda trabalhando`);
  if (abertos) pendencias.push(n(abertos, 'PR ainda aberto', 'PRs ainda abertos'));
  if (desconhecidos) pendencias.push(`${n(desconhecidos, 'PR', 'PRs')} com status desconhecido`);
  if (falhas) pendencias.push(`não consegui consultar no GitHub os PRs de ${n(falhas, 'branch', 'branches')}`);
  if (e.aprovacoesPendentes) pendencias.push(n(e.aprovacoesPendentes, 'aprovação pendente', 'aprovações pendentes'));

  return {
    etapas,
    feitas: etapas.filter((x) => x.feito).length,
    total: etapas.length,
    prontoParaFechar: pendencias.length === 0,
    pendencias,
  };
}
