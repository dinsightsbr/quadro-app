// O rascunho do que a pessoa está escrevendo: o campo de mensagem de cada assunto e o objetivo do "Novo assunto" ficam
// guardados no navegador a cada mudança (também o texto ditado, enquanto chega) e voltam quando o campo é montado de
// novo: a página recarregou, o painel fechou e abriu, a pessoa foi a outro assunto e voltou. Sai ao enviar com sucesso.
//
// Fica só no `localStorage` desta origem (como os comentários dos artefatos): não vai para o servidor, para log nem
// para outra máquina. Tem limite: até `MAX_CARACTERES` por rascunho, `MAX_RASCUNHOS` rascunhos (sai o mais antigo) e
// `VALIDADE_MS` de idade. Armazém cheio, bloqueado ou com lixo nunca derruba a tela: o campo segue só na memória.

import { useCallback, useRef, useState } from 'react';

export const PREFIXO = 'quadro-rascunho:';
export const MAX_CARACTERES = 100_000;
export const MAX_RASCUNHOS = 40;
export const VALIDADE_MS = 30 * 24 * 3_600_000;

type Guardado = { t: string; em: number };
type Armazem = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

function armazemPadrao(): Armazem | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function lerGuardado(bruto: string | null): Guardado | null {
  if (!bruto) return null;
  try {
    const g = JSON.parse(bruto) as Partial<Guardado> | null;
    return g && typeof g.t === 'string' && typeof g.em === 'number' ? { t: g.t, em: g.em } : null;
  } catch {
    return null;
  }
}

/** As chaves dos rascunhos guardados, com a data de cada um (o que não dá para ler entra com data 0: sai primeiro). */
function guardados(a: Armazem): { chave: string; em: number }[] {
  const lista: { chave: string; em: number }[] = [];
  for (let i = 0; i < a.length; i += 1) {
    const chave = a.key(i);
    if (chave?.startsWith(PREFIXO)) lista.push({ chave, em: lerGuardado(a.getItem(chave))?.em ?? 0 });
  }
  return lista;
}

/** O rascunho guardado para a chave (o id do assunto, ou `novo-assunto`); vazio se não há, venceu ou não dá para ler. */
export function lerRascunho(chave: string, agora = Date.now(), armazem: Armazem | null = armazemPadrao()): string {
  if (!armazem) return '';
  try {
    const g = lerGuardado(armazem.getItem(PREFIXO + chave));
    if (!g) return '';
    if (agora - g.em > VALIDADE_MS) {
      armazem.removeItem(PREFIXO + chave);
      return '';
    }
    return g.t;
  } catch {
    return '';
  }
}

/**
 * Guarda o rascunho (vazio: apaga). O texto além do limite não é guardado; o campo continua com ele. Devolve se o
 * armazém ficou com o texto inteiro: é o que o campo mostra em "Rascunho guardado".
 */
export function guardarRascunho(chave: string, texto: string, agora = Date.now(), armazem: Armazem | null = armazemPadrao()): boolean {
  if (!armazem) return false;
  try {
    if (!texto) {
      armazem.removeItem(PREFIXO + chave);
      return false;
    }
    const valor = JSON.stringify({ t: texto.slice(0, MAX_CARACTERES), em: agora } satisfies Guardado);
    try {
      armazem.setItem(PREFIXO + chave, valor);
    } catch {
      // Armazém cheio: saem os rascunhos mais antigos (só os do Quadro) e a gravação é tentada mais uma vez.
      for (const g of guardados(armazem).filter((x) => x.chave !== PREFIXO + chave).sort((x, y) => x.em - y.em).slice(0, 10)) armazem.removeItem(g.chave);
      armazem.setItem(PREFIXO + chave, valor);
    }
    const todos = guardados(armazem);
    if (todos.length > MAX_RASCUNHOS) for (const g of todos.sort((x, y) => x.em - y.em).slice(0, todos.length - MAX_RASCUNHOS)) armazem.removeItem(g.chave);
    return texto.length <= MAX_CARACTERES;
  } catch {
    // sem armazém (modo privado, cota): o campo segue só na memória
    return false;
  }
}

export function limparRascunho(chave: string, armazem: Armazem | null = armazemPadrao()): void {
  try {
    armazem?.removeItem(PREFIXO + chave);
  } catch {
    // nada a limpar
  }
}

/** Há rascunho guardado para a chave? */
export const temRascunho = (chave: string): boolean => lerRascunho(chave) !== '';

/**
 * O texto de um campo com rascunho. `chave` null: sem rascunho (o campo que já chega preenchido por outra coisa).
 * Trocar a chave troca o texto pelo rascunho dela, na mesma renderização: o texto de um assunto nunca aparece no campo
 * de outro, nem por um quadro. Cada mudança é gravada na hora, antes de qualquer coisa poder desmontar o campo. O
 * quarto valor diz se o texto que está no campo está guardado inteiro (o "Rascunho guardado" do campo).
 */
export function useRascunho(chave: string | null, inicial = ''): [string, (texto: string) => void, () => void, boolean] {
  const ler = (c: string | null) => {
    const guardado = c ? lerRascunho(c) : '';
    return { chave: c, texto: guardado || inicial, guardado: guardado !== '' };
  };
  const [estado, setEstado] = useState(() => ler(chave));
  let atual = estado;
  if (estado.chave !== chave) {
    atual = ler(chave);
    setEstado(atual);
  }
  const chaveAtual = useRef(chave);
  chaveAtual.current = chave;
  const mudar = useCallback((texto: string) => {
    const c = chaveAtual.current;
    const guardado = c ? guardarRascunho(c, texto) : false;
    setEstado({ chave: c, texto, guardado });
  }, []);
  const limpar = useCallback(() => {
    const c = chaveAtual.current;
    if (c) limparRascunho(c);
    setEstado({ chave: c, texto: '', guardado: false });
  }, []);
  return [atual.texto, mudar, limpar, atual.guardado];
}

// ---------- o assunto que estava aberto quando a página recarregou ----------

const CHAVE_ABERTO = 'quadro-aberto';

/** O painel aberto fica anotado nesta janela (`sessionStorage`), só o id: é o que a recarga precisa para voltar a ele. */
export function anotarAberto(id: string | null): void {
  try {
    if (id) sessionStorage.setItem(CHAVE_ABERTO, id);
    else sessionStorage.removeItem(CHAVE_ABERTO);
  } catch {
    // sem armazém: a recarga abre o quadro sem painel, como antes
  }
}

/**
 * O assunto a reabrir depois de uma recarga: o que estava aberto nesta janela, e só se ele tem rascunho guardado (a
 * pessoa estava escrevendo, ou ditando, quando a página recarregou). Sem rascunho, o quadro abre sem painel, como
 * sempre.
 */
export function abertoComRascunho(): string | null {
  try {
    const id = sessionStorage.getItem(CHAVE_ABERTO);
    return id && !id.startsWith('tarefa:') && temRascunho(id) ? id : null;
  } catch {
    return null;
  }
}
