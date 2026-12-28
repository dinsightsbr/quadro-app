// O que não mudou entre duas leituras do quadro continua sendo o mesmo objeto. Assim o React e o React Flow
// refazem só o cartão que mudou, e o painel só relê o assunto quando algo da família dele mudou. O servidor
// avisa a cada ciclo em que qualquer sessão muda, inclusive as headless escondidas: sem isto, cada aviso
// refazia todos os cartões e relia o detalhe e o fio do assunto aberto.

import type { Quadro } from '../../../compartilhado/tipos.ts';
import type { NoQuadro } from './nos.tsx';

const textos = new WeakMap<object, string>();
/** O JSON do objeto, calculado uma vez (os objetos do quadro não são alterados depois de lidos). */
function texto(o: object): string {
  let t = textos.get(o);
  if (t === undefined) {
    t = JSON.stringify(o);
    textos.set(o, t);
  }
  return t;
}

function reaproveitarLista<T extends { id: string }>(antes: T[], nova: T[]): T[] {
  const porId = new Map(antes.map((x) => [x.id, x]));
  let igual = antes.length === nova.length;
  const saida = nova.map((x, i) => {
    const a = porId.get(x.id);
    const mesmo = a !== undefined && texto(a) === texto(x) ? a : x;
    if (mesmo !== antes[i]) igual = false;
    return mesmo;
  });
  return igual ? antes : saida;
}

/** O quadro novo com os assuntos e as contas iguais vindos do anterior. Se só a hora mudou, é o anterior. */
export function reaproveitarQuadro(antes: Quadro | null, novo: Quadro): Quadro {
  if (!antes) return novo;
  const assuntos = reaproveitarLista(antes.assuntos, novo.assuntos);
  const contas = reaproveitarLista(antes.contas, novo.contas);
  // O resto, sem o que a tela não mostra e muda a cada leitura: a hora em que cada quadro foi montado e o "visto
  // em" das outras máquinas. Os assuntos e as contas delas já entraram nas listas acima (juntar.ts).
  const resto = (q: Quadro) =>
    JSON.stringify({ ...q, geradoEm: '', assuntos: 0, contas: 0, maquinas: q.maquinas?.map((m) => ({ ...m, vistoEm: null, quadro: m.quadro ? { ...m.quadro, geradoEm: '', assuntos: 0, contas: 0 } : m.quadro })) });
  if (assuntos === antes.assuntos && contas === antes.contas && resto(antes) === resto(novo)) return antes;
  return { ...novo, assuntos, contas };
}

/** O assunto, os ascendentes e as descendentes; null se o assunto não está no quadro. */
function familia(q: Quadro, id: string): object[] | null {
  const porId = new Map(q.assuntos.map((a) => [a.id, a]));
  let raiz = porId.get(id);
  if (!raiz) return null;
  for (let passos = 0; raiz.pai && porId.has(raiz.pai) && passos < q.assuntos.length; passos += 1) raiz = porId.get(raiz.pai)!;
  const membros = new Map<string, object>();
  const fila = [raiz.id];
  while (fila.length) {
    const a = porId.get(fila.shift()!);
    if (!a || membros.has(a.id)) continue;
    membros.set(a.id, a);
    fila.push(...a.filhas);
  }
  return [...membros.values()];
}

/**
 * Entre duas leituras (a segunda já passada por `reaproveitarQuadro`), mudou algo que o painel do assunto aberto
 * mostra? Conta a família dele e o uso das contas (os medidores e a lista de
 * "Continuar em outra conta"). Na dúvida (sem leitura anterior, assunto fora do quadro), mudou: o painel relê.
 */
export function familiaMudou(antes: Quadro | null, depois: Quadro, id: string | null): boolean {
  if (!id) return false;
  if (!antes) return true;
  if (antes === depois) return false;
  if (antes.contas !== depois.contas) return true;
  const a = familia(antes, id);
  const d = familia(depois, id);
  if (!a || !d) return true;
  return a.length !== d.length || a.some((x, i) => x !== d[i]);
}

const rasoIgual = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => {
  const chaves = Object.keys(a);
  return chaves.length === Object.keys(b).length && chaves.every((k) => Object.is(a[k], b[k]));
};

function mesmoNo(atual: NoQuadro, novo: NoQuadro): boolean {
  if (atual.type !== novo.type || atual.position.x !== novo.position.x || atual.position.y !== novo.position.y || atual.width !== novo.width || atual.height !== novo.height) return false;
  // A área é recalculada a cada layout: vale o que ela diz, não o objeto. O resto (a cor do grupo e quem a troca) conta como no cartão.
  if (atual.type === 'regiao' && novo.type === 'regiao') {
    const { regiao: daAtual, ...restoAtual } = atual.data;
    const { regiao: daNova, ...restoNovo } = novo.data;
    return rasoIgual(daAtual, daNova) && rasoIgual(restoAtual, restoNovo);
  }
  return rasoIgual(atual.data, novo.data);
}

/**
 * Os nós novos do quadro, com os que não mudaram vindos dos que já estão na tela (o mesmo objeto, com a
 * medida que o React Flow guardou nele). Se nenhum mudou, devolve a própria lista atual: nada é refeito.
 */
export function reaproveitarNos(atuais: NoQuadro[], novos: NoQuadro[]): NoQuadro[] {
  const porId = new Map(atuais.map((n) => [n.id, n]));
  let igual = atuais.length === novos.length;
  const saida = novos.map((n, i) => {
    const a = porId.get(n.id);
    const mesmo = a !== undefined && mesmoNo(a, n) ? a : n;
    if (mesmo !== atuais[i]) igual = false;
    return mesmo;
  });
  return igual ? atuais : saida;
}
