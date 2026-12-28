// Pareamento por código de uso único: a máquina nova mostra o código, a pessoa o digita no Quadro da outra máquina, e o
// servidor dela o troca por um token com a nova. Depois disso, toda chamada entre os servidores leva o token.

import crypto from 'node:crypto';
import type { Cofre, Par } from './cofre.ts';

/** Compara sem revelar, pelo tempo, onde os dois textos diferem. */
export function iguais(a: string, b: string): boolean {
  const resumo = (t: string) => crypto.createHash('sha256').update(t).digest();
  return crypto.timingSafeEqual(resumo(a), resumo(b));
}

const RECUSA = { erro: 'Código inválido ou vencido. Gere outro na máquina nova.' };

export function criarPareamento(d: { agora: () => number; validadeMs?: number; tentativas?: number; sortear?: () => string }) {
  const validadeMs = d.validadeMs ?? 600_000;
  const tentativas = d.tentativas ?? 5;
  const sortear = d.sortear ?? (() => String(crypto.randomInt(0, 100_000_000)).padStart(8, '0'));
  let aberto: { digitos: string; expiraEm: number; erros: number } | null = null;
  return {
    /** Sorteia um código novo (8 dígitos) e invalida o anterior. */
    abrir(): { codigo: string; expiraEm: number } {
      const digitos = sortear();
      aberto = { digitos, expiraEm: d.agora() + validadeMs, erros: 0 };
      return { codigo: `${digitos.slice(0, 4)}-${digitos.slice(4)}`, expiraEm: aberto.expiraEm };
    },
    /** Uso único. A resposta de recusa é sempre a mesma, e o código queima depois de `tentativas` erros. */
    trocar(codigo: string): { token: string } | { erro: string } {
      if (!aberto) return RECUSA;
      if (d.agora() >= aberto.expiraEm) {
        aberto = null;
        return RECUSA;
      }
      if (!iguais(String(codigo).replace(/\D/g, ''), aberto.digitos)) {
        aberto.erros += 1;
        if (aberto.erros >= tentativas) aberto = null;
        return RECUSA;
      }
      aberto = null;
      return { token: crypto.randomBytes(32).toString('base64url') };
    },
  };
}

/** O par dono do token apresentado, ou null. Percorre todos os pares, sem parar no primeiro que confere. */
export function tokenConfere(cofre: Pick<Cofre, 'pares'>, apresentado: string): Par | null {
  let achado: Par | null = null;
  for (const par of cofre.pares) if (iguais(par.token, apresentado) && !achado) achado = par;
  return apresentado ? achado : null;
}
