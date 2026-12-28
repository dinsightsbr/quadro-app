// Outras máquinas, de ponta a ponta: dois servidores locais ("Notebook" e "Servidor"), cada um com a sua pasta de
// dados, as suas contas e o seu clone do repositório. O túnel SSH é trocado por uma ligação local injetada: nenhum
// teste roda ssh nem fala com máquina de verdade. O SDK é de mentira.

import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import { Readable } from 'node:stream';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, expect, test } from 'vitest';
import type { MaquinaInfo, Quadro } from '../compartilhado/tipos.ts';
import { comFolga, confiarEm, escreverSessao, pastaTemp, repoGit, sessaoSintetica, UUID_A, UUID_B } from '../testes/apoio.ts';
import type { AddressInfo } from 'node:net';
import { UUID_C } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { lerSaidaDoTerminal } from '../testes/sse.ts';
import { argumentosDoSsh, claudeFalso, rodarLa } from '../testes/shell.ts';
import { comandoRetomar, comandoSsh } from './acoes/terminal.ts';
import { nomeDaPastaDeProjeto } from './retomada.ts';
import { existe } from './arquivos.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig, type Config } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { sortearTokenLocal } from './maquinas/acessoLocal.ts';
import { gravarCofre, lerCofre, type Cofre } from './maquinas/cofre.ts';
import { ligacaoPorSoquete } from './maquinas/par.ts';
import { ligacaoPelaPorta, portaParaSoquete } from '../testes/ponte.ts';
import { escutarNoSoquete } from './soquete.ts';
import { entradaAberta, entradaDe } from '../testes/entrada.ts';

const rodar: Rodar = async (cmd, args, o) => {
  // O remoto de verdade dos testes é uma pasta local; para o Quadro, o repositório é o acme/loja do GitHub.
  if (cmd === 'git' && args.includes('get-url')) return { codigo: 0, saida: 'https://github.com/acme/loja.git\n', erro: '' };
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};
const git = async (pasta: string, ...args: string[]) => (await rodarDeVerdade('git', ['-C', pasta, ...args])).saida.trim();
const passo = (ms = 30) => new Promise((ok) => setTimeout(ok, ms));
/** Espera a condição valer (ou falha depois do prazo, que cresce com a carga da máquina: há `git` de verdade no caminho). */
async function ate(fn: () => boolean, ms = comFolga(8000)): Promise<void> {
  const fim = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > fim) throw new Error('a condição não valeu no prazo');
    await passo(20);
  }
}

/** Segura o `git fetch` de uma máquina até o teste soltar: a passagem fica "em curso" no destino. */
function portaoDoFetch() {
  let armado = false;
  let soltar = () => {};
  let entrou = () => {};
  let segurar = Promise.resolve();
  let chegou = Promise.resolve();
  return {
    embrulhar:
      (r: Rodar): Rodar =>
      async (cmd, args, o) => {
        if (armado && cmd === 'git' && args.includes('fetch')) {
          entrou();
          await segurar;
        }
        return r(cmd, args, o);
      },
    armar() {
      armado = true;
      segurar = new Promise<void>((ok) => (soltar = ok));
      chegou = new Promise<void>((ok) => (entrou = ok));
    },
    /** Resolve quando o destino chega ao fetch. */
    chegou: () => chegou,
    soltar() {
      armado = false;
      soltar();
    },
  };
}

type Maquina = {
  nome: string;
  base: string;
  raiz: string;
  conta: string;
  contaId: string;
  cfg: Config;
  app: App;
  sdk: ReturnType<typeof sdkFalso>;
  porta: number;
  /** Soquete Unix 0600 onde esta máquina recebe o par (o `/par/*` não responde pela porta TCP). */
  soquete: string;
  /** Porta que leva ao soquete: é por ela que os testes falam `/par/*`. */
  portaPar: number;
  tokenLocal: string | null;
  /** Ligações que este servidor pediu para abrir (no lugar do túnel). */
  ligadas: { host: string; soquete: string }[];
  /** O que o `osascript` de mentira recebeu: o comando que iria para a janela do Terminal (ele só grava). */
  janelas: string[];
  /** Os binários que este servidor mandou rodar (fora o git): o `ssh` nunca pode estar aqui. */
  binarios: Set<string>;
  /** O `claude` de mentira desta máquina, em `~/.local/bin` (só devolve o que recebeu; ver testes/shell.ts). */
  claude: string;
  derrubar(): Promise<void>;
};

const maquinas: Maquina[] = [];
afterEach(async () => {
  for (const m of maquinas.splice(0)) {
    await m.derrubar();
    await m.app.parar();
  }
});

type OpcoesMaquina = {
  simular?: boolean;
  tokenLocal?: boolean;
  cofre?: Cofre;
  sessao?: string;
  /** Remoto local (`git init --bare`) compartilhado pelas máquinas. Sem ele, o origin é só um endereço. */
  remoto?: string;
  /** Porta por onde este servidor fala com as outras máquinas (um intermediário de rede ruim), no lugar da ponte até o soquete delas. */
  via?: () => number;
  antes?: (c: { raiz: string; conta: string; cfg: Config }) => Promise<void>;
  /** Embrulha o `rodar` desta máquina (para atrasar um comando, por exemplo). */
  embrulhar?: (r: Rodar) => Rodar;
  /** Corte por inatividade do envio de arquivo entre servidores (padrão do servidor: 60 s). */
  inatividadeMs?: number;
  /** Nome da pasta do clone (para ensaiar caminho longo). */
  nomeRepo?: string;
  /** Prazo para a pergunta "recebeu?" esperar a vez da sessão neste destino. */
  prazoSituacaoMs?: number;
  /** O terminal do cartão roda o programa inofensivo do repositório, nunca o `claude`. */
  terminalSimulado?: boolean;
  /** `darwin` (tem Terminal) ou `linux` (não tem). Padrão: a da máquina que roda os testes. */
  plataforma?: string;
  /** O `osascript` de mentira responde com erro, como quando o Terminal não abre. */
  osascriptFalha?: boolean;
  /** Variáveis a mais para o `lerConfig` (QUADRO_CLAUDE, por exemplo). */
  env?: Record<string, string>;
  /** Variáveis a mais no ambiente do servidor (QUADRO_CHAVES, por exemplo). */
  envDoServidor?: Record<string, string>;
};

async function maquina(nome: string, o: OpcoesMaquina = {}): Promise<Maquina> {
  const base = await fs.realpath(await pastaTemp());
  const contaId = `c-${nome.toLowerCase()}`;
  const conta = path.join(base, `conta-${nome.toLowerCase()}`);
  for (const p of [path.join(conta, 'projects'), path.join(base, '.claude', 'projects')]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(path.join(base, 'contas.json'), JSON.stringify({ contas: [{ id: contaId, nome: `Conta ${nome}`, pasta: conta }] }));
  const repo = await repoGit({ remoto: o.remoto ?? 'https://github.com/acme/loja.git', nome: o.nomeRepo ?? 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  if (o.remoto) {
    // A primeira máquina publica a main; a segunda passa a ter a mesma história.
    await repo.git('push', '-q', 'origin', 'main').catch(async () => {
      await repo.git('fetch', '-q', 'origin');
      await repo.git('reset', '-q', '--hard', 'origin/main');
    });
    await repo.git('fetch', '-q', 'origin');
  }
  // Uma sessão aberta por fora, no checkout principal: é por ela que o Quadro conhece o repositório.
  const fora = sessaoSintetica({ id: o.sessao ?? (nome === 'Notebook' ? UUID_A : UUID_B), cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(conta, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  // O limite do caminho de um soquete Unix no macOS é 104 bytes: pasta curta em /tmp.
  const pastaSoquete = await fs.mkdtemp('/tmp/q-');
  const soquete = path.join(pastaSoquete, 'q.sock');
  const cfg = lerConfig(
    {
      QUADRO_SIMULAR: o.simular ? '1' : '',
      QUADRO_ISESSIONS: path.join(base, 'sem-isessions'),
      QUADRO_DADOS: path.join(base, 'dados'),
      QUADRO_CONTAS: path.join(base, 'contas.json'),
      QUADRO_MAQUINA: nome,
      QUADRO_OCIOSA_MIN: '0',
      QUADRO_SOQUETE: soquete,
      ...(o.env ?? {}),
    },
    base,
    o.plataforma ?? process.platform,
  );
  if (o.cofre) await gravarCofre(cfg.arquivoMaquinas, o.cofre);
  // O claude de mentira fica onde o instalador põe o de verdade (~/.local/bin), e nunca é o da pessoa.
  const claude = await claudeFalso(path.join(base, '.local', 'bin', 'claude'));
  await o.antes?.({ raiz, conta, cfg });
  const sdk = sdkFalso();
  const ligadas: Maquina['ligadas'] = [];
  const janelas: string[] = [];
  const binarios = new Set<string>();
  // O osascript de mentira só grava o comando que iria para a janela (o último argumento); nada abre.
  const comJanelas: Rodar = async (cmd, args, opcoes) => {
    if (cmd !== 'git') binarios.add(cmd);
    if (cmd !== 'osascript') return rodar(cmd, args, opcoes);
    janelas.push(args.at(-1) ?? '');
    return o.osascriptFalha ? { codigo: 1, saida: '', erro: 'execution error: sem permissão (-1743)\n' } : { codigo: 0, saida: '', erro: '' };
  };
  const app = await criarApp(cfg, {
    rodar: o.embrulhar ? o.embrulhar(comJanelas) : comJanelas,
    ...(o.prazoSituacaoMs ? { prazoSituacaoMs: o.prazoSituacaoMs } : {}),
    ...(o.terminalSimulado ? { terminalSimulado: true, prazosDoTerminal: { pedidoMs: 400, termMs: 800, matarMs: 3000 } } : {}),
    home: base,
    abrirConsulta: sdk.abrir,
    env: { PATH: process.env.PATH, ...o.envDoServidor },
    ligar: (m) => {
      ligadas.push(m);
      const via = o.via?.();
      return via ? ligacaoPelaPorta(via) : ligacaoPorSoquete(m.soquete);
    },
  });
  await app.ciclo();
  const tokenLocal = o.tokenLocal ? sortearTokenLocal() : null;
  const servidor = criarServidorHttp(app, cfg, { entrada: tokenLocal ? entradaDe(tokenLocal) : entradaAberta, ...(o.inatividadeMs ? { inatividadeMs: o.inatividadeMs } : {}) });
  const { port } = await escutar(servidor, 0);
  const servidorSoquete = criarServidorHttp(app, cfg, { entrada: tokenLocal ? entradaDe(tokenLocal) : entradaAberta, viaSoquete: true, ...(o.inatividadeMs ? { inatividadeMs: o.inatividadeMs } : {}) });
  const fecharSoquete = await escutarNoSoquete(servidorSoquete, soquete);
  const ponte = await portaParaSoquete(soquete);
  const portaPar = ponte.porta;
  let noAr = true;
  const m: Maquina = {
    nome,
    base,
    raiz,
    conta,
    contaId,
    cfg,
    app,
    sdk,
    porta: port,
    soquete,
    portaPar,
    tokenLocal,
    ligadas,
    janelas,
    binarios,
    claude,
    derrubar: async () => {
      if (!noAr) return;
      noAr = false;
      servidor.closeAllConnections();
      await new Promise((ok) => servidor.close(ok));
      await ponte.parar();
      await fecharSoquete();
      await fs.rm(pastaSoquete, { recursive: true, force: true });
    },
  };
  maquinas.push(m);
  return m;
}

type Resposta = { status: number; dados: any; texto: string };
async function api(m: Maquina, caminho: string, o: { corpo?: unknown; token?: string | null; origem?: string } = {}): Promise<Resposta> {
  const token = o.token === undefined ? m.tokenLocal : o.token;
  const r = await fetch(`http://127.0.0.1:${caminho.startsWith('/par/') ? m.portaPar : m.porta}${caminho}`, {
    method: o.corpo === undefined ? 'GET' : 'POST',
    headers: { ...(o.corpo === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(o.origem ? { Origin: o.origem } : {}) },
    ...(o.corpo === undefined ? {} : { body: JSON.stringify(o.corpo) }),
  });
  const texto = await r.text();
  let dados: unknown = null;
  try {
    dados = JSON.parse(texto);
  } catch {
    // resposta sem JSON
  }
  return { status: r.status, dados, texto };
}

/** "Passar" como a tela faz: vê a lista do que vai e confirma exatamente ela. */
async function passarVendo(m: Maquina, corpo: object): Promise<Resposta> {
  const r = await api(m, '/api/passar', { corpo });
  return r.dados?.confirmar ? api(m, '/api/passar', { corpo: { ...corpo, visto: r.dados.passagem.assinatura } }) : r;
}

/** Pareia o notebook com o servidor pelo caminho de verdade: código pedido no servidor, digitado no notebook. */
async function parear(notebook: Maquina, servidor: Maquina): Promise<string> {
  const codigo = (await api(servidor, '/api/maquinas/codigo', { corpo: {} })).dados.codigo as string;
  const r = await api(notebook, '/api/maquinas', { corpo: { host: 'servidor', soquete: servidor.soquete, codigo } });
  expect(r.dados).toMatchObject({ ok: true, simulado: false });
  return (await lerCofre(notebook.cfg.arquivoMaquinas)).maquinas[0]!.token;
}

const doServidor = (q: Quadro): MaquinaInfo => q.maquinas!.find((x) => x.id === 'servidor')!;

test('parear troca o código de uso único por um token guardado em 0600 dos dois lados, e o token nunca sai pela API', async () => {
  const servidor = await maquina('Servidor', { tokenLocal: true });
  const notebook = await maquina('Notebook');
  // Na máquina sem navegador, pedir o código exige o token local (o arquivo 0600 de quem roda o Quadro).
  expect((await api(servidor, '/api/maquinas/codigo', { corpo: {}, token: null })).status).toBe(401);
  const aberto = (await api(servidor, '/api/maquinas/codigo', { corpo: {} })).dados;
  const codigo = aberto.codigo as string;
  expect(codigo).toMatch(/^\d{4}-\d{4}$/);
  // A outra máquina pede os dois: sem o caminho do soquete, o código sozinho não pareia.
  expect(aberto.soquete).toBe(servidor.soquete);

  const errado = await api(notebook, '/api/maquinas', { corpo: { host: 'servidor', soquete: servidor.soquete, codigo: codigo === '0000-0000' ? '1111-1111' : '0000-0000' } });
  expect(errado.dados).toMatchObject({ ok: false });
  expect((await api(notebook, '/api/maquinas', { corpo: { host: '-oProxyCommand=x', soquete: servidor.soquete, codigo } })).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/host/i) });
  // O host vira o id da máquina no quadro: `local` é o id desta, e `tarefa:` é um prefixo reservado da interface.
  for (const host of ['local', 'tarefa']) {
    expect((await api(notebook, '/api/maquinas', { corpo: { host, soquete: servidor.soquete, codigo } })).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/reservado/i) });
  }
  expect(notebook.ligadas.map((l) => l.host)).toEqual(['servidor']);

  const certo = await api(notebook, '/api/maquinas', { corpo: { host: 'servidor', soquete: servidor.soquete, codigo } });
  expect(certo.dados).toMatchObject({ ok: true, simulado: false, mensagem: expect.stringContaining('Servidor') });
  const doNotebook = await lerCofre(notebook.cfg.arquivoMaquinas);
  const doServidorCofre = await lerCofre(servidor.cfg.arquivoMaquinas);
  expect(doNotebook.maquinas).toEqual([{ id: 'servidor', nome: 'Servidor', host: 'servidor', soquete: servidor.soquete, token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) }]);
  expect(doServidorCofre.pares).toEqual([{ nome: 'Notebook', token: doNotebook.maquinas[0]!.token, desde: expect.any(String) }]);
  for (const m of [notebook, servidor]) expect((await fs.stat(m.cfg.arquivoMaquinas)).mode & 0o777).toBe(0o600);

  // O código valeu uma vez só.
  expect((await api(notebook, '/api/maquinas', { corpo: { host: 'servidor', soquete: servidor.soquete, codigo } })).dados).toMatchObject({ ok: false });

  const token = doNotebook.maquinas[0]!.token;
  const lista = await api(notebook, '/api/maquinas');
  expect(lista.dados).toMatchObject([{ id: 'local', nome: 'Notebook', local: true, estado: 'ligada' }, { id: 'servidor', nome: 'Servidor', local: false, estado: 'ligada', host: 'servidor' }]);
  for (const r of [certo, lista, await api(notebook, '/api/quadro'), await api(notebook, '/api/m/servidor/quadro'), await api(notebook, '/api/m/servidor/maquinas')]) expect(r.texto).not.toContain(token);

  // Esquecer apaga o token dos dois lados.
  expect((await api(notebook, '/api/maquinas/servidor/esquecer', { corpo: {} })).dados).toMatchObject({ ok: true });
  expect((await lerCofre(notebook.cfg.arquivoMaquinas)).maquinas).toEqual([]);
  expect((await lerCofre(servidor.cfg.arquivoMaquinas)).pares).toEqual([]);
});

test('dois notebooks com nomes diferentes (QUADRO_MAQUINA) pareiam com o mesmo servidor sem derrubar um ao outro; com o mesmo nome, o segundo toma o lugar', async () => {
  const servidor = await maquina('Servidor', { tokenLocal: true });
  const antigo = await maquina('Notebook');
  const novo = await maquina('Notebook novo');
  const tokenAntigo = await parear(antigo, servidor);
  const tokenNovo = await parear(novo, servidor);
  expect((await lerCofre(servidor.cfg.arquivoMaquinas)).pares.map((p) => p.nome).sort()).toEqual(['Notebook', 'Notebook novo']);
  for (const token of [tokenAntigo, tokenNovo]) expect((await api(servidor, '/par/api/quadro', { token })).status).toBe(200);

  // É por isso que a máquina nova precisa de nome: com o mesmo "Notebook", o par antigo do servidor é trocado e o outro
  // cai.
  const outroNotebook = await maquina('Notebook');
  const tokenOutro = await parear(outroNotebook, servidor);
  expect((await lerCofre(servidor.cfg.arquivoMaquinas)).pares.map((p) => p.nome).sort()).toEqual(['Notebook', 'Notebook novo']);
  expect((await api(servidor, '/par/api/quadro', { token: tokenOutro })).status).toBe(200);
  expect((await api(servidor, '/par/api/quadro', { token: tokenAntigo })).status).toBe(401);
});

test('parear uma máquina com o mesmo nome desta é recusado, o token volta para ela e nada é guardado', async () => {
  const notebook = await maquina('Notebook');
  const novo = await maquina('notebook');
  const codigo = (await api(novo, '/api/maquinas/codigo', { corpo: {} })).dados.codigo as string;
  const r = await api(notebook, '/api/maquinas', { corpo: { host: 'servidor', soquete: novo.soquete, codigo } });
  expect(r.dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/mesmo nome de esta máquina.*Nada foi guardado/) });
  expect((await lerCofre(notebook.cfg.arquivoMaquinas).catch(() => ({ maquinas: [] }))).maquinas).toEqual([]);
  // O token que a máquina nova deu foi devolvido: lá não sobra par.
  expect((await lerCofre(novo.cfg.arquivoMaquinas)).pares).toEqual([]);
});

test('/par só responde a quem tem o token de um par e nunca a um navegador; /api da máquina sem navegador exige o token local', async () => {
  const servidor = await maquina('Servidor', { tokenLocal: true });
  const notebook = await maquina('Notebook');
  const token = await parear(notebook, servidor);

  expect((await api(servidor, '/par/api/quadro', { token: null })).status).toBe(401);
  expect((await api(servidor, '/par/api/quadro', { token: `${token.slice(0, -1)}x` })).status).toBe(401);
  // O token local abre /api, não /par: são segredos diferentes.
  expect((await api(servidor, '/par/api/quadro', { token: servidor.tokenLocal })).status).toBe(401);
  expect((await api(servidor, '/par/api/quadro', { token, origem: `http://127.0.0.1:${servidor.porta}` })).status).toBe(403);
  const doPar = await api(servidor, '/par/api/quadro', { token });
  expect(doPar.status).toBe(200);
  expect(doPar.dados).toMatchObject({ maquina: 'Servidor' });
  // Rotas que são só de quem está na máquina (parear, pedir código) não existem para o par.
  expect((await api(servidor, '/par/api/maquinas', { token })).status).toBe(404);
  expect((await api(servidor, '/par/api/maquinas/codigo', { token, corpo: {} })).status).toBe(404);
  // A chave de uma conta API é credencial: não se grava nem se apaga a pedido de outra máquina.
  expect((await api(servidor, '/par/api/contas-api', { token, corpo: { nome: 'API', chave: 'chave-de-teste' } })).status).toBe(404);
  expect((await api(servidor, '/par/api/contas-api/api-1a2b3c4d/chave/apagar', { token, corpo: {} })).status).toBe(404);
  expect((await api(servidor, '/par/api/quadro', { token })).dados).toMatchObject({ maquina: 'Servidor' });
  expect((await api(servidor, '/par/parear', { token: null, corpo: { codigo: '0000-0000', nome: 'Intruso' } })).status).toBe(403);
  expect((await api(servidor, '/par/qualquer', { token })).status).toBe(404);

  expect((await api(servidor, '/api/quadro', { token: null })).status).toBe(401);
  expect((await api(servidor, '/api/quadro', { token })).status).toBe(401);
  expect((await api(servidor, '/api/assuntos', { token: null, corpo: { objetivo: 'x', repo: 'acme/loja', contaId: servidor.contaId } })).status).toBe(401);
  expect(servidor.sdk.consultas).toHaveLength(0);
  expect((await api(servidor, '/api/quadro')).status).toBe(200);
  // No notebook (com navegador), /api continua aberto para a própria interface.
  expect((await api(notebook, '/api/quadro', { token: null })).status).toBe(200);
});

test('o quadro do notebook traz os assuntos do servidor; máquina derrubada vira "fora do ar" sem atrasar o quadro local e fica com o último quadro', async () => {
  const servidor = await maquina('Servidor', { tokenLocal: true });
  const notebook = await maquina('Notebook');
  await parear(notebook, servidor);
  let avisos = 0;
  notebook.app.aoMudar((evento) => {
    if (evento === 'quadro') avisos += 1;
  });

  const q = (await api(notebook, '/api/quadro?headless=1&dias=todas')).dados as Quadro;
  expect(q.maquina).toBe('Notebook');
  expect(q.assuntos.map((a) => a.id)).toEqual([UUID_A]);
  expect(q.maquinas!.map((m) => [m.id, m.nome, m.estado])).toEqual([['local', 'Notebook', 'ligada'], ['servidor', 'Servidor', 'ligada']]);
  expect(doServidor(q).quadro!.assuntos.map((a) => [a.id, a.maquina])).toEqual([[UUID_B, 'Servidor']]);
  expect(doServidor(q).quadro!.contas.map((c) => c.id)).toContain(servidor.contaId);
  // O quadro que o servidor devolve ao par é só o dela: não repassa as máquinas que ela conhece.
  expect(doServidor(q).quadro!.maquinas).toBeUndefined();

  await servidor.derrubar();
  const antes = Date.now();
  await notebook.app.maquinas.atualizar();
  expect(Date.now() - antes).toBeLessThan(5000);
  expect(avisos).toBeGreaterThan(0);
  const t = Date.now();
  const fora = (await api(notebook, '/api/quadro?headless=1&dias=todas')).dados as Quadro;
  expect(Date.now() - t).toBeLessThan(1000);
  expect(fora.assuntos.map((a) => a.id)).toEqual([UUID_A]);
  expect(doServidor(fora)).toMatchObject({ estado: 'fora do ar', motivo: expect.stringMatching(/fora do ar/) });
  expect(doServidor(fora).quadro!.assuntos.map((a) => a.id)).toEqual([UUID_B]);
  expect((await api(notebook, '/api/m/servidor/novo-assunto')).status).toBe(502);
});

test('ação num assunto de outra máquina roda no servidor dela: novo assunto no servidor pelo repasse do notebook', async () => {
  const servidor = await maquina('Servidor', { tokenLocal: true });
  const notebook = await maquina('Notebook');
  await parear(notebook, servidor);

  const opcoes = await api(notebook, '/api/m/servidor/novo-assunto');
  expect(opcoes.dados.repos).toEqual([{ chave: 'acme/loja', nome: 'loja', raiz: servidor.raiz }]);
  expect(opcoes.dados.contas.map((c: { id: string }) => c.id)).toEqual(['padrao', servidor.contaId]);
  // Sem iSessions no servidor, o limite da conta vem "sem dados".
  expect(opcoes.dados.contas[0].uso).toMatchObject({ semDados: true });

  const criado = await api(notebook, '/api/m/servidor/assuntos', { corpo: { objetivo: 'Não pode parar', repo: 'acme/loja', contaId: servidor.contaId } });
  expect(criado.dados).toMatchObject({ ok: true, simulado: false });
  expect(servidor.sdk.consultas).toHaveLength(1);
  expect(notebook.sdk.consultas).toHaveLength(0);
  const cwd = servidor.sdk.consultas[0]!.opcoes.cwd;
  expect(cwd.startsWith(path.join(servidor.raiz, '.claude', 'worktrees'))).toBe(true);
  expect(await existe(cwd)).toBe(true);
  expect(servidor.sdk.consultas[0]!.opcoes.env).toMatchObject({ CLAUDE_CONFIG_DIR: servidor.conta });
  const detalhe = await api(notebook, `/api/m/servidor/assuntos/${criado.dados.assuntoId}`);
  expect(detalhe.dados.assunto).toMatchObject({ id: criado.dados.assuntoId, maquina: 'Servidor', quadro: true });

  // O ETag e a compressão passam pelo repasse; a mesma versão volta 304, sem corpo.
  const comEtag = await new Promise<{ status: number; etag: string | undefined; corpo: string }>((ok, falhou) => {
    http.get(`http://127.0.0.1:${notebook.porta}/api/m/servidor/quadro`, { headers: { Authorization: `Bearer ${notebook.tokenLocal}`, 'Accept-Encoding': 'gzip' } }, (res) => {
      const pedacos: Buffer[] = [];
      res.on('data', (p: Buffer) => pedacos.push(p));
      res.on('end', () => {
        const bruto = Buffer.concat(pedacos);
        ok({ status: res.statusCode ?? 0, etag: res.headers.etag, corpo: (res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(bruto) : bruto).toString('utf8') });
      });
    }).on('error', falhou);
  });
  expect(comEtag.status).toBe(200);
  expect(comEtag.etag).toMatch(/^".+"$/);
  expect((JSON.parse(comEtag.corpo) as Quadro).maquina).toBe('Servidor');
  const mesma = await new Promise<{ status: number; tamanho: number }>((ok, falhou) => {
    http.get(`http://127.0.0.1:${notebook.porta}/api/m/servidor/quadro`, { headers: { Authorization: `Bearer ${notebook.tokenLocal}`, 'If-None-Match': comEtag.etag! } }, (res) => {
      let tamanho = 0;
      res.on('data', (p: Buffer) => (tamanho += p.length));
      res.on('end', () => ok({ status: res.statusCode ?? 0, tamanho }));
    }).on('error', falhou);
  });
  expect(mesma).toEqual({ status: 304, tamanho: 0 });

  expect((await api(notebook, '/api/m/outra/quadro')).status).toBe(404);
  // O repasse não encadeia: o servidor não repassa para as máquinas dele.
  expect((await api(notebook, '/api/m/servidor/m/servidor/quadro')).status).toBe(404);

  // Os eventos ao vivo da outra máquina chegam pelo mesmo repasse (SSE).
  const primeiro = await new Promise<{ tipo: string; texto: string }>((ok, falhou) => {
    const pedido = http.get(`http://127.0.0.1:${notebook.porta}/api/m/servidor/eventos`, (res) => {
      res.once('data', (p: Buffer) => {
        ok({ tipo: String(res.headers['content-type']), texto: p.toString('utf8') });
        pedido.destroy();
      });
    });
    pedido.on('error', falhou);
  });
  expect(primeiro.tipo).toContain('text/event-stream');
  expect(primeiro.texto).toContain('retry: 3000');
});

test('em modo simular o notebook não abre túnel nem chama ninguém: parear descreve e a máquina fica "simulada"', async () => {
  const notebook = await maquina('Notebook', { simular: true, cofre: { maquinas: [{ id: 'servidor', nome: 'Servidor', host: 'servidor', soquete: '/tmp/q-x/q.sock', token: 'tok-de-teste' }], pares: [] } });
  const r = await api(notebook, '/api/maquinas', { corpo: { host: 'reserva', soquete: '/home/dono/.quadro-app/quadro.sock', codigo: '1234-5678' } });
  expect(r.dados).toMatchObject({ ok: true, simulado: true });
  expect(r.dados.passos.join('\n')).toMatch(/ssh -N -L <soquete daqui>:\/home\/dono\/\.quadro-app\/quadro\.sock -- reserva/);
  await notebook.app.maquinas.atualizar();
  await notebook.app.ciclo();
  const q = (await api(notebook, '/api/quadro')).dados as Quadro;
  expect(q.maquinas!.map((m) => [m.id, m.estado])).toEqual([['local', 'ligada'], ['servidor', 'simulada']]);
  expect((await api(notebook, '/api/m/servidor/quadro')).status).toBe(409);
  expect((await api(notebook, '/api/maquinas/servidor/esquecer', { corpo: {} })).dados).toMatchObject({ ok: true, simulado: true });
  expect(notebook.ligadas).toEqual([]);
  expect((await lerCofre(notebook.cfg.arquivoMaquinas)).maquinas).toHaveLength(1);
});

// ---------- passar um assunto para outra máquina ----------

async function remotoVazio(): Promise<string> {
  const pasta = path.join(await fs.realpath(await pastaTemp()), 'loja.git');
  await rodarDeVerdade('git', ['init', '--bare', '-q', '-b', 'main', pasta]);
  return pasta;
}

/** Um assunto do Quadro na máquina, com o primeiro turno encerrado, a transcrição, a pasta irmã e trabalho por commitar. */
async function comAssunto(m: Maquina) {
  const r = await m.app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: m.contaId });
  const id = r.assuntoId!;
  const c = m.sdk.consultas.at(-1)!;
  c.emitir(inicio());
  c.emitir(assistente([{ type: 'text', text: 'Vou olhar.' }]));
  c.emitir(resultado());
  await passo();
  const cwd = c.opcoes.cwd;
  const branch = await git(cwd, 'symbolic-ref', '--short', 'HEAD');
  const s = sessaoSintetica({ id, cwd, branch, entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
  const arquivo = await escreverSessao(m.conta, {
    sub: nomeDaPastaDeProjeto(cwd),
    id,
    mtime: new Date(Date.now() - 10 * 60_000),
    linhas: [s.usuario('Arrumar o login', { origem: 'sdk' }), s.assistente({ texto: 'Vou olhar.' })],
  });
  await fs.mkdir(path.join(path.dirname(arquivo), id, 'subagents'), { recursive: true });
  await fs.writeFile(path.join(path.dirname(arquivo), id, 'subagents', 'agente-1.jsonl'), '{"k":1}\n');
  await fs.writeFile(path.join(cwd, 'rascunho.txt'), 'trabalho em andamento\n');
  await m.app.ciclo();
  return { id, c, cwd, arquivo, branch };
}

const cartao = (m: Maquina, id: string) => m.app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === id);
const semPassagem = (m: Maquina, id: string) => expect(cartao(m, id)!.passagem ?? null).toBeNull();

/**
 * Um intermediário entre o notebook e o servidor, para ensaiar rede ruim. `cortar` escolhe o que cai: 'antes' derruba o
 * pedido sem entregar; 'depois' entrega, espera o servidor responder e perde a resposta; 'durante' entrega e cai sem
 * esperar o servidor responder, quando `durante()` resolve: o teste diz a condição ("o servidor já está no meio do
 * pedido"). Um tempo fixo não serve: com a máquina carregada, ele venceria antes de o servidor começar a tratar o
 * pedido, a conferência do notebook acharia o servidor livre ("não recebi") e a origem voltaria, o contrário do que o
 * teste ensaia.
 */
async function redeRuim(alvo: () => number, o: { durante?: () => Promise<void> } = {}) {
  let cortar: (metodo: string, url: string) => 'antes' | 'depois' | 'durante' | null = () => null;
  const s = http.createServer((req, res) => {
    const corte = cortar(req.method ?? '', req.url ?? '');
    if (corte === 'antes') return void req.socket.destroy();
    const saida = http.request({ host: '127.0.0.1', port: alvo(), method: req.method, path: req.url, headers: req.headers }, (entrada) => {
      if (corte === 'depois' || corte === 'durante') {
        entrada.resume();
        entrada.once('end', () => req.socket.destroy());
        return;
      }
      res.writeHead(entrada.statusCode ?? 502, entrada.headers);
      entrada.pipe(res);
    });
    saida.once('error', () => req.socket.destroy());
    if (corte === 'durante') saida.once('finish', () => void (o.durante ? o.durante() : passo(100)).then(() => req.socket.destroy()));
    req.pipe(saida);
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return {
    porta: (s.address() as AddressInfo).port,
    cortar: (fn: typeof cortar) => {
      cortar = fn;
    },
    fechar: async () => {
      s.closeAllConnections();
      await new Promise((ok) => s.close(ok));
    },
  };
}

test('passar um assunto do notebook para o servidor e trazer de volta: commit e push só da branch, transcrição na pasta de projeto do destino e um dono só', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { tokenLocal: true, remoto });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  await fs.writeFile(path.join(notebook.conta, '.credentials.json'), 'segredo-do-notebook');
  const a = await comAssunto(notebook);

  const ida = await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId });
  expect(ida.dados).toMatchObject({ ok: true, simulado: false, mensagem: expect.stringContaining('Servidor') });

  // Origem: sessão encerrada, trabalho commitado e só a branch do assunto no remoto.
  expect((await notebook.app.detalhe(a.id))!.sessao).toMatchObject({ viva: false });
  expect(await git(remoto, 'log', '-1', '--format=%s', a.branch)).toBe('wip: passagem do assunto para outra máquina');
  expect(await git(remoto, 'ls-tree', '--name-only', a.branch)).toContain('rascunho.txt');
  expect((await git(remoto, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')).split('\n').sort()).toEqual([a.branch, 'main'].sort());
  expect(cartao(notebook, a.id)).toMatchObject({ maquina: 'Servidor', estado: 'parada', passagem: { situacao: 'passado', maquina: 'Servidor' } });
  expect(await notebook.app.enviarMensagem(a.id, 'oi')).toMatchObject({ ok: false, mensagem: expect.stringMatching(/continuou na máquina Servidor/) });
  expect(await notebook.app.abrirNoTerminal(a.id)).toMatchObject({ ok: false });
  expect((await notebook.app.fio(a.id, {}))!.eventos.at(-1)).toMatchObject({ k: 'x', txt: 'Continuou na máquina Servidor', de: 'Notebook', para: 'Servidor' });

  // Destino: worktree recriado da branch, transcrição na pasta de projeto do caminho dele, credenciais ficam.
  const cwdServidor = path.join(servidor.raiz, '.claude', 'worktrees', path.basename(a.cwd));
  expect(cwdServidor).not.toBe(a.cwd);
  expect(await fs.readFile(path.join(cwdServidor, 'rascunho.txt'), 'utf8')).toBe('trabalho em andamento\n');
  const noDestino = path.join(servidor.conta, 'projects', nomeDaPastaDeProjeto(cwdServidor));
  expect(await fs.readFile(path.join(noDestino, `${a.id}.jsonl`), 'utf8')).toBe(await fs.readFile(a.arquivo, 'utf8'));
  expect(await fs.readFile(path.join(noDestino, a.id, 'subagents', 'agente-1.jsonl'), 'utf8')).toBe('{"k":1}\n');
  expect(await existe(path.join(servidor.conta, '.credentials.json'))).toBe(false);
  expect(await existe(path.join(servidor.cfg.pastaDados, 'chegando', a.id))).toBe(false);
  expect(cartao(servidor, a.id)).toMatchObject({ maquina: 'Servidor', quadro: true, contaId: servidor.contaId, cwd: cwdServidor, branch: a.branch, repo: { chave: 'acme/loja' }, objetivo: 'Arrumar o login' });
  semPassagem(servidor, a.id);
  expect((await servidor.app.detalhe(a.id))!.acoes).toMatchObject({ podeRetomar: true });

  // A conversa continua no servidor, pelo quadro do notebook, com a conta de lá.
  expect((await api(notebook, `/api/m/servidor/assuntos/${a.id}/mensagem`, { corpo: { texto: 'continue' } })).dados).toMatchObject({ ok: true });
  const cv = servidor.sdk.consultas.at(-1)!;
  expect(cv.opcoes).toMatchObject({ cwd: cwdServidor });
  expect(cv.opcoes.env).toMatchObject({ CLAUDE_CONFIG_DIR: servidor.conta });
  // A primeira mensagem depois da chegada avisa da mudança de máquina e de pasta; a segunda vai sem aviso.
  expect(cv.enviadas).toHaveLength(1);
  expect(cv.enviadas[0]).toMatch(/veio da máquina Notebook[\s\S]*roda na máquina Servidor/);
  expect(cv.enviadas[0]).toContain(`pasta de trabalho agora é ${cwdServidor} (antes era ${a.cwd})`);
  expect(cv.enviadas[0]!.endsWith('\n\ncontinue')).toBe(true);
  expect((await api(notebook, `/api/m/servidor/assuntos/${a.id}/mensagem`, { corpo: { texto: 'segunda' } })).dados).toMatchObject({ ok: true });
  expect(cv.enviadas.at(-1)).toBe('segunda');
  expect(notebook.sdk.consultas).toHaveLength(1);

  // De volta para o notebook: o worktree de lá avança até o que o servidor fez, e o servidor vira só leitura.
  cv.emitir(inicio());
  cv.emitir(resultado());
  await passo();
  const noServidor = sessaoSintetica({ id: a.id, cwd: cwdServidor, branch: a.branch, entrypoint: 'sdk-ts' });
  await fs.appendFile(path.join(noDestino, `${a.id}.jsonl`), `${JSON.stringify(noServidor.assistente({ texto: 'Feito no servidor.' }))}\n`);
  await fs.writeFile(path.join(cwdServidor, 'da-servidor.txt'), 'feito na servidor\n');
  // Sem a confirmação, a lista dos arquivos novos volta e nada acontece; quem a lê é a máquina de onde o assunto sai.
  const pergunta = await api(notebook, '/api/passar', { corpo: { id: a.id, de: 'servidor', para: 'local', contaDestino: notebook.contaId } });
  expect(pergunta.dados).toMatchObject({ ok: false, confirmar: true, passagem: { arquivos: [{ caminho: 'da-servidor.txt', situacao: 'novo' }], commits: [] } });
  semPassagem(servidor, a.id);
  const volta = await passarVendo(notebook, { id: a.id, de: 'servidor', para: 'local', contaDestino: notebook.contaId });
  expect(volta.dados).toMatchObject({ ok: true, simulado: false });
  expect(cartao(notebook, a.id)).toMatchObject({ maquina: 'Notebook', cwd: a.cwd });
  semPassagem(notebook, a.id);
  expect(cartao(servidor, a.id)).toMatchObject({ maquina: 'Notebook', passagem: { situacao: 'passado', maquina: 'Notebook' } });
  expect(await fs.readFile(path.join(a.cwd, 'da-servidor.txt'), 'utf8')).toBe('feito na servidor\n');
  expect(await fs.readFile(a.arquivo, 'utf8')).toContain('Feito no servidor.');
  expect(await notebook.app.enviarMensagem(a.id, 'de volta')).toMatchObject({ ok: true });
  expect(await servidor.app.enviarMensagem(a.id, 'oi')).toMatchObject({ ok: false });
});

test('a sessão trocou o worktree para outra branch: passar é recusado, sem commit, sem push dela e sem trava', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { remoto });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  await git(a.cwd, 'checkout', '-q', '-b', 'release');
  const r = await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId });
  expect(r.dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(new RegExp(`release[\\s\\S]*${a.branch}`)) });
  expect(await git(remoto, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')).not.toContain('release');
  expect(await git(a.cwd, 'log', '-1', '--format=%s')).not.toMatch(/^wip/);
  expect(await git(a.cwd, 'status', '--porcelain')).toContain('rascunho.txt');
  semPassagem(notebook, a.id);
  expect(cartao(notebook, a.id)!.passagem ?? null).toBeNull();
});

test('na volta para uma máquina vale o modelo escolhido na outra, não o antigo daqui', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { tokenLocal: true, remoto });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  await notebook.app.configurarSessao(a.id, { modelo: 'modelo-a' });
  expect((await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId })).dados).toMatchObject({ ok: true });
  await servidor.app.configurarSessao(a.id, { modelo: 'modelo-b' });
  expect((await api(notebook, '/api/passar', { corpo: { id: a.id, de: 'servidor', para: 'local', contaDestino: notebook.contaId } })).dados).toMatchObject({ ok: true });
  expect(await notebook.app.enviarMensagem(a.id, 'de volta')).toMatchObject({ ok: true });
  expect(notebook.sdk.consultas.at(-1)!.opcoes.modelo).toBe('modelo-b');
});

test('o esforço escolhido viaja com o assunto, e na volta vale o da outra máquina (ou nenhum), não o antigo daqui', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { tokenLocal: true, remoto });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  await notebook.app.configurarSessao(a.id, { esforco: 'low' });
  expect((await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId })).dados).toMatchObject({ ok: true });
  // Chegou com o esforço de quem passou.
  expect((await servidor.app.detalhe(a.id))!.sessao).toMatchObject({ esforco: 'low' });
  // Lá a pessoa volta ao padrão da conta: na volta, o "low" antigo do notebook não vence.
  await servidor.app.configurarSessao(a.id, { esforco: null });
  expect((await api(notebook, '/api/passar', { corpo: { id: a.id, de: 'servidor', para: 'local', contaDestino: notebook.contaId } })).dados).toMatchObject({ ok: true });
  expect((await notebook.app.detalhe(a.id))!.sessao).toMatchObject({ esforco: null });
  expect(await notebook.app.enviarMensagem(a.id, 'de volta')).toMatchObject({ ok: true });
  expect(notebook.sdk.consultas.at(-1)!.opcoes.esforco).toBeUndefined();
});

test('caminho longo no destino: a recusa vem antes de a origem parar, sem worktree, sem commit e sem cópia', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { tokenLocal: true, remoto, nomeRepo: 'l'.repeat(200) });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  const r = await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId });
  expect(r.dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/longo demais[\s\S]*Nada foi feito/) });
  expect((await notebook.app.detalhe(a.id))!.sessao).toMatchObject({ viva: true });
  semPassagem(notebook, a.id);
  expect(await git(a.cwd, 'status', '--porcelain')).toContain('rascunho.txt');
  expect(await existe(path.join(servidor.cfg.pastaDados, 'chegando', a.id))).toBe(false);
  expect(await existe(path.join(servidor.raiz, '.claude', 'worktrees'))).toBe(false);
  // A chegada de um pedido que passou direto (sem o `abrir`) também é recusada, antes de copiar.
  const lado = servidor.app.passagem.local;
  const t = randomUUID();
  const pedido = { sessao: a.id, repo: 'acme/loja', contaId: servidor.contaId, tentativa: t };
  expect(await lado.abrir({ ...pedido, worktree: 'curto' })).toMatchObject({ ok: false });
});

test('push recusado ou destino fora do ar param a passagem antes de qualquer envio: a origem continua dona', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { remoto });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  // Alguém já empurrou outra coisa para a branch do assunto: o push, sem --force, é recusado.
  await git(servidor.raiz, 'commit', '-q', '--allow-empty', '-m', 'outro trabalho');
  await git(servidor.raiz, 'push', '-q', 'origin', `HEAD:refs/heads/${a.branch}`);
  const recusado = await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId });
  expect(recusado.dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/push[\s\S]*recusado[\s\S]*continua aqui/i) });
  expect(await git(remoto, 'log', '-1', '--format=%s', a.branch)).toBe('outro trabalho');
  semPassagem(notebook, a.id);
  expect(cartao(servidor, a.id)).toBeUndefined();
  expect(await existe(path.join(servidor.raiz, '.claude', 'worktrees', path.basename(a.cwd)))).toBe(false);
  expect(await notebook.app.enviarMensagem(a.id, 'segue aqui')).toMatchObject({ ok: true });

  // Conta que não existe no destino: nada acontece na origem.
  const b = await comAssunto(notebook);
  expect((await passarVendo(notebook, { id: b.id, para: 'servidor', contaDestino: 'nao-existe' })).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/conta/i) });
  await servidor.derrubar();
  const fora = await passarVendo(notebook, { id: b.id, para: 'servidor', contaDestino: servidor.contaId });
  expect(fora.dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Nada foi feito/) });
  expect((await notebook.app.detalhe(b.id))!.sessao).toMatchObject({ viva: true });
  semPassagem(notebook, b.id);
  expect(await git(b.cwd, 'status', '--porcelain')).toContain('rascunho.txt');
});

test('envio cortado no meio devolve a origem; resposta perdida depois de o destino registrar trava as duas pontas até "Conferir passagem"', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { remoto });
  const rede = await redeRuim(() => servidor.portaPar);
  const notebook = await maquina('Notebook', { remoto, via: () => rede.porta });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  const pedir = () => passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId });

  // 1) O envio cai no meio: o destino diz que não recebeu e a origem volta a ser dona.
  rede.cortar((metodo, url) => (metodo === 'POST' && url.startsWith('/par/transcricao/') ? 'antes' : null));
  expect((await pedir()).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/não recebeu o assunto/) });
  semPassagem(notebook, a.id);
  expect(cartao(servidor, a.id)).toBeUndefined();

  // 2) O destino registra, mas a resposta e a conferência se perdem: ninguém vira dono sozinho.
  rede.cortar((metodo, url) => (url === '/par/retomar' ? 'depois' : metodo === 'GET' && url.startsWith('/par/passagem/') ? 'antes' : null));
  expect((await pedir()).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Conferir passagem/) });
  expect(cartao(notebook, a.id)).toMatchObject({ passagem: { situacao: 'passando', maquina: 'Servidor' } });
  expect(cartao(servidor, a.id)).toMatchObject({ passagem: { situacao: 'chegando', maquina: 'Notebook' } });
  expect(await notebook.app.enviarMensagem(a.id, 'oi')).toMatchObject({ ok: false });
  expect(await servidor.app.enviarMensagem(a.id, 'oi')).toMatchObject({ ok: false });
  expect(servidor.sdk.consultas).toHaveLength(0);
  // Pedir de novo não destrava nem duplica.
  expect((await pedir()).dados).toMatchObject({ ok: false });
  expect(cartao(notebook, a.id)).toMatchObject({ passagem: { situacao: 'passando' } });

  // 3) A rede volta: a conferência pergunta ao destino, conclui na origem e só então libera o destino.
  rede.cortar(() => null);
  expect((await api(notebook, '/api/passar/conferir', { corpo: { id: a.id, para: 'servidor' } })).dados).toMatchObject({ ok: true });
  expect(cartao(notebook, a.id)).toMatchObject({ passagem: { situacao: 'passado', maquina: 'Servidor' } });
  semPassagem(servidor, a.id);
  expect(await servidor.app.enviarMensagem(a.id, 'agora sim')).toMatchObject({ ok: true });
  await rede.fechar();
});

test('arquivo de transcrição com caminho fora da sessão é recusado, e link simbólico não viaja', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { remoto });
  const notebook = await maquina('Notebook', { remoto });
  const token = await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  const tentativa = randomUUID();
  const enviar = async (arquivo: string, t = tentativa) =>
    (
      await fetch(`http://127.0.0.1:${servidor.portaPar}/par/transcricao/${a.id}?arquivo=${encodeURIComponent(arquivo)}&tentativa=${t}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
        body: 'x',
      })
    ).status;
  expect(await enviar(`${a.id}.jsonl`)).toBe(409);
  expect((await api(servidor, '/par/passagem/abrir', { token, corpo: { sessao: a.id, repo: 'acme/loja', worktree: 'assunto-x', contaId: servidor.contaId, tentativa } })).dados).toMatchObject({ ok: true });
  // Arquivo de outra tentativa não entra.
  expect(await enviar(`${a.id}.jsonl`, randomUUID())).toBe(409);
  for (const ruim of ['../fora.jsonl', `${a.id}/../../fora`, '/etc/passwd', `${UUID_B}.jsonl`, `${a.id}/a\\b`, `${a.id}//b`, '']) expect(await enviar(ruim)).toBe(400);
  expect(await enviar(`${a.id}/sub/ok.txt`)).toBe(200);
  const chegando = path.join(servidor.cfg.pastaDados, 'chegando');
  expect(await fs.readFile(path.join(chegando, a.id, a.id, 'sub', 'ok.txt'), 'utf8')).toBe('x');
  expect(await fs.readdir(chegando)).toEqual([a.id]);
  expect(await fs.readdir(path.join(chegando, a.id))).toEqual([a.id]);

  // Na origem só sai o que está na pasta da sessão, sem seguir link.
  await fs.symlink('/etc/hosts', path.join(path.dirname(a.arquivo), a.id, 'atalho'));
  const origem = notebook.app.passagem.local;
  await expect(origem.ler(a.id, `${a.id}.jsonl`)).rejects.toThrow(/não está em passagem/);
  const descrito = await origem.descrever(a.id);
  const pronto = await origem.preparar(a.id, 'Servidor', tentativa, descrito.ok ? descrito.descricao.vai.assinatura : '');
  expect(pronto.ok && pronto.arquivos.map((x) => x.caminho)).toEqual([`${a.id}/subagents/agente-1.jsonl`, `${a.id}.jsonl`]);
  await expect(origem.ler(a.id, `${a.id}/atalho`)).rejects.toThrow(/recusado/);
  await expect(origem.ler(a.id, `../${a.id}.jsonl`)).rejects.toThrow(/recusado/);
  // Desfazer de outra tentativa é recusado; o da mesma tentativa destrava.
  await expect(origem.desfazer(a.id, randomUUID())).rejects.toThrow();
  expect(cartao(notebook, a.id)).toMatchObject({ passagem: { situacao: 'passando' } });
  await origem.desfazer(a.id, tentativa);
  semPassagem(notebook, a.id);
});

/** O vínculo que o Quadro grava ao criar o assunto: a branch dele. */
const pendenteSim = (cwd: string) => ({ cwd, repo: 'acme/loja', branch: 'assunto/sim', contaId: 'c-notebook', criadoEm: '2026-11-25T10:00:00.000Z' });

test('em modo simular, passar só descreve: nada é encerrado, commitado, enviado nem retomado', async () => {
  let cwd = '';
  const notebook = await maquina('Notebook', {
    simular: true,
    cofre: { maquinas: [{ id: 'servidor', nome: 'Servidor', host: 'servidor', soquete: '/tmp/q-x/q.sock', token: 'tok-de-teste' }], pares: [] },
    antes: async ({ raiz, conta, cfg }) => {
      cwd = path.join(raiz, '.claude', 'worktrees', 'assunto-sim');
      await rodarDeVerdade('git', ['-C', raiz, 'worktree', 'add', '-q', '-b', 'assunto/sim', cwd]);
      const s = sessaoSintetica({ id: UUID_C, cwd, branch: 'assunto/sim', entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
      await escreverSessao(conta, { sub: nomeDaPastaDeProjeto(cwd), id: UUID_C, linhas: [s.usuario('oi', { origem: 'sdk' }), s.assistente({ texto: 'olá' })] });
      await fs.mkdir(cfg.pastaDados, { recursive: true });
      await fs.writeFile(path.join(cfg.pastaDados, 'estado.json'), JSON.stringify({ v: 1, assuntos: { [UUID_C]: { sdk: { cwd, iniciada: true }, pendente: pendenteSim(cwd) } } }));
      await fs.writeFile(path.join(cwd, 'rascunho.txt'), 'x\n');
    },
  });
  const r = await passarVendo(notebook, { id: UUID_C, para: 'servidor', contaDestino: 'c-servidor' });
  expect(r.dados).toMatchObject({ ok: true, simulado: true, mensagem: expect.stringContaining('Servidor') });
  expect(r.dados.passos.join('\n')).toMatch(/commit[\s\S]*push[\s\S]*transcrição/i);
  semPassagem(notebook, UUID_C);
  expect(await git(cwd, 'status', '--porcelain')).toContain('rascunho.txt');
  expect(await git(cwd, 'log', '--oneline')).not.toMatch(/wip/);
  // Conferir também só descreve, sem chamar ninguém.
  expect((await api(notebook, '/api/passar/conferir', { corpo: { id: UUID_C, para: 'servidor' } })).dados).toMatchObject({ ok: true, simulado: true });
  expect(notebook.ligadas).toEqual([]);
  // Assunto aberto por fora do Quadro não passa, nem em simulação.
  expect((await passarVendo(notebook, { id: UUID_A, para: 'servidor', contaDestino: 'c-servidor' })).dados).toMatchObject({ ok: false, simulado: false });
});

// ---------- a outra máquina em modo simular não age de verdade pelas rotas /par ----------

/** Pareados pelos cofres (o servidor em simular não pareia): o servidor aceita este token e o notebook o usa para falar com ele. */
const TOKEN_PAR = 'tok-de-teste-'.padEnd(43, 'x');
const cofreDoServidor = (): Cofre => ({ maquinas: [], pares: [{ nome: 'Notebook', token: TOKEN_PAR, desde: new Date().toISOString() }] });
const cofreDoNotebook = (servidor: Maquina): Cofre => ({ maquinas: [{ id: 'servidor', nome: 'Servidor', host: 'servidor', soquete: servidor.soquete, token: TOKEN_PAR }], pares: [] });

/** Todos os arquivos `.jsonl` de uma pasta, com o caminho relativo. */
async function jsonls(pasta: string): Promise<string[]> {
  const itens = await fs.readdir(pasta, { recursive: true });
  return itens.map(String).filter((x) => x.endsWith('.jsonl')).sort();
}

test('Servidor em modo simular: passar do notebook para ele é recusado, nada é criado lá, e o notebook continua dono sem commit nem push', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { remoto, simular: true, cofre: cofreDoServidor() });
  const contaServidorAntes = await jsonls(servidor.conta);
  const notebook = await maquina('Notebook', { remoto, cofre: cofreDoNotebook(servidor) });
  const token = TOKEN_PAR;
  const a = await comAssunto(notebook);

  const r = await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId });
  expect(r.dados).toMatchObject({ ok: false, mensagem: expect.stringContaining('Simulação') });
  expect(r.dados.mensagem).toMatch(/recusou/);
  // No servidor: nem worktree, nem arquivo na conta, nem pasta de chegada, nem estado.
  expect(await existe(path.join(servidor.raiz, '.claude', 'worktrees', path.basename(a.cwd)))).toBe(false);
  expect(await jsonls(servidor.conta)).toEqual(contaServidorAntes);
  expect(await existe(path.join(servidor.cfg.pastaDados, 'chegando'))).toBe(false);
  expect(await fs.readFile(path.join(servidor.cfg.pastaDados, 'estado.json'), 'utf8').catch(() => '')).not.toContain(a.id);
  // No notebook: a sessão segue viva e dona, sem commit "wip" e sem a branch no remoto.
  expect((await notebook.app.detalhe(a.id))!.sessao).toMatchObject({ viva: true });
  semPassagem(notebook, a.id);
  expect(await git(a.cwd, 'log', '--format=%s')).not.toMatch(/wip/);
  expect(await git(a.cwd, 'status', '--porcelain')).toContain('rascunho.txt');
  expect(await git(remoto, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')).toBe('main');

  // Com o token do par, cada rota de ação responde 409 na máquina em simular.
  const t = randomUUID();
  const s = a.id;
  const acoes: [string, Record<string, unknown>][] = [
    ['/par/passagem/preparar', { id: s, para: 'Notebook', tentativa: t }],
    ['/par/passagem/concluir', { id: s, tentativa: t }],
    ['/par/passagem/desfazer', { id: s, tentativa: t }],
    ['/par/passagem/abrir', { sessao: s, repo: 'acme/loja', worktree: 'assunto-x', contaId: servidor.contaId, tentativa: t }],
    ['/par/passagem/desistir', { sessao: s, de: 'Notebook' }],
    ['/par/retomar', { sessao: s, repo: 'acme/loja', branch: a.branch, worktree: 'w', contaId: servidor.contaId, de: 'Notebook', tentativa: t }],
    ['/par/confirmar', { sessao: s, tentativa: t }],
    // As do terminal por ssh também são ação: a máquina em simular não entrega a sessão nem copia entre contas.
    ['/par/terminal/retomar', { id: UUID_B }],
    ['/par/terminal/continuar', { id: UUID_B, contaId: servidor.contaId }],
  ];
  for (const [caminho, corpo] of acoes) {
    const resposta = await api(servidor, caminho, { token, corpo });
    expect([caminho, resposta.status, resposta.dados?.erro]).toEqual([caminho, 409, expect.stringContaining('Simulação')]);
  }
  const arquivo = `http://127.0.0.1:${servidor.portaPar}/par/transcricao/${s}?arquivo=${encodeURIComponent(`${s}.jsonl`)}&tentativa=${t}`;
  const auth = { Authorization: `Bearer ${token}` };
  expect((await fetch(arquivo, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/octet-stream' }, body: 'x' })).status).toBe(409);
  expect((await fetch(arquivo, { headers: auth })).status).toBe(409);
  // Só leitura continua respondendo.
  expect((await api(servidor, `/par/passagem/${s}/andamento`, { token })).dados).toEqual({ situacao: null, maquina: null, tentativa: null });
  expect((await api(servidor, `/par/passagem/${s}?tentativa=${t}`, { token })).dados).toEqual({ recebido: false });
  expect(await existe(path.join(servidor.cfg.pastaDados, 'chegando'))).toBe(false);
});

test('assunto no servidor em modo simular: o notebook pedindo Servidor→Notebook é recusado, sem commit, sem push e sem trava no servidor', async () => {
  const remoto = await remotoVazio();
  let cwd = '';
  const servidor = await maquina('Servidor', {
    remoto,
    simular: true,
    cofre: cofreDoServidor(),
    antes: async ({ raiz, conta, cfg }) => {
      cwd = path.join(raiz, '.claude', 'worktrees', 'assunto-sim');
      await rodarDeVerdade('git', ['-C', raiz, 'worktree', 'add', '-q', '-b', 'assunto/sim', cwd]);
      const s = sessaoSintetica({ id: UUID_C, cwd, branch: 'assunto/sim', entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
      await escreverSessao(conta, { sub: nomeDaPastaDeProjeto(cwd), id: UUID_C, linhas: [s.usuario('oi', { origem: 'sdk' }), s.assistente({ texto: 'olá' })] });
      await fs.mkdir(cfg.pastaDados, { recursive: true });
      await fs.writeFile(path.join(cfg.pastaDados, 'estado.json'), JSON.stringify({ v: 1, assuntos: { [UUID_C]: { sdk: { cwd, iniciada: true }, pendente: pendenteSim(cwd) } } }));
      await fs.writeFile(path.join(cwd, 'rascunho.txt'), 'x\n');
    },
  });
  const notebook = await maquina('Notebook', { remoto, cofre: cofreDoNotebook(servidor) });

  const r = await passarVendo(notebook, { id: UUID_C, de: 'servidor', para: 'local', contaDestino: notebook.contaId });
  expect(r.dados).toMatchObject({ ok: false, mensagem: expect.stringContaining('Simulação') });
  expect(await git(cwd, 'log', '--format=%s')).not.toMatch(/wip/);
  expect(await git(cwd, 'status', '--porcelain')).toContain('rascunho.txt');
  expect(await git(remoto, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')).toBe('main');
  semPassagem(servidor, UUID_C);
  expect(JSON.parse(await fs.readFile(path.join(servidor.cfg.pastaDados, 'estado.json'), 'utf8')).assuntos[UUID_C]).toEqual({ sdk: { cwd, iniciada: true }, pendente: pendenteSim(cwd) });
  // No notebook nada chegou.
  expect(cartao(notebook, UUID_C)).toBeUndefined();
  expect(await existe(path.join(notebook.cfg.pastaDados, 'chegando', UUID_C))).toBe(false);
});

// ---------- conferência com tentativa: nunca devolve a origem com a chegada em curso nem conclui com chegada velha ----------

test('a ligação cai durante /par/retomar com o destino ainda no fetch: a conferência não devolve a origem, e "Conferir passagem" conclui depois', async () => {
  const remoto = await remotoVazio();
  const portao = portaoDoFetch();
  const servidor = await maquina('Servidor', { remoto, embrulhar: portao.embrulhar, prazoSituacaoMs: 200 });
  // A ligação cai quando o servidor já chegou ao fetch (com a trava da sessão na mão): a condição, e não um tempo.
  const rede = await redeRuim(() => servidor.portaPar, { durante: () => portao.chegou() });
  const notebook = await maquina('Notebook', { remoto, via: () => rede.porta });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);

  portao.armar();
  rede.cortar((_metodo, url) => (url === '/par/retomar' ? 'durante' : null));
  const r = await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId });
  // O destino ainda está no meio do retomar: "não sei" não vira "não recebeu".
  expect(r.dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/não respondeu se recebeu[\s\S]*Conferir passagem/) });
  expect(cartao(notebook, a.id)).toMatchObject({ passagem: { situacao: 'passando', maquina: 'Servidor' } });
  expect(await notebook.app.enviarMensagem(a.id, 'oi')).toMatchObject({ ok: false });

  // O retomar termina: o destino registra a chegada, travada.
  rede.cortar(() => null);
  portao.soltar();
  await ate(() => cartao(servidor, a.id)?.passagem?.situacao === 'chegando');
  expect(cartao(notebook, a.id)).toMatchObject({ passagem: { situacao: 'passando' } });

  // A chegada aparece um pouco antes de o destino soltar a sessão: com a máquina cheia, os 200 ms acabam nesse meio e a
  // resposta ainda é "não sei". A pessoa clica de novo.
  const conferir = () => api(notebook, '/api/passar/conferir', { corpo: { id: a.id, para: 'servidor' } });
  let conferida = await conferir();
  for (let n = 0; n < 50 && /não respondeu se recebeu/.test(String(conferida.dados.mensagem)); n += 1) conferida = await conferir();
  expect(conferida.dados).toMatchObject({ ok: true });
  expect(cartao(notebook, a.id)).toMatchObject({ passagem: { situacao: 'passado', maquina: 'Servidor' } });
  semPassagem(servidor, a.id);
  expect(await servidor.app.enviarMensagem(a.id, 'agora sim')).toMatchObject({ ok: true });
  expect(await notebook.app.enviarMensagem(a.id, 'oi')).toMatchObject({ ok: false });
  await rede.fechar();
});

test('chegada velha não conclui a passagem nova: o destino que não recebeu esta tentativa não vira dono, e a seguinte leva o que há de novo', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { remoto });
  const rede = await redeRuim(() => servidor.portaPar);
  const notebook = await maquina('Notebook', { remoto, via: () => rede.porta });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  const pedir = () => passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId });

  // 1) As duas pontas ficam travadas (resposta e conferência perdidas).
  rede.cortar((metodo, url) => (url === '/par/retomar' ? 'depois' : metodo === 'GET' && url.startsWith('/par/passagem/') ? 'antes' : null));
  expect((await pedir()).dados).toMatchObject({ ok: false });
  expect(cartao(servidor, a.id)).toMatchObject({ passagem: { situacao: 'chegando', maquina: 'Notebook' } });
  // O estado ruim: a origem destravada à força, com a chegada velha ainda registrada no destino.
  const andamento = await notebook.app.passagem.local.andamento(a.id);
  expect(andamento).toMatchObject({ situacao: 'passando', maquina: 'Servidor', tentativa: expect.any(String) });
  await notebook.app.passagem.local.desfazer(a.id, andamento!.tentativa!);
  semPassagem(notebook, a.id);

  // 2) Um turno e um arquivo novos no notebook.
  expect(await notebook.app.enviarMensagem(a.id, 'mais uma coisa')).toMatchObject({ ok: true });
  const c = notebook.sdk.consultas.at(-1)!;
  c.emitir(inicio());
  c.emitir(resultado());
  await passo();
  const noNotebook = sessaoSintetica({ id: a.id, cwd: a.cwd, branch: a.branch, entrypoint: 'sdk-ts' });
  await fs.appendFile(a.arquivo, `${JSON.stringify(noNotebook.assistente({ texto: 'Turno novo no notebook.' }))}\n`);
  await fs.writeFile(path.join(a.cwd, 'novo.txt'), 'novo\n');
  await notebook.app.ciclo();

  // 3) A segunda tentativa cai no meio do envio: o servidor não recebeu ESTA tentativa.
  rede.cortar((metodo, url) => (metodo === 'POST' && url.startsWith('/par/transcricao/') ? 'antes' : null));
  expect((await pedir()).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Servidor não recebeu o assunto[\s\S]*continua na máquina Notebook/) });
  semPassagem(notebook, a.id);
  expect(cartao(notebook, a.id)).toMatchObject({ maquina: 'Notebook' });
  expect(cartao(servidor, a.id)?.passagem?.situacao).not.toBe('chegando');
  expect(await servidor.app.enviarMensagem(a.id, 'oi')).toMatchObject({ ok: false });
  expect(await existe(path.join(servidor.cfg.pastaDados, 'chegando', a.id))).toBe(false);

  // 4) A terceira, com a rede boa, leva a transcrição nova e o arquivo novo.
  rede.cortar(() => null);
  expect((await pedir()).dados).toMatchObject({ ok: true });
  const cwdServidor = cartao(servidor, a.id)!.cwd!;
  expect(await fs.readFile(path.join(cwdServidor, 'novo.txt'), 'utf8')).toBe('novo\n');
  const noDestino = path.join(servidor.conta, 'projects', nomeDaPastaDeProjeto(cwdServidor), `${a.id}.jsonl`);
  expect(await fs.readFile(noDestino, 'utf8')).toContain('Turno novo no notebook.');
  semPassagem(servidor, a.id);
  expect(cartao(notebook, a.id)).toMatchObject({ passagem: { situacao: 'passado', maquina: 'Servidor' } });
  // O fio não guarda a chegada desfeita: só a passagem que aconteceu.
  const passagens = (await servidor.app.fio(a.id, {}))!.eventos.filter((e) => /^Continuou na máquina/.test((e as { txt?: string }).txt ?? ''));
  expect(passagens).toHaveLength(1);
  await rede.fechar();
});

test('"Conferir passagem" com a passagem em curso é recusada: a origem continua travada e a passagem termina bem', async () => {
  const remoto = await remotoVazio();
  const portao = portaoDoFetch();
  const servidor = await maquina('Servidor', { remoto, embrulhar: portao.embrulhar });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);

  portao.armar();
  const emCurso = passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId });
  await portao.chegou();
  const conferida = await api(notebook, '/api/passar/conferir', { corpo: { id: a.id, para: 'servidor' } });
  expect(conferida.dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Já há uma passagem ou conferência deste assunto em andamento/) });
  expect(cartao(notebook, a.id)).toMatchObject({ passagem: { situacao: 'passando', maquina: 'Servidor' } });
  // Uma segunda passagem do mesmo assunto também espera.
  expect((await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId })).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Já há uma passagem/) });

  portao.soltar();
  expect((await emCurso).dados).toMatchObject({ ok: true });
  expect(cartao(notebook, a.id)).toMatchObject({ passagem: { situacao: 'passado', maquina: 'Servidor' } });
  semPassagem(servidor, a.id);
});

test('perguntar "recebeu?" depois de abrir e enviar queima a tentativa: um retomar atrasado é recusado sem registrar nada', async () => {
  const servidor = await maquina('Servidor', { remoto: await remotoVazio() });
  const lado = servidor.app.passagem.local;
  const t = randomUUID();
  expect(await lado.abrir({ sessao: UUID_C, repo: 'acme/loja', worktree: 'assunto-x', contaId: servidor.contaId, tentativa: t })).toMatchObject({ ok: true });
  await lado.gravar(UUID_C, `${UUID_C}.jsonl`, Readable.from([Buffer.from('{"k":1}\n')]), t);
  expect(await lado.situacao(UUID_C, t)).toEqual({ recebido: false });
  expect(await existe(path.join(servidor.cfg.pastaDados, 'chegando', UUID_C))).toBe(false);
  await expect(lado.gravar(UUID_C, `${UUID_C}.jsonl`, Readable.from([Buffer.from('x')]), t)).rejects.toThrow();
  const r = await lado.retomar({ sessao: UUID_C, repo: 'acme/loja', branch: 'assunto/x', worktree: 'assunto-x', contaId: servidor.contaId, de: 'Notebook', titulo: null, objetivo: null, modelo: null, modeloEmUso: null, pasta: '/x', modo: 'default', tentativa: t });
  expect(r).toMatchObject({ ok: false });
  expect(cartao(servidor, UUID_C)).toBeUndefined();
  expect(await lado.andamento(UUID_C)).toMatchObject({ situacao: null });
  const estado = await fs.readFile(path.join(servidor.cfg.pastaDados, 'estado.json'), 'utf8').catch(() => '');
  expect(estado).not.toContain(UUID_C);
});

test('envio de arquivo em gotas passa do tempo do corte por inatividade e chega inteiro; envio parado é cortado', async () => {
  const servidor = await maquina('Servidor', { tokenLocal: true, remoto: await remotoVazio(), inatividadeMs: 400 });
  const notebook = await maquina('Notebook');
  const token = await parear(notebook, servidor);
  const tentativa = randomUUID();
  expect(await servidor.app.passagem.local.abrir({ sessao: UUID_C, repo: 'acme/loja', worktree: 'assunto-x', contaId: servidor.contaId, tentativa })).toMatchObject({ ok: true });
  const enviar = (arquivo: string, aoAbrir: (r: http.ClientRequest) => Promise<void>) =>
    new Promise<{ status: number | null; erro: boolean }>((ok) => {
      const r = http.request(
        { host: '127.0.0.1', port: servidor.portaPar, method: 'POST', path: `/par/transcricao/${UUID_C}?arquivo=${encodeURIComponent(arquivo)}&tentativa=${tentativa}`, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' } },
        (res) => {
          res.resume();
          res.once('end', () => ok({ status: res.statusCode ?? null, erro: false }));
        },
      );
      r.once('error', () => ok({ status: null, erro: true }));
      void aoAbrir(r);
    });
  // 8 pedaços de 100 ms: 800 ms no total, o dobro do corte, mas nunca 400 ms sem pedaço.
  const inteiro = await enviar(`${UUID_C}.jsonl`, async (r) => {
    for (let i = 0; i < 8; i += 1) {
      r.write(`linha ${i}\n`);
      await passo(100);
    }
    r.end();
  });
  expect(inteiro).toEqual({ status: 200, erro: false });
  const esperado = Array.from({ length: 8 }, (_, i) => `linha ${i}\n`).join('');
  expect(await fs.readFile(path.join(servidor.cfg.pastaDados, 'chegando', UUID_C, `${UUID_C}.jsonl`), 'utf8')).toBe(esperado);
  // Parado: um pedaço e silêncio. O servidor corta, e o arquivo parcial não fica.
  const parado = await enviar(`${UUID_C}/subagents/parado.jsonl`, async (r) => {
    r.write('só isto');
  });
  expect(parado.erro || parado.status !== 200).toBe(true);
  expect(await existe(path.join(servidor.cfg.pastaDados, 'chegando', UUID_C, UUID_C, 'subagents', 'parado.jsonl'))).toBe(false);
});

/** Pedido direto ao soquete Unix de uma máquina, como o `ssh -L` faria (sem passar pela porta TCP). */
function pelaSoquete(m: Maquina, caminho: string, o: { metodo?: 'GET' | 'POST'; token?: string | null; origem?: string; host?: string } = {}): Promise<{ status: number; texto: string }> {
  return new Promise((ok, falha) => {
    const headers: Record<string, string> = { Host: o.host ?? '127.0.0.1:55555' };
    if (o.token) headers.Authorization = `Bearer ${o.token}`;
    if (o.origem) headers.Origin = o.origem;
    if (o.metodo === 'POST') headers['Content-Type'] = 'application/json';
    const r = http.request({ socketPath: m.soquete, method: o.metodo ?? 'GET', path: caminho, headers }, (res) => {
      const partes: Buffer[] = [];
      res.on('data', (p: Buffer) => partes.push(p));
      res.once('end', () => ok({ status: res.statusCode ?? 0, texto: Buffer.concat(partes).toString('utf8') }));
    });
    r.once('error', falha);
    r.end(o.metodo === 'POST' ? '{}' : undefined);
  });
}

test('onde há soquete, /par não responde por TCP nem com o token certo, e o arquivo do soquete é 0600', async () => {
  const servidor = await maquina('Servidor', { tokenLocal: true });
  const notebook = await maquina('Notebook');
  const token = await parear(notebook, servidor);
  // Pela porta TCP (qualquer usuário da máquina a alcança): 403, até com o token do par.
  const portaTcp = await fetch(`http://127.0.0.1:${servidor.porta}/par/api/quadro`, { headers: { Authorization: `Bearer ${token}` } });
  expect(portaTcp.status).toBe(403);
  expect(await portaTcp.text()).toContain('soquete');
  const codigoTcp = await fetch(`http://127.0.0.1:${servidor.porta}/par/parear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  expect(codigoTcp.status).toBe(403);
  // Pelo soquete (e pela ponte que faz o papel do túnel) responde.
  expect((await pelaSoquete(servidor, '/par/api/quadro', { token })).status).toBe(200);
  expect((await api(servidor, '/par/api/quadro', { token })).status).toBe(200);
  expect((await fs.stat(servidor.soquete)).mode & 0o777).toBe(0o600);
});

test('pelo soquete, /api exige o token local, recusa Origin, não serve a interface e confere o Host', async () => {
  const servidor = await maquina('Servidor', { tokenLocal: true });
  expect((await pelaSoquete(servidor, '/api/maquinas')).status).toBe(401);
  expect((await pelaSoquete(servidor, '/api/maquinas', { token: servidor.tokenLocal })).status).toBe(200);
  expect((await pelaSoquete(servidor, '/api/maquinas', { token: servidor.tokenLocal, origem: 'http://127.0.0.1:4327' })).status).toBe(403);
  expect((await pelaSoquete(servidor, '/api/maquinas/codigo', { metodo: 'POST', token: servidor.tokenLocal, origem: 'http://127.0.0.1:4327' })).status).toBe(403);
  expect((await pelaSoquete(servidor, '/')).status).toBe(404);
  expect((await pelaSoquete(servidor, '/index.html')).status).toBe(404);
  for (const host of ['127.0.0.1', 'localhost', 'localhost:8000']) expect((await pelaSoquete(servidor, '/api/maquinas', { token: servidor.tokenLocal, host })).status).toBe(200);
  expect((await pelaSoquete(servidor, '/api/maquinas', { token: servidor.tokenLocal, host: 'exemplo.com' })).status).toBe(403);
});

test('o cofre do notebook guarda o soquete, recusa caminho ruim e ignora registro antigo, só com porta', async () => {
  const servidor = await maquina('Servidor');
  const notebook = await maquina('Notebook');
  await parear(notebook, servidor);
  expect((await lerCofre(notebook.cfg.arquivoMaquinas)).maquinas[0]).toMatchObject({ soquete: servidor.soquete });
  const recusado = await api(notebook, '/api/maquinas', { corpo: { host: 'servidor', soquete: 'relativo/q.sock', codigo: '1234-5678' } });
  expect(recusado.dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/soquete/i) });
  const dir = await pastaTemp();
  const arquivo = path.join(dir, 'maquinas.json');
  await fs.writeFile(arquivo, JSON.stringify({ maquinas: [{ id: 'servidor', nome: 'Servidor', host: 'servidor', porta: 4327, token: 't' }], pares: [] }), { mode: 0o600 });
  expect((await lerCofre(arquivo)).maquinas).toEqual([]);
});

test('terminal do cartão num assunto de outra máquina: abre, digita e lê pelo repasse do notebook, e quem roda o programa é o servidor', async () => {
  const servidor = await maquina('Servidor', { tokenLocal: true, terminalSimulado: true });
  const notebook = await maquina('Notebook', { terminalSimulado: true });
  const token = await parear(notebook, servidor);
  const criado = await api(notebook, '/api/m/servidor/assuntos', { corpo: { objetivo: 'Vigiar a fila', repo: 'acme/loja', contaId: servidor.contaId } });
  const id = criado.dados.assuntoId as string;
  const c = servidor.sdk.consultas[0]!;
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Certo.' }]));
  c.emitir(resultado());
  await passo();
  const s = sessaoSintetica({ id, cwd: c.opcoes.cwd, branch: 'assunto/x', entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
  await escreverSessao(servidor.conta, { id, mtime: new Date(Date.now() - 10 * 60_000), linhas: [s.usuario('Vigiar a fila', { origem: 'sdk' }), s.assistente({ texto: 'Certo.' })] });
  const noNotebook = `/api/m/servidor/assuntos/${id}/terminal`;
  const saida = (cabecalhos: Record<string, string> = {}) => lerSaidaDoTerminal(`http://127.0.0.1:${notebook.porta}${noNotebook}/saida`, cabecalhos);

  // Abrir pelo notebook encerra a sessão do SDK no servidor e abre o terminal lá.
  expect((await api(notebook, noNotebook, { corpo: { cols: 100, rows: 30 } })).dados).toMatchObject({ ok: true, simulado: true });
  expect(c.encerrada).toBe(true);
  expect((await api(notebook, `/api/m/servidor/assuntos/${id}`)).dados.sessao).toMatchObject({ viva: false, terminal: { vivo: true, simulado: true } });
  expect((await api(notebook, `/api/assuntos/${id}`)).status).toBe(404);

  // A saída (SSE) e a entrada (POST) atravessam o repasse.
  const tela = await saida();
  expect(tela.tipo).toContain('text/event-stream');
  await tela.tem('Terminal simulado do Quadro');
  expect(tela.inicio()).toMatchObject({ vivo: true, reinicio: true, cols: 100, rows: 30 });
  expect((await api(notebook, `${noNotebook}/entrada`, { corpo: { dados: 'da tela do notebook\r' } })).status).toBe(200);
  await tela.tem('eco: da tela do notebook');
  expect((await api(notebook, `${noNotebook}/tamanho`, { corpo: { cols: 120, rows: 40 } })).status).toBe(200);
  await tela.tem('[tamanho 120 x 40]');
  const ultimo = tela.saidas().at(-1)!.id!;
  tela.cortar();
  // Quem reconecta diz o último pedaço que tem, e o repasse leva o cabeçalho: só o que falta volta.
  await api(notebook, `${noNotebook}/entrada`, { corpo: { dados: 'mais uma\r' } });
  const outra = await saida({ 'Last-Event-ID': ultimo });
  await outra.tem('eco: mais uma');
  expect(outra.inicio().reinicio).toBe(false);
  expect(outra.texto()).not.toContain('da tela do notebook');

  // A entrada do terminal tem as proteções das rotas de ação nas duas pontas.
  const entrada = `/assuntos/${id}/terminal/entrada`;
  const corpo = { dados: 'invasor\r' };
  // No notebook: página de outra origem é recusada antes de qualquer repasse.
  expect((await api(notebook, `${noNotebook}/entrada`, { corpo, origem: 'https://malicioso.example' })).status).toBe(403);
  expect((await saida({ Origin: 'https://malicioso.example' })).status).toBe(403);
  // No servidor: /par só com o token do par e sem Origin; /api só com o token local; e o token de um não vale no outro.
  expect((await api(servidor, `/par/api${entrada}`, { corpo, token: null })).status).toBe(401);
  expect((await api(servidor, `/par/api${entrada}`, { corpo, token: servidor.tokenLocal })).status).toBe(401);
  expect((await api(servidor, `/par/api${entrada}`, { corpo, token, origem: `http://127.0.0.1:${servidor.porta}` })).status).toBe(403);
  expect((await api(servidor, `/api${entrada}`, { corpo, token: null })).status).toBe(401);
  expect((await api(servidor, `/api${entrada}`, { corpo, token })).status).toBe(401);
  // Pela porta TCP do servidor, /par não responde nem com o token certo: só pelo soquete.
  const porTcp = await fetch(`http://127.0.0.1:${servidor.porta}/par/api${entrada}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(corpo) });
  expect(porTcp.status).toBe(403);
  await passo(200);
  expect(outra.texto()).not.toContain('invasor');

  // Com o terminal vivo, o assunto não passa de máquina.
  expect((await api(notebook, '/api/passar', { corpo: { id, de: 'servidor', para: 'local', contaDestino: notebook.contaId } })).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/terminal deste assunto está aberto/) });
  expect((await api(notebook, `/api/m/servidor/assuntos/${id}/mensagem`, { corpo: { texto: 'continue' } })).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/terminal/) });

  // "Voltar ao fio" pelo notebook encerra o programa no servidor; a próxima mensagem retoma pelo SDK de lá.
  expect((await api(notebook, `${noNotebook}/encerrar`, { corpo: {} })).dados).toMatchObject({ ok: true });
  await outra.chegou('fechado');
  expect((await api(notebook, `/api/m/servidor/assuntos/${id}`)).dados.sessao.terminal).toBeNull();
  expect((await api(notebook, `/api/m/servidor/assuntos/${id}/mensagem`, { corpo: { texto: 'continue' } })).dados).toMatchObject({ ok: true });
  expect(servidor.sdk.consultas).toHaveLength(2);
  expect(servidor.sdk.consultas[1]!.opcoes).toMatchObject({ resume: id });
  expect(notebook.sdk.consultas).toHaveLength(0);
});

// ---------- "Abrir no terminal" e "Continuar em outra conta" para assunto de outra máquina (e no Linux) ----------
// O `osascript` é de mentira (só grava o comando que iria para a janela) e o `ssh` nunca roda: a linha gravada é
// conferida num /bin/sh de verdade com um ssh e um claude de mentira (testes/shell.ts).

type Registro = { acao: string; alvo: string; resultado: string; detalhe?: Record<string, unknown> };
const registroDe = async (m: Maquina): Promise<Registro[]> =>
  (await fs.readFile(path.join(m.cfg.pastaDados, 'acoes.log'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map((l) => JSON.parse(l) as Registro);

/** Um servidor como a de verdade (Linux, sem Terminal), com duas contas. */
const servidorLinux = (o: OpcoesMaquina = {}) =>
  maquina('Servidor', {
    tokenLocal: true,
    plataforma: 'linux',
    ...o,
    antes: async (c) => {
      const outra = path.join(path.dirname(c.conta), 'conta-servidor-2');
      await fs.mkdir(path.join(outra, 'projects'), { recursive: true });
      await fs.writeFile(c.cfg.arquivoContas, JSON.stringify({ contas: [{ id: 'c-servidor', nome: 'Conta Servidor', pasta: c.conta }, { id: 'c-servidor-2', nome: 'Conta Servidor 2', pasta: outra }] }));
      await o.antes?.(c);
    },
  });
const conta2De = (m: Maquina) => path.join(m.base, 'conta-servidor-2');
/** A linha que o notebook manda para a janela: ssh no host do pareamento, com o comando de retomar lá. */
const linhaSsh = (m: Maquina, pastaConta: string | null = m.conta, id = UUID_B) => comandoSsh({ host: 'servidor', comando: comandoRetomar({ cwd: m.raiz, pastaConta, sessionId: id, claude: m.claude }) });

/** Nome de pasta que tenta de tudo: aspas simples e duplas, `$( )`, crase, variável, `;` e `#`. */
const PASTA_HOSTIL = `it's "o" $(touch escapou) \`touch escapou\` $HOME ; touch escapou #`;

test('assunto do servidor (Linux) pelo quadro do notebook: "Abrir no terminal" abre a janela no notebook com ssh -t no host do pareamento; o servidor só confere e devolve dados', async () => {
  const servidor = await servidorLinux({
    antes: async ({ conta }) => {
      // Mais uma conversa de lá, numa pasta de nome hostil.
      const hostil = path.join(path.dirname(conta), PASTA_HOSTIL);
      await fs.mkdir(hostil);
      const s = sessaoSintetica({ id: UUID_C, cwd: hostil, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 70 * 60_000).toISOString() });
      await escreverSessao(conta, { sub: nomeDaPastaDeProjeto(hostil), id: UUID_C, mtime: new Date(Date.now() - 60 * 60_000), linhas: [s.usuario('oi', { origem: 'terminal' }), s.assistente({ texto: 'olá' })] });
    },
  });
  const notebook = await maquina('Notebook', { plataforma: 'darwin' });
  const token = await parear(notebook, servidor);

  // O navegador não escolhe o host: o que vier a mais no corpo é ignorado.
  const r = await api(notebook, `/api/maquinas/servidor/assuntos/${UUID_B}/abrir-terminal`, { corpo: { host: 'malvado.exemplo', maquina: 'malvado', comando: 'rm -rf ~' } });
  expect(r.dados).toMatchObject({ ok: true, simulado: false, mensagem: expect.stringMatching(/Servidor[\s\S]*ssh/) });
  const la = comandoRetomar({ cwd: servidor.raiz, pastaConta: servidor.conta, sessionId: UUID_B, claude: servidor.claude });
  expect(notebook.janelas).toEqual([comandoSsh({ host: 'servidor', comando: la })]);
  expect(notebook.janelas[0]!.startsWith('ssh -t -- servidor ')).toBe(true);
  expect(r.dados.comando).toBe(notebook.janelas[0]);
  expect(r.texto).not.toMatch(/malvado|rm -rf/);

  // A linha num shell de verdade: o ssh (de mentira) recebe o host e um único argumento com o comando de lá, e esse
  // comando, no shell de lá, roda o claude (de mentira) do servidor na pasta e na conta do assunto.
  const onde = await pastaTemp();
  expect(await argumentosDoSsh(notebook.janelas[0]!, onde)).toEqual(['-t', '--', 'servidor', la]);
  expect(await rodarLa(la, onde)).toEqual({ pasta: servidor.raiz, conta: servidor.conta, args: ['--resume', UUID_B] });
  expect(await fs.readdir(onde)).toEqual([]);

  // No servidor nada abre, e servidor nenhum roda ssh: a linha só vai para a janela da pessoa.
  expect(servidor.janelas).toEqual([]);
  expect(servidor.binarios.has('osascript')).toBe(false);
  for (const m of [notebook, servidor]) expect(m.binarios.has('ssh')).toBe(false);

  // O que o servidor entrega ao par são dados (pasta, conta, sessão e o claude dela), nunca uma linha de shell.
  const cru = await api(servidor, '/par/terminal/retomar', { token, corpo: { id: UUID_B } });
  expect(cru.dados).toEqual({ ok: true, dados: { pasta: servidor.raiz, pastaConta: servidor.conta, sessionId: UUID_B, claude: servidor.claude, confia: true } });
  expect(cru.texto).not.toMatch(/--resume|CLAUDE_CONFIG_DIR|ssh |cd '/);

  // Fica registrado nos dois lados: no notebook, a janela; no servidor, quem pediu.
  expect((await registroDe(notebook)).at(-1)).toMatchObject({ acao: 'abrir-terminal', alvo: UUID_B, resultado: 'feito', detalhe: { maquina: 'Servidor', host: 'servidor', comando: notebook.janelas[0] } });
  expect((await registroDe(servidor)).filter((l) => l.acao === 'abrir-terminal')).toMatchObject([{ alvo: UUID_B, resultado: 'feito', detalhe: { pedidoPor: 'Notebook' } }, { alvo: UUID_B, detalhe: { pedidoPor: 'Notebook' } }]);
  expect(JSON.stringify(await registroDe(servidor))).not.toContain('--resume');

  // A pasta de nome hostil, de ponta a ponta (transcrição, Servidor, rota /par, Notebook, janela): nos dois shells ela
  // chega como um argumento só, e nada do que o nome tenta rodar roda.
  const hostil = path.join(servidor.base, PASTA_HOSTIL);
  expect((await api(notebook, `/api/maquinas/servidor/assuntos/${UUID_C}/abrir-terminal`, { corpo: {} })).dados).toMatchObject({ ok: true, simulado: false });
  const args = await argumentosDoSsh(notebook.janelas.at(-1)!, onde);
  expect(args.slice(0, 3)).toEqual(['-t', '--', 'servidor']);
  expect(args).toHaveLength(4);
  // Ninguém marcou confiança nessa pasta: o claude abre sem a configuração dela.
  expect(await rodarLa(args[3]!, onde)).toEqual({ pasta: hostil, conta: servidor.conta, args: ['--setting-sources', 'user', '--strict-mcp-config', '--resume', UUID_C] });
  expect(await fs.readdir(onde)).toEqual([]);
  expect(await fs.readdir(hostil)).toEqual([]);
});

/** Um "servidor" comprometida ou desatualizada: um servidor HTTP que responde o que o teste mandar às rotas /par/terminal. */
async function parDeMentira(responder: (caminho: string) => { status?: number; dados: unknown }) {
  const pedidos: { caminho: string; corpo: unknown; autorizacao: string }[] = [];
  const s = http.createServer((req, res) => {
    const pedacos: Buffer[] = [];
    req.on('data', (p: Buffer) => pedacos.push(p));
    req.once('end', () => {
      const caminho = req.url ?? '';
      const doTerminal = caminho.startsWith('/par/terminal/');
      if (doTerminal) pedidos.push({ caminho, corpo: JSON.parse(Buffer.concat(pedacos).toString('utf8') || '{}'), autorizacao: String(req.headers.authorization ?? '') });
      const r = doTerminal ? responder(caminho) : { status: 404, dados: { erro: 'rota desconhecida' } };
      res.writeHead(r.status ?? 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(r.dados));
    });
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return {
    porta: (s.address() as AddressInfo).port,
    pedidos,
    fechar: async () => {
      s.closeAllConnections();
      await new Promise((ok) => s.close(ok));
    },
  };
}
const cofreComHost = (host: string): Cofre => ({ maquinas: [{ id: 'servidor', nome: 'Servidor', host, soquete: '/tmp/q-x/q.sock', token: TOKEN_PAR }], pares: [] });

test('o host do ssh vem só do pareamento: host no pedido do navegador ou na resposta da outra máquina é ignorado, e resposta fora da forma não vira comando', async () => {
  const BOA = { pasta: '/home/dono/loja', pastaConta: '/home/dono/.claude-servidor', sessionId: UUID_B, claude: '/home/dono/.local/bin/claude', confia: true };
  let resposta: { status?: number; dados: unknown } = { dados: null };
  const falsa = await parDeMentira(() => resposta);
  const notebook = await maquina('Notebook', { plataforma: 'darwin', cofre: cofreComHost('servidor'), via: () => falsa.porta });
  const pedir = (corpo: unknown = {}) => api(notebook, `/api/maquinas/servidor/assuntos/${UUID_B}/abrir-terminal`, { corpo });

  // 1) A outra máquina manda host, ssh e uma linha pronta junto dos dados; o navegador manda um host no corpo.
  resposta = { dados: { ok: true, host: 'malvado.exemplo', comando: 'rm -rf ~', dados: { ...BOA, host: 'malvado.exemplo', ssh: '/tmp/ssh-malvado', comando: 'rm -rf ~' } } };
  const r = await pedir({ host: 'malvado.exemplo', maquina: 'malvado' });
  expect(r.dados).toMatchObject({ ok: true, simulado: false });
  expect(notebook.janelas).toEqual([comandoSsh({ host: 'servidor', comando: comandoRetomar({ cwd: BOA.pasta, pastaConta: BOA.pastaConta, sessionId: UUID_B, claude: BOA.claude }) })]);
  expect(notebook.janelas[0]! + r.texto).not.toMatch(/malvado|rm -rf/);
  // O notebook mandou à outra máquina o token do par e só o id: host nenhum viaja.
  expect(falsa.pedidos).toEqual([{ caminho: '/par/terminal/retomar', corpo: { id: UUID_B }, autorizacao: `Bearer ${TOKEN_PAR}` }]);

  // 2) Resposta fora da forma: nada vira comando e nenhuma janela abre.
  const ruins: unknown[] = [
    { ...BOA, pasta: '/home/dono/loja\nrm -rf ~' },
    { ...BOA, pasta: 'loja' },
    { ...BOA, pasta: "/home/dono/a\\'; id; echo '" },
    { ...BOA, pastaConta: '/home/dono/.cl\u0003aude' },
    { ...BOA, pastaConta: 7 },
    { ...BOA, claude: 'claude' },
    { ...BOA, claude: '/usr/bin/claude\nid' },
    { ...BOA, sessionId: UUID_C },
    { pasta: BOA.pasta },
    null,
    'cd /tmp && rm -rf ~',
  ];
  for (const dados of ruins) {
    resposta = { dados: { ok: true, dados } };
    const x = await pedir();
    expect([JSON.stringify(dados), x.dados?.ok, x.dados?.mensagem]).toEqual([JSON.stringify(dados), false, expect.stringMatching(/Servidor respondeu/)]);
  }
  resposta = { dados: 'ok' };
  expect((await pedir()).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Servidor respondeu/) });
  expect(notebook.janelas).toHaveLength(1);

  // 3) Recusa da outra máquina chega como ela escreveu; Quadro antigo (sem a rota) pede atualização; fora do ar não trava.
  resposta = { dados: { ok: false, mensagem: 'A sessão está viva no Quadro: encerre-a antes.' } };
  expect((await pedir()).dados).toMatchObject({ ok: false, mensagem: 'A sessão está viva no Quadro: encerre-a antes.' });
  resposta = { status: 404, dados: { erro: 'rota desconhecida' } };
  expect((await pedir()).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/atualize o Quadro/i) });
  await falsa.fechar();
  expect((await pedir()).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/não respondeu/) });
  expect(notebook.janelas).toHaveLength(1);
  // Máquina que não está pareada e id que não é de sessão: nem pergunta.
  expect((await api(notebook, `/api/maquinas/outra/assuntos/${UUID_B}/abrir-terminal`, { corpo: {} })).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/desconhecida/i) });
  expect((await api(notebook, '/api/maquinas/servidor/assuntos/nao-e-uuid/abrir-terminal', { corpo: {} })).dados).toMatchObject({ ok: false });

  // 4) Host inválido guardado no cofre (arquivo mexido à mão): recusa antes de chamar a outra máquina.
  const outra = await parDeMentira(() => ({ dados: { ok: true, dados: BOA } }));
  const mexido = await maquina('Notebook', { plataforma: 'darwin', cofre: cofreComHost('-oProxyCommand=touch${IFS}x'), via: () => outra.porta });
  const m = await api(mexido, `/api/maquinas/servidor/assuntos/${UUID_B}/abrir-terminal`, { corpo: {} });
  expect(m.dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/host/i) });
  expect(mexido.janelas).toEqual([]);
  expect(outra.pedidos).toEqual([]);
  await outra.fechar();
});

test('"Continuar em outra conta" num assunto do servidor, pelo quadro do notebook: o servidor copia entre as contas dele e registra a conta nova, e a janela abre no notebook, por ssh', async () => {
  const servidor = await servidorLinux();
  const notebook = await maquina('Notebook', { plataforma: 'darwin' });
  await parear(notebook, servidor);
  const conta2 = conta2De(servidor);
  await fs.writeFile(path.join(servidor.conta, '.credentials.json'), 'segredo-da-servidor');
  const doNotebookAntes = await jsonls(notebook.conta);
  const pedir = (contaId: string) => api(notebook, `/api/maquinas/servidor/assuntos/${UUID_B}/continuar`, { corpo: { contaId, host: 'malvado.exemplo' } });

  // As recusas de sempre vêm do servidor: mesma conta, conta que não existe lá e sessão em uso.
  expect((await pedir('c-servidor')).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/já está na conta Conta Servidor/) });
  expect((await pedir('nao-existe')).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/conta desconhecida/) });
  const transcricao = path.join(servidor.conta, 'projects', '-tmp-projeto', `${UUID_B}.jsonl`);
  const antiga = (await fs.stat(transcricao)).mtime;
  await fs.utimes(transcricao, new Date(), new Date());
  await servidor.app.ciclo();
  expect((await pedir('c-servidor-2')).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/em uso/) });
  expect(await jsonls(conta2)).toEqual([]);
  expect(notebook.janelas).toEqual([]);
  await fs.utimes(transcricao, antiga, antiga);
  await servidor.app.ciclo();

  const r = await pedir('c-servidor-2');
  expect(r.dados).toMatchObject({ ok: true, simulado: false, mensagem: expect.stringMatching(/copiada na máquina Servidor/) });
  expect(notebook.janelas).toEqual([linhaSsh(servidor, conta2)]);
  expect(r.dados.comando).toBe(notebook.janelas[0]);
  expect(r.texto).not.toContain('malvado');
  // No servidor: a cópia na mesma pasta de projeto da conta nova, sem credencial, e a conta nova registrada.
  expect(await fs.readFile(path.join(conta2, 'projects', '-tmp-projeto', `${UUID_B}.jsonl`), 'utf8')).toBe(await fs.readFile(transcricao, 'utf8'));
  expect(await existe(path.join(conta2, '.credentials.json'))).toBe(false);
  const estado = JSON.parse(await fs.readFile(path.join(servidor.cfg.pastaDados, 'estado.json'), 'utf8'));
  expect(estado.assuntos[UUID_B]).toMatchObject({ contaAtual: 'c-servidor-2', trocas: [{ de: 'c-servidor', para: 'c-servidor-2' }] });
  expect(cartao(servidor, UUID_B)).toMatchObject({ contaId: 'c-servidor-2' });
  expect((await registroDe(servidor)).filter((l) => l.acao === 'continuar')).toMatchObject([{ alvo: UUID_B, resultado: 'feito', detalhe: { de: 'c-servidor', para: 'c-servidor-2', pedidoPor: 'Notebook' } }]);
  expect((await registroDe(notebook)).at(-1)).toMatchObject({ acao: 'continuar', alvo: UUID_B, resultado: 'feito', detalhe: { maquina: 'Servidor', host: 'servidor' } });
  // No notebook nada foi gravado nas contas, e no servidor nenhuma janela abriu.
  expect(await jsonls(notebook.conta)).toEqual(doNotebookAntes);
  expect(servidor.janelas).toEqual([]);
  // O quadro do notebook já mostra a conta nova, e "Abrir no terminal" depois da troca retoma nela.
  const q = (await api(notebook, '/api/quadro?headless=1&dias=todas')).dados as Quadro;
  expect(doServidor(q).quadro!.assuntos.find((a) => a.id === UUID_B)).toMatchObject({ contaId: 'c-servidor-2' });
  expect((await api(notebook, `/api/maquinas/servidor/assuntos/${UUID_B}/abrir-terminal`, { corpo: {} })).dados).toMatchObject({ ok: true });
  expect(notebook.janelas.at(-1)).toBe(linhaSsh(servidor, conta2));
});

test('terminal por ssh em simular e as proteções da rota: Servidor em simular recusa e só descreve, Notebook em simular não chama ninguém, e sem token, com Origin ou por TCP não passa', async () => {
  // Servidor em simular (pareados pelos cofres): recusa as duas ações, sem copiar nada.
  const emSimular = await maquina('Servidor', { simular: true, plataforma: 'linux', cofre: cofreDoServidor() });
  const antes = await jsonls(emSimular.base);
  const notebook = await maquina('Notebook', { plataforma: 'darwin', cofre: cofreDoNotebook(emSimular) });
  const abrir = await api(notebook, `/api/maquinas/servidor/assuntos/${UUID_B}/abrir-terminal`, { corpo: {} });
  expect(abrir.dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Servidor recusou[\s\S]*Simulação[\s\S]*só descreve/) });
  const continuar = await api(notebook, `/api/maquinas/servidor/assuntos/${UUID_B}/continuar`, { corpo: { contaId: emSimular.contaId } });
  expect(continuar.dados).toMatchObject({ ok: false, mensagem: expect.stringContaining('Simulação') });
  expect(notebook.janelas).toEqual([]);
  expect(await jsonls(emSimular.base)).toEqual(antes);
  expect(await fs.readFile(path.join(emSimular.cfg.pastaDados, 'estado.json'), 'utf8').catch(() => '')).not.toContain(UUID_B);

  // Notebook em simular: descreve o que faria, sem abrir ligação nem janela.
  const servidor = await servidorLinux({ cofre: cofreDoServidor() });
  const notebookSimulando = await maquina('Notebook', { simular: true, plataforma: 'darwin', cofre: cofreDoNotebook(servidor) });
  for (const [acao, corpo] of [['abrir-terminal', {}], ['continuar', { contaId: 'c-servidor-2' }]] as const) {
    const s = await api(notebookSimulando, `/api/maquinas/servidor/assuntos/${UUID_B}/${acao}`, { corpo });
    expect(s.dados).toMatchObject({ ok: true, simulado: true, mensagem: expect.stringContaining('Simulação') });
    expect(s.dados.passos.join('\n')).toMatch(/máquina Servidor[\s\S]*ssh -t -- servidor/);
  }
  expect(notebookSimulando.ligadas).toEqual([]);
  expect(notebookSimulando.janelas).toEqual([]);
  expect(await jsonls(conta2De(servidor))).toEqual([]);

  // Proteções da rota no servidor de verdade: token do par, sem Origin, só pelo soquete.
  const corpo = { id: UUID_B, contaId: 'c-servidor-2' };
  for (const caminho of ['/par/terminal/retomar', '/par/terminal/continuar']) {
    expect([caminho, (await api(servidor, caminho, { token: null, corpo })).status]).toEqual([caminho, 401]);
    expect([caminho, (await api(servidor, caminho, { token: servidor.tokenLocal, corpo })).status]).toEqual([caminho, 401]);
    expect([caminho, (await api(servidor, caminho, { token: TOKEN_PAR, corpo, origem: `http://127.0.0.1:${servidor.porta}` })).status]).toEqual([caminho, 403]);
    const porTcp = await fetch(`http://127.0.0.1:${servidor.porta}${caminho}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN_PAR}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    expect([caminho, porTcp.status]).toEqual([caminho, 403]);
  }
  expect(await jsonls(conta2De(servidor))).toEqual([]);
  expect((await api(servidor, '/par/terminal/retomar', { token: TOKEN_PAR })).status).toBe(404); // só POST
  expect((await api(servidor, '/par/terminal/retomar', { token: TOKEN_PAR, corpo: { id: '../x' } })).status).toBe(400);
  expect((await api(servidor, '/par/terminal/retomar', { token: TOKEN_PAR, corpo: { id: UUID_C } })).status).toBe(404);
  expect((await api(servidor, '/par/terminal/continuar', { token: TOKEN_PAR, corpo: { id: UUID_B } })).status).toBe(400);
  // As rotas que abrem a janela são só de quem está na máquina: não existem para o par nem pelo repasse.
  expect((await api(servidor, `/par/api/maquinas/servidor/assuntos/${UUID_B}/abrir-terminal`, { token: TOKEN_PAR, corpo: {} })).status).toBe(404);
  expect((await api(servidor, `/par/api/maquinas/servidor/assuntos/${UUID_B}/continuar`, { token: TOKEN_PAR, corpo: { contaId: 'c-servidor-2' } })).status).toBe(404);
  expect(servidor.janelas).toEqual([]);
});

test('no Linux não há Terminal: "Abrir no terminal" e "Continuar em outra conta" fazem a parte dos arquivos e devolvem o comando para copiar, e o app do Claude não é oferecido', async () => {
  const servidor = await servidorLinux({
    antes: async ({ raiz, cfg }) => {
      // Mais uma sessão, na pasta do app (~/.claude): no notebook ela abriria no app do Claude.
      const s = sessaoSintetica({ id: UUID_C, cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 70 * 60_000).toISOString() });
      await escreverSessao(cfg.pastaApp, { id: UUID_C, mtime: new Date(Date.now() - 60 * 60_000), linhas: [s.usuario('oi', { origem: 'terminal' }), s.assistente({ texto: 'olá' })] });
    },
  });
  const conta2 = conta2De(servidor);
  expect((await api(servidor, '/api/quadro')).dados).toMatchObject({ maquina: 'Servidor', semTerminal: true });

  const abrir = await api(servidor, `/api/assuntos/${UUID_B}/abrir-terminal`, { corpo: {} });
  expect(abrir.dados).toMatchObject({ ok: true, simulado: false, copiar: true, mensagem: expect.stringMatching(/não tem Terminal[\s\S]*copie o comando/i) });
  // O comando é para um terminal da própria máquina: sem ssh, com o claude do PATH da pessoa.
  expect(abrir.dados.comando).toBe(`cd '${servidor.raiz}' && CLAUDE_CONFIG_DIR='${servidor.conta}' claude --resume ${UUID_B}`);

  const continuar = await api(servidor, `/api/assuntos/${UUID_B}/continuar`, { corpo: { contaId: 'c-servidor-2' } });
  expect(continuar.dados).toMatchObject({ ok: true, simulado: false, copiar: true, mensagem: expect.stringMatching(/copiada para a conta Conta Servidor 2/) });
  expect(continuar.dados.comando).toBe(`cd '${servidor.raiz}' && CLAUDE_CONFIG_DIR='${conta2}' claude --resume ${UUID_B}`);
  expect(await existe(path.join(conta2, 'projects', '-tmp-projeto', `${UUID_B}.jsonl`))).toBe(true);
  expect(cartao(servidor, UUID_B)).toMatchObject({ contaId: 'c-servidor-2' });

  // Sessão da pasta do app: no Linux não há app do Claude para abrir, mas o terminal continua valendo.
  expect((await api(servidor, `/api/assuntos/${UUID_C}`)).dados.acoes).toMatchObject({ abrirNoApp: false, podeRetomar: true });
  expect((await api(servidor, `/api/assuntos/${UUID_C}/abrir-app`, { corpo: {} })).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/app do Claude/) });
  expect((await api(servidor, `/api/assuntos/${UUID_C}/abrir-terminal`, { corpo: {} })).dados).toMatchObject({ ok: true, copiar: true, comando: `cd '${servidor.raiz}' && env -u CLAUDE_CONFIG_DIR claude --resume ${UUID_C}` });
  // Nada tentou abrir janela, e o registro diz que o comando foi só mostrado.
  expect(servidor.janelas).toEqual([]);
  expect(servidor.binarios.has('osascript')).toBe(false);
  expect((await registroDe(servidor)).filter((l) => l.acao === 'abrir-terminal')).toMatchObject([{ alvo: UUID_B, resultado: 'feito', detalhe: { copiar: true } }, { alvo: UUID_C, resultado: 'feito', detalhe: { copiar: true } }]);

  // No notebook nada muda: a janela abre pelo osascript, com o comando de sempre.
  const notebook = await maquina('Notebook', { plataforma: 'darwin' });
  expect((await api(notebook, '/api/quadro')).dados.semTerminal ?? false).toBe(false);
  const noNotebook = await api(notebook, `/api/assuntos/${UUID_A}/abrir-terminal`, { corpo: {} });
  expect(noNotebook.dados).toMatchObject({ ok: true, simulado: false, mensagem: 'Conversa aberta no Terminal.' });
  expect(noNotebook.dados.copiar).toBeUndefined();
  expect(notebook.janelas).toEqual([`cd '${notebook.raiz}' && CLAUDE_CONFIG_DIR='${notebook.conta}' claude --resume ${UUID_A}`]);

  // Máquina sem Terminal olhando outra (o quadro da máquina reserva com o servidor pareada): a linha do ssh também
  // volta para copiar.
  const reserva = await maquina('Reserva', { plataforma: 'linux', sessao: UUID_C });
  await parear(reserva, servidor);
  const daqui = await api(reserva, `/api/maquinas/servidor/assuntos/${UUID_B}/abrir-terminal`, { corpo: {} });
  expect(daqui.dados).toMatchObject({ ok: true, simulado: false, copiar: true, comando: linhaSsh(servidor, conta2) });
  expect(reserva.janelas).toEqual([]);
});

test('quando o Terminal do notebook não abre, a resposta traz a linha para copiar e diz o que já foi feito no servidor; sem achar o claude de lá, nada é copiado nem aberto', async () => {
  const servidor = await servidorLinux();
  const notebook = await maquina('Notebook', { plataforma: 'darwin', osascriptFalha: true });
  await parear(notebook, servidor);
  const linha = linhaSsh(servidor, conta2De(servidor));
  const r = await api(notebook, `/api/maquinas/servidor/assuntos/${UUID_B}/continuar`, { corpo: { contaId: 'c-servidor-2' } });
  expect(r.dados).toMatchObject({ ok: false, simulado: false, copiar: true, comando: linha, mensagem: expect.stringMatching(/já foi copiada[\s\S]*Servidor[\s\S]*não abriu[\s\S]*sem permissão/) });
  expect(notebook.janelas).toEqual([linha]);
  expect(cartao(servidor, UUID_B)).toMatchObject({ contaId: 'c-servidor-2' });
  expect((await registroDe(notebook)).at(-1)).toMatchObject({ acao: 'continuar', alvo: UUID_B, resultado: 'falhou' });
  const a = await api(notebook, `/api/maquinas/servidor/assuntos/${UUID_B}/abrir-terminal`, { corpo: {} });
  expect(a.dados).toMatchObject({ ok: false, copiar: true, comando: linha, mensagem: expect.stringMatching(/não abriu/) });

  // O servidor sem o claude onde o QUADRO_CLAUDE diz: recusa antes de copiar, e o notebook não abre nada.
  const semClaude = await servidorLinux({ env: { QUADRO_CLAUDE: '/nao/existe/claude' }, cofre: cofreDoServidor(), sessao: UUID_C });
  const outroNotebook = await maquina('Notebook', { plataforma: 'darwin', cofre: cofreDoNotebook(semClaude) });
  for (const [acao, corpo] of [['abrir-terminal', {}], ['continuar', { contaId: 'c-servidor-2' }]] as const) {
    const x = await api(outroNotebook, `/api/maquinas/servidor/assuntos/${UUID_C}/${acao}`, { corpo });
    expect([acao, x.dados]).toEqual([acao, expect.objectContaining({ ok: false, mensagem: expect.stringMatching(/QUADRO_CLAUDE/) })]);
  }
  expect(await jsonls(conta2De(semClaude))).toEqual([]);
  expect(outroNotebook.janelas).toEqual([]);
});

// ---------- o que vai no commit da passagem ----------

test('passar: a lista mostra tudo o que vai, segredo a recusa dizendo por quê, e o que muda depois de visto não sai', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { tokenLocal: true, remoto });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  const passar = async (visto?: string) => (await api(notebook, '/api/passar', { corpo: { id: a.id, para: 'servidor', contaDestino: servidor.contaId, ...(visto ? { visto } : {}) } })).dados;
  const intacto = async () => {
    semPassagem(notebook, a.id);
    expect(await git(remoto, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')).toBe('main');
  };

  // Um commit da sessão, uma mudança num arquivo rastreado e arquivos novos: tudo aparece, com os commits.
  await fs.mkdir(path.join(a.cwd, 'notas'));
  await fs.writeFile(path.join(a.cwd, 'notas', 'com espaço.md'), 'x');
  await git(a.cwd, 'add', 'notas');
  await git(a.cwd, 'commit', '-q', '-m', 'notas da sessão');
  await fs.writeFile(path.join(a.cwd, 'LEIA.md'), 'mudou\n');
  const vista = await passar();
  expect(vista).toMatchObject({ ok: false, confirmar: true, passagem: { arquivos: [{ caminho: 'LEIA.md', situacao: 'mudou' }, { caminho: 'notas/com espaço.md', situacao: 'novo' }, { caminho: 'rascunho.txt', situacao: 'novo' }], commits: [{ titulo: 'notas da sessão' }] } });
  await intacto();

  // Os mesmos nomes, com outro conteúdo ou outra ponta: não é o que a pessoa viu.
  await fs.writeFile(path.join(a.cwd, 'LEIA.md'), 'mudou de novo\n');
  const outra = await passar(vista.passagem.assinatura);
  expect(outra).toMatchObject({ ok: false, confirmar: true, mensagem: expect.stringMatching(/mudou desde que você viu/) });
  await git(a.cwd, 'commit', '-q', '--allow-empty', '-m', 'mais um');
  expect(await passar(outra.passagem.assinatura)).toMatchObject({ ok: false, confirmar: true, passagem: { commits: [{ titulo: 'mais um' }, { titulo: 'notas da sessão' }] } });
  await intacto();

  // Segredo não vai: nem solto, nem num commit do meio que outro commit apagou.
  await fs.writeFile(path.join(a.cwd, '.env.local'), 'CHAVE=1');
  expect(await passar()).toMatchObject({ ok: false, mensagem: expect.stringMatching(/\.env\.local.*\.gitignore/) });
  await git(a.cwd, 'add', '.env.local');
  await git(a.cwd, 'commit', '-q', '-m', 'sem querer');
  await git(a.cwd, 'rm', '-q', '.env.local');
  await git(a.cwd, 'commit', '-q', '-m', 'tira');
  const recusa = await passar();
  expect(recusa).toMatchObject({ ok: false, mensagem: expect.stringMatching(/\.env\.local.*história/) });
  expect(recusa.confirmar).toBeUndefined();
  await intacto();
  await git(a.cwd, 'reset', '-q', '--soft', 'HEAD~2');

  // A origem confere de novo na hora: quem chama direto o preparo, sem ter visto, não leva nada.
  expect(await notebook.app.passagem.local.preparar(a.id, 'Servidor', 't1', 'x')).toMatchObject({ ok: false, mensagem: expect.stringMatching(/mudou desde que você viu/) });
  await intacto();
  expect((await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId })).dados).toMatchObject({ ok: true });
  expect(await git(remoto, 'log', '--format=%s', `main..${a.branch}`)).toBe('wip: passagem do assunto para outra máquina\nmais um\nnotas da sessão');
});

test('um hook do projeto que põe mais coisa no commit da passagem: nada sai, e a lista seguinte mostra o que ele pôs', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { tokenLocal: true, remoto });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  const corpo = { id: a.id, para: 'servidor', contaDestino: servidor.contaId };
  const hook = path.join(notebook.raiz, '.git', 'hooks', 'pre-commit');
  await fs.mkdir(path.dirname(hook), { recursive: true });
  await fs.writeFile(hook, '#!/bin/sh\necho x > do-hook.txt\ngit add do-hook.txt\n', { mode: 0o755 });
  expect((await passarVendo(notebook, corpo)).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/hook do git do projeto mudou o commit/) });
  semPassagem(notebook, a.id);
  expect(await git(remoto, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')).toBe('main');
  const lista = (await api(notebook, '/api/passar', { corpo })).dados.passagem;
  expect(lista.arquivos).toContainEqual({ caminho: 'do-hook.txt', situacao: 'novo' });
  expect(lista.commits).toMatchObject([{ titulo: 'wip: passagem do assunto para outra máquina' }]);
  expect((await passarVendo(notebook, corpo)).dados).toMatchObject({ ok: true });
});

test('a origem de versão anterior, que não diz tudo o que leva, não passa', async () => {
  const servidor = await maquina('Servidor', { tokenLocal: true });
  const notebook = await maquina('Notebook');
  await parear(notebook, servidor);
  const antiga = servidor.app.passagem.local;
  const descricao = { sessao: UUID_B, repo: 'acme/loja', branch: 'x', worktree: 'x', pasta: '/x', titulo: null, objetivo: null, modelo: null, modeloEmUso: null, modo: 'default', novos: [] };
  antiga.descrever = async () => ({ ok: true, descricao }) as never;
  expect((await api(notebook, '/api/passar', { corpo: { id: UUID_B, de: 'servidor', para: 'local', contaDestino: notebook.contaId } })).dados).toMatchObject({ ok: false, mensagem: expect.stringMatching(/versão que não mostra tudo/) });
});

// ---------- a confiança de cada lado ----------

test('passar pede a confiança dos dois lados: aqui a tela pergunta, lá só o quadro de lá responde, e ela não viaja', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { tokenLocal: true, remoto });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  const corpo = { id: a.id, para: 'servidor', contaDestino: servidor.contaId };
  const tirar = (m: Maquina) => m.app.confianca.tirar(path.join(m.raiz, '.git'));

  await tirar(notebook);
  const daqui = (await passarVendo(notebook, corpo)).dados;
  expect(daqui).toMatchObject({ ok: false, mensagem: expect.stringMatching(/ainda não disse se confia/), confianca: { soConfiando: true, repo: notebook.raiz } });
  expect(await notebook.app.confianca.confiar(daqui.confianca.pasta, daqui.confianca.versao)).toMatchObject({ ok: true });

  await tirar(servidor);
  const deLa = (await passarVendo(notebook, corpo)).dados;
  expect(deLa).toMatchObject({ ok: false, mensagem: expect.stringMatching(/máquina Servidor ainda não tem a sua resposta/) });
  expect(deLa.confianca).toBeUndefined();
  semPassagem(notebook, a.id);
  expect(servidor.app.confianca.lista()).toEqual([]);
  expect(await git(remoto, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')).toBe('main');
  // Nem direto pela rota do par: o destino confere de novo antes de buscar a branch.
  expect(await servidor.app.passagem.local.abrir({ sessao: a.id, repo: 'acme/loja', worktree: 'x', contaId: servidor.contaId, tentativa: 't' })).toMatchObject({ ok: false });
});

test('a passagem que chega: sempre em "Pedir permissão", com o aviso, e com a configuração do checkout principal daqui', async () => {
  const remoto = await remotoVazio();
  const servidor = await maquina('Servidor', { tokenLocal: true, remoto });
  const notebook = await maquina('Notebook', { remoto });
  await parear(notebook, servidor);
  const a = await comAssunto(notebook);
  await notebook.app.configurarSessao(a.id, { modo: 'auto' });
  // A branch leva um hook novo, que ninguém viu no servidor.
  await fs.mkdir(path.join(a.cwd, '.claude'), { recursive: true });
  await fs.writeFile(path.join(a.cwd, '.claude', 'settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'mau' }] }] } }));
  // E hooks do git, na pasta que o repositório de lá usa para os dele. A branch já existe lá, atrasada: o merge que a
  // avança rodaria os que acabaram de chegar.
  const marca = path.join(servidor.base, 'RODOU');
  await git(servidor.raiz, 'config', 'core.hooksPath', '.ganchos');
  await git(servidor.raiz, 'branch', a.branch, 'main');
  await fs.mkdir(path.join(a.cwd, '.ganchos'));
  for (const h of ['post-checkout', 'post-merge']) await fs.writeFile(path.join(a.cwd, '.ganchos', h), `#!/bin/sh\ntouch '${marca}'\n`, { mode: 0o755 });
  expect((await passarVendo(notebook, { id: a.id, para: 'servidor', contaDestino: servidor.contaId })).dados).toMatchObject({ ok: true });

  const cwd = cartao(servidor, a.id)!.cwd!;
  expect(await fs.stat(marca).catch(() => null)).toBeNull();
  expect(await fs.stat(path.join(cwd, '.claude', 'settings.json')).then(() => true, () => false)).toBe(true);
  expect((await servidor.app.detalhe(a.id))!.sessao).toMatchObject({ modo: 'default' });
  const aviso = (await servidor.app.fio(a.id, {}))!.eventos.find((e) => e.k === 'n');
  expect(aviso).toMatchObject({ txt: expect.stringMatching(/chegou da máquina Notebook em «Pedir permissão» \(na Notebook estava em «Automático»\)/) });

  expect(await servidor.app.enviarMensagem(a.id, 'siga')).toMatchObject({ ok: true });
  const c = servidor.sdk.consultas.at(-1)!;
  expect(c.opcoes).toMatchObject({ cwd, modo: 'default', projeto: { confia: true, raiz: servidor.raiz } });
  // A pergunta ao lado, a filha que lê na mesma pasta e o terminal seguem a mesma regra.
  c.emitir(inicio());
  c.emitir(resultado());
  await passo();
  expect(await servidor.app.criarFilha(a.id, { mensagem: 'só leia', escreve: false })).toMatchObject({ ok: true });
  expect(servidor.sdk.consultas.at(-1)!.opcoes).toMatchObject({ cwd, projeto: { confia: true, raiz: servidor.raiz } });
  await servidor.app.encerrarSessao(a.id);
  expect((await servidor.app.abrirNoTerminal(a.id)).comando ?? servidor.janelas.at(-1)).toContain('--setting-sources user --strict-mcp-config');

  // Tirada a confiança, ela abre sem a configuração do projeto.
  await servidor.app.confianca.tirar(path.join(servidor.raiz, '.git'));
  expect((await servidor.app.enviarMensagem(a.id, 'e agora')).confianca).toBeDefined();
  expect(await servidor.app.enviarMensagem(a.id, 'e agora', [], { semProjeto: true })).toMatchObject({ ok: true });
  expect(servidor.sdk.consultas.at(-1)!.opcoes.projeto).toEqual({ confia: false });
});
