// O registro das contas API: `contas-api.json` e a pasta de configuração de cada conta.

import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { ID_DE_CONTA_API, TETO_PADRAO_USD } from '../../compartilhado/contaApi.ts';
import { pastaTemp } from '../../testes/apoio.ts';
import { ContasApi, ErroContaApi, MAX_CONTAS_API, siglaDaContaApi } from './contasApi.ts';

async function abrir(base?: string) {
  const b = base ?? (await pastaTemp());
  const arquivo = path.join(b, 'contas-api.json');
  return { b, arquivo, contas: await ContasApi.abrir({ arquivo, pasta: path.join(b, 'contas-api'), agora: () => Date.parse('2026-12-10T15:00:00Z') }) };
}
const modo = async (p: string) => (await fs.lstat(p)).mode & 0o777;

test('criar: id com o prefixo, teto padrão de US$ 50, arquivo 0600 e a pasta de configuração vazia, 0700', async () => {
  const { b, arquivo, contas } = await abrir();
  const c = await contas.criar({ nome: '  API  pessoal ' });
  expect(ID_DE_CONTA_API.test(c.id)).toBe(true);
  expect(c).toMatchObject({ nome: 'API pessoal', tetoUsd: TETO_PADRAO_USD, criadaEm: '2026-12-10T15:00:00.000Z' });
  expect(await modo(arquivo)).toBe(0o600);
  const pasta = path.join(b, 'contas-api', c.id);
  expect(await modo(pasta)).toBe(0o700);
  expect(await fs.readdir(pasta)).toEqual([]);
  // Como o resto do servidor a vê: marcada `api`, com a pasta do Quadro, nunca a do app.
  expect(contas.contas()).toEqual([{ id: c.id, nome: 'API pessoal', sigla: expect.any(String), cor: 'api', pasta, app: false, api: true }]);
  // E sobrevive a reabrir.
  const deNovo = await abrir(b);
  expect(deNovo.contas.todas()).toEqual([c]);
  // O arquivo não tem campo de chave: a chave não mora aqui.
  expect(Object.keys((JSON.parse(await fs.readFile(arquivo, 'utf8')) as { contas: object[] }).contas[0]!).sort()).toEqual(['cor', 'criadaEm', 'id', 'nome', 'tetoUsd']);
});

test('o teto é obrigatório e conferido; o nome não se repete', async () => {
  const { contas } = await abrir();
  await contas.criar({ nome: 'Uma', tetoUsd: 20 });
  for (const tetoUsd of [0, -1, 20_000, 'cinquenta', Number.NaN]) await expect(contas.criar({ nome: 'Outra', tetoUsd })).rejects.toBeInstanceOf(ErroContaApi);
  await expect(contas.criar({ nome: 'uma' })).rejects.toThrow(/já há uma conta API chamada/);
  await expect(contas.criar({ nome: '' })).rejects.toBeInstanceOf(ErroContaApi);
  expect(contas.todas()).toHaveLength(1);
});

test('alterar o teto e o nome; remover tira do registro e só leva a pasta vazia', async () => {
  const { b, contas } = await abrir();
  const c = await contas.criar({ nome: 'Uma' });
  const d = await contas.criar({ nome: 'Duas' });
  expect(await contas.alterar(c.id, { tetoUsd: 120.5 })).toMatchObject({ nome: 'Uma', tetoUsd: 120.5 });
  await expect(contas.alterar(c.id, { tetoUsd: 0 })).rejects.toBeInstanceOf(ErroContaApi);
  await expect(contas.alterar(c.id, { nome: 'Duas' })).rejects.toThrow(/já há/);
  await expect(contas.alterar('api-naoexiste', { tetoUsd: 5 })).rejects.toThrow(/desconhecida/);
  // Uma conversa na pasta da conta: a pasta fica.
  await fs.mkdir(path.join(b, 'contas-api', d.id, 'projects'));
  await contas.remover(c.id);
  await contas.remover(d.id);
  expect(contas.todas()).toEqual([]);
  expect(await fs.readdir(path.join(b, 'contas-api'))).toEqual([d.id]);
});

test('no máximo 8 contas API por máquina', async () => {
  const { contas } = await abrir();
  for (let n = 0; n < MAX_CONTAS_API; n += 1) await contas.criar({ nome: `Conta ${n}` });
  await expect(contas.criar({ nome: 'Demais' })).rejects.toThrow(/limite/);
});

test('arquivo ilegível: nenhuma conta é carregada, o aviso diz por quê e nada é gravado por cima', async () => {
  const b = await pastaTemp();
  await fs.writeFile(path.join(b, 'contas-api.json'), '{ isto não é json', { mode: 0o600 });
  const { arquivo, contas } = await abrir(b);
  expect(contas.todas()).toEqual([]);
  expect(contas.aviso()).toContain('não é o JSON das contas API');
  await expect(contas.criar({ nome: 'Nova' })).rejects.toBeInstanceOf(ErroContaApi);
  expect(await fs.readFile(arquivo, 'utf8')).toBe('{ isto não é json');
});

test('entrada estranha no arquivo é ignorada (id sem o prefixo, teto inválido)', async () => {
  const b = await pastaTemp();
  const entradas = [
    { id: 'A1', nome: 'Assinatura', tetoUsd: 50 },
    { id: 'api-0a0b0c0d', nome: 'Boa', tetoUsd: 30 },
    { id: 'api-0a0b0c0e', nome: 'Sem teto' },
    { id: 'api-../x', nome: 'Caminho', tetoUsd: 5 },
  ];
  await fs.writeFile(path.join(b, 'contas-api.json'), JSON.stringify({ contas: entradas }));
  const { contas } = await abrir(b);
  expect(contas.todas().map((c) => c.id)).toEqual(['api-0a0b0c0d']);
});

test('a sigla não repete a do app: o "API" da frente do nome fica de fora', () => {
  expect(siglaDaContaApi('API pessoal')).toBe('Pe');
  expect(siglaDaContaApi('API do time')).toBe('Ti');
  expect(siglaDaContaApi('api-Loja')).toBe('Lo');
  expect(siglaDaContaApi('API')).toBe('API');
  expect(siglaDaContaApi('Console')).toBe('Co');
});
