// Anexos no chat, de ponta a ponta na aplicação: anexar, mandar a mensagem com os arquivos, o que chega à sessão, o fio
// ao vivo e relido da transcrição, as recusas, simular e "Fechar assunto". O SDK é de mentira (testes/sdkFalso.ts) e
// tudo roda em pastas temporárias: nenhuma sessão do Claude Code é aberta.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { AnexoDoFio } from '../compartilhado/anexos.ts';
import type { EventoFio } from '../compartilhado/tipos.ts';
import { pdfFalso, pngFalso } from '../testes/anexos.ts';
import { confiarEm, escreverSessao, pastaTemp, repoGit, sessaoSintetica } from '../testes/apoio.ts';
import { assistente, inicio, resultado, sdkFalso } from '../testes/sdkFalso.ts';
import { existe } from './arquivos.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar as rodarDeVerdade, type Rodar } from './exec.ts';

const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.parar();
});

const passo = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
const rodar: Rodar = async (cmd, args, o) => {
  if (cmd === 'git') return rodarDeVerdade(cmd, args, o);
  return { codigo: 0, saida: cmd === 'gh' ? '[]' : '', erro: '' };
};

type Base = { base: string; dados: string; conta: string; externa: string };

async function preparar(): Promise<Base> {
  const base = await pastaTemp();
  const conta = path.join(base, 'conta-a');
  const isessions = path.join(base, 'iSessions');
  for (const p of [path.join(base, '.claude', 'projects'), path.join(conta, 'projects'), isessions]) await fs.mkdir(p, { recursive: true });
  await fs.writeFile(path.join(isessions, 'accounts.json'), JSON.stringify([{ id: 'A1', name: 'Pessoal', source: { local: { configDir: conta } } }]));
  const repo = await repoGit({ remoto: 'https://github.com/acme/loja.git', nome: 'loja' });
  await confiarEm(path.join(base, 'dados'), repo.raiz);
  const raiz = await fs.realpath(repo.raiz);
  // Uma sessão aberta por fora, no checkout principal: é por ela que o Quadro conhece o repositório.
  const fora = sessaoSintetica({ cwd: raiz, branch: 'main', entrypoint: 'cli', inicio: new Date(Date.now() - 90 * 60_000).toISOString() });
  await escreverSessao(conta, { id: fora.id, mtime: new Date(Date.now() - 80 * 60_000), linhas: [fora.usuario('rode os testes', { origem: 'terminal' }), fora.assistente({ texto: 'Passaram.' })] });
  return { base, dados: path.join(base, 'dados'), conta, externa: fora.id };
}

async function subir(b: Base, o: { simular?: boolean } = {}) {
  const sdk = sdkFalso();
  const cfg = lerConfig({ QUADRO_SIMULAR: o.simular ? '1' : '', QUADRO_ISESSIONS: path.join(b.base, 'iSessions'), QUADRO_DADOS: b.dados, QUADRO_OCIOSA_MIN: '0' }, b.base);
  const app = await criarApp(cfg, { rodar, home: b.base, abrirConsulta: sdk.abrir, env: { PATH: process.env.PATH } });
  apps.push(app);
  await app.ciclo();
  return { app, sdk };
}

/** Um assunto criado pelo quadro, com o primeiro turno encerrado e a transcrição gravada. */
async function comAssunto(b: Base) {
  const s = await subir(b);
  const id = (await s.app.criarAssunto({ objetivo: 'Arrumar o login', repo: 'acme/loja', contaId: 'A1' })).assuntoId!;
  const c = s.sdk.consultas[0]!;
  c.emitir(inicio('claude-haiku-5-5'));
  c.emitir(assistente([{ type: 'text', text: 'Vou olhar.' }]));
  c.emitir(resultado());
  await passo();
  const t = sessaoSintetica({ id, cwd: c.opcoes.cwd, branch: 'assunto/x', entrypoint: 'sdk-ts', inicio: new Date(Date.now() - 20 * 60_000).toISOString() });
  const arquivo = await escreverSessao(b.conta, { id, mtime: new Date(Date.now() - 10 * 60_000), linhas: [t.usuario('Arrumar o login', { origem: 'sdk' }), t.assistente({ texto: 'Vou olhar.' })] });
  await s.app.ciclo();
  return { ...s, id, c, arquivo, pasta: path.join(b.dados, 'anexos', id) };
}

const anexo = (r: AnexoDoFio | { status: number; erro: string }): AnexoDoFio => {
  if ('erro' in r) throw new Error(`não guardou: ${r.erro}`);
  return r;
};
const doDono = (eventos: EventoFio[]) => eventos.filter((e) => e.k === 'u') as Extract<EventoFio, { k: 'u' }>[];
const modo = async (caminho: string) => (await fs.lstat(caminho)).mode & 0o777;

test('anexar e enviar: o arquivo fica fora do worktree, a sessão recebe os caminhos e a imagem, e o fio mostra as fichas', async () => {
  const b = await preparar();
  const { app, id, c, pasta } = await comAssunto(b);
  // A sessão só lê, da pasta de dados, a pasta de anexos do próprio assunto.
  expect(c.opcoes.pastasAdicionais).toEqual([pasta]);
  expect(await modo(pasta)).toBe(0o700);
  expect(pasta.startsWith(c.opcoes.cwd)).toBe(false);

  expect(app.anexos.podeReceber(id)).toBeNull();
  const img = anexo(await app.anexos.guardar(id, 'tela do login.png', pngFalso(800, 600)));
  const csv = anexo(await app.anexos.guardar(id, 'usuarios.csv', Buffer.from('nome\nana\n')));
  expect(await app.anexos.pendentes(id)).toEqual([img, csv]);
  expect(await modo(path.join(pasta, `${img.id}.png`))).toBe(0o600);
  expect(await app.anexos.ler(id, img.id)).toMatchObject({ nome: 'tela do login.png', imagem: 'image/png' });

  expect(await app.enviarMensagem(id, 'o botão some nesta tela', [img.id, csv.id])).toMatchObject({ ok: true, simulado: false });
  const enviada = c.enviadas.at(-1)!;
  expect(enviada).toMatch(/^\[anexos-do-quadro:[0-9a-f-]{36}\] A pessoa anexou 2 arquivos/);
  expect(enviada).toContain(`- ${path.join(pasta, `${img.id}.png`)} — «tela do login.png» (image/png, 64 B; vai também dentro desta mensagem)`);
  expect(enviada).toContain(`- ${path.join(pasta, `${csv.id}.csv`)} — «usuarios.csv»`);
  expect(enviada.endsWith('[fim dos anexos]\n\no botão some nesta tela')).toBe(true);
  // Dentro da mensagem só a imagem; o CSV vai por caminho.
  expect(c.blocos.at(-1)!.map((x) => [x.classe, x.tipo, x.dados.length])).toEqual([['imagem', 'image/png', 64]]);

  // No fio, o que a pessoa escreveu e as fichas; nenhum caminho do disco vai para a tela.
  const fio = (await app.fio(id, {}))!;
  const ultima = doDono(fio.eventos).at(-1)!;
  expect(ultima).toMatchObject({ txt: 'o botão some nesta tela', anexos: [img, csv] });
  expect(JSON.stringify(fio)).not.toContain(b.dados);
  expect(await app.anexos.pendentes(id)).toEqual([]);

  // No acoes.log, só a contagem e os tamanhos: nem o nome, nem o texto.
  const log = await fs.readFile(path.join(b.dados, 'acoes.log'), 'utf8');
  expect(log).toContain('"acao":"anexos-enviar"');
  expect(log).toContain('"quantos":2');
  expect(log).not.toMatch(/tela do login|usuarios\.csv|o botão some/);
});

test('só anexos, sem texto, é uma mensagem; sem texto e sem anexo, não', async () => {
  const b = await preparar();
  const { app, id, c } = await comAssunto(b);
  const pdf = anexo(await app.anexos.guardar(id, 'contrato.pdf', pdfFalso()));
  const antes = c.enviadas.length;
  expect(await app.enviarMensagem(id, '   ', [])).toMatchObject({ ok: false, mensagem: 'A mensagem está vazia.' });
  expect(await app.enviarMensagem(id, '   ', [pdf.id])).toMatchObject({ ok: true });
  expect(c.enviadas.length).toBe(antes + 1);
  expect(c.enviadas.at(-1)!.endsWith('[fim dos anexos]')).toBe(true);
  expect(c.blocos.at(-1)!.map((x) => x.classe)).toEqual(['pdf']);
  expect(doDono((await app.fio(id, {}))!.eventos).at(-1)).toMatchObject({ txt: '', anexos: [pdf] });
});

test('anexo que não está mais guardado: a mensagem é recusada e nada vai à sessão', async () => {
  const b = await preparar();
  const { app, id, c, pasta } = await comAssunto(b);
  const a = anexo(await app.anexos.guardar(id, 'a.txt', Buffer.from('aaa')));
  const antes = c.enviadas.length;
  expect(await app.enviarMensagem(id, 'veja', ['0f0e0d0c-0b0a-4909-8807-060504030201'])).toMatchObject({ ok: false, mensagem: expect.stringContaining('não está mais guardado') });
  await fs.rm(path.join(pasta, `${a.id}.txt`));
  expect(await app.enviarMensagem(id, 'veja', [a.id])).toMatchObject({ ok: false });
  expect(c.enviadas.length).toBe(antes);
  // O X da ficha tira o que não foi enviado.
  expect(await app.anexos.descartar(id, a.id)).toEqual({ ok: true });
  expect(await app.anexos.pendentes(id)).toEqual([]);
});

test('relido da transcrição: a marca do lote vira as fichas, também na linha grande demais (a imagem vai dentro dela)', async () => {
  const b = await preparar();
  const { app, id, c, arquivo } = await comAssunto(b);
  const img = anexo(await app.anexos.guardar(id, 'tela.png', pngFalso(800, 600)));
  await app.enviarMensagem(id, 'primeira, com imagem', [img.id]);
  const comImagem = c.enviadas.at(-1)!;
  const txt = anexo(await app.anexos.guardar(id, 'notas.txt', Buffer.from('nota')));
  await app.enviarMensagem(id, 'segunda, só por caminho', [txt.id]);
  const soCaminho = c.enviadas.at(-1)!;
  // O que o Claude Code gravaria: o conteúdo em blocos, o texto primeiro; a imagem em base64 passa do teto da linha.
  const t = sessaoSintetica({ id, cwd: c.opcoes.cwd, branch: 'assunto/x', entrypoint: 'sdk-ts' });
  const grande = t.usuario(comImagem, { origem: 'sdk', blocos: true }) as { message: { content: unknown[] } };
  grande.message.content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'A'.repeat(400_000) } });
  const linhas = [grande, t.assistente({ texto: 'Vi a tela.' }), t.usuario(soCaminho, { origem: 'sdk', blocos: true }), t.assistente({ texto: 'Li as notas.' })];
  await fs.appendFile(arquivo, linhas.map((l) => `${JSON.stringify(l)}\n`).join(''));
  // Depois de reiniciar o servidor, o fio vem só da transcrição.
  await apps.splice(0)[0]!.parar();
  const novo = await subir(b);
  const eventos = doDono((await novo.app.fio(id, {}))!.eventos);
  expect(eventos.at(-2)).toMatchObject({ txt: 'primeira, com imagem', cortado: false, origem: 'humano', anexos: [img] });
  expect(eventos.at(-1)).toMatchObject({ txt: 'segunda, só por caminho', anexos: [txt] });
  expect(JSON.stringify(eventos)).not.toContain('anexos-do-quadro');
  // O cartão mostra o pedido da pessoa, sem o bloco dos caminhos.
  expect(JSON.stringify(novo.app.quadro({ headless: true, dias: null }).assuntos.find((a) => a.id === id))).not.toContain('anexos-do-quadro');
  // A retomada abre de novo com a pasta de anexos do assunto.
  await novo.app.enviarMensagem(id, 'continue');
  expect(novo.sdk.consultas[0]!.opcoes.pastasAdicionais).toEqual([path.join(b.dados, 'anexos', id)]);
});

test('sessão aberta por fora e assunto que não existe não recebem anexo', async () => {
  const b = await preparar();
  const { app } = await comAssunto(b);
  expect(app.anexos.podeReceber(b.externa)).toMatchObject({ status: 409, erro: expect.stringContaining('só para leitura') });
  expect(await app.anexos.guardar(b.externa, 'a.txt', Buffer.from('a'))).toMatchObject({ status: 409 });
  expect(app.anexos.podeReceber('0a1b2c3d-0000-4000-8000-00000000000a')).toMatchObject({ status: 404 });
  expect(await app.anexos.ler('0a1b2c3d-0000-4000-8000-00000000000a', '0f0e0d0c-0b0a-4909-8807-060504030201')).toBeNull();
  expect(await existe(path.join(b.dados, 'anexos', b.externa))).toBe(false);
});

test('em modo simular nada é gravado: anexar e enviar só descrevem', async () => {
  const b = await preparar();
  const real = await comAssunto(b);
  await apps.splice(0)[0]!.parar();
  const { app, sdk } = await subir(b, { simular: true });
  const antes = await fs.readdir(real.pasta);
  expect(app.anexos.podeReceber(real.id)).toMatchObject({ simulado: { ok: true, simulado: true, mensagem: expect.stringContaining('não foi guardado') } });
  expect(await app.anexos.guardar(real.id, 'a.txt', Buffer.from('a'))).toMatchObject({ status: 409 });
  expect(await app.anexos.pendentes(real.id)).toEqual([]);
  expect(await app.enviarMensagem(real.id, '', ['0f0e0d0c-0b0a-4909-8807-060504030201'])).toMatchObject({ ok: true, simulado: true });
  expect(await fs.readdir(real.pasta)).toEqual(antes);
  expect(sdk.consultas).toEqual([]);
});

test('fechar assunto apaga a pasta de anexos e o índice dele', async () => {
  const b = await preparar();
  const { app, id, pasta } = await comAssunto(b);
  const a = anexo(await app.anexos.guardar(id, 'a.txt', Buffer.from('aaa')));
  await app.enviarMensagem(id, 'veja', [a.id]);
  anexo(await app.anexos.guardar(id, 'pendente.txt', Buffer.from('b')));
  expect((await fs.readdir(pasta)).length).toBe(2);
  const plano = await app.simularFechar(id);
  expect(await app.confirmarFechar(id, plano.assinatura)).toMatchObject({ executado: true, arquivado: true });
  expect(await existe(pasta)).toBe(false);
  expect(await existe(`${pasta}.json`)).toBe(false);
  expect(await fs.readFile(path.join(b.dados, 'acoes.log'), 'utf8')).toContain('"anexosApagados":2');
});
