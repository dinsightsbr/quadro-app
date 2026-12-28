// Pontes entre um soquete Unix e uma porta de 127.0.0.1, para os testes: o Quadro fala com a outra máquina só por soquete, e o
// `fetch` dos testes (e os servidores falsos deles), só por porta.

import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import type { Ligacao } from '../servidor/maquinas/par.ts';

function ponte(para: () => net.Socket) {
  const conexoes = new Set<net.Socket>();
  const servidor = net.createServer((entrada) => {
    const saida = para();
    for (const c of [entrada, saida]) {
      conexoes.add(c);
      c.once('close', () => {
        conexoes.delete(c);
        entrada.destroy();
        saida.destroy();
      });
      c.on('error', () => {});
    }
    entrada.pipe(saida);
    saida.pipe(entrada);
  });
  return {
    servidor,
    fechar: async () => {
      for (const c of conexoes) c.destroy();
      if (servidor.listening) await new Promise((ok) => servidor.close(ok));
    },
  };
}

/** Uma porta livre que leva ao soquete. */
export async function portaParaSoquete(soquete: string): Promise<{ porta: number; parar: () => Promise<void> }> {
  const p = ponte(() => net.connect(soquete));
  await new Promise<void>((ok) => p.servidor.listen(0, '127.0.0.1', ok));
  return { porta: (p.servidor.address() as net.AddressInfo).port, parar: p.fechar };
}

/** Um soquete em pasta temporária que leva à porta: serve de ligação com um servidor falso que escuta nela. */
export function ligacaoPelaPorta(porta: number): Ligacao {
  const p = ponte(() => net.connect(porta, '127.0.0.1'));
  let pronto: Promise<string> | null = null;
  // O caminho de um soquete Unix é curto: a pasta dele fica em /tmp.
  const abrir = async (): Promise<string> => {
    const soquete = path.join(await fs.mkdtemp('/tmp/q-'), 'p.sock');
    await new Promise<void>((ok) => p.servidor.listen(soquete, ok));
    p.servidor.unref();
    return soquete;
  };
  return {
    soquete: () => (pronto ??= abrir()),
    parar: async () => {
      const soquete = await pronto;
      await p.fechar();
      if (soquete) await fs.rm(path.dirname(soquete), { recursive: true, force: true });
    },
  };
}
