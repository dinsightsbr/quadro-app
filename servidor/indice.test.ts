import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { Conta } from '../compartilhado/tipos.ts';
import { emLinhas, escreverSessao, pastaTemp, sessaoSintetica, UUID_A, UUID_B, UUID_C } from '../testes/apoio.ts';
import { IndiceSessoes } from './indice.ts';

function conta(id: string, pasta: string): Conta {
  return { id, nome: id, sigla: id.slice(0, 2), cor: 'azul', pasta, app: id === 'app' };
}

async function preparar() {
  const base = await pastaTemp();
  const contas = [conta('app', path.join(base, 'app')), conta('c2', path.join(base, 'c2'))];
  const arquivoCache = path.join(base, 'dados', 'cache', 'sessoes.json');
  const novo = () => new IndiceSessoes({ contas: () => contas, arquivoCache });
  return { base, contas, arquivoCache, novo };
}

function zerar(i: IndiceSessoes) {
  i.estatisticas.arquivosVarridos = 0;
  i.estatisticas.linhasLidas = 0;
}

test('lê só projects/*/*.jsonl e marca a conta de cada sessão', async () => {
  const { contas, novo } = await preparar();
  const s = sessaoSintetica({ id: UUID_A });
  await escreverSessao(contas[0]!.pasta, { id: UUID_A, linhas: [s.usuario('oi')] });
  await escreverSessao(contas[1]!.pasta, { id: UUID_B, sub: '-outro', linhas: [sessaoSintetica({ id: UUID_B }).usuario('olá')] });
  const proj = path.join(contas[0]!.pasta, 'projects', '-tmp-projeto');
  await fs.mkdir(path.join(proj, UUID_A, 'subagents'), { recursive: true });
  await fs.writeFile(path.join(proj, UUID_A, 'subagents', 'agent-1.jsonl'), emLinhas([s.usuario('subagente')]));
  await fs.mkdir(path.join(proj, 'memory'), { recursive: true });
  await fs.writeFile(path.join(proj, 'memory', 'MEMORY.md'), '# memória');
  await fs.writeFile(path.join(proj, 'sessions-index.json'), '{}');
  await fs.writeFile(path.join(contas[0]!.pasta, 'projects', 'solto.jsonl'), emLinhas([s.usuario('fora de subpasta')]));

  const i = novo();
  const r = await i.atualizar();
  expect(r.mudou).toBe(true);
  expect(
    i
      .sessoes()
      .map((x) => [x.contaId, x.sessionId, x.pastaProjeto])
      .sort(),
  ).toEqual([
    ['app', UUID_A, '-tmp-projeto'],
    ['c2', UUID_B, '-outro'],
  ]);
  expect(i.obter('c2', UUID_B)?.mensagens).toBe(1);
  expect(i.obter('app', UUID_B)).toBeUndefined();
  expect(i.progresso()).toEqual({ total: 2, lidos: 2, concluida: true });
});

test('a segunda varredura não relê arquivo que não mudou', async () => {
  const { contas, novo } = await preparar();
  await escreverSessao(contas[0]!.pasta, { id: UUID_A, linhas: [sessaoSintetica({ id: UUID_A }).usuario('oi')] });
  const i = novo();
  await i.atualizar();
  expect(i.estatisticas.arquivosVarridos).toBe(1);
  zerar(i);
  const r = await i.atualizar();
  expect(r.mudou).toBe(false);
  expect(i.estatisticas.arquivosVarridos).toBe(0);
});

test('arquivo que cresceu é lido só do ponto onde parou', async () => {
  const { contas, novo } = await preparar();
  const s = sessaoSintetica({ id: UUID_A });
  const arq = await escreverSessao(contas[0]!.pasta, { id: UUID_A, linhas: [s.usuario('um'), s.assistente({ texto: 'dois' }), s.usuario('três')] });
  const i = novo();
  await i.atualizar();
  expect(i.obter('app', UUID_A)?.mensagens).toBe(3);
  zerar(i);
  await fs.appendFile(arq, emLinhas([s.assistente({ texto: 'quatro' }), s.titulo('Título novo')]));
  const r = await i.atualizar();
  expect(r.mudou).toBe(true);
  expect(i.estatisticas).toEqual({ arquivosVarridos: 1, linhasLidas: 2 });
  const sessao = i.obter('app', UUID_A)!;
  expect(sessao.mensagens).toBe(4);
  expect(sessao.tituloCustom).toBe('Título novo');
  expect(sessao.consumido).toBe(sessao.tamanho);
});

test('linha pela metade fica para a próxima varredura e é contada uma vez só', async () => {
  const { contas, novo } = await preparar();
  const s = sessaoSintetica({ id: UUID_A });
  const arq = await escreverSessao(contas[0]!.pasta, { id: UUID_A, linhas: [s.usuario('um')] });
  const i = novo();
  await i.atualizar();
  const inteira = JSON.stringify(s.assistente({ texto: 'resposta ainda sendo gravada' }));
  await fs.appendFile(arq, inteira.slice(0, 40));
  await i.atualizar();
  expect(i.obter('app', UUID_A)!.mensagens).toBe(1);
  expect(i.obter('app', UUID_A)!.consumido).toBeLessThan(i.obter('app', UUID_A)!.tamanho);
  await fs.appendFile(arq, `${inteira.slice(40)}\n`);
  await i.atualizar();
  expect(i.obter('app', UUID_A)!.mensagens).toBe(2);
  expect(i.obter('app', UUID_A)!.ultimo.texto).toBe('resposta ainda sendo gravada');
});

test('arquivo que encolheu é relido do zero', async () => {
  const { contas, novo } = await preparar();
  const s = sessaoSintetica({ id: UUID_A });
  const arq = await escreverSessao(contas[0]!.pasta, { id: UUID_A, linhas: [s.usuario('um'), s.usuario('dois'), s.usuario('três')] });
  const i = novo();
  await i.atualizar();
  await fs.writeFile(arq, emLinhas([s.usuario('só este')]));
  await i.atualizar();
  expect(i.obter('app', UUID_A)!.mensagens).toBe(1);
  expect(i.obter('app', UUID_A)!.primeiraMensagem).toBe('só este');
});

test('arquivo trocado por outro maior (outro inode) é relido do zero', async () => {
  const { contas, novo } = await preparar();
  const s = sessaoSintetica({ id: UUID_A });
  const arq = await escreverSessao(contas[0]!.pasta, { id: UUID_A, linhas: [s.usuario('antigo um'), s.usuario('antigo dois')] });
  const i = novo();
  await i.atualizar();
  const novoArq = `${arq}.novo`;
  await fs.writeFile(novoArq, emLinhas([s.usuario('novo um'), s.usuario('novo dois'), s.usuario('novo três'), s.usuario('novo quatro')]));
  await fs.rename(novoArq, arq);
  await i.atualizar();
  expect(i.obter('app', UUID_A)!.mensagens).toBe(4);
  expect(i.obter('app', UUID_A)!.primeiraMensagem).toBe('novo um');
});

test('arquivo apagado sai do índice', async () => {
  const { contas, novo } = await preparar();
  const arq = await escreverSessao(contas[0]!.pasta, { id: UUID_A, linhas: [sessaoSintetica({ id: UUID_A }).usuario('oi')] });
  await escreverSessao(contas[0]!.pasta, { id: UUID_B, linhas: [sessaoSintetica({ id: UUID_B }).usuario('oi')] });
  const i = novo();
  await i.atualizar();
  await fs.rm(arq);
  const r = await i.atualizar();
  expect(r.mudou).toBe(true);
  expect(i.sessoes().map((x) => x.sessionId)).toEqual([UUID_B]);
});

test('o cache em disco evita a releitura ao reabrir', async () => {
  const { contas, novo, arquivoCache } = await preparar();
  await escreverSessao(contas[0]!.pasta, { id: UUID_A, linhas: [sessaoSintetica({ id: UUID_A }).usuario('oi'), sessaoSintetica({ id: UUID_A }).titulo('Guardado')] });
  await escreverSessao(contas[1]!.pasta, { id: UUID_C, linhas: [sessaoSintetica({ id: UUID_C }).usuario('olá')] });
  const a = novo();
  await a.atualizar();
  await a.salvarCache();
  expect((await fs.stat(arquivoCache)).mode & 0o777).toBe(0o600);

  const b = novo();
  await b.carregarCache();
  expect(b.sessoes()).toHaveLength(2);
  await b.atualizar();
  expect(b.estatisticas.arquivosVarridos).toBe(0);
  expect(b.obter('app', UUID_A)!.tituloCustom).toBe('Guardado');
});

test('cache de outra versão, ilegível ou de conta que saiu é descartado', async () => {
  const { contas, novo, arquivoCache } = await preparar();
  await escreverSessao(contas[0]!.pasta, { id: UUID_A, linhas: [sessaoSintetica({ id: UUID_A }).usuario('oi')] });
  const a = novo();
  await a.atualizar();
  await a.salvarCache();
  const salvo = JSON.parse(await fs.readFile(arquivoCache, 'utf8'));

  await fs.writeFile(arquivoCache, JSON.stringify({ ...salvo, v: -1 }));
  const b = novo();
  await b.carregarCache();
  expect(b.sessoes()).toEqual([]);
  await b.atualizar();
  expect(b.estatisticas.arquivosVarridos).toBe(1);

  await fs.writeFile(arquivoCache, 'não é json');
  const c = novo();
  await c.carregarCache();
  expect(c.sessoes()).toEqual([]);

  salvo.sessoes[0].contaId = 'conta-que-saiu';
  await fs.writeFile(arquivoCache, JSON.stringify(salvo));
  const d = novo();
  await d.carregarCache();
  expect(d.sessoes()).toEqual([]);
});

test('pasta de conta que não existe não dá erro', async () => {
  const { base } = await preparar();
  const i = new IndiceSessoes({ contas: () => [conta('fantasma', path.join(base, 'nao-existe'))], arquivoCache: null });
  const r = await i.atualizar();
  expect(r.mudou).toBe(false);
  expect(i.sessoes()).toEqual([]);
  expect(i.progresso()).toEqual({ total: 0, lidos: 0, concluida: true });
});

test('lê primeiro os arquivos mexidos por último', async () => {
  const { contas, novo } = await preparar();
  await escreverSessao(contas[0]!.pasta, { id: UUID_A, linhas: [sessaoSintetica({ id: UUID_A }).usuario('velha')], mtime: new Date('2026-01-01T00:00:00Z') });
  await escreverSessao(contas[0]!.pasta, { id: UUID_B, linhas: [sessaoSintetica({ id: UUID_B }).usuario('nova')], mtime: new Date('2026-11-01T00:00:00Z') });
  const ordem: string[] = [];
  const i = novo();
  i.aoLerArquivo = (r) => ordem.push(r.sessionId);
  await i.atualizar();
  expect(ordem).toEqual([UUID_B, UUID_A]);
});
