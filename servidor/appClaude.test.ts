// O registro de conversas do app do Claude, lido de uma pasta temporária com arquivos sintéticos.
// Nenhum teste chega perto da pasta de verdade do app.

import fs from 'node:fs/promises';
import path from 'node:path';
import { inspect } from 'node:util';
import { expect, test } from 'vitest';
import { pastaTemp, UUID_A, UUID_B, UUID_C } from '../testes/apoio.ts';
import { RegistroDoApp } from './appClaude.ts';

const CONTEUDO = 'SEGREDO-DA-CONVERSA';
let relogio = Date.parse('2026-11-20T12:00:00.000Z');

/** Grava `<pasta>/<grupo>/<grupo>/local_<conversa>.json`, como o app, e devolve o caminho. Cada gravação ganha uma data nova. */
async function gravar(pasta: string, conversa: string, o: { cli?: string | null; arquivada?: unknown; bruto?: string; grupo?: string } = {}): Promise<string> {
  const dir = path.join(pasta, o.grupo ?? 'grupo-1', o.grupo ?? 'grupo-1');
  await fs.mkdir(dir, { recursive: true });
  const arquivo = path.join(dir, `local_${conversa}.json`);
  const dados = {
    sessionId: `local_${conversa}`,
    ...(o.cli === null ? {} : { cliSessionId: o.cli ?? conversa }),
    ...(o.arquivada === undefined ? {} : { isArchived: o.arquivada }),
    // O arquivo de verdade tem título, resumos e pedaços de prompt: nada disso pode sair dele.
    title: CONTEUDO,
    lastTurnReport: CONTEUDO,
    spawnedFrom: { sessionId: 'local_outra', cliSessionId: UUID_C, isArchived: true },
  };
  await fs.writeFile(arquivo, o.bruto ?? JSON.stringify(dados));
  relogio += 60_000;
  await fs.utimes(arquivo, new Date(relogio), new Date(relogio));
  return arquivo;
}

async function lido(pasta: string | null, opcoes: { tamanhoMaximo?: number } = {}): Promise<RegistroDoApp> {
  const r = new RegistroDoApp({ pasta, ...opcoes });
  await r.atualizar();
  return r;
}

test('arquivada, aberta e sem registro: só a marcada como arquivada no app conta', async () => {
  const pasta = await pastaTemp();
  await gravar(pasta, 'conversa-1', { cli: UUID_A, arquivada: true });
  await gravar(pasta, 'conversa-2', { cli: UUID_B, arquivada: false, grupo: 'grupo-2' });
  const r = await lido(pasta);
  expect(r.arquivada(UUID_A)).toBe(true);
  expect(r.arquivada(UUID_B)).toBe(false);
  expect(r.arquivada('sessao-sem-registro')).toBe(false);
  // Os campos de dentro de outro objeto do arquivo não valem: só os do topo.
  expect(r.arquivada(UUID_C)).toBe(false);
});

test('do arquivo só ficam os dois ids e a marca: título, resumo e prompt não são guardados', async () => {
  const pasta = await pastaTemp();
  await gravar(pasta, 'conversa-1', { cli: UUID_A, arquivada: true });
  const r = await lido(pasta);
  expect(r.arquivada(UUID_A)).toBe(true);
  expect(inspect(r, { depth: 8, maxArrayLength: null, maxStringLength: null, showHidden: true })).not.toContain(CONTEUDO);
});

test('marca que não é o booleano true, id que não parece id e arquivo sem cliSessionId', async () => {
  const pasta = await pastaTemp();
  await gravar(pasta, 'sem-marca', { cli: UUID_A });
  await gravar(pasta, 'marca-texto', { cli: UUID_B, arquivada: 'true' });
  await gravar(pasta, 'id-estranho', { cli: `${CONTEUDO} com espaços`, arquivada: true });
  // Sem o id da sessão do Claude Code, vale o id da conversa no app.
  await gravar(pasta, 'so-o-do-app', { cli: null, arquivada: true });
  await gravar(pasta, 'lista', { bruto: '[{"cliSessionId":"x","isArchived":true}]' });
  const r = await lido(pasta);
  expect(r.arquivada(UUID_A)).toBe(false);
  expect(r.arquivada(UUID_B)).toBe(false);
  expect(r.arquivada(`${CONTEUDO} com espaços`)).toBe(false);
  expect(r.arquivada('local_so-o-do-app')).toBe(true);
  expect(r.arquivada('x')).toBe(false);
  expect(inspect(r, { depth: 8, maxStringLength: null })).not.toContain(CONTEUDO);
});

test('a mesma sessão em dois registros: aberta em qualquer um deles, não está arquivada', async () => {
  const pasta = await pastaTemp();
  await gravar(pasta, 'conversa-1', { cli: UUID_A, arquivada: true });
  const aberta = await gravar(pasta, 'conversa-2', { cli: UUID_A, arquivada: false, grupo: 'grupo-2' });
  const r = await lido(pasta);
  expect(r.arquivada(UUID_A)).toBe(false);
  await fs.rm(aberta);
  await r.atualizar();
  expect(r.arquivada(UUID_A)).toBe(true);
});

test('pasta ausente, pasta que é um arquivo e registro desligado: nenhuma conversa é arquivada, sem erro', async () => {
  const pasta = await pastaTemp();
  const ausente = await lido(path.join(pasta, 'nao-existe'));
  expect(ausente.arquivada(UUID_A)).toBe(false);
  expect(ausente.concluida()).toBe(true);
  await fs.writeFile(path.join(pasta, 'arquivo'), 'x');
  expect((await lido(path.join(pasta, 'arquivo'))).arquivada(UUID_A)).toBe(false);
  const desligado = new RegistroDoApp({ pasta: null });
  expect(desligado.concluida()).toBe(true);
  await desligado.atualizar();
  expect(desligado.arquivada(UUID_A)).toBe(false);
});

test('a primeira leitura só conta como concluída quando termina, e o resultado entra de uma vez', async () => {
  const pasta = await pastaTemp();
  await gravar(pasta, 'conversa-1', { cli: UUID_A, arquivada: true });
  const r = new RegistroDoApp({ pasta });
  expect(r.concluida()).toBe(false);
  const passada = r.atualizar();
  expect(r.atualizar()).toBe(passada); // chamadas simultâneas esperam a mesma passada
  expect(r.concluida()).toBe(false);
  expect(r.arquivada(UUID_A)).toBe(false);
  await passada;
  expect(r.concluida()).toBe(true);
  expect(r.arquivada(UUID_A)).toBe(true);
});

test('o cache não relê o que não mudou; o arquivo que muda é relido e o que some deixa de valer', async () => {
  const pasta = await pastaTemp();
  await gravar(pasta, 'conversa-1', { cli: UUID_A, arquivada: false });
  await gravar(pasta, 'conversa-2', { cli: UUID_B, arquivada: true });
  const r = await lido(pasta);
  expect(r.estatisticas.arquivosLidos).toBe(2);
  await r.atualizar();
  await r.atualizar();
  expect(r.estatisticas.arquivosLidos).toBe(2);

  // A pessoa arquivou a conversa 1 no app: só esse arquivo é relido.
  await gravar(pasta, 'conversa-1', { cli: UUID_A, arquivada: true });
  await r.atualizar();
  expect(r.estatisticas.arquivosLidos).toBe(3);
  expect(r.arquivada(UUID_A)).toBe(true);
  // E desarquivou.
  await gravar(pasta, 'conversa-1', { cli: UUID_A, arquivada: false });
  await r.atualizar();
  expect(r.arquivada(UUID_A)).toBe(false);

  await fs.rm(path.join(pasta, 'grupo-1', 'grupo-1', 'local_conversa-2.json'));
  await r.atualizar();
  expect(r.arquivada(UUID_B)).toBe(false);
  expect(r.estatisticas.arquivosLidos).toBe(4);
});

test('JSON inválido ou pela metade é ignorado: vale a última leitura boa, e ele não é relido até mudar de novo', async () => {
  const pasta = await pastaTemp();
  const bom = JSON.stringify({ sessionId: 'local_conversa-1', cliSessionId: UUID_A, isArchived: true, title: CONTEUDO });
  await gravar(pasta, 'conversa-1', { bruto: bom });
  await gravar(pasta, 'nunca-foi-bom', { bruto: '{"cliSessionId":"' });
  const r = await lido(pasta);
  expect(r.arquivada(UUID_A)).toBe(true);

  // O app regravando: o arquivo está pela metade.
  await gravar(pasta, 'conversa-1', { bruto: bom.slice(0, 40) });
  await r.atualizar();
  expect(r.arquivada(UUID_A)).toBe(true);
  const lidos = r.estatisticas.arquivosLidos;
  await r.atualizar();
  expect(r.estatisticas.arquivosLidos).toBe(lidos);

  // Terminou de regravar, agora desarquivada.
  await gravar(pasta, 'conversa-1', { bruto: bom.replace('true', 'false') });
  await r.atualizar();
  expect(r.arquivada(UUID_A)).toBe(false);
  expect(inspect(r, { depth: 8, maxStringLength: null })).not.toContain(CONTEUDO);
});

test('só entram os arquivos local_*.json dois níveis abaixo da pasta, sem seguir link', async () => {
  const pasta = await pastaTemp();
  const fora = await pastaTemp();
  const real = await gravar(pasta, 'conversa-1', { cli: UUID_A, arquivada: true });
  const dir = path.dirname(real);
  const registro = (id: string) => JSON.stringify({ sessionId: 'local_x', cliSessionId: id, isArchived: true });
  await fs.writeFile(path.join(dir, 'deleted_conversa-9'), registro('apagada'));
  await fs.writeFile(path.join(dir, 'scheduled-tasks.json'), registro('agendada'));
  await fs.writeFile(path.join(pasta, 'local_no-topo.json'), registro('no-topo'));
  await fs.mkdir(path.join(dir, 'fundo'));
  await fs.writeFile(path.join(dir, 'fundo', 'local_fundo.json'), registro('fundo'));
  // Link para um arquivo e para uma pasta de fora do registro.
  await fs.writeFile(path.join(fora, 'local_de-fora.json'), registro('de-fora'));
  await fs.symlink(path.join(fora, 'local_de-fora.json'), path.join(dir, 'local_link.json'));
  await fs.mkdir(path.join(fora, 'sub'));
  await fs.writeFile(path.join(fora, 'sub', 'local_pasta-de-fora.json'), registro('pasta-de-fora'));
  await fs.symlink(fora, path.join(pasta, 'grupo-link'));
  const r = await lido(pasta);
  expect(r.arquivada(UUID_A)).toBe(true);
  for (const id of ['apagada', 'agendada', 'no-topo', 'fundo', 'de-fora', 'pasta-de-fora']) expect(r.arquivada(id), id).toBe(false);
  expect(r.estatisticas.arquivosLidos).toBe(1);
});

test('arquivo grande demais não é lido: a conversa fica como não arquivada', async () => {
  const pasta = await pastaTemp();
  await gravar(pasta, 'conversa-1', { cli: UUID_A, arquivada: true });
  await gravar(pasta, 'conversa-2', { bruto: JSON.stringify({ cliSessionId: UUID_B, isArchived: true, title: 'x'.repeat(5000) }) });
  const r = await lido(pasta, { tamanhoMaximo: 2000 });
  expect(r.arquivada(UUID_A)).toBe(true);
  expect(r.arquivada(UUID_B)).toBe(false);
  expect(r.estatisticas.arquivosLidos).toBe(1);
});

test('a leitura cede a vez a cada arquivo: o laço de eventos anda durante a passada', async () => {
  const pasta = await pastaTemp();
  for (let n = 0; n < 25; n += 1) await gravar(pasta, `conversa-${n}`, { cli: `sessao-${n}`, arquivada: n % 2 === 0 });
  const r = new RegistroDoApp({ pasta });
  let voltas = 0;
  let rodando = true;
  const contar = () => {
    voltas += 1;
    if (rodando) setImmediate(contar);
  };
  setImmediate(contar);
  await r.atualizar();
  rodando = false;
  expect(r.estatisticas.arquivosLidos).toBe(25);
  expect(voltas).toBeGreaterThanOrEqual(25);
  expect(r.arquivada('sessao-0')).toBe(true);
  expect(r.arquivada('sessao-1')).toBe(false);
});
