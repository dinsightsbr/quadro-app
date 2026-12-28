// Os clones que "Clonar lá" trouxe (ou achou já clonados com o origin certo): a máquina passa a conhecê-los como
// repositórios ("Novo assunto" e o destino do "Passar"), mesmo antes de ter uma sessão neles. O Quadro conhece os
// repositórios pelas pastas das sessões; um clone novo não tem nenhuma. Guarda só os caminhos, em
// `<dados>/clones.json` (`0600`), e sobrevive a reiniciar. Arquivo ilegível vale como vazio: nada sai do quadro por isso.

import fs from 'node:fs/promises';
import path from 'node:path';
import { gravarAtomico, naFilaDoArquivo } from '../arquivos.ts';

export type ClonesConhecidos = { carregar(): Promise<string[]>; pastas(): string[]; adicionar(pasta: string): Promise<void> };

export function criarClonesConhecidos(arquivo: string): ClonesConhecidos {
  let pastas: string[] = [];
  let ultima: Promise<void> = Promise.resolve();
  return {
    async carregar() {
      try {
        const dados = JSON.parse(await fs.readFile(arquivo, 'utf8')) as { pastas?: unknown };
        pastas = Array.isArray(dados.pastas) ? [...new Set(dados.pastas.filter((p): p is string => typeof p === 'string' && path.isAbsolute(p)))] : [];
      } catch {
        pastas = [];
      }
      return pastas;
    },
    pastas: () => [...pastas],
    adicionar(pasta) {
      // A repetida espera a gravação que já está na fila (o chamador vê o arquivo como a pasta já entrou).
      if (!path.isAbsolute(pasta) || pastas.includes(pasta)) return ultima.catch(() => {});
      pastas = [...pastas, pasta];
      // Uma gravação por vez, cada uma com o seu temporário, e o retrato tirado na vez: a falha de uma não trava as
      // seguintes (a próxima grava a lista inteira de novo).
      ultima = naFilaDoArquivo(arquivo, () => gravarAtomico(arquivo, `${JSON.stringify({ pastas }, null, 2)}\n`));
      return ultima;
    },
  };
}
