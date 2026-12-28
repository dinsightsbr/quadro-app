// O soquete Unix `0600` do Quadro: o único lugar a que o túnel de outra máquina chega. Só o usuário que roda o Quadro o
// cria e o abre, ao contrário de 127.0.0.1, que qualquer usuário da máquina alcança.

import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

/**
 * O caminho é um soquete, e deste usuário? `lstat`: um link não vale, nem para um soquete daqui. Quem conecta confere antes,
 * para não falar com o soquete que outro usuário pôs numa pasta aberta a todos.
 */
export async function soqueteDesteUsuario(caminho: string): Promise<boolean> {
  const info = await fs.lstat(caminho).catch(() => null);
  return info !== null && info.isSocket() && info.uid === process.getuid?.();
}

/** Alguém responde neste soquete? (Outro Quadro no ar.) */
export function respondem(caminho: string): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect(caminho);
    const fim = (viva: boolean) => {
      s.destroy();
      resolve(viva);
    };
    s.setTimeout(1000, () => fim(true));
    s.once('connect', () => fim(true));
    // ECONNREFUSED ou ENOENT: ninguém atende; o arquivo, se existe, é resto de uma subida anterior.
    s.once('error', (e: NodeJS.ErrnoException) => fim(e.code !== 'ECONNREFUSED' && e.code !== 'ENOENT'));
  });
}

/**
 * Escuta no soquete, com o arquivo nascendo 0600. Soquete que alguém atende é outro Quadro no ar e a subida
 * falha; soquete que ninguém atende é resto e é apagado. Devolve a função que fecha o servidor e apaga o arquivo.
 */
export async function escutarNoSoquete(servidor: http.Server, caminho: string): Promise<() => Promise<void>> {
  await fs.mkdir(path.dirname(caminho), { recursive: true, mode: 0o700 });
  const antigo = await fs.lstat(caminho).catch(() => null);
  if (antigo) {
    if (!antigo.isSocket()) throw new Error(`Já existe um arquivo que não é um soquete em ${caminho}. Apague-o ou escolha outro caminho em QUADRO_SOQUETE.`);
    if (await respondem(caminho)) throw new Error(`Outro Quadro já está no ar no soquete ${caminho}.`);
    await fs.rm(caminho, { force: true });
  }
  const umask = process.umask(0o177);
  try {
    await new Promise<void>((resolve, reject) => {
      servidor.once('error', reject);
      servidor.listen(caminho, () => {
        servidor.off('error', reject);
        resolve();
      });
    });
  } finally {
    process.umask(umask);
  }
  await fs.chmod(caminho, 0o600);
  return async () => {
    servidor.close();
    servidor.closeAllConnections();
    await fs.rm(caminho, { force: true });
  };
}
