// Um pedido de script ao Quadro que já roda nesta máquina, com o token local do arquivo 0600. Vai só pelo soquete, que é
// deste usuário: na porta TCP pode estar qualquer programa, também de outro usuário, e ele ficaria com o token. Só com
// `QUADRO_SOQUETE=0` à mão, e com `pelaPorta` dito por quem chama, o pedido vai por ela.

import http from 'node:http';
import type { Config } from '../servidor/config.ts';
import { tokenLocalParaPedido } from '../servidor/maquinas/acessoLocal.ts';
import { soqueteDesteUsuario } from '../servidor/soquete.ts';

/** `dados` é de quem respondeu: nenhum texto daqui vai para o terminal sem conferir a forma. */
export type Resposta = { status: number; dados: Record<string, unknown> | null };

/** null: o Quadro não respondeu (ou nunca subiu nesta máquina, e não há token). */
export async function pedirAoQuadro(cfg: Config, caminho: string, o: { pelaPorta?: boolean; corpo?: object } = {}): Promise<Resposta | null> {
  if (cfg.soquete ? !(await soqueteDesteUsuario(cfg.soquete)) : !o.pelaPorta) return null;
  const token = await tokenLocalParaPedido(cfg);
  if (!token) return null;
  const texto = JSON.stringify(o.corpo ?? {});
  const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(texto), Authorization: `Bearer ${token}` };
  const alvo = cfg.soquete ? { socketPath: cfg.soquete, headers: { ...headers, Host: '127.0.0.1' } } : { host: '127.0.0.1', port: cfg.porta, headers };
  return new Promise((resolve) => {
    const pedido = http.request({ ...alvo, method: 'POST', path: caminho }, (res) => {
      const partes: Buffer[] = [];
      res.on('data', (p: Buffer) => partes.push(p));
      res.on('end', () => {
        let dados: Resposta['dados'] = null;
        try {
          dados = JSON.parse(Buffer.concat(partes).toString('utf8')) as Resposta['dados'];
        } catch {
          // resposta sem JSON
        }
        resolve({ status: res.statusCode ?? 0, dados });
      });
      res.once('error', () => resolve(null));
    });
    pedido.once('error', () => resolve(null));
    pedido.end(texto);
  });
}
