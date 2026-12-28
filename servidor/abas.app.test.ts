// As abas da conversa na aplicação, de ponta a ponta: a sessão (SDK de mentira) registra uma decisão, grava um arquivo
// de se ver e faz uma pergunta; a pessoa responde e aprova um pedido. A aba lê isso da transcrição e dos eventos ao vivo, e
// a rota dos bytes só entrega o que a conversa listou, de dentro do worktree do assunto. Git de verdade, pasta temporária.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { confiarEm, escreverSessao, esperarAte, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { criarApp, ErroApp, type App } from './app.ts';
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
const resultadoDe = (id: string, erro = false) => ({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: erro ? 'negado' : 'ok', ...(erro ? { is_error: true } : {}) }] } });

async function subir() {
  const base = await pastaTemp();
  const conta = path.join(base, 'conta-b');
  const isessions = path.join(base, 'iSessions');
  for (const p of [path.join(base, '.claude', 'projects'), path.join(conta, 'projects'), isessions]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(path.join(isessions, 'accounts.json'), JSON.stringify([{ id: 'B2', name: 'Trabalho', source: { local: { configDir: conta } } }]));
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  const fora = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(conta, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_SIMULAR: '', QUADRO_ISESSIONS: isessions, QUADRO_DADOS: path.join(base, 'dados'), QUADRO_OCIOSA_MIN: '0' }, base);
  const app = await criarApp(cfg, { rodar, home: base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH } });
  apps.push(app);
  await app.ciclo();
  const id = (await app.criarAssunto({ objetivo: 'Montar a tela de agendamento', repo: 'acme/loja', contaId: 'B2' })).assuntoId!;
  const c = sdk.consultas[0]!;
  return { app, id, c, base, externa: fora.id, worktree: c.opcoes.cwd };
}

test('o que a sessão registra e grava aparece nas abas, e a rota só entrega o que a conversa listou', async () => {
  const { app, id, c, base, externa, worktree } = await subir();
  await fs.mkdir(path.join(worktree, 'docs'), { recursive: true });
  await fs.writeFile(path.join(worktree, 'docs', 'tela.html'), '<h1>Agendar consulta</h1>');
  await fs.writeFile(path.join(worktree, 'docs', 'segredo.html'), '<p>não é da conversa</p>');
  await fs.writeFile(path.join(worktree, '.env'), 'SEGREDO=1');

  c.emitir(inicio('claude-haiku-5-5', 'auto'));
  c.emitir(assistente([{ type: 'tool_use', id: 'w1', name: 'Write', input: { file_path: path.join(worktree, 'docs', 'tela.html'), content: '<h1>Agendar consulta</h1>' } }]));
  c.emitir(resultadoDe('w1'));
  // A gravação que falhou e o arquivo de fora do worktree não viram artefato.
  c.emitir(assistente([{ type: 'tool_use', id: 'w2', name: 'Write', input: { file_path: path.join(worktree, 'docs', 'falhou.html'), content: 'x' } }]));
  c.emitir(resultadoDe('w2', true));
  c.emitir(assistente([{ type: 'tool_use', id: 'w3', name: 'Write', input: { file_path: path.join(base, 'fora.html'), content: 'x' } }]));
  c.emitir(resultadoDe('w3'));
  const decisao = { titulo: 'Onde guardar a tela', opcoes: ['docs/tela.html', 'Só no chat'], escolhida: 'docs/tela.html', porque: 'O repositório já tem docs/.' };
  c.emitir(assistente([{ type: 'text', text: `Montei a tela.\n\n${bloco('decisao', decisao)}\n\n${bloco('artefato', { arquivo: 'docs/tela.html', titulo: 'Tela de agendamento' })}` }]));
  c.emitir(assistente([{ type: 'text', text: bloco('pergunta', { titulo: 'Sigo para os apps?', opcoes: ['Seguir para os apps', 'Esperar'], padrao: 'Seguir para os apps' }) }]));
  c.emitir(resultado());
  await esperarAte(async () => ((await app.abasDaConversa(id))?.decisoes.doClaude.length ?? 0) > 0, { descricao: 'a decisão registrada chegar à aba' });

  let abas = (await app.abasDaConversa(id))!;
  expect(abas.decisoes.doClaude).toEqual([expect.objectContaining({ origem: 'registro', titulo: decisao.titulo, opcoes: decisao.opcoes, escolhida: 0, porque: decisao.porque, mutavel: true })]);
  expect(abas.decisoes.doDono).toEqual([]);
  expect(abas.artefatos).toEqual([expect.objectContaining({ caminho: 'docs/tela.html', nome: 'tela.html', titulo: 'Tela de agendamento', tipo: 'html', origem: 'registrado' })]);

  // A pessoa responde à pergunta com o padrão: a resposta entra em "você decidiu".
  await app.enviarMensagem(id, 'Seguir para os apps');
  abas = (await app.abasDaConversa(id))!;
  expect(abas.decisoes.doDono).toEqual([expect.objectContaining({ origem: 'pergunta', titulo: 'Sigo para os apps?', opcoes: ['Seguir para os apps', 'Esperar'], escolhida: 0 })]);
  // E aprova um pedido de permissão: histórico, sem "mudar".
  const resposta = c.pedir('Bash', { command: 'npm test' });
  await esperarAte(async () => Boolean((await app.fio(id, {}))?.eventos.some((e) => e.k === 'p' && e.situacao === 'pendente')), { descricao: 'o pedido de permissão chegar ao fio' });
  expect((await app.abasDaConversa(id))!.decisoes.doDono).toHaveLength(1);
  const pedido = (await app.fio(id, {}))!.eventos.find((e) => e.k === 'p')!;
  await app.responderPermissao(id, pedido.k === 'p' ? pedido.pedidoId : '', true);
  expect(await resposta).toBe(true);
  expect((await app.abasDaConversa(id))!.decisoes.doDono[0]).toMatchObject({ origem: 'permissao', titulo: 'Bash · npm test', opcoes: ['Aprovar', 'Negar'], escolhida: 0, mutavel: false });

  // Os bytes: o que a conversa listou sai; o resto da pasta, não, mesmo com extensão da lista.
  const lido = await app.artefato(id, 'docs/tela.html');
  expect(lido).toMatchObject({ tipo: 'html', mime: 'text/html; charset=utf-8' });
  expect(lido.dados.toString()).toBe('<h1>Agendar consulta</h1>');
  for (const ruim of ['docs/segredo.html', '.env', '../fora.html', 'docs/falhou.html', path.join(worktree, 'docs', 'tela.html'), '']) {
    await expect(app.artefato(id, ruim), ruim).rejects.toMatchObject({ status: 404 });
  }
  await expect(app.artefato('99999999-9999-4999-8999-999999999999', 'docs/tela.html')).rejects.toBeInstanceOf(ErroApp);
  // O arquivo listado que virou link para fora deixa de sair.
  await fs.rm(path.join(worktree, 'docs', 'tela.html'));
  await fs.symlink(path.join(base, 'fora.html'), path.join(worktree, 'docs', 'tela.html'));
  await fs.writeFile(path.join(base, 'fora.html'), 'de fora');
  await expect(app.artefato(id, 'docs/tela.html')).rejects.toMatchObject({ status: 404 });

  // A conversa aberta por fora, sem registro nenhum: as abas vêm vazias, e o assunto que não existe é null.
  expect(await app.abasDaConversa(externa)).toEqual({ decisoes: { doClaude: [], doDono: [] }, artefatos: [] });
  expect(await app.abasDaConversa('99999999-9999-4999-8999-999999999999')).toBeNull();
});
