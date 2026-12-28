// As setas nas abas: com o foco numa aba (role="tab" dentro de role="tablist"), ← e → andam para a aba vizinha da mesma
// lista (dando a volta), Home vai à primeira e End à última. Só o foco anda: Enter ou espaço troca de aba (ativação
// manual, porque abrir uma aba lê dados de outras máquinas). Um ouvinte só, para todas as listas de abas do Quadro; o
// Tab continua passando por todas as abas, como antes.

const PASSOS: Record<string, number | 'inicio' | 'fim'> = { ArrowRight: 1, ArrowLeft: -1, Home: 'inicio', End: 'fim' };

export function moverNasAbas(e: KeyboardEvent): boolean {
  const passo = PASSOS[e.key];
  if (passo === undefined || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  const aba = e.target instanceof Element ? e.target.closest<HTMLElement>('[role="tab"]') : null;
  const lista = aba?.closest('[role="tablist"]');
  if (!aba || !lista) return false;
  const abas = [...lista.querySelectorAll<HTMLElement>('[role="tab"]')].filter((a) => a.closest('[role="tablist"]') === lista && !(a as HTMLButtonElement).disabled);
  const i = abas.indexOf(aba);
  if (i < 0 || abas.length < 2) return false;
  const j = passo === 'inicio' ? 0 : passo === 'fim' ? abas.length - 1 : (i + passo + abas.length) % abas.length;
  e.preventDefault();
  e.stopPropagation();
  abas[j]!.focus();
  return true;
}

/** Liga o ouvinte (na fase de captura, antes dos atalhos das abas). Devolve o desligar. */
export function ligarSetasNasAbas(doc: Document = document): () => void {
  const ouvinte = (e: KeyboardEvent) => void moverNasAbas(e);
  doc.addEventListener('keydown', ouvinte, true);
  return () => doc.removeEventListener('keydown', ouvinte, true);
}
