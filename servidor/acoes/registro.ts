import fs from 'node:fs/promises';
import path from 'node:path';
import { acrescentarLinha } from '../arquivos.ts';

export type EntradaRegistro = {
  /** 'continuar', 'abrir-terminal', 'fechar', 'abrir-assunto'… */
  acao: string;
  /** Sobre o que a ação agiu: sessão, worktree, branch. */
  alvo: string;
  /** 'feito', 'simulado', 'falhou', 'recusado'. */
  resultado: string;
  simulado: boolean;
  detalhe?: unknown;
};

export type Registrar = (e: EntradaRegistro) => Promise<void>;

/** Registro das ações do Quadro (`acoes.log`): uma linha JSON por ação, com data, gravadas em ordem. */
export function criarRegistro(arquivo: string, agora: () => Date = () => new Date()): Registrar {
  let fila: Promise<void> = Promise.resolve();
  return (e) => {
    const linha = `${JSON.stringify({ em: agora().toISOString(), ...e })}\n`;
    const gravacao = fila.then(async () => {
      await fs.mkdir(path.dirname(arquivo), { recursive: true });
      await acrescentarLinha(arquivo, linha);
    });
    fila = gravacao.catch(() => {});
    return gravacao;
  };
}
