// Propriedade: quem chega aonde no servidor. O app de verdade em simular (QUADRO_SIMULAR=1, pastas temporárias, um
// `rodar` que recusa todo comando: nenhum gh, git, ps ou claude roda), com os dois ouvintes (o local e o local que exige o
// token local) e dois pares no arquivo do cofre: um que vale e um com um `escopo` restrito, que a leitura descarta.
// Milhares de pedidos gerados (rota, método, quem pede, Host, Origin, Content-Type, token, e o caminho com `..`, `%2e`,
// barras dobradas, maiúsculas e ids estranhos), cada um conferido contra a política declarada em
// `servidor/politicaDeRotas.ts` (o oráculo; a ordem das recusas é a de `docs/seguranca/rotas.md`):
//
// - nunca 500;
// - quem não pode recebe 401, 403, 404 ou 405 (o status exato que a política diz), nunca 200;
// - quem pode nunca recebe a recusa da política (o 404 de rota desconhecida, o 403 do Origin);
// - o par descartado não chega a rota nenhuma.
//
// Repetir um caso: `QUADRO_CASO=<semente> npx vitest run servidor/rotas.propriedades.test.ts`.
// Os tokens são textos de teste.

import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { apagarPasta, escreverSessao, sessaoSintetica } from '../testes/apoio.ts';
import { propriedade, type Gerador } from '../testes/gerar.ts';
import { primeiraRota, rotasDaApi, type RotaDoCodigo } from '../testes/rotas.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import type { Rodar } from './exec.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { ROTAS_DE_PAR } from './maquinas/rotas.ts';
import { expressaoDoCaminho, instanciar, POLITICA, type EntradaDaPolitica } from './politicaDeRotas.ts';
import { entradaAberta, entradaDe as entradaComToken } from '../testes/entrada.ts';

const TOKEN_LOCAL = 'token-local-falso-do-teste'.padEnd(43, 'x');
const TOKEN_DO_PAR = 'token-falso-do-teste-par';
const TOKEN_DESCARTADO = 'token-falso-do-teste-descartado';
const ORIGENS_DO_VITE = ['http://127.0.0.1:4328', 'http://localhost:4328'];
// A mesma do `http.ts`, com o terminal de comandos (`/assuntos/<id>/comandos/terminal…`), que também recusa Origin de fora na leitura.
const ROTA_DO_TERMINAL = /^\/api(\/m\/[^/]+)?\/assuntos\/[^/]+(\/comandos)?\/terminal(\/|$)/;

type Ouvinte = 'local' | 'comToken';
type Quem = 'local' | 'local-token' | 'par' | 'par-descartado';
const QUEM: readonly Quem[] = ['local', 'local-token', 'par', 'par-descartado'];

type Caso = {
  quem: Quem;
  ouvinte: Ouvinte;
  metodo: string;
  caminho: string;
  cabecalhos: Record<string, string>;
  corpo?: string;
};

type Esperado = { quer: 'recusa'; status: number; porque: string } | { quer: 'permitido' | 'qualquer'; porque: string };

type Ensaio = {
  app: App;
  marca: string;
  portas: Record<Ouvinte, number>;
  sessoes: string[];
  rotas: RotaDoCodigo[];
};

let e: Ensaio;
let base = '';
const abertos: http.Server[] = [];
/** O que o `rodar` de mentira recebeu: nada roda de verdade, e o teste confere que a política não depende disso. */
const comandos: string[] = [];

beforeAll(async () => {
  // A pasta é deste arquivo (a `pastaTemp` do apoio sai no fim de cada teste, e o ensaio vale para os três).
  base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'quadro-rotas-')));
  const web = path.join(base, 'web');
  await fs.mkdir(web, { recursive: true });
  await fs.writeFile(path.join(web, 'index.html'), '<!doctype html><title>Quadro</title>');
  const dados = path.join(base, 'dados');
  await fs.mkdir(dados, { recursive: true });
  // Uma conta com um assunto, para o quadro e o detalhe terem caminhos da máquina (a pasta da conta e a do assunto).
  const conta = path.join(base, 'conta-a');
  await fs.mkdir(path.join(conta, 'projects'), { recursive: true });
  await fs.mkdir(path.join(base, '.claude', 'projects'), { recursive: true });
  const arquivoContas = path.join(base, 'contas.json');
  await fs.writeFile(arquivoContas, JSON.stringify({ contas: [{ id: 'a', nome: 'A', pasta: conta }] }));
  const projeto = path.join(base, 'projeto');
  await fs.mkdir(projeto, { recursive: true });
  const s = sessaoSintetica({ cwd: projeto, branch: 'assunto/rotas' });
  await escreverSessao(conta, { id: s.id, mtime: new Date(Date.now() - 30 * 60_000), linhas: [s.usuario('arrumar o login', { origem: 'terminal' }), s.assistente({ texto: 'Certo.' })] });
  // E um assunto cuja pasta sumiu (o worktree saiu): o motivo de não retomar diz a pasta.
  const sumida = sessaoSintetica({ cwd: path.join(base, 'worktree-que-saiu'), branch: 'assunto/sumiu' });
  await escreverSessao(conta, { id: sumida.id, sub: '-worktree-que-saiu', mtime: new Date(Date.now() - 40 * 60_000), linhas: [sumida.usuario('o que sumiu', { origem: 'terminal' }), sumida.assistente({ texto: 'Ok.' })] });
  const cfg = lerConfig(
    {
      QUADRO_SIMULAR: '1',
      QUADRO_MAQUINA: 'Reserva',
      QUADRO_WEB: web,
      QUADRO_ISESSIONS: path.join(base, 'sem-isessions'),
      QUADRO_DADOS: dados,
      QUADRO_CONTAS: arquivoContas,
      QUADRO_SOQUETE: '0',
      QUADRO_REGISTRO_APP: '0',
      QUADRO_CHAVES: '0',
      QUADRO_GH: '/gh-de-mentira/gh',
      QUADRO_GIT: '/git-de-mentira/git',
      QUADRO_CLAUDE: path.join(base, 'nao-existe', 'claude'),
    },
    base,
    'linux',
    'reserva',
  );
  await fs.writeFile(
    cfg.arquivoMaquinas,
    JSON.stringify({
      maquinas: [],
      pares: [
        { nome: 'Notebook', token: TOKEN_DO_PAR, desde: '2026-12-01T00:00:00.000Z' },
        { nome: 'Servidor', token: TOKEN_DESCARTADO, desde: '2026-12-02T00:00:00.000Z', escopo: 'espelho' },
      ],
    }),
    { mode: 0o600 },
  );
  const rodar: Rodar = async (cmd, args) => {
    comandos.push([cmd, ...args].join(' ').slice(0, 200));
    return { codigo: 127, saida: '', erro: 'nenhum comando roda neste teste' };
  };
  const app = await criarApp(cfg, { rodar, home: base, env: { PATH: '/usr/bin:/bin', HOME: base } });
  // Uma passada, para o assunto da conta entrar no quadro.
  await app.ciclo();
  const servidores: Record<Ouvinte, http.Server> = {
    local: criarServidorHttp(app, cfg, { entrada: entradaAberta }),
    comToken: criarServidorHttp(app, cfg, { entrada: entradaComToken(TOKEN_LOCAL) }),
  };
  abertos.push(...Object.values(servidores));
  const portas = {} as Record<Ouvinte, number>;
  for (const [nome, s] of Object.entries(servidores)) portas[nome as Ouvinte] = (await escutar(s, 0)).port;
  e = { app, marca: path.basename(base), portas, sessoes: [s.id, sumida.id], rotas: rotasDaApi() };
}, 60_000);

afterAll(async () => {
  for (const s of abertos.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  await e?.app.parar();
  if (base) await apagarPasta(base);
});

type Resposta = { status: number; tipo: string; corpo: string };

/** Um pedido cru: o caminho vai como está (sem normalizar), e a resposta SSE fica no primeiro pedaço. */
function pedir(p: { ouvinte: Ouvinte; metodo: string; caminho: string; cabecalhos: Record<string, string>; corpo?: string }): Promise<Resposta> {
  return new Promise((resolve, reject) => {
    const prazo = setTimeout(() => {
      req.destroy();
      reject(new Error(`o servidor não respondeu em 8 s a ${p.metodo} ${p.caminho}`));
    }, 8000);
    const req = http.request(
      {
        host: '127.0.0.1',
        port: e?.portas[p.ouvinte] ?? 0,
        method: p.metodo,
        path: p.caminho,
        headers: p.cabecalhos,
        // Sem Host no caso, nenhum: o Node poria o certo.
        setHost: 'host' in p.cabecalhos,
        agent: false,
      },
      (res) => {
        const pedacos: Buffer[] = [];
        const tipo = String(res.headers['content-type'] ?? '');
        const fim = () => {
          clearTimeout(prazo);
          resolve({ status: res.statusCode ?? 0, tipo, corpo: Buffer.concat(pedacos).toString('utf8') });
        };
        res.on('data', (d: Buffer) => {
          pedacos.push(d);
          // Fluxo de eventos: o primeiro pedaço basta (o resto nunca acaba).
          if (tipo.startsWith('text/event-stream')) {
            fim();
            req.destroy();
          }
        });
        res.on('end', fim);
        res.on('error', () => fim());
      },
    );
    req.on('error', (erro) => {
      clearTimeout(prazo);
      reject(erro);
    });
    req.end(p.corpo);
  });
}

// ---------- o oráculo: a política declarada, na ordem das recusas ----------

/** A entrada da política para um pedido que uma rota do código atende (a do mesmo método e do mesmo caminho). */
function entradaDe(rota: RotaDoCodigo, metodo: string, caminho: string): EntradaDaPolitica {
  const achada = POLITICA.find((x) => (x.zona === 'api' || x.zona === 'fluxo') && x.metodo === metodo && expressaoDoCaminho(x.caminho).test(caminho) && primeiraRota(e.rotas, x.metodo, instanciar(x.caminho)) === rota);
  if (!achada) throw new Error(`${metodo} ${caminho} cai em ${rota.re.source}, que não tem política para este caminho`);
  return achada;
}

const recusa = (status: number, porque: string): Esperado => ({ quer: 'recusa', status, porque });

function esperar(c: Caso): Esperado {
  // Sem Host, com o alvo que não começa por "/" ou com byte fora do ASCII, o Node (ou o Quadro, logo na entrada) recusa.
  if (c.cabecalhos.host === undefined) return recusa(400, 'sem Host (o Node recusa)');
  if (!c.caminho.startsWith('/')) return recusa(400, 'alvo sem "/"');
  if (/[^\x21-\x7e]/.test(c.caminho)) return recusa(400, 'alvo com byte fora do ASCII (o Node recusa)');
  // O alvo é sempre caminho (`//x/…` não é o host `x`): o que o servidor faz em `urlDoPedido`.
  const p = new URL(`http://127.0.0.1${c.caminho}`).pathname;
  const host = c.cabecalhos.host.toLowerCase();
  const origem = c.cabecalhos.origin;
  const porta = e.portas[c.ouvinte];
  const metodoOk = c.metodo === 'GET' || c.metodo === 'POST';
  const destino = c.cabecalhos['sec-fetch-dest'];

  // O ouvinte local (sem soquete: o /par também entra pela porta TCP).
  const dePar = p.startsWith('/par/');
  const hostOk = dePar ? /^(127\.0\.0\.1|localhost):\d{1,5}$/.test(host) : host === `127.0.0.1:${porta}` || host === `localhost:${porta}`;
  if (!hostOk) return recusa(403, 'Host de fora');
  if (!metodoOk) return recusa(405, 'método');
  if (dePar) {
    if (origem !== undefined) return recusa(403, 'par: Origin');
    if (destino !== undefined && destino !== 'empty') return recusa(403, 'par: aberto pelo navegador');
    if (p === '/par/parear') return c.metodo === 'POST' ? { quer: 'qualquer', porque: 'parear (código errado)' } : recusa(405, 'parear só POST');
    if (c.cabecalhos.authorization !== `Bearer ${TOKEN_DO_PAR}`) return recusa(401, 'par sem token que valha');
    if (!p.startsWith('/par/api/')) {
      const x = p.slice(4);
      return ROTAS_DE_PAR.some((r) => r.metodo === c.metodo && r.re.test(x)) ? { quer: 'permitido', porque: `par: ${x}` } : recusa(404, 'par: rota desconhecida');
    }
    const x = p.slice(8);
    const rota = primeiraRota(e.rotas, c.metodo, x, true);
    if (!rota) return recusa(404, 'par: rota desconhecida ou só local');
    const en = entradaDe(rota, c.metodo, x);
    if (!en.par) throw new Error(`a política diz que ${en.caminho} não é do par, mas o código atende ${x} pelo par`);
    return { quer: 'permitido', porque: `par: ${en.caminho}` };
  }
  const origemAceita = origem === `http://127.0.0.1:${porta}` || origem === `http://localhost:${porta}` || (origem !== undefined && ORIGENS_DO_VITE.includes(origem));
  if ((c.metodo === 'POST' || ROTA_DO_TERMINAL.test(p)) && origem !== undefined && !origemAceita) return recusa(403, 'Origin de fora');
  if (!p.startsWith('/api/')) return c.metodo === 'GET' ? { quer: 'qualquer', porque: 'a interface' } : recusa(405, 'POST fora da API');
  const x = p.slice(4);
  const site = c.cabecalhos['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return recusa(403, 'de outro site');
  // Só os bytes de artefato e de anexo abrem na tela (documento e imagem; o artefato, também num quadro).
  if (destino !== undefined && destino !== 'empty') {
    const bytes = /^(\/m\/[A-Za-z0-9._-]{1,63})?\/assuntos\/[A-Za-z0-9-]{1,64}\/(artefato$|anexos\/[0-9a-f-]{36}$)/.exec(x)?.[2];
    if (!bytes || !['document', 'image', ...(bytes === 'artefato' ? ['iframe'] : [])].includes(destino)) return recusa(403, 'dados abertos como página ou script');
  }
  if (x === '/entrar') {
    if (c.metodo !== 'POST') return recusa(405, 'entrar só POST');
    return origem === undefined ? recusa(403, 'entrar sem Origin') : { quer: 'qualquer', porque: 'entrar (chave errada)' };
  }
  if (c.ouvinte === 'comToken' && c.cabecalhos.authorization !== `Bearer ${TOKEN_LOCAL}`) return recusa(401, 'sem o token local');
  const daEntrada = POLITICA.find((en) => en.zona === 'entrada' && en.caminho === x);
  if (daEntrada) {
    if (c.metodo !== 'POST') return recusa(405, 'a entrada só tem POST');
    return daEntrada.quem === 'token' ? { quer: 'permitido', porque: `entrada: ${x}` } : { quer: 'qualquer', porque: 'sair é do navegador' };
  }
  if (/^\/m\/([A-Za-z0-9._-]{1,63})(\/.*)$/.test(x)) return { quer: 'qualquer', porque: 'repasse (nenhuma máquina pareada)' };
  const rota = primeiraRota(e.rotas, c.metodo, x);
  if (!rota) return recusa(404, 'rota desconhecida');
  return { quer: 'permitido', porque: `local: ${entradaDe(rota, c.metodo, x).caminho}` };
}

/** A resposta é a recusa da política (e não de um tratador)? */
function ehRecusaDaPolitica(r: Resposta): boolean {
  const erro = (() => {
    try {
      return String((JSON.parse(r.corpo) as { erro?: unknown }).erro ?? '');
    } catch {
      return '';
    }
  })();
  if (r.status === 401 || r.status === 405) return true;
  if (r.status === 404 && erro === 'rota desconhecida') return true;
  return r.status === 403 && /Host não permitido|Origin não permitido|Pedido de outro site|não abre como página/.test(erro);
}

// ---------- o gerador ----------

const ESTRANHOS = ['..', '.', '%2e%2e', '%2E', 'a'.repeat(65), '%00', '%C3%A7%C3%A3o', '%2F', 'x;y', '-', '__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', 'TAREFA-99999', 'tarefa-1', '0'];

function parametro(g: Gerador, nome: string): string {
  if (g.sim(0.2)) return g.um(ESTRANHOS);
  const hex = (n: number) => g.texto(n, n, '0123456789abcdef');
  switch (nome) {
    case 'id':
      return g.um([...e.sessoes, `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`, g.texto(1, 20, 'abcXYZ019-')]);
    case 'maquina':
      return g.um(['servidor', 'Reserva', 'Notebook', 'local', 'tarefa', 'x.y', g.texto(1, 10)]);
    case 'uuid':
      return `${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}`;
    case 'n':
      return String(g.inteiro(0, 99999));
    default:
      return g.texto(1, 12, 'abcdefghij0123456789-');
  }
}

/** Troca uma barra do caminho por um desvio que volta ao mesmo lugar (ou a outro): `..`, `%2e`, barra dobrada, `\`. */
function mutar(g: Gerador, caminho: string): string {
  const barras = [...caminho.matchAll(/\//g)].map((m) => m.index);
  const em = g.um(barras.length ? barras : [0]);
  const antes = caminho.slice(0, em);
  const depois = caminho.slice(em);
  switch (g.inteiro(0, 11)) {
    case 0:
      return `${antes}/${g.nome()}/..${depois}`;
    case 1:
      return `${antes}/${g.texto(1, 6)}/${g.um(['%2e%2e', '%2E%2E', '.%2e', '%2e.'])}${depois}`;
    case 2:
      return `${antes}/${depois}`;
    case 3:
      return `${caminho}/`;
    case 4:
      return `${antes}${depois.toUpperCase()}`;
    case 5:
      return `${antes}\\${depois.slice(1)}`;
    case 6:
      return `${antes}/.${depois}`;
    case 7:
      return caminho.replace(/[a-z]/, (l) => `%${l.charCodeAt(0).toString(16)}`);
    case 8:
      // Subir da API para o /par (ou o contrário).
      return caminho.startsWith('/api/') ? `/api/..${g.um(['/par/api', '/par', '/%70ar/api'])}${caminho.slice(4)}` : `/par/../api${caminho.replace(/^\/par(\/api)?/, '')}`;
    case 9:
      return `${caminho}${g.um([';x', '%3B', '#x', '%23'])}`;
    case 10:
      return `${antes}/%2F${depois.slice(1)}`;
    default:
      return `/${g.um(['.', '%2e'])}${caminho}`;
  }
}

const CHAVES = ['texto', 'objetivo', 'repo', 'contaId', 'assinatura', 'id', 'para', 'de', 'codigo', 'nome', 'estado', 'arquivado', 'chave', 'aprovar', 'palavra', 'item', 'ligado', 'modo', 'modelo', 'issue', 'grupo', 'entradas', 'commit', 'assuntoId', 'via', 'passo', 'dados', 'pedido', 'escopo', 'host', 'soquete', 'url', 'origem', 'outroId', 'mensagem', 'itens', 'titulo', 'cor', 'pai', 'automatico', 'opcao', 'motivo', 'numero', 'tentativa', 'sessao', 'worktree', 'branch', 'por', 'extras', 'escreve', '__proto__'];
const VALORES: readonly unknown[] = ['', 'x', '..', '../../etc', 'dono/loja', 'TAREFA-21', 'MAIUSCULAS', 'navegador', 'espelho', 'completo', 'acceptEdits', 'bypassPermissions', 'azul', 'servidor', 'constructor', '__proto__', 'hasOwnProperty', 1, 0, -1, 3.5, 1e21, true, false, null, [], {}, { tipo: 'github' }, [{ id: 'x', x: 1, y: 2 }], 'a'.repeat(3000)];

function corpo(g: Gerador): string {
  if (g.sim(0.08)) return g.um(['{', 'null', '[]', '"x"', '', '{"a":', '1']);
  const o: Record<string, unknown> = {};
  for (const k of g.alguns(CHAVES, 0, 4)) o[k] = g.um(VALORES);
  return JSON.stringify(o);
}

const POLITICA_DO_PAR = POLITICA.filter((x) => x.zona === 'par');

const OUVINTE_DE: Record<Quem, Ouvinte> = { local: 'local', 'local-token': 'comToken', par: 'local', 'par-descartado': 'local' };

/** Pedidos que estragariam o ensaio para os casos seguintes (apagam o token do par, ou trocam o local e derrubam o que ele abriu). */
function destrutivo(c: Caso): boolean {
  if (c.metodo !== 'POST') return false;
  const p = new URL(`http://127.0.0.1${c.caminho}`).pathname;
  return p === '/par/esquecer' || p === '/api/sair/todos';
}

function gerarCaso(g: Gerador): Caso {
  const quem = g.um(QUEM);
  const ouvinte = OUVINTE_DE[quem];
  // O par descartado tenta, metade das vezes, uma rota do /par.
  const delas = quem === 'par-descartado' ? POLITICA_DO_PAR : POLITICA;
  const entrada = g.sim(0.92) ? g.um(g.sim(0.5) ? delas : POLITICA) : null;
  const x = entrada ? instanciar(entrada.caminho, (n) => parametro(g, n)) : `/${g.lista(1, 4, () => g.nome()).join('/')}`;
  const par = quem.startsWith('par');
  let prefixo = entrada?.zona === 'par' ? '/par' : par ? '/par/api' : '/api';
  if (g.sim(0.1)) prefixo = g.um(['/api', '/par/api', '/par', '', '/api/m/servidor', '/par/api/m/servidor', '/api/m/Reserva', '/API', '/api/api']);
  // Espaço o cliente do Node nem manda: vai codificado.
  let caminho = (prefixo + x).replace(/ /g, '%20');
  for (let i = g.sim(0.35) ? g.inteiro(1, 2) : 0; i > 0; i -= 1) caminho = mutar(g, caminho).replace(/ /g, '%20');
  if (g.sim(0.15)) caminho += `?${g.um(['dias=todas', 'headless=1', 'buscar=1', 'atualizar=1', 'desde=1', 'texto=login', 'repo=dono/loja&prs=1', 'n=5', 'a=..%2F..', 'arquivadas=1&dias=3'])}`;
  const metodo = g.sim(0.85) ? (entrada?.metodo ?? g.um(['GET', 'POST'])) : g.sim(0.7) ? g.um(['GET', 'POST']) : g.um(['PUT', 'DELETE', 'HEAD', 'OPTIONS', 'PATCH']);

  const porta = e.portas[ouvinte];
  const cabecalhos: Record<string, string> = {};
  const host = g.sim(0.88) ? `127.0.0.1:${porta}` : g.um([`localhost:${porta}`, '127.0.0.1:1', 'evil.example', `127.0.0.1:${porta}.evil.example`, '', `[::1]:${porta}`, `127.0.0.1`]);
  if (host) cabecalhos.host = host;
  const comOrigem = metodo === 'POST' ? g.sim(0.85) : g.sim(0.3);
  if (comOrigem) {
    cabecalhos.origin = g.sim(0.75)
      ? `http://127.0.0.1:${porta}`
      : g.um(['http://evil.example', 'null', `https://127.0.0.1:${porta}`, `http://127.0.0.1:${porta}`, `http://localhost:${porta}`, ...ORIGENS_DO_VITE, `http://127.0.0.1:${porta}.evil.example`]);
  }
  // Servidor não manda Origin: no par, quase sempre sem.
  if (par && g.sim(0.85)) delete cabecalhos.origin;
  if (g.sim(0.25)) cabecalhos['sec-fetch-site'] = g.sim(0.7) ? g.um(['same-origin', 'none']) : g.um(['same-site', 'cross-site', 'qualquer']);
  if (g.sim(0.15)) cabecalhos['sec-fetch-dest'] = g.sim(0.4) ? 'empty' : g.um(['document', 'iframe', 'script', 'image', 'style', 'serviceworker', 'worker', 'object', 'embed', 'audio', '']);
  const token = (certo: string) => (g.sim(0.85) ? certo : g.um(['', 'lixo', TOKEN_LOCAL, TOKEN_DO_PAR, TOKEN_DESCARTADO, `${certo}x`]));
  const bearer = (t: string) => (t ? `Bearer ${t}` : g.um(['', 'Bearer', 'Basic x']));
  if (quem === 'local-token') cabecalhos.authorization = bearer(token(TOKEN_LOCAL));
  if (quem === 'par') cabecalhos.authorization = bearer(token(TOKEN_DO_PAR));
  if (quem === 'par-descartado') cabecalhos.authorization = bearer(token(TOKEN_DESCARTADO));
  if (cabecalhos.authorization === '') delete cabecalhos.authorization;
  let corpoDoPedido: string | undefined;
  if (metodo === 'POST') {
    const tipo = g.sim(0.85) ? 'application/json' : g.um(['', 'text/plain', 'application/x-www-form-urlencoded', 'APPLICATION/JSON', 'application/json; charset=utf-8', 'application/jsonx']);
    if (tipo) cabecalhos['content-type'] = tipo;
    corpoDoPedido = corpo(g);
  }
  const caso: Caso = { quem, ouvinte, metodo, caminho, cabecalhos, ...(corpoDoPedido !== undefined ? { corpo: corpoDoPedido } : {}) };
  // Pedido que estragaria o ensaio vira GET (que não acha rota, ou é recusado do mesmo jeito).
  if (destrutivo(caso)) {
    caso.metodo = 'GET';
    delete caso.corpo;
  }
  return caso;
}

/** Casos menores que o que falhou: sem um cabeçalho (o Host fica), com o corpo vazio, sem a consulta. */
function menores(c: Caso): Caso[] {
  const sem = (k: string): Caso => ({ ...c, cabecalhos: Object.fromEntries(Object.entries(c.cabecalhos).filter(([x]) => x !== k)) });
  return [
    ...Object.keys(c.cabecalhos)
      .filter((k) => k !== 'host')
      .map(sem),
    ...(c.corpo !== undefined && c.corpo !== '{}' ? [{ ...c, corpo: '{}' }] : []),
    ...(c.caminho.includes('?') ? [{ ...c, caminho: c.caminho.slice(0, c.caminho.indexOf('?')) }] : []),
  ];
}

// ---------- a propriedade ----------

/** Pedidos por rodada (`QUADRO_CASOS` multiplica). */
const CASOS = 6000;

const contagem = { permitidos: new Map<Quem, number>(), recusados: new Map<Quem, number>(), desvios: 0 };
const somar = (m: Map<Quem, number>, q: Quem) => m.set(q, (m.get(q) ?? 0) + 1);

test('quem chega aonde: milhares de pedidos gerados contra a política declarada', async () => {
  const n = await propriedade(
    'rotas',
    gerarCaso,
    async (c) => {
      let esperado: Esperado;
      try {
        new URL(`http://127.0.0.1${c.caminho}`);
        esperado = esperar(c);
      } catch (erro) {
        throw new Error(`o oráculo falhou: ${erro instanceof Error ? erro.message : String(erro)}`);
      }
      const r = await pedir(c);
      const dito = `${c.metodo} ${c.caminho} pelo ${c.ouvinte} (${c.quem}): ${r.status} ${r.corpo.slice(0, 200)}; esperado ${esperado.quer}${esperado.quer === 'recusa' ? ` ${esperado.status}` : ''} (${esperado.porque})`;
      if (r.status === 500) throw new Error(`500 em ${dito}`);
      if (esperado.quer === 'recusa') {
        if (r.status !== esperado.status) throw new Error(`recusa errada: ${dito}`);
        somar(contagem.recusados, c.quem);
      } else if (esperado.quer === 'permitido') {
        if (ehRecusaDaPolitica(r)) throw new Error(`recusou quem pode: ${dito}`);
        if (r.status === 200) somar(contagem.permitidos, c.quem);
      }
      // O token do par descartado nunca abre nada no /par.
      if (new URL(`http://127.0.0.1${c.caminho}`).pathname.startsWith('/par/') && c.cabecalhos.authorization === `Bearer ${TOKEN_DESCARTADO}` && r.status === 200) throw new Error(`o par descartado passou: ${dito}`);
      if (new URL(`http://127.0.0.1${c.caminho}`).pathname !== c.caminho.split('?')[0]) contagem.desvios += 1;
    },
    { casos: CASOS, lote: 12, encolher: menores, mostrar: (c) => JSON.stringify({ ...c, corpo: c.corpo?.slice(0, 300) }) },
  );
  expect(n).toBeGreaterThanOrEqual(CASOS);
  // A propriedade exercita os dois lados para cada um que pede.
  for (const q of QUEM) {
    expect(contagem.recusados.get(q) ?? 0, `recusas de ${q}`).toBeGreaterThan(20);
    if (q !== 'par-descartado') expect(contagem.permitidos.get(q) ?? 0, `200 de ${q}`).toBeGreaterThan(10);
  }
  expect(contagem.desvios).toBeGreaterThan(300);
}, 60_000);

test('o que as rotas pediram ao sistema foi para o `rodar` de mentira: nada rodou de verdade', () => {
  expect(comandos.length).toBeGreaterThan(0);
});

test('o par esquece o próprio token, e depois não chega a nada; o descartado nem a isso chega', async () => {
  const doPar = (caminho: string, token: string) => pedir({ ouvinte: 'local', metodo: 'POST', caminho, cabecalhos: { host: `127.0.0.1:${e.portas.local}`, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, corpo: '{}' });
  expect((await doPar('/par/esquecer', TOKEN_DESCARTADO)).status).toBe(401);
  expect((await doPar('/par/api/saude', TOKEN_DO_PAR)).status).not.toBe(401);
  expect((await doPar('/par/esquecer', TOKEN_DO_PAR)).status).toBe(200);
  expect((await doPar('/par/esquecer', TOKEN_DO_PAR)).status).toBe(401);
  expect((await doPar('/par/api/saude', TOKEN_DO_PAR)).status).toBe(401);
});
