// Todo link cujo endereço vem de fora da página (a conversa, o GitHub, outra máquina) passa por aqui.

import type { ComponentPropsWithoutRef } from 'react';

const ACEITO = /^(?:https?:\/\/|mailto:)/i;
const DESTA_MAQUINA = /^(?:(?:.+\.)?localhost\.?|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\]|\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\])$/;
const portaDe = (u: Pick<URL, 'port' | 'protocol'>): string => u.port || (u.protocol === 'https:' ? '443' : '80');

/**
 * O endereço pode virar link? Só `http`, `https` e `mailto`, e nunca para o próprio Quadro: um clique abriria, na origem
 * dele, o que o texto de fora escolheu. Outra porta desta máquina (um servidor de desenvolvimento) continua valendo.
 */
export function podeVirarLink(url: unknown, pagina: Pick<Location, 'host' | 'port' | 'protocol'> = location): url is string {
  if (typeof url !== 'string' || !ACEITO.test(url)) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === 'mailto:') return true;
  return u.host !== pagina.host && !(DESTA_MAQUINA.test(u.hostname) && portaDe(u) === portaDe(pagina));
}

/** Abre noutra aba. O endereço que não pode virar link fica como texto, com a mesma aparência. */
export function LinkDeFora({ href, ...resto }: Omit<ComponentPropsWithoutRef<'a'>, 'target' | 'rel' | 'href'> & { href: unknown }) {
  if (!podeVirarLink(href)) return <span {...(resto as ComponentPropsWithoutRef<'span'>)} />;
  return <a {...resto} href={href} target="_blank" rel="noreferrer noopener" />;
}
