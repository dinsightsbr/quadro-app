// O que a paleta (Cmd+K) acha, sem DOM: assuntos de todas as máquinas, telas, máquinas e ações. Cada item diz o que a
// busca lê (`titulo` e `busca`) e o que o Enter faz (`acao`, um dado: quem executa é o App). As ações do "assunto
// atual" aparecem sempre, com o motivo quando não valem, para a pessoa saber que existem.

import type { Assunto } from '../../../compartilhado/tipos.ts';
import { grupoDoAssunto, GRUPOS } from '../saber/logica.ts';
import { ABAS, type Aba } from './atalhos.ts';

export type AcaoDaPaleta =
  | { tipo: 'aba'; aba: Aba }
  | { tipo: 'assunto'; id: string }
  | { tipo: 'maquina'; maquina: string }
  | { tipo: 'novo-assunto' }
  | { tipo: 'passar'; id: string }
  | { tipo: 'conta'; id: string }
  | { tipo: 'plano'; id: string }
  | { tipo: 'atualizar'; maquina: string; nome: string }
  | { tipo: 'sair' };

export type TipoDoItem = 'assunto' | 'aba' | 'maquina' | 'acao';

export type ItemDaPaleta = {
  chave: string;
  tipo: TipoDoItem;
  titulo: string;
  /** A segunda linha, à vista. */
  detalhe: string;
  /** O que mais a busca lê (não aparece). */
  busca: string;
  acao: AcaoDaPaleta;
  /** Por que o Enter não faz nada agora (a linha aparece apagada, com o motivo). */
  indisponivel?: string;
  /** Desempate na busca. */
  peso?: number;
  /** Atalho à vista na linha (o G da aba). */
  atalho?: string;
};

export type MaquinaDaPaleta = { id: string; nome: string; local: boolean; estado: string };

export type EntradaDaPaleta = {
  /** Os assuntos de todas as máquinas (o quadro juntado, sem o filtro por máquina). */
  assuntos: readonly Assunto[];
  contas: readonly { id: string; nome: string }[];
  maquinas: readonly MaquinaDaPaleta[];
  /** O assunto do painel aberto. */
  atual: Assunto | null;
};

const ROTULO_GRUPO = Object.fromEntries(GRUPOS.map((g) => [g.grupo, g.rotulo])) as Record<string, string>;
const issueCurta = (a: Assunto) => (a.issue ? `${a.issue.repo.slice(a.issue.repo.lastIndexOf('/') + 1)}#${a.issue.numero}` : null);
const SEM_ATUAL = 'Abra um assunto antes (clique num cartão)';
const SEM_SESSAO = 'Só assunto com sessão aberta pelo Quadro';

export function montarItens(e: EntradaDaPaleta): ItemDaPaleta[] {
  const nomeDaConta = new Map(e.contas.map((c) => [c.id, c.nome]));
  const itens: ItemDaPaleta[] = [];

  // As ações primeiro: no empate da busca, "Novo assunto" vem antes de um assunto chamado "Novo…".
  itens.push({ chave: 'acao:novo', tipo: 'acao', titulo: 'Novo assunto', detalhe: 'abre o formulário no quadro', busca: 'criar sessão', acao: { tipo: 'novo-assunto' }, peso: 2 });
  const a = e.atual;
  const doAtual = a ? a.titulo : '';
  itens.push({ chave: 'acao:passar', tipo: 'acao', titulo: 'Passar o assunto atual', detalhe: a ? `${doAtual}: escolher a outra máquina e a conta de lá` : 'para outra máquina', busca: 'mover máquina', acao: { tipo: 'passar', id: a?.id ?? '' }, indisponivel: !a ? SEM_ATUAL : !a.quadro ? SEM_SESSAO : undefined });
  itens.push({ chave: 'acao:conta', tipo: 'acao', titulo: 'Continuar em outra conta', detalhe: a ? `${doAtual}: a lista de contas` : 'troca a conta do assunto aberto', busca: 'trocar conta limite', acao: { tipo: 'conta', id: a?.id ?? '' }, indisponivel: a ? undefined : SEM_ATUAL });
  itens.push({ chave: 'acao:plano', tipo: 'acao', titulo: 'Modo Planejar no assunto atual', detalhe: a ? `${doAtual}: põe a sessão no modo Planejar (planeja antes de editar)` : 'modo Planejar no assunto aberto', busca: 'planejar plan modo', acao: { tipo: 'plano', id: a?.id ?? '' }, indisponivel: !a ? SEM_ATUAL : !a.quadro ? SEM_SESSAO : undefined });

  itens.push({ chave: 'acao:sair', tipo: 'acao', titulo: 'Sair deste navegador', detalhe: 'encerra a sessão daqui; para voltar: npm run entrar', busca: 'logout encerrar sessão entrada', acao: { tipo: 'sair' } });

  for (const m of e.maquinas) {
    const fora = !m.local && m.estado !== 'ligada';
    itens.push({ chave: `acao:atualizar:${m.id}`, tipo: 'acao', titulo: `Atualizar o Quadro do ${m.nome}`, detalhe: 'abre Máquinas com a confirmação de sempre', busca: 'versão nova', acao: { tipo: 'atualizar', maquina: m.id, nome: m.nome }, indisponivel: fora ? `${m.nome} está ${m.estado}` : undefined });
  }
  for (const x of ABAS) itens.push({ chave: `aba:${x.id}`, tipo: 'aba', titulo: x.nome, detalhe: x.dica, busca: `tela aba ${x.id}`, acao: { tipo: 'aba', aba: x.id }, atalho: `G ${x.letra.toUpperCase()}`, peso: 1 });

  for (const s of e.assuntos) {
    const issue = issueCurta(s);
    const conta = nomeDaConta.get(s.contaId) ?? s.contaId;
    const grupo = grupoDoAssunto(s);
    const partes = [ROTULO_GRUPO[grupo], issue, s.maquina, conta].filter(Boolean);
    itens.push({
      chave: `assunto:${s.id}`,
      tipo: 'assunto',
      titulo: s.titulo,
      detalhe: partes.join(' · '),
      busca: [...partes, s.repo.nome, s.branch].filter(Boolean).join(' '),
      acao: { tipo: 'assunto', id: s.id },
      peso: grupo === 'precisa' ? 1 : 0,
    });
  }

  for (const m of e.maquinas) {
    itens.push({ chave: `maquina:${m.id}`, tipo: 'maquina', titulo: m.nome, detalhe: `${m.local ? 'esta máquina' : m.estado}: o quadro só com os assuntos dela`, busca: `máquina filtrar ${m.local ? 'esta máquina' : m.estado}`, acao: { tipo: 'maquina', maquina: m.id } });
  }
  return itens;
}

/** A lista com a consulta vazia: "Novo assunto", as ações do assunto aberto, quem espera você (até 8) e as abas. */
export function iniciais(itens: readonly ItemDaPaleta[]): ItemDaPaleta[] {
  const novo = itens.filter((i) => i.acao.tipo === 'novo-assunto');
  const doAtual = itens.filter((i) => (i.acao.tipo === 'passar' || i.acao.tipo === 'conta' || i.acao.tipo === 'plano') && !i.indisponivel);
  const esperando = itens.filter((i) => i.tipo === 'assunto' && i.peso === 1).slice(0, 8);
  const abas = itens.filter((i) => i.tipo === 'aba');
  return [...novo, ...doAtual, ...esperando, ...abas];
}
