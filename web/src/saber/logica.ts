// A lista por estado e o que a tela Máquinas diz da versão de cada Quadro.

import { esperaQueAcabaSozinha } from '../../../compartilhado/esperas.ts';
import { grupoDoAssunto, type GrupoDoAssunto } from '../../../compartilhado/grupoDoAssunto.ts';
import type { Assunto, VersaoDoQuadro } from '../../../compartilhado/tipos.ts';
import { plural } from '../comum/formatos.ts';

export { grupoDoAssunto };
export type GrupoEstado = GrupoDoAssunto;
export const GRUPOS: { grupo: GrupoEstado; rotulo: string; classe: string }[] = [
  { grupo: 'precisa', rotulo: 'Precisa de você', classe: 'wait' },
  { grupo: 'pronto', rotulo: 'Pronto para revisar', classe: 'done' },
  { grupo: 'rodando', rotulo: 'Rodando', classe: 'run' },
  { grupo: 'parado', rotulo: 'Parado', classe: '' },
];

/**
 * Os grupos da vista Por estado: os de sempre e, logo depois de "Precisa de você", "Esperando
 * algo de fora": o assunto parado (ou aguardando mensagem) cujo PR está com o CI rodando, com a janela da conta cortada
 * ou com tarefa em segundo plano. O que só espera revisão continua em "Pronto para revisar" (é ali que se olha o
 * PR), com a linha da espera. O grupo é só da lista: `grupoDoAssunto` (o da paleta) não muda.
 */
export type GrupoDaLista = GrupoEstado | 'espera';
export const GRUPOS_DA_LISTA: { grupo: GrupoDaLista; rotulo: string; classe: string }[] = [GRUPOS[0]!, { grupo: 'espera', rotulo: 'Esperando algo de fora', classe: 'espera' }, ...GRUPOS.slice(1)];

export const grupoNaLista = (a: Assunto): GrupoDaLista => {
  const g = grupoDoAssunto(a);
  return (g === 'pronto' || g === 'parado') && esperaQueAcabaSozinha(a) ? 'espera' : g;
};

export function agruparNaLista(assuntos: Assunto[]): { grupo: GrupoDaLista; rotulo: string; classe: string; assuntos: Assunto[] }[] {
  const recente = (a: Assunto) => (a.ultimaData ? Date.parse(a.ultimaData) : 0) || 0;
  return GRUPOS_DA_LISTA.map((g) => ({ ...g, assuntos: assuntos.filter((a) => grupoNaLista(a) === g.grupo).sort((x, y) => recente(y) - recente(x)) })).filter((g) => g.assuntos.length > 0);
}

export type SituacaoVersao ={ texto: string; tom: 'ok' | 'aviso' | 'ruim' | 'neutro'; nota: string | null };

/** O que a linha da máquina diz: em dia, N commits atrás, atualizando, atualizado (falta reiniciar) e por que não. */
export function situacaoDaVersao(v: VersaoDoQuadro): SituacaoVersao {
  const notas: string[] = [];
  if (v.ultima && !v.ultima.ok) notas.push(v.ultima.mensagem);
  if (v.erroBusca) notas.push(`A última busca da origin/main falhou: ${v.erroBusca}`);
  if (v.impedimento) notas.push(v.impedimento);
  const nota = () => (notas.length ? notas.join(' ') : null);
  if (v.atualizando) return { texto: 'atualizando…', tom: 'neutro', nota: nota() };
  // A pasta já está no commit novo e o processo ainda roda o de antes: falta reiniciar.
  if (v.commit && v.checkout && v.commit !== v.checkout) {
    const falta = v.reinicio === 'systemd' ? 'Atualizado; o Quadro reinicia sozinho em instantes.' : 'Atualizado; reinicie o servidor do Quadro para valer.';
    notas.unshift(falta);
    return { texto: 'atualizado', tom: 'aviso', nota: nota() };
  }
  if (v.atras === null) return { texto: 'sem saber da origin/main', tom: 'neutro', nota: nota() };
  if (v.atras === 0) return { texto: 'em dia', tom: v.impedimento ? 'aviso' : 'ok', nota: nota() };
  return { texto: `${plural(v.atras, 'commit', 'commits')} atrás`, tom: 'aviso', nota: nota() };
}

/** O botão aparece com algo a trazer, nada no caminho, nenhuma outra atualização e a máquina respondendo. */
export function podeAtualizar(v: VersaoDoQuadro, ligada: boolean): boolean {
  return ligada && !v.atualizando && !v.impedimento && (v.atras ?? 0) > 0 && !(v.commit && v.checkout && v.commit !== v.checkout);
}
