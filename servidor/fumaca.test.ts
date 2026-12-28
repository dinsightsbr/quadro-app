// Teste de fumaça: sobe o servidor numa porta livre, com pastas de fixture e gh/git/ps de mentira,
// e consulta a API de ponta a ponta.

import fs from 'node:fs/promises';
import type http from 'node:http';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { AssuntoDetalhe, Fio, PlanoFechamento, Quadro, ResultadoAcao, ResultadoFechamento } from '../compartilhado/tipos.ts';
import { criarWorktree, emLinhas, escreverSessao, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';
import { criarServidorHttp, escutar } from './http.ts';
import { entradaAberta } from '../testes/entrada.ts';

const ativos: { servidor: http.Server; app: App }[] = [];
afterEach(async () => {
  for (const { servidor, app } of ativos.splice(0)) {
    servidor.closeAllConnections();
    await new Promise((r) => servidor.close(r));
    await app.parar();
  }
});

/** `repo`: o git de mentira responde como um repositório com remoto no GitHub. `listaFalha`: o `gh pr list` falha. `statusFalha`: o `git status` falha. */
async function subir(simular: boolean, o: { repo?: boolean; listaFalha?: boolean; statusFalha?: boolean } = {}) {
  const base = await pastaTemp();
  const pastaApp = path.join(base, '.claude');
  const contaA = path.join(base, '.claude-conta-a');
  const isessions = path.join(base, 'iSessions');
  const cwd = path.join(base, 'projeto');
  await fs.mkdir(cwd, { recursive: true });
  await fs.mkdir(isessions, { recursive: true });
  await fs.mkdir(path.join(contaA, 'projects'), { recursive: true });
  await fs.writeFile(path.join(isessions, 'accounts.json'), JSON.stringify([{ id: 'A1', name: 'Pessoal', isEnabled: true, source: { local: { configDir: contaA } } }]));
  const daqui = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  await fs.writeFile(
    path.join(isessions, 'history.jsonl'),
    `${JSON.stringify({ accountId: 'A1', fetchedAt: daqui(-3), windows: [{ id: '5h', utilization: 41, resetsAt: daqui(120) }, { id: '7d', utilization: 64, resetsAt: daqui(3000) }] })}\n`,
  );
  const velha = new Date(Date.now() - 30 * 60_000);

  const doApp = sessaoSintetica({ cwd, branch: 'feat/login', inicio: daqui(-60) });
  const arquivoDoApp = await escreverSessao(pastaApp, {
    id: doApp.id,
    mtime: velha,
    linhas: [
      doApp.titulo('Arrumar o login'),
      doApp.usuario('Arrume o login, por favor'),
      doApp.assistente({ texto: 'Vou olhar.', ferramenta: { nome: 'Read', input: { file_path: '/a/b/login.ts' } } }),
      doApp.resultado('conteúdo'),
      doApp.pr(12),
      doApp.artefato('Relatório', 'https://claude.ai/artifact/x'),
      doApp.assistente({ texto: 'Abri o PR #12.' }),
    ],
  });
  const terminal = sessaoSintetica({ cwd, entrypoint: 'cli', inicio: daqui(-50) });
  await escreverSessao(contaA, { id: terminal.id, mtime: velha, linhas: [terminal.usuario('rode os testes', { origem: 'terminal' }), terminal.assistente({ texto: 'Passaram.' })] });
  const semTela = sessaoSintetica({ cwd, entrypoint: 'sdk-cli', inicio: daqui(-40) });
  await escreverSessao(contaA, { id: semTela.id, mtime: velha, linhas: [semTela.usuario('tarefa sem tela', { origem: 'sdk' }), semTela.assistente({ texto: 'Feito.' })] });

  const chamadas: string[][] = [];
  const rodar: Rodar = async (cmd, args) => {
    chamadas.push([cmd, ...args]);
    if (cmd === 'gh' && args[0] === 'api' && args[1] === 'graphql') {
      const dados = { state: 'MERGED', isDraft: false, mergedAt: daqui(-5), reviewDecision: 'APPROVED', url: 'https://github.com/acme/loja/pull/12', title: 'Arruma o login', number: 12, headRefName: 'feat/login', headRefOid: 'f'.repeat(40), isCrossRepository: false, commits: { nodes: [] } };
      return { codigo: 0, saida: JSON.stringify({ data: { repository: { p12: dados } } }), erro: '' };
    }
    if (cmd === 'gh' && args[0] === 'pr' && args[1] === 'list' && o.listaFalha) return { codigo: 1, saida: '', erro: 'error connecting to api.github.com' };
    if (cmd === 'gh') return { codigo: 0, saida: '[]', erro: '' };
    if (cmd === 'ps') return { codigo: 0, saida: '', erro: '' };
    if (cmd === 'git' && o.repo) {
      if (args.includes('rev-parse')) return { codigo: 0, saida: `${cwd}\n${path.join(cwd, '.git')}\n`, erro: '' };
      if (args.includes('get-url')) return { codigo: 0, saida: 'git@github.com:acme/loja.git\n', erro: '' };
      if (args.includes('status')) return o.statusFalha ? { codigo: 124, saida: '', erro: 'tempo esgotado' } : { codigo: 0, saida: '', erro: '' };
    }
    return { codigo: 128, saida: '', erro: 'fatal: não é um repositório git' };
  };
  const cfg = lerConfig(
    { QUADRO_PASTA_APP: pastaApp, QUADRO_ISESSIONS: isessions, QUADRO_DADOS: path.join(base, 'dados'), QUADRO_WEB: path.join(base, 'web'), QUADRO_REGISTRO_APP: path.join(base, 'registro-do-app'), ...(simular ? { QUADRO_SIMULAR: '1' } : {}) },
    base,
    // O cenário é o do macOS (Terminal e app do Claude), rode o teste onde rodar.
    'darwin',
  );
  const app = await criarApp(cfg, { rodar, home: base });
  await app.ciclo();
  const servidor = criarServidorHttp(app, cfg, { entrada: entradaAberta });
  ativos.push({ servidor, app });
  const { port } = await escutar(servidor, 0);
  const url = `http://127.0.0.1:${port}/api`;
  const get = async <T>(caminho: string): Promise<T> => (await fetch(url + caminho)).json() as Promise<T>;
  const post = async <T>(caminho: string, corpo: unknown = {}): Promise<T> =>
    (await fetch(url + caminho, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })).json() as Promise<T>;
  return { base, cfg, app, url, get, post, chamadas, contaA, cwd, doApp, terminal, semTela, arquivoDoApp };
}

test('fumaça: a cor do assunto fica no estado.json do Quadro, avisa pelo SSE e sobrevive a reiniciar', async () => {
  const s = await subir(false);
  const eventos: string[] = [];
  s.app.aoMudar((evento) => void eventos.push(evento));
  expect(await s.post(`/assuntos/${s.doApp.id}/cor`, { cor: 'turquesa' })).toEqual({ ok: true });
  expect(eventos).toContain('quadro');
  expect((await s.get<Quadro>('/quadro')).assuntos.find((a) => a.id === s.doApp.id)!.cor).toBe('turquesa');
  expect((await s.get<AssuntoDetalhe>(`/assuntos/${s.doApp.id}`)).raiz.cor).toBe('turquesa');
  expect(JSON.parse(await fs.readFile(path.join(s.cfg.pastaDados, 'estado.json'), 'utf8')).assuntos[s.doApp.id].cor).toBe('turquesa');
  expect((await fetch(`${s.url}/assuntos/nao-existe/cor`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"cor":"azul"}' })).status).toBe(404);

  // Outro servidor sobre a mesma pasta de dados, como depois de reiniciar: a cor continua lá.
  const outro = await criarApp(s.cfg, { rodar: async () => ({ codigo: 1, saida: '', erro: '' }), home: s.base });
  await outro.ciclo();
  expect(outro.quadro({ headless: false, dias: null }).assuntos.find((a) => a.id === s.doApp.id)!.cor).toBe('turquesa');
  await outro.parar();
});

test('fumaça: a passada só avisa a tela (evento quadro) quando o quadro muda', async () => {
  const s = await subir(false);
  let avisos = 0;
  s.app.aoMudar((evento) => {
    if (evento === 'quadro') avisos += 1;
  });
  // O status do PR chega em segundo plano depois da primeira passada: espera o quadro assentar.
  const mergeados = async () => (await s.get<Quadro>('/quadro')).assuntos.find((a) => a.id === s.doApp.id)!.prs.mergeados;
  for (let i = 0; i < 100 && (await mergeados()) < 1; i += 1) await new Promise((r) => setTimeout(r, 20));
  expect(await mergeados()).toBe(1);
  avisos = 0;

  // Duas passadas sem nada de novo: nenhum aviso (cada um faria a tela reler o quadro).
  await s.app.ciclo();
  await s.app.ciclo();
  expect(avisos).toBe(0);
  // A cor mudou: um aviso, e a passada seguinte, sem mudança nova, não avisa de novo.
  expect(await s.post(`/assuntos/${s.doApp.id}/cor`, { cor: 'azul' })).toEqual({ ok: true });
  expect(avisos).toBe(1);
  await s.app.ciclo();
  expect(avisos).toBe(1);
  // A transcrição andou: a passada avisa, uma vez.
  await fs.appendFile(s.arquivoDoApp, emLinhas([s.doApp.usuario('E o logout?')]));
  await s.app.ciclo();
  expect(avisos).toBe(2);
  await s.app.ciclo();
  expect(avisos).toBe(2);
});

test('fumaça: a cor do grupo fica no estado.json pela chave do repositório, vai no quadro, avisa pelo SSE e sobrevive a reiniciar', async () => {
  const s = await subir(false);
  const eventos: string[] = [];
  s.app.aoMudar((evento) => void eventos.push(evento));
  const chave = (await s.get<Quadro>('/quadro')).assuntos.find((a) => a.id === s.doApp.id)!.repo.chave;
  expect((await s.get<Quadro>('/quadro')).coresDosGrupos).toEqual({});
  expect(await s.post('/regioes/cor', { chave, cor: 'roxo' })).toEqual({ ok: true });
  expect(eventos).toEqual(['quadro']);
  // Grupo que este servidor não conhece (o de outra máquina, no quadro juntado) também guarda a cor.
  expect(await s.post('/regioes/cor', { chave: 'outra/maquina', cor: 'amarelo' })).toEqual({ ok: true });
  expect((await s.get<Quadro>('/quadro')).coresDosGrupos).toEqual({ [chave]: 'roxo', 'outra/maquina': 'amarelo' });
  expect(JSON.parse(await fs.readFile(path.join(s.cfg.pastaDados, 'estado.json'), 'utf8')).grupos).toEqual({ [chave]: { cor: 'roxo' }, 'outra/maquina': { cor: 'amarelo' } });
  // A cor do assunto continua como está: nenhum cartão ganhou cor por causa do grupo.
  expect((await s.get<Quadro>('/quadro')).assuntos.map((a) => a.cor)).toEqual([null, null]);
  for (const ruim of [{ chave, cor: 'fucsia' }, { chave: '', cor: 'verde' }]) {
    expect((await fetch(`${s.url}/regioes/cor`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ruim) })).status).toBe(400);
  }
  eventos.length = 0;
  expect(await s.post('/regioes/cor', { chave: 'outra/maquina', cor: null })).toEqual({ ok: true });
  expect(eventos).toEqual(['quadro']);

  // Outro servidor sobre a mesma pasta de dados, como depois de reiniciar: a cor continua lá.
  const outro = await criarApp(s.cfg, { rodar: async () => ({ codigo: 1, saida: '', erro: '' }), home: s.base });
  await outro.ciclo();
  expect(outro.quadro({ headless: false, dias: null }).coresDosGrupos).toEqual({ [chave]: 'roxo' });
  await outro.parar();
});

test('fumaça: a conversa arquivada no app do Claude some do quadro, é contada, volta com arquivadas=1 e continua aceitando ações', async () => {
  const s = await subir(false);
  const eventos: string[] = [];
  s.app.aoMudar((evento) => void eventos.push(evento));
  expect((await s.get<Quadro>('/quadro')).ocultos).toEqual({ headless: 1, antigas: 0, arquivadas: 0 });

  // A pessoa arquiva a conversa no app: o registro muda, e a passada seguinte tira o cartão do quadro.
  const dir = path.join(s.cfg.pastaRegistroApp!, 'grupo', 'grupo');
  const registro = path.join(dir, 'local_conversa.json');
  const gravar = async (arquivada: boolean, quando: number) => {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(registro, JSON.stringify({ sessionId: 'local_conversa', cliSessionId: s.doApp.id, isArchived: arquivada, title: 'TÍTULO-QUE-É-PRIVADO' }));
    await fs.utimes(registro, new Date(quando), new Date(quando));
  };
  await gravar(true, Date.now() - 60_000);
  await s.app.ciclo();
  expect(eventos).toContain('quadro');
  const quadro = await s.get<Quadro>('/quadro');
  expect(quadro.assuntos.map((a) => a.id)).toEqual([s.terminal.id]);
  expect(quadro.ocultos).toEqual({ headless: 1, antigas: 0, arquivadas: 1 });
  expect(quadro.varredura.concluida).toBe(true);
  const todas = await s.get<Quadro>('/quadro?arquivadas=1');
  expect(todas.assuntos.find((a) => a.id === s.doApp.id)).toMatchObject({ arquivada: true, titulo: 'Arrumar o login', estado: 'parada' });
  expect(todas.assuntos.find((a) => a.id === s.terminal.id)!.arquivada).toBeUndefined();
  expect(todas.ocultos.arquivadas).toBe(0);
  // Do registro só saem os ids e a marca: o resto do arquivo não chega à API.
  expect(JSON.stringify(todas)).not.toContain('TÍTULO-QUE-É-PRIVADO');

  // Escondida, a conversa continua existindo para o painel e para as ações; a cor dada aqui não a traz de volta.
  expect((await s.get<AssuntoDetalhe>(`/assuntos/${s.doApp.id}`)).assunto).toMatchObject({ id: s.doApp.id, arquivada: true });
  expect(await s.post(`/assuntos/${s.doApp.id}/cor`, { cor: 'azul' })).toEqual({ ok: true });
  expect((await s.get<Quadro>('/quadro')).assuntos.map((a) => a.id)).toEqual([s.terminal.id]);
  expect((await s.get<Quadro>('/quadro?arquivadas=1')).assuntos.find((a) => a.id === s.doApp.id)!.cor).toBe('azul');
  // O Quadro só lê o registro do app: o arquivo continua o mesmo, sozinho na pasta.
  expect(await fs.readdir(dir)).toEqual(['local_conversa.json']);
  expect(JSON.parse(await fs.readFile(registro, 'utf8')).isArchived).toBe(true);

  // Desarquivada no app, a conversa volta.
  eventos.length = 0;
  await gravar(false, Date.now() - 30_000);
  await s.app.ciclo();
  expect(eventos).toContain('quadro');
  expect((await s.get<Quadro>('/quadro')).assuntos.map((a) => a.id).sort()).toEqual([s.doApp.id, s.terminal.id].sort());
});

test('Fechar assunto: a conversa arquivada no app sai do quadro, mas continua segurando o worktree que ela usa', async () => {
  const base = await pastaTemp();
  const repo = await repoGit();
  const worktree = await criarWorktree(repo, 'login', 'feat/login');
  const pastaApp = path.join(base, '.claude');
  const velha = new Date(Date.now() - 30 * 60_000);
  // Duas conversas do app no mesmo worktree: a que a pessoa vai fechar no Quadro e uma que ela arquivou no app. A
  // conversa começa perto de agora: com a data fixa do apoio, ela passava dos 14 dias do filtro padrão.
  const inicio = new Date(velha.getTime() - 10 * 60_000).toISOString();
  const aberta = sessaoSintetica({ cwd: worktree, branch: 'feat/login', inicio });
  const arquivada = sessaoSintetica({ cwd: worktree, branch: 'feat/login', inicio });
  await escreverSessao(pastaApp, { id: aberta.id, mtime: velha, linhas: [aberta.usuario('Arrume o login'), aberta.assistente({ texto: 'Feito.' })] });
  await escreverSessao(pastaApp, { id: arquivada.id, mtime: velha, linhas: [arquivada.titulo('Revisar o login'), arquivada.usuario('Revise o login'), arquivada.assistente({ texto: 'Revisado.' })] });
  const registro = path.join(base, 'registro-do-app');
  await fs.mkdir(path.join(registro, 'g', 'g'), { recursive: true });
  await fs.writeFile(path.join(registro, 'g', 'g', 'local_c.json'), JSON.stringify({ sessionId: 'local_c', cliSessionId: arquivada.id, isArchived: true }));
  // git de verdade no repositório temporário; gh, ps e lsof de mentira (nenhum processo, nenhum PR).
  const rodar: Rodar = (cmd, args, o) => (cmd === 'git' ? rodarDeVerdade(cmd, args, o) : Promise.resolve({ codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' }));
  const cfg = lerConfig({ QUADRO_PASTA_APP: pastaApp, QUADRO_ISESSIONS: path.join(base, 'iSessions'), QUADRO_DADOS: path.join(base, 'dados'), QUADRO_REGISTRO_APP: registro, QUADRO_SIMULAR: '1' }, base);
  const app = await criarApp(cfg, { rodar, home: base });
  try {
    await app.ciclo();
    expect(app.quadro(app.filtrosPadrao()).assuntos.map((a) => a.id)).toEqual([aberta.id]);
    const plano = await app.simularFechar(aberta.id);
    const item = plano.itens.find((i) => i.tipo === 'worktree');
    expect(item).toMatchObject({ acao: 'manter', motivo: 'o assunto "Revisar o login" usa esta pasta' });
  } finally {
    await app.parar();
  }
});

test('fumaça: /api/saude, /api/quadro, detalhe, fio, objetivo e SSE', async () => {
  const s = await subir(false);
  expect(await s.get('/saude')).toEqual({ ok: true, simular: false, versao: '0.1.0' });

  const quadro = await s.get<Quadro>('/quadro');
  expect(quadro.assuntos).toHaveLength(2); // 2 interativas; 1 headless escondida
  expect(quadro.ocultos.headless).toBe(1);
  expect(quadro.contas.map((c) => [c.id, c.uso?.h5 ?? null, c.uso?.semana ?? null])).toEqual([['padrao', null, null], ['A1', 41, 64]]);
  expect(quadro.varredura).toEqual({ total: 3, lidos: 3, concluida: true });
  const cartao = quadro.assuntos.find((a) => a.id === s.doApp.id)!;
  expect(cartao).toMatchObject({ titulo: 'Arrumar o login', contaId: 'padrao', branch: 'feat/login', estado: 'parada', agora: 'Abri o PR #12.', artefatos: 1 });
  expect((await s.get<Quadro>('/quadro?headless=1')).assuntos).toHaveLength(3);

  let detalhe = await s.get<AssuntoDetalhe>(`/assuntos/${s.doApp.id}`);
  for (let i = 0; i < 100 && detalhe.prsCarregando; i += 1) {
    await new Promise((r) => setTimeout(r, 20));
    detalhe = await s.get<AssuntoDetalhe>(`/assuntos/${s.doApp.id}`);
  }
  expect(detalhe.prs).toHaveLength(1);
  expect(detalhe.prs[0]).toMatchObject({ numero: 12, rotulo: 'mergeado', situacao: 'mergeado', sessoes: [s.doApp.id] });
  expect(detalhe.progresso.prontoParaFechar).toBe(true);
  expect(detalhe.artefatos).toEqual([{ titulo: 'Relatório', url: 'https://claude.ai/artifact/x', em: expect.any(String), sessionId: s.doApp.id }]);
  expect(detalhe.capitulos).toHaveLength(1);
  expect(detalhe.outrasContas.map((c) => c.id)).toEqual(['A1']);
  expect(detalhe.acoes).toMatchObject({ abrirNoApp: true, emUso: false, podeRetomar: true });
  expect((await s.get<Quadro>('/quadro')).assuntos.find((a) => a.id === s.doApp.id)!.prs).toEqual({ total: 1, mergeados: 1 });

  const fio = await s.get<Fio>(`/assuntos/${s.doApp.id}/fio`);
  expect(fio.eventos.map((e) => e.k)).toEqual(['u', 'a', 't', 'a']);
  expect(fio.eventos.at(-1)!.k).toBe('a');
  expect(fio.haAnteriores).toBe(false);
  expect((await fetch(`${s.url}/assuntos/nao-existe/fio`)).status).toBe(404);

  // SSE: fixar o objetivo e acrescentar uma linha à transcrição avisam a interface.
  const fluxo = await fetch(`${s.url}/eventos`);
  const leitor = fluxo.body!.getReader();
  let recebido = '';
  const esperar = async (trecho: string) => {
    const prazo = Date.now() + 5000;
    while (!recebido.includes(trecho) && Date.now() < prazo) {
      const { value, done } = await leitor.read();
      if (done) break;
      recebido += Buffer.from(value).toString('utf8');
    }
    expect(recebido).toContain(trecho);
    recebido = '';
  };
  await esperar('retry: 3000');
  expect(await s.post(`/assuntos/${s.doApp.id}/objetivo`, { objetivo: 'Login sem erro 500' })).toEqual({ ok: true });
  await esperar('event: quadro');
  const comObjetivo = (await s.get<Quadro>('/quadro')).assuntos.find((a) => a.id === s.doApp.id)!;
  expect(comObjetivo.objetivo).toBe('Login sem erro 500');
  expect(comObjetivo.objetivoEm).toMatch(/^20/);

  await fs.appendFile(s.arquivoDoApp, emLinhas([s.doApp.usuario('E o logout?')]));
  await s.app.ciclo();
  await esperar('event: quadro');
  const depois = (await s.get<Quadro>('/quadro')).assuntos.find((a) => a.id === s.doApp.id)!;
  expect(depois).toMatchObject({ agora: 'Você: E o logout?', estado: 'trabalhando' });
  await leitor.cancel();

  // Pai e filha, posição e ciclo.
  expect(await s.post(`/assuntos/${s.terminal.id}/pai`, { pai: s.doApp.id })).toEqual({ ok: true });
  expect((await fetch(`${s.url}/assuntos/${s.doApp.id}/pai`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pai: s.terminal.id }) })).status).toBe(409);
  await s.post('/posicoes', { itens: [{ id: s.doApp.id, x: 10.4, y: 20 }, { id: 'desconhecido', x: 1, y: 1 }] });
  const ligado = await s.get<Quadro>('/quadro');
  expect(ligado.assuntos.find((a) => a.id === s.doApp.id)).toMatchObject({ filhas: [s.terminal.id], pos: { x: 10, y: 20 } });
  expect(ligado.assuntos.find((a) => a.id === s.terminal.id)!.pai).toBe(s.doApp.id);
  const estado = JSON.parse(await fs.readFile(path.join(s.cfg.pastaDados, 'estado.json'), 'utf8'));
  expect(Object.keys(estado.assuntos).sort()).toEqual([s.doApp.id, s.terminal.id].sort());
});

test('fumaça em modo simular: continuar, abrir e fechar só descrevem', async () => {
  const s = await subir(true);
  expect((await s.get<{ simular: boolean }>('/saude')).simular).toBe(true);
  const antes = await fs.readdir(path.join(s.contaA, 'projects'), { recursive: true });

  const continuar = await s.post<ResultadoAcao>(`/assuntos/${s.doApp.id}/continuar`, { contaId: 'A1' });
  expect(continuar).toMatchObject({ ok: true, simulado: true });
  // Ninguém marcou confiança nesta pasta: o claude da janela também abre sem a configuração do projeto.
  expect(continuar.comando).toBe(`cd '${s.cwd}' && CLAUDE_CONFIG_DIR='${s.contaA}' claude --setting-sources user --strict-mcp-config --resume ${s.doApp.id}`);
  expect(await fs.readdir(path.join(s.contaA, 'projects'), { recursive: true })).toEqual(antes);

  const terminal = await s.post<ResultadoAcao>(`/assuntos/${s.terminal.id}/abrir-terminal`);
  expect(terminal).toMatchObject({ ok: true, simulado: true });
  expect(terminal.comando).toContain(`CLAUDE_CONFIG_DIR='${s.contaA}' claude --setting-sources user --strict-mcp-config --resume ${s.terminal.id}`);
  const noApp = await s.post<ResultadoAcao>(`/assuntos/${s.doApp.id}/abrir-app`);
  expect(noApp.comando).toBe(`cd '${s.cwd}' && env -u CLAUDE_CONFIG_DIR claude --desktop --resume ${s.doApp.id}`);
  expect((await s.post<ResultadoAcao>(`/assuntos/${s.terminal.id}/abrir-app`)).ok).toBe(false);

  const plano = await s.post<PlanoFechamento>(`/assuntos/${s.doApp.id}/fechar/simular`);
  expect(plano.simular).toBe(true);
  expect(plano.avisos.join(' ')).toMatch(/não está num repositório git/);
  const fechado = await s.post<ResultadoFechamento>(`/assuntos/${s.doApp.id}/fechar/confirmar`, { assinatura: plano.assinatura });
  expect(fechado).toMatchObject({ simulado: true, arquivado: false });
  expect((await s.get<Quadro>('/quadro')).assuntos).toHaveLength(2);
  expect(await s.get('/arquivo')).toEqual([]);

  // Nada foi aberto de verdade e tudo ficou registrado como simulado.
  expect(s.chamadas.filter((c) => c[0] === 'osascript')).toEqual([]);
  const log = (await fs.readFile(path.join(s.cfg.pastaDados, 'acoes.log'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  expect(log.map((l) => [l.acao, l.simulado])).toEqual([['continuar', true], ['abrir-terminal', true], ['abrir-app', true]]);
});

test('fumaça: consulta que falha vira pendência, e não "Pronto para fechar"', async () => {
  const s = await subir(false, { repo: true, listaFalha: true, statusFalha: true });
  let detalhe = await s.get<AssuntoDetalhe>(`/assuntos/${s.doApp.id}`);
  for (let i = 0; i < 100 && (detalhe.prsCarregando || detalhe.prs[0]?.situacao !== 'mergeado'); i += 1) {
    await new Promise((r) => setTimeout(r, 20));
    detalhe = await s.get<AssuntoDetalhe>(`/assuntos/${s.doApp.id}`);
  }
  // O único PR conhecido está mergeado, mas a busca pela branch falhou e a pasta não pôde ser conferida.
  expect(detalhe.prs.map((p) => p.situacao)).toEqual(['mergeado']);
  expect(detalhe.prsCarregando).toBe(false);
  expect(detalhe.worktrees).toEqual([{ caminho: s.cwd, alteracoes: null, principal: true }]);
  expect(detalhe.progresso.prontoParaFechar).toBe(false);
  expect(detalhe.progresso.pendencias).toEqual([
    'não consegui conferir a pasta projeto (o git status falhou ou demorou demais)',
    'não consegui consultar no GitHub os PRs de 1 branch',
  ]);
});

test('a leitura só conta como concluída depois que o repositório de cada pasta foi descoberto', async () => {
  const base = await pastaTemp();
  const pastaApp = path.join(base, '.claude');
  const isessions = path.join(base, 'iSessions');
  await fs.mkdir(isessions, { recursive: true });
  await fs.writeFile(path.join(isessions, 'accounts.json'), '[]');
  const s = sessaoSintetica({ cwd: path.join(base, 'projeto') });
  await escreverSessao(pastaApp, { id: s.id, linhas: [s.usuario('oi'), s.assistente({ texto: 'olá' })] });
  // O git demora: as sessões já foram lidas, mas as áreas do quadro ainda vão mudar quando ele responder.
  let soltarGit = () => {};
  const gitParado = new Promise<void>((ok) => {
    soltarGit = ok;
  });
  const rodar: Rodar = async (cmd) => {
    if (cmd === 'ps') return { codigo: 0, saida: '', erro: '' };
    if (cmd === 'git') await gitParado;
    return { codigo: 128, saida: '', erro: 'fatal: não é um repositório git' };
  };
  const cfg = lerConfig({ QUADRO_PASTA_APP: pastaApp, QUADRO_ISESSIONS: isessions, QUADRO_DADOS: path.join(base, 'dados'), QUADRO_SIMULAR: '1' }, base);
  const app = await criarApp(cfg, { rodar, home: base });
  const filtros = { headless: true, dias: null };
  try {
    const ciclo = app.ciclo();
    for (let i = 0; i < 300 && app.quadro(filtros).varredura.lidos < 1; i += 1) await new Promise((r) => setTimeout(r, 10));
    expect(app.quadro(filtros).varredura).toEqual({ total: 1, lidos: 1, concluida: false });
    soltarGit();
    await ciclo;
    expect(app.quadro(filtros).varredura).toEqual({ total: 1, lidos: 1, concluida: true });
  } finally {
    soltarGit();
    await app.parar();
  }
});
