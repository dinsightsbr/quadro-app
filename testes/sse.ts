// Leitor da saída do terminal do cartão para os testes: abre o SSE como a tela faz e junta os eventos.

import { setTimeout as esperar } from 'node:timers/promises';

export type EventoSse = { tipo: string; id: string | null; dados: string };

async function ate(fn: () => boolean, oQue: () => string, ms = 8000): Promise<void> {
  const fim = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > fim) throw new Error(`não aconteceu no prazo: ${oQue()}`);
    await esperar(20);
  }
}

export async function lerSaidaDoTerminal(url: string, cabecalhos: Record<string, string> = {}) {
  const controle = new AbortController();
  const r = await fetch(url, { signal: controle.signal, headers: cabecalhos });
  const eventos: EventoSse[] = [];
  let acabou = false;
  if (r.ok) {
    void (async () => {
      let resto = '';
      const decodificador = new TextDecoder();
      try {
        for await (const pedaco of r.body as unknown as AsyncIterable<Uint8Array>) {
          const blocos = (resto + decodificador.decode(pedaco, { stream: true })).split('\n\n');
          resto = blocos.pop() ?? '';
          for (const bloco of blocos) {
            const campo = (nome: string) => bloco.split('\n').find((l) => l.startsWith(`${nome}: `))?.slice(nome.length + 2) ?? null;
            if (campo('event')) eventos.push({ tipo: campo('event')!, id: campo('id'), dados: campo('data') ?? '' });
          }
        }
      } catch {
        // a leitura foi cortada pelo teste
      }
      acabou = true;
    })();
  }
  const saidas = () => eventos.filter((e) => e.tipo === 'saida');
  const texto = () => Buffer.concat(saidas().map((e) => Buffer.from(e.dados, 'base64'))).toString('utf8');
  return {
    status: r.status,
    tipo: r.headers.get('content-type'),
    eventos,
    saidas,
    texto,
    inicio: () => JSON.parse(eventos.find((e) => e.tipo === 'inicio')!.dados) as { reinicio: boolean; vivo: boolean; simulado: boolean; cols: number; rows: number; codigo?: number | null },
    tem: (trecho: string) => ate(() => texto().includes(trecho), () => `a saída ter ${JSON.stringify(trecho)} (tem ${JSON.stringify(texto().slice(-200))})`),
    chegou: (tipo: string) => ate(() => eventos.some((e) => e.tipo === tipo), () => `o evento ${tipo} (vieram ${eventos.map((e) => e.tipo).join(',')})`),
    acabou: () => acabou,
    cortar: () => controle.abort(),
  };
}
