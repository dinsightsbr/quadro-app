// Um quadro com todas as máquinas. O servidor devolve o quadro local e, em `maquinas`, o último quadro de
// cada máquina pareada; aqui eles viram um só. O assunto de outra máquina ganha o prefixo dela no id
// (`<maquina>:<id>`), só na interface: é por ele que a API sabe a que servidor repassar o pedido.

import type { Assunto, AssuntoDetalhe, MaquinaInfo, Quadro } from '../../../compartilhado/tipos.ts';

export const LOCAL = 'local';

export const idGlobal = (maquina: string | null | undefined, id: string): string => (maquina && maquina !== LOCAL ? `${maquina}:${id}` : id);

/** O id de máquina é um Host do ssh e o de assunto é um uuid: nenhum dos dois tem `:`. */
export function partirId(id: string): { maquina: string | null; id: string } {
  const i = id.lastIndexOf(':');
  return i < 0 ? { maquina: null, id } : { maquina: id.slice(0, i), id: id.slice(i + 1) };
}

const comIds = (maquina: string, a: Assunto): Assunto => ({ ...a, id: idGlobal(maquina, a.id), pai: a.pai === null ? null : idGlobal(maquina, a.pai), filhas: a.filhas.map((f) => idGlobal(maquina, f)) });

function deOutraMaquina(m: MaquinaInfo, a: Assunto): Assunto {
  const fora = m.estado !== 'ligada';
  return {
    ...comIds(m.id, a),
    contaId: idGlobal(m.id, a.contaId),
    contas: a.contas.map((c) => idGlobal(m.id, c)),
    maquinaId: m.id,
    // Quem passou o assunto adiante já mostra a máquina do novo dono; o resto mostra a própria.
    maquina: fora && a.passagem?.situacao !== 'passado' ? `${a.maquina} (fora do ar)` : a.maquina,
    ...(fora ? { foraDoAr: true } : {}),
  };
}

export function juntarQuadros(q: Quadro): Quadro {
  const outras = (q.maquinas ?? []).filter((m) => !m.local && m.quadro);
  if (outras.length === 0) return q;
  let assuntos: Assunto[] = q.assuntos.map((a) => ({ ...a, maquinaId: LOCAL }));
  const contas = [...q.contas];
  const ocultos = { ...q.ocultos };
  let fechados = q.fechados;
  for (const m of outras) {
    const r = m.quadro!;
    assuntos.push(...r.assuntos.map((a) => deOutraMaquina(m, a)));
    contas.push(...r.contas.map((c) => ({ ...c, id: idGlobal(m.id, c.id), nome: `${c.nome} · ${m.nome}` })));
    ocultos.headless += r.ocultos.headless;
    ocultos.antigas += r.ocultos.antigas;
    // Máquina com um Quadro de antes deste filtro não manda a contagem (e fora do macOS não há o que arquivar).
    ocultos.arquivadas += r.ocultos.arquivadas ?? 0;
    fechados += r.fechados;
  }
  // Um assunto, um cartão: quem passou adiante some quando o novo dono está no quadro.
  const comDono = new Set(assuntos.filter((a) => a.passagem?.situacao !== 'passado').map((a) => a.sessionId));
  assuntos = assuntos.filter((a) => a.passagem?.situacao !== 'passado' || !comDono.has(a.sessionId));
  return { ...q, assuntos, contas, ocultos, fechados };
}

/** A máquina de onde vêm os eventos ao vivo do cartão aberto; null: é desta, ou não há cartão aberto. */
export const maquinaDoCartao = (id: string | null): string | null => (id === null ? null : partirId(id).maquina);

export const filtrarPorMaquina = (q: Quadro, maquina: string): Quadro => ({ ...q, assuntos: q.assuntos.filter((a) => (a.maquinaId ?? LOCAL) === maquina) });

/** O detalhe vem da máquina dona do assunto, com os ids de lá: aqui eles voltam a ser os do quadro. */
export function prefixarDetalhe(maquina: string | null, d: AssuntoDetalhe): AssuntoDetalhe {
  if (!maquina) return d;
  return {
    ...d,
    assunto: comIds(maquina, d.assunto),
    raiz: comIds(maquina, d.raiz),
    familia: d.familia.map((a) => comIds(maquina, a)),
    prs: d.prs.map((p) => ({ ...p, sessoes: p.sessoes.map((s) => idGlobal(maquina, s)) })),
  };
}
