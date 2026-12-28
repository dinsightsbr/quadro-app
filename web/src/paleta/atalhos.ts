// Os atalhos globais do Quadro, sem React:
// - Cmd+K no Mac, Ctrl+K no resto: a paleta de comandos. Abre também de um campo de texto, menos do terminal do cartão
//   (lá Ctrl+K é do shell). No Mac, Ctrl+K fica com os campos (apaga até o fim da linha).
// - G seguido de uma letra (até 1,5 s): vai à tela (navegacao/destinos.ts). A letra depois do G não chega aos atalhos
//   da tela (o F do painel, por exemplo): o ouvinte fica na fase de captura da janela, antes de todos eles.
// - ?: a ajuda com todos os atalhos, os globais e os da tela à vista.
// - Cmd+\ no Mac, Ctrl+\ no resto: esconde a barra lateral inteira e a traz de volta (menos do terminal do cartão, em
//   que Ctrl+\ é do shell).
// - Tab: vai para o outro assunto mais recente, como o Alt+Tab (paleta/recentes.ts). Só com o foco fora dos controles
//   (o corpo da página ou a raiz do painel) ou no campo de mensagem da conversa, com ou sem texto (o rascunho de cada
//   assunto fica guardado: painel/rascunho.ts). Em qualquer outro controle, em diálogo, formulário, menu e no terminal
//   do cartão o Tab anda o foco, como sempre, e o Shift+Tab nunca é tomado. Quem está andando pelos controles com o
//   teclado continua andando: o Tab só troca de assunto depois de um clique, de digitar num campo ou de outra troca.
// Nenhuma letra dispara com o foco num campo de texto, num diálogo modal ou com Cmd, Ctrl ou Alt.

import type { Destino } from '../navegacao/destinos.ts';

/** O nome por que os atalhos, a paleta e as outras telas pedem o destino. */
export type Aba = Destino;

export type DefAba = { id: Destino; nome: string; letra: string; dica: string };

/** Os destinos do G, na ordem da barra lateral, com a letra. */
export const ABAS: readonly DefAba[] = [
  { id: 'espera', nome: 'Espera você', letra: 'e', dica: 'o que as sessões pedem a você' },
  { id: 'quadro', nome: 'Assuntos › Mapa', letra: 'q', dica: 'os assuntos no quadro, por repositório' },
  { id: 'lista', nome: 'Assuntos › Por estado', letra: 'l', dica: 'os assuntos por estado (a Lista)' },
  { id: 'issues', nome: 'Issues e PRs', letra: 'i', dica: 'as issues e os PRs abertos' },
  { id: 'maquinas', nome: 'Máquinas', letra: 's', dica: 'versão e pareamento (máquina-S)' },
  { id: 'contas', nome: 'Contas e custos', letra: 'o', dica: 'as contas, o uso e quando zera (c-O-ntas)' },
  { id: 'custos', nome: 'Contas e custos › Custos', letra: 'u', dica: 'o livro de custos (c-U-stos)' },
];

export type Atalho = { teclas: string; faz: string };

export const ATALHOS_GLOBAIS: readonly Atalho[] = [
  { teclas: '⌘K / Ctrl+K', faz: 'paleta de comandos: assuntos, telas, máquinas e ações' },
  { teclas: 'G e a letra', faz: 'ir à tela (a lista ao lado)' },
  { teclas: 'Tab', faz: 'vai para o outro assunto mais recente e volta, como o Alt+Tab: com o foco fora dos controles ou no campo de mensagem (o que está escrito fica guardado no assunto; nos outros controles, o Tab e o Shift+Tab continuam andando o foco)' },
  { teclas: '⌘\\ / Ctrl+\\', faz: 'esconde a barra lateral inteira e traz de volta' },
  { teclas: '?', faz: 'esta ajuda' },
  { teclas: 'Esc', faz: 'fecha a paleta, a ajuda ou o painel do assunto' },
];

/** Os atalhos que cada tela já tinha (conferidos no código de cada uma; nenhum usa G, ? nem Cmd/Ctrl+K). */
export const ATALHOS_DA_ABA: Partial<Record<Aba, readonly Atalho[]>> = {
  quadro: [
    { teclas: '/', faz: 'vai à busca do quadro' },
    { teclas: 'Esc', faz: 'fecha o painel do assunto' },
    { teclas: 'F', faz: 'tela cheia do painel do assunto (com ele aberto)' },
    { teclas: 'B', faz: 'pergunta ao lado: pergunta sobre a conversa sem interromper a sessão (ou /btw no campo de mensagem)' },
    { teclas: 'Tab / Shift+Tab', faz: 'com o foco num cartão, anda pelos cartões, pelo "+" e pela cor' },
  ],
};

/** O foco está num lugar em que as letras são texto: campo, área de texto, seleção, editável ou o terminal do cartão. */
export function ehCampoDeTexto(alvo: EventTarget | null): boolean {
  const el = alvo as (HTMLElement & { isContentEditable?: boolean }) | null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.isContentEditable) return true;
  return el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], .xterm') !== null;
}

const noTerminal = (alvo: EventTarget | null): boolean => {
  const el = alvo as HTMLElement | null;
  return !!el && typeof el.closest === 'function' && el.closest('.xterm') !== null;
};
const emModal = (alvo: EventTarget | null): boolean => {
  const el = alvo as HTMLElement | null;
  return !!el && typeof el.closest === 'function' && el.closest('[aria-modal="true"]') !== null;
};

/** O campo de mensagem da conversa (painel/Compositor.tsx). */
export const CAMPO_DE_MENSAGEM = 'textarea[aria-label="Mensagem para a sessão"]';

/**
 * Onde o Tab pode trocar de assunto: 'fora' dos controles (o corpo da página, ou a raiz do painel do assunto, que é
 * onde o foco fica depois de um clique na conversa) e no 'campo' de mensagem da conversa, com ou sem texto: o rascunho
 * de cada assunto fica guardado (painel/rascunho.ts) e volta quando a pessoa volta a ele. null em qualquer outro
 * controle, em diálogo, formulário, menu e no terminal do cartão, e com um diálogo modal aberto: aí o Tab anda o foco.
 */
export function lugarDoTab(alvo: EventTarget | null): 'fora' | 'campo' | null {
  const el = alvo as HTMLElement | null;
  if (!el || typeof el.closest !== 'function' || !el.ownerDocument) return null;
  const doc = el.ownerDocument;
  if (doc.querySelector('[aria-modal="true"]')) return null;
  if (el.closest('[role="dialog"], [role="alertdialog"], form, [role="menu"], .xterm')) return null;
  if (el === doc.body || el === doc.documentElement || el.matches('aside.panel')) return 'fora';
  if (el.matches(CAMPO_DE_MENSAGEM) && el.closest('aside.panel')) return 'campo';
  return null;
}

export type OpcoesAtalhos = {
  mac: boolean;
  irPara: (aba: Aba) => void;
  abrirPaleta: () => void;
  ajuda: () => void;
  /** O G está esperando a letra (a tela mostra a dica). */
  aoMudarPendente?: (pendente: boolean) => void;
  esperaMs?: number;
  /** Cmd+\ (Ctrl+\ fora do Mac): esconder a barra lateral inteira ou trazê-la de volta. */
  alternarBarra?: () => void;
  /** O Tab pede o outro assunto mais recente. Devolve se foi: sem outro assunto, o Tab segue andando o foco. */
  outroAssunto?: () => boolean;
};

export const ehMac = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

export function criarAtalhos(o: OpcoesAtalhos): { tecla: (e: KeyboardEvent) => void; ponteiro: () => void; parar: () => void } {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  let pendente = false;
  /**
   * A pessoa está andando pelos controles com o teclado: a última coisa que fez foi um Tab (ou Shift+Tab) que andou o
   * foco, ou Enter ou espaço num controle. Enquanto anda, o Tab não troca de assunto: o painel aberto pelo teclado se
   * percorre inteiro, e o campo de mensagem é só mais uma parada. Um clique, digitar num campo ou uma troca desfazem.
   */
  let andando = false;
  const mudar = (p: boolean) => {
    if (p === pendente) return;
    pendente = p;
    o.aoMudarPendente?.(p);
  };
  const desfazer = () => {
    clearTimeout(relogio);
    mudar(false);
  };
  const consumir = (e: KeyboardEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const tecla = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    const k = e.key;
    const comando = o.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (comando && !e.altKey && !e.shiftKey && (k === 'k' || k === 'K')) {
      if (noTerminal(e.target)) return;
      desfazer();
      consumir(e);
      o.abrirPaleta();
      return;
    }
    if (comando && !e.altKey && !e.shiftKey && k === '\\' && o.alternarBarra) {
      if (noTerminal(e.target)) return;
      desfazer();
      consumir(e);
      o.alternarBarra();
      return;
    }
    if (k === 'Tab') {
      desfazer();
      // Com Cmd, Ctrl ou Alt o Tab é do sistema ou do navegador (trocar de app, de aba): não conta como andar o foco.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const trocou = !e.shiftKey && !andando && lugarDoTab(e.target) !== null && o.outroAssunto?.() === true;
      andando = !trocou;
      if (trocou) consumir(e);
      return;
    }
    const emCampo = ehCampoDeTexto(e.target);
    if (emCampo) andando = false;
    else if (k === 'Enter' || k === ' ') andando = true;
    if (e.metaKey || e.ctrlKey || e.altKey || emCampo || emModal(e.target)) {
      desfazer();
      return;
    }
    if (pendente) {
      desfazer();
      const aba = ABAS.find((a) => a.letra === k.toLowerCase());
      if (aba) {
        consumir(e);
        o.irPara(aba.id);
      }
      return;
    }
    if (k === 'g' || k === 'G') {
      consumir(e);
      mudar(true);
      clearTimeout(relogio);
      relogio = setTimeout(() => mudar(false), o.esperaMs ?? 1500);
      return;
    }
    if (k === '?') {
      consumir(e);
      o.ajuda();
    }
  };
  /** Um clique (ou toque) em qualquer lugar: a pessoa não está andando pelos controles com o teclado. */
  const ponteiro = () => {
    andando = false;
  };
  return { tecla, ponteiro, parar: desfazer };
}
