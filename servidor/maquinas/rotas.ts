// Rotas `/par/*` da passagem de assunto: o que o servidor que coordena pede a esta máquina, como origem
// ou como destino. Quem chama já apresentou o token de um par (o `http.ts` confere antes de chegar aqui).

import type http from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ModoPermissao } from '../../compartilhado/tipos.ts';
import { ErroPassagem, type Lado } from '../acoes/passar.ts';
import type { LadoTerminal } from '../acoes/terminalRemoto.ts';
import { CABECALHOS_DA_API } from '../csp.ts';

type Entrada = {
  lado: Lado;
  /** O que esta máquina faz para outra abrir o terminal por ssh (`/par/terminal/*`). */
  terminal: LadoTerminal;
  /** Nome do par que fez o pedido (o dono do token): fica no registro das ações. */
  par: string;
  metodo: string;
  /** O caminho depois de `/par`. */
  caminho: string;
  consulta: URLSearchParams;
  req: http.IncomingMessage;
  res: http.ServerResponse;
  /** Corte do envio de arquivo sem pedaço novo. */
  inatividadeMs: number;
  json: (status: number, dados: unknown) => void;
  corpo: () => Promise<Record<string, unknown>>;
};

const texto = (v: unknown, campo: string): string => {
  if (typeof v !== 'string' || !v) throw new ErroPassagem(400, `o campo "${campo}" precisa ser um texto`);
  return v;
};
const opcional = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
/** O id da tentativa de passagem (um UUID sorteado por quem coordena). */
const tentativa = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(v)) throw new ErroPassagem(400, 'o campo "tentativa" precisa ser o id da tentativa');
  return v;
};

const ID = '[A-Za-z0-9-]{1,64}';

/**
 * As rotas que `rotasDePar` atende (caminhos depois de `/par`). Só o que está aqui chega ao tratador: rota nova precisa
 * entrar nesta lista e na política (`servidor/politicaDeRotas.ts`), e o teste da política confere as duas.
 */
export const ROTAS_DE_PAR: readonly { metodo: 'GET' | 'POST'; re: RegExp }[] = [
  { metodo: 'GET', re: new RegExp(`^/transcricao/${ID}$`) },
  { metodo: 'POST', re: new RegExp(`^/transcricao/${ID}$`) },
  { metodo: 'GET', re: new RegExp(`^/passagem/${ID}$`) },
  { metodo: 'GET', re: new RegExp(`^/passagem/${ID}/andamento$`) },
  ...['descrever', 'preparar', 'concluir', 'desfazer', 'desistir', 'abrir'].map((p) => ({ metodo: 'POST' as const, re: new RegExp(`^/passagem/${p}$`) })),
  { metodo: 'POST', re: /^\/retomar$/ },
  { metodo: 'POST', re: /^\/confirmar$/ },
  { metodo: 'POST', re: /^\/terminal\/retomar$/ },
  { metodo: 'POST', re: /^\/terminal\/continuar$/ },
];

/** Devolve false quando a rota não é da passagem. */
export async function rotasDePar(e: Entrada): Promise<boolean> {
  if (!ROTAS_DE_PAR.some((r) => r.metodo === e.metodo && r.re.test(e.caminho))) return false;
  try {
    return await tratar(e);
  } catch (erro) {
    if (!(erro instanceof ErroPassagem) || e.res.headersSent) throw erro;
    e.json(erro.status, { erro: erro.message });
    return true;
  }
}

/** O id de um assunto desta máquina (o mesmo formato das rotas `/api/assuntos/<id>`). */
const idDeAssunto = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(v)) throw new ErroPassagem(400, 'o campo "id" precisa ser o id do assunto');
  return v;
};

async function tratar({ lado, terminal, par, metodo, caminho, consulta, req, res, json, corpo, inatividadeMs }: Entrada): Promise<boolean> {
  const arquivo = /^\/transcricao\/([A-Za-z0-9-]{1,64})$/.exec(caminho);
  if (arquivo) {
    const relativo = consulta.get('arquivo') ?? '';
    if (metodo === 'GET') {
      const fluxo = await lado.ler(arquivo[1]!, relativo);
      res.writeHead(200, { ...CABECALHOS_DA_API, 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
      await pipeline(fluxo, res);
    } else {
      // O arquivo pode demorar o quanto precisar, desde que não fique parado: cada pedaço renova o prazo.
      const corte = setTimeout(() => req.destroy(new Error('envio parado')), inatividadeMs);
      async function* comRenovacao(): AsyncGenerator<Buffer> {
        for await (const pedaco of req) {
          corte.refresh();
          yield pedaco as Buffer;
        }
      }
      try {
        await lado.gravar(arquivo[1]!, relativo, Readable.from(comRenovacao()), tentativa(consulta.get('tentativa')));
      } finally {
        clearTimeout(corte);
      }
      json(200, { ok: true });
    }
    return true;
  }
  const situacao = /^\/passagem\/([A-Za-z0-9-]{1,64})$/.exec(caminho);
  if (situacao && metodo === 'GET') {
    json(200, await lado.situacao(situacao[1]!, tentativa(consulta.get('tentativa'))));
    return true;
  }
  const andamento = /^\/passagem\/([A-Za-z0-9-]{1,64})\/andamento$/.exec(caminho);
  if (andamento && metodo === 'GET') {
    json(200, await lado.andamento(andamento[1]!));
    return true;
  }
  if (metodo !== 'POST') return false;
  if (caminho === '/passagem/descrever') json(200, await lado.descrever(texto((await corpo()).id, 'id')));
  else if (caminho === '/passagem/preparar') {
    const c = await corpo();
    json(200, await lado.preparar(texto(c.id, 'id'), texto(c.para, 'para').slice(0, 60), tentativa(c.tentativa), opcional(c.visto) ?? ''));
  } else if (caminho === '/passagem/concluir') {
    const c = await corpo();
    json(200, (await lado.concluir(texto(c.id, 'id'), tentativa(c.tentativa)), { ok: true }));
  } else if (caminho === '/passagem/desfazer') {
    const c = await corpo();
    json(200, (await lado.desfazer(texto(c.id, 'id'), tentativa(c.tentativa)), { ok: true }));
  } else if (caminho === '/passagem/desistir') {
    const c = await corpo();
    json(200, (await lado.desistir(texto(c.sessao, 'sessao'), texto(c.de, 'de').slice(0, 60)), { ok: true }));
  } else if (caminho === '/passagem/abrir') {
    const c = await corpo();
    json(200, await lado.abrir({ sessao: texto(c.sessao, 'sessao'), repo: texto(c.repo, 'repo'), worktree: texto(c.worktree, 'worktree'), contaId: texto(c.contaId, 'contaId'), tentativa: tentativa(c.tentativa) }));
  } else if (caminho === '/retomar') {
    const c = await corpo();
    json(
      200,
      await lado.retomar({
        sessao: texto(c.sessao, 'sessao'),
        repo: texto(c.repo, 'repo'),
        branch: texto(c.branch, 'branch'),
        worktree: texto(c.worktree, 'worktree'),
        pasta: opcional(c.pasta) ?? '',
        contaId: texto(c.contaId, 'contaId'),
        de: texto(c.de, 'de').slice(0, 60),
        titulo: opcional(c.titulo),
        objetivo: opcional(c.objetivo),
        modelo: opcional(c.modelo),
        modeloEmUso: opcional(c.modeloEmUso),
        esforco: opcional(c.esforco),
        modo: (opcional(c.modo) ?? 'default') as ModoPermissao,
        tentativa: tentativa(c.tentativa),
      }),
    );
  } else if (caminho === '/confirmar') {
    const c = await corpo();
    json(200, (await lado.confirmar(texto(c.sessao, 'sessao'), tentativa(c.tentativa)), { ok: true }));
  }
  // O terminal de outra máquina nesta, por ssh: esta só confere (e copia entre as contas dela) e devolve dados.
  else if (caminho === '/terminal/retomar') json(200, await terminal.retomar(idDeAssunto((await corpo()).id), par));
  else if (caminho === '/terminal/continuar') {
    const c = await corpo();
    json(200, await terminal.continuar(idDeAssunto(c.id), texto(c.contaId, 'contaId'), par));
  }
  else return false;
  return true;
}
