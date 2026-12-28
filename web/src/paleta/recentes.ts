// Os assuntos abertos por último nesta janela, do mais recente para o mais antigo: é a lista do Tab, que vai para o
// outro assunto mais recente, como o Alt+Tab. Fica no `sessionStorage`: vale para esta janela (cada janela tem a
// própria lista) e sobrevive a recarregar a página. Só os ids ficam guardados, nunca o título nem o texto.

export const CHAVE_RECENTES = 'quadro-recentes';
/** Quantos assuntos a lista guarda. */
export const MAXIMO_DE_RECENTES = 12;

type Guardado = Pick<Storage, 'getItem' | 'setItem'>;

function armazem(): Guardado | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    // armazenamento bloqueado: a lista vale só enquanto a página não recarrega
    return null;
  }
}

/** A lista com `id` na frente, sem repetir e sem passar do máximo. */
export function comRecente(lista: readonly string[], id: string): string[] {
  return [id, ...lista.filter((x) => x !== id)].slice(0, MAXIMO_DE_RECENTES);
}

/** A lista guardada (vazia quando não há, ou quando o que está guardado não é uma lista de ids). */
export function lerRecentes(onde: Guardado | null = armazem()): string[] {
  try {
    const lido: unknown = JSON.parse(onde?.getItem(CHAVE_RECENTES) ?? 'null');
    return Array.isArray(lido) ? lido.filter((x): x is string => typeof x === 'string' && x !== '').slice(0, MAXIMO_DE_RECENTES) : [];
  } catch {
    return [];
  }
}

/** Põe o assunto que a pessoa abriu na frente da lista e a guarda. Devolve a lista nova. */
export function registrarRecente(id: string, onde: Guardado | null = armazem()): string[] {
  const nova = comRecente(lerRecentes(onde), id);
  try {
    onde?.setItem(CHAVE_RECENTES, JSON.stringify(nova));
  } catch {
    // sem espaço ou bloqueado: só não lembra
  }
  return nova;
}

/**
 * Para onde o Tab vai: o assunto que a pessoa tinha aberto antes do atual (o primeiro da lista que não é o atual e
 * ainda está no quadro). Sem anterior, o assunto com a atividade mais recente que não seja o atual. null quando não há
 * outro. Apertar de novo volta: o que era o atual passou a ser o anterior.
 */
export function outroRecente(recentes: readonly string[], atual: string | null, assuntos: readonly { id: string; ultimaData: string | null }[]): string | null {
  const noQuadro = new Set(assuntos.map((a) => a.id));
  const anterior = recentes.find((id) => id !== atual && noQuadro.has(id));
  if (anterior) return anterior;
  let melhor: { id: string; ultimaData: string | null } | null = null;
  for (const a of assuntos) {
    if (a.id === atual) continue;
    if (!melhor || (a.ultimaData ?? '') > (melhor.ultimaData ?? '')) melhor = a;
  }
  return melhor?.id ?? null;
}
