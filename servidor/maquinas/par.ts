// Chamadas de um servidor do Quadro para o de outra máquina. Passam por uma ligação (o túnel SSH ou, nos testes e na
// demonstração, o próprio soquete da outra máquina) e levam o token do pareamento. Nunca lançam: máquina desligada, lenta
// ou que recusa vira `{ ok: false, motivo }`, e quem chama decide o que mostrar.

import http from 'node:http';
import zlib from 'node:zlib';

/** Por onde se fala com a outra máquina. `soquete()` devolve o caminho do soquete Unix daqui ou lança "fora do ar". */
export type Ligacao = { soquete(): Promise<string>; parar(): Promise<void> };

/** Ligação direta a um soquete desta máquina: a demonstração e os testes usam no lugar do túnel. */
export const ligacaoPorSoquete = (soquete: string): Ligacao => ({ soquete: async () => soquete, parar: async () => {} });

export type PedidoPar = { metodo?: 'GET' | 'POST'; caminho: string; corpo?: unknown; prazoMs?: number };
export type RespostaPar = { ok: true; status: number; dados: unknown } | { ok: false; status: number | null; motivo: string };

/** O teto da resposta em JSON, já descomprimida: a outra máquina não enche a memória desta. */
const MAX_RESPOSTA = 64 * 1024 * 1024;

const textoDoErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function lerJson(corpo: Buffer, codificacao: string | undefined): unknown {
  try {
    return JSON.parse((codificacao === 'gzip' ? zlib.gunzipSync(corpo, { maxOutputLength: MAX_RESPOSTA }) : corpo).toString('utf8'));
  } catch {
    return null;
  }
}

export async function chamarPar(ligacao: Ligacao, token: string | null, p: PedidoPar): Promise<RespostaPar> {
  let socketPath: string;
  try {
    socketPath = await ligacao.soquete();
  } catch (e) {
    return { ok: false, status: null, motivo: textoDoErro(e) };
  }
  const corpo = p.corpo === undefined ? undefined : JSON.stringify(p.corpo);
  const headers = {
    Host: '127.0.0.1',
    Accept: 'application/json',
    'Accept-Encoding': 'gzip',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(corpo === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(corpo) }),
  };
  return new Promise((resolve) => {
    const fim = (r: RespostaPar) => {
      clearTimeout(prazo);
      resolve(r);
    };
    const falhou = () => fim({ ok: false, status: null, motivo: 'fora do ar: a ligação falhou' });
    const pedido = http.request({ socketPath, method: p.metodo ?? 'GET', path: p.caminho, headers }, (res) => {
      const partes: Buffer[] = [];
      let total = 0;
      res.on('data', (parte: Buffer) => {
        total += parte.length;
        if (total > MAX_RESPOSTA) return void pedido.destroy(new Error('resposta grande demais'));
        partes.push(parte);
      });
      res.on('error', falhou);
      res.once('end', () => {
        const status = res.statusCode ?? 0;
        const dados = lerJson(Buffer.concat(partes), res.headers['content-encoding']);
        if (status >= 200 && status < 300) return fim({ ok: true, status, dados });
        const erro = (dados as { erro?: unknown } | null)?.erro;
        fim({ ok: false, status, motivo: typeof erro === 'string' && erro ? erro : `a outra máquina respondeu ${status}` });
      });
    });
    const prazo = setTimeout(() => {
      fim({ ok: false, status: null, motivo: 'fora do ar: não respondeu no prazo' });
      pedido.destroy();
    }, p.prazoMs ?? 4000);
    pedido.on('error', falhou);
    pedido.end(corpo);
  });
}
