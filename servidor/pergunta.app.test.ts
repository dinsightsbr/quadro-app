// A pergunta registrada na aplicação, de ponta a ponta: a sessão (SDK de mentira) termina o turno com o bloco
// `pergunta`, o assunto passa a "Precisa de você" com as opções, a pessoa responde com uma mensagem comum e a resposta
// vai para "Você decidiu". E a instrução de registro chega, uma vez, à sessão que já existia. Git de verdade, pasta
// temporária.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { INSTRUCAO_DE_REGISTRO, LEMBRETE_DE_REGISTRO, VERSAO_DA_INSTRUCAO_DE_REGISTRO } from '../compartilhado/abasDaConversa.ts';
import { confiarEm, escreverSessao, esperarAte, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';

const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.parar();
});

const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};
const bloco = (lingua: string, o: unknown) => `\`\`\`${lingua}\n${JSON.stringify(o)}\n\`\`\``;
const PERGUNTA = { titulo: 'Onde mostrar o aviso', opcoes: ['No Quadro', 'No iSessions', 'Os dois'], padrao: 'No Quadro', porque: 'É onde você já olha os cartões.' };
const TEXTO = `Preciso que você decida onde. A minha recomendação é a 1; só começo com o seu ok.\n\n${bloco('pergunta', PERGUNTA)}`;
const MOTIVO = { tipo: 'pergunta', texto: PERGUNTA.titulo, padrao: 'No Quadro', opcoes: PERGUNTA.opcoes, porque: PERGUNTA.porque };

async function preparar() {
  const base = await pastaTemp();
  const conta = path.join(base, 'conta-b');
  const isessions = path.join(base, 'iSessions');
  for (const p of [path.join(base, '.claude', 'projects'), path.join(conta, 'projects'), isessions]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(path.join(isessions, 'accounts.json'), JSON.stringify([{ id: 'B2', name: 'Trabalho', source: { local: { configDir: conta } } }]));
  // O Quadro conhece o repositório por uma conversa que já rodou nele (uma, de fora, no terminal).
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const fora = sessaoSintetica({ cwd: await fs.realpath(repo.raiz), branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(conta, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  const dados = path.join(base, 'dados');
  /** Um servidor novo sobre a mesma pasta de dados (o reinício do Quadro). */
  const subir = async () => {
    const sdk = sdkFalso();
    const cfg = lerConfig({ QUADRO_SIMULAR: '', QUADRO_ISESSIONS: isessions, QUADRO_DADOS: dados, QUADRO_OCIOSA_MIN: '0' }, base);
    const app = await criarApp(cfg, { rodar, home: base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH } });
    apps.push(app);
    await app.ciclo();
    return { app, sdk };
  };
  return { subir, estadoJson: path.join(dados, 'estado.json') };
}

const assuntoDe = async (app: App, id: string) => {
  await app.ciclo();
  return (await app.detalhe(id))!.assunto;
};

test('a pergunta registrada põe o assunto em "Precisa de você" com as opções; a resposta da pessoa é uma mensagem comum e vai para "Você decidiu"', async () => {
  const { subir } = await preparar();
  const { app, sdk } = await subir();
  const id = (await app.criarAssunto({ objetivo: 'Avisar quando a sessão espera uma decisão', repo: 'acme/loja', contaId: 'B2' })).assuntoId!;
  const c = sdk.consultas[0]!;
  // A sessão que nasce agora recebe a instrução no prompt de sistema: a mensagem dela vai sem nota nenhuma.
  expect(c.enviadas).toHaveLength(1);
  expect(c.enviadas[0]).not.toContain('<system-reminder>');

  c.emitir(inicio('claude-haiku-5-5', 'auto'));
  c.emitir(assistente([{ type: 'text', text: TEXTO }]));
  // Enquanto o turno anda, o cartão não pede nada; a pergunta vale quando ele termina.
  expect((await assuntoDe(app, id)).estado).toBe('trabalhando');
  // Uma ação e outra fala depois do bloco não apagam a pergunta registrada (a regra do fim do texto apagaria).
  c.emitir(assistente([{ type: 'tool_use', id: 't1', name: 'TodoWrite', input: { todos: [] } }]));
  c.emitir({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });
  c.emitir(assistente([{ type: 'text', text: 'Aguardo a sua escolha.' }]));
  c.emitir(resultado());
  await esperarAte(async () => (await assuntoDe(app, id)).estado === 'esperando', { descricao: 'o assunto passar a "Precisa de você"' });
  const esperando = await assuntoDe(app, id);
  expect(esperando.precisa).toEqual([expect.objectContaining(MOTIVO)]);
  expect(esperando.precisa![0]!.desde).toBeTruthy();
  // Ainda sem resposta: nada no histórico das decisões.
  expect((await app.abasDaConversa(id))!.decisoes).toEqual({ doClaude: [], doDono: [] });

  // A pessoa responde pelo botão: uma mensagem comum, pela rota de mensagem, sem nada na frente.
  const r = await app.enviarMensagem(id, 'Onde mostrar o aviso → Os dois');
  expect(r).toMatchObject({ ok: true, simulado: false });
  expect(c.enviadas.at(-1)).toBe('Onde mostrar o aviso → Os dois');
  const depois = await assuntoDe(app, id);
  expect(depois.estado).toBe('trabalhando');
  expect(depois.precisa).toBeUndefined();
  expect((await app.abasDaConversa(id))!.decisoes.doDono).toEqual([expect.objectContaining({ origem: 'pergunta', titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes, escolhida: 2, porque: PERGUNTA.porque })]);

  // A sessão segue e registra a decisão com o mesmo título: é da pessoa, e não repete a linha.
  c.emitir(assistente([{ type: 'text', text: `Combinado.\n\n${bloco('decisao', { titulo: PERGUNTA.titulo, opcoes: PERGUNTA.opcoes, escolhida: 'Os dois', porque: 'Você escolheu.' })}` }]));
  c.emitir(resultado());
  await esperarAte(async () => (await assuntoDe(app, id)).estado === 'aguardando-mensagem', { descricao: 'o turno da resposta terminar' });
  const abas = (await app.abasDaConversa(id))!;
  expect(abas.decisoes.doClaude).toEqual([]);
  expect(abas.decisoes.doDono).toEqual([expect.objectContaining({ origem: 'registro', titulo: PERGUNTA.titulo, escolhida: 2 })]);
});

test('a mensagem que a pessoa mandou com a sessão ocupada chega depois da pergunta: ela não espera; a pergunta seguinte, sim', async () => {
  const { subir } = await preparar();
  const { app, sdk } = await subir();
  const id = (await app.criarAssunto({ objetivo: 'Avisar quando a sessão espera uma decisão', repo: 'acme/loja', contaId: 'B2' })).assuntoId!;
  const c = sdk.consultas[0]!;
  c.emitir(inicio('claude-haiku-5-5', 'auto'));
  await app.enviarMensagem(id, 'e veja também o iSessions');
  c.emitir(assistente([{ type: 'text', text: TEXTO }]));
  c.emitir(resultado());
  // O turno seguinte é o da mensagem que estava na fila: é uma mensagem da pessoa depois da pergunta.
  await esperarAte(async () => (await assuntoDe(app, id)).estado !== 'trabalhando', { descricao: 'o primeiro turno terminar' });
  expect((await assuntoDe(app, id)).precisa).toBeUndefined();
  c.emitir(inicio('claude-haiku-5-5', 'auto'));
  c.emitir(assistente([{ type: 'text', text: TEXTO }]));
  c.emitir(resultado());
  await esperarAte(async () => (await assuntoDe(app, id)).estado === 'esperando', { descricao: 'a pergunta do segundo turno esperar a pessoa' });
  expect((await assuntoDe(app, id)).precisa).toEqual([expect.objectContaining(MOTIVO)]);
});

test('a sessão que já existia recebe a instrução de registro uma vez, na frente da próxima mensagem, sem aparecer no fio', async () => {
  const { subir, estadoJson } = await preparar();
  const primeiro = await subir();
  const id = (await primeiro.app.criarAssunto({ objetivo: 'Conversa de antes da instrução', repo: 'acme/loja', contaId: 'B2' })).assuntoId!;
  primeiro.sdk.consultas[0]!.emitir(inicio('claude-haiku-5-5', 'auto'));
  primeiro.sdk.consultas[0]!.emitir(assistente([{ type: 'text', text: 'Feito.' }]));
  primeiro.sdk.consultas[0]!.emitir(resultado());
  await esperarAte(async () => (await assuntoDe(primeiro.app, id)).estado === 'aguardando-mensagem', { descricao: 'o primeiro turno terminar' });
  const salvo = JSON.parse(await fs.readFile(estadoJson, 'utf8'));
  expect(salvo.assuntos[id].sdk.registro).toBe(VERSAO_DA_INSTRUCAO_DE_REGISTRO);
  await apps.splice(0)[0]!.parar();

  // Uma sessão que já existia: gravada sem a marca da instrução.
  delete salvo.assuntos[id].sdk.registro;
  await fs.writeFile(estadoJson, JSON.stringify(salvo));
  const { app, sdk } = await subir();
  expect(await app.enviarMensagem(id, 'continue de onde parou')).toMatchObject({ ok: true });
  const c = sdk.consultas[0]!;
  expect(c.enviadas).toEqual([`${LEMBRETE_DE_REGISTRO}continue de onde parou`]);
  expect(c.enviadas[0]).toContain(INSTRUCAO_DE_REGISTRO);
  // O fio mostra só o que a pessoa escreveu.
  const doDono = (await app.fio(id, {}))!.eventos.filter((e) => e.k === 'u');
  expect(doDono.at(-1)).toMatchObject({ txt: 'continue de onde parou' });
  expect(JSON.stringify(doDono)).not.toContain('system-reminder');
  // A marca fica gravada: a mensagem seguinte vai sem a instrução.
  expect(JSON.parse(await fs.readFile(estadoJson, 'utf8')).assuntos[id].sdk.registro).toBe(VERSAO_DA_INSTRUCAO_DE_REGISTRO);
  c.emitir(inicio('claude-haiku-5-5', 'auto'));
  c.emitir(assistente([{ type: 'text', text: 'Continuei.' }]));
  c.emitir(resultado());
  await esperarAte(async () => (await assuntoDe(app, id)).estado === 'aguardando-mensagem', { descricao: 'o turno terminar' });
  await app.enviarMensagem(id, 'e agora?');
  expect(c.enviadas.at(-1)).toBe('e agora?');
});
