/** O fuso desta máquina: é nele que o Quadro conta os dias dos custos e lê a hora marcada para acordar uma conversa. */
export const FUSO: string = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
