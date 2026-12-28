// O aviso do navegador: o servidor manda o evento `aviso`, e a aba do Quadro mostra uma notificação com a Notification
// API, só se a pessoa deixou (a permissão do navegador e o botão "Avisos") e se a aba não está à vista com o foco (quem
// está olhando o quadro já vê). Clicar na notificação traz a aba e abre o cartão.

import type { Aviso } from '../../../compartilhado/tipos.ts';

/** O que o Quadro usa da Notification API (no teste, uma de mentira). */
export type ApiDeNotificacao = {
  permissao(): NotificationPermission;
  pedir(): Promise<NotificationPermission>;
  /** Mostra a notificação; `aoClicar` roda quando a pessoa clica nela. */
  criar(titulo: string, o: { body: string; tag: string }, aoClicar: () => void): void;
};

/** A do navegador; null onde não há (WebKit sem a API, contexto sem permissão de notificação). */
export function apiDoNavegador(): ApiDeNotificacao | null {
  const N = (globalThis as { Notification?: typeof Notification }).Notification;
  if (typeof N !== 'function') return null;
  return {
    permissao: () => N.permission,
    pedir: () => N.requestPermission(),
    criar: (titulo, o, aoClicar) => {
      const n = new N(titulo, o);
      n.onclick = () => {
        aoClicar();
        n.close();
      };
    },
  };
}

/** O título leva a máquina; a `tag` faz a notificação nova do mesmo assunto tomar o lugar da anterior. */
export function avisoNoNavegador(a: Aviso): { titulo: string; corpo: string; tag: string } {
  return { titulo: `${a.titulo} · ${a.maquina}`, corpo: a.texto, tag: `quadro:${a.maquina}:${a.chave}` };
}

export const CHAVE_AVISOS = 'quadro-avisos';

type DepsAvisador = {
  api: ApiDeNotificacao | null;
  /** O botão "Avisos" da pessoa (guardado no navegador). */
  ligado: () => boolean;
  vista: () => { escondida: boolean; focada: boolean };
  aoAbrir: (a: Aviso) => void;
  focar: () => void;
};

export function criarAvisador(d: DepsAvisador) {
  let ultimo = 0;
  return {
    /** Até onde a tela já sabe: o que veio antes de abrir não vira notificação. */
    marcar(seq: number) {
      ultimo = Math.max(ultimo, seq);
    },
    /** Devolve se mostrou a notificação. */
    receber(a: Aviso): boolean {
      if (a.seq <= ultimo) return false;
      ultimo = a.seq;
      if (!d.api || !d.ligado() || d.api.permissao() !== 'granted') return false;
      const v = d.vista();
      if (!v.escondida && v.focada) return false;
      const n = avisoNoNavegador(a);
      try {
        d.api.criar(n.titulo, { body: n.corpo, tag: n.tag }, () => {
          d.focar();
          d.aoAbrir(a);
        });
        return true;
      } catch {
        // O navegador recusou (Chrome no Android pede o service worker): fica só o número na aba.
        return false;
      }
    },
  };
}
