// As contas e o uso na aplicação: uma máquina sem iSessions, com o contas.json do Quadro e o uso.jsonl do evento
// oficial. As contas vêm na ordem do cadastro (nenhuma é escolhida nem sugerida), com o uso lido de cada uma.

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { criarApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { rodar } from './exec.ts';

const AGORA = Date.parse('2026-12-01T17:10:00Z');
const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.parar();
});

async function maquina(o: { uso?: boolean } = {}) {
  const base = await pastaTemp();
  const dados = path.join(base, 'dados');
  await fs.mkdir(dados, { recursive: true });
  const contas = ['trabalho', 'pessoal', 'extra'].map((id) => ({ id, nome: id[0]!.toUpperCase() + id.slice(1), pasta: path.join(base, `conta-${id}`) }));
  for (const c of contas) await fs.mkdir(path.join(c.pasta, 'projects'), { recursive: true });
  const arquivoContas = path.join(base, 'contas.json');
  await fs.writeFile(arquivoContas, JSON.stringify({ contas }));
  if (o.uso !== false) {
    const linha = (id: string, h5: number, semana: number) =>
      JSON.stringify({ accountId: id, fetchedAt: new Date(AGORA - 2 * 60_000).toISOString(), windows: [{ id: '5h', utilization: h5, resetsAt: new Date(AGORA + 3600_000).toISOString() }, { id: '7d', utilization: semana, resetsAt: new Date(AGORA + 72 * 3600_000).toISOString() }] });
    await fs.writeFile(path.join(dados, 'uso.jsonl'), `${linha('trabalho', 100, 30)}\n${linha('pessoal', 5, 20)}\n`);
  }
  const cfg = lerConfig({ QUADRO_SIMULAR: '1', QUADRO_ISESSIONS: path.join(base, 'sem-isessions'), QUADRO_DADOS: dados, QUADRO_CONTAS: arquivoContas, QUADRO_REGISTRO_APP: '0' }, base, 'linux', 'servidor');
  const app = await criarApp(cfg, { rodar, home: base, agora: () => AGORA, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } });
  apps.push(app);
  await app.ciclo();
  return app;
}

test('sem iSessions, o uso vem do uso.jsonl do Quadro, com a hora em que cada janela zera; as contas ficam na ordem do cadastro', async () => {
  const app = await maquina();
  const contas = app.quadro({ headless: true, dias: null }).contas;
  expect(contas.map((c) => c.id)).toEqual(['padrao', 'trabalho', 'pessoal', 'extra']);
  expect(contas[1]!.uso).toMatchObject({ h5: 100, semana: 30, h5ZeraEm: new Date(AGORA + 3600_000).toISOString() });
  expect(contas[2]!.uso).toMatchObject({ h5: 5, semana: 20 });
  // A conta sem leitura não inventa uso, mas há fonte nesta máquina.
  expect(contas[3]!.uso).toMatchObject({ h5: null, semana: null, semDados: false });
  // "Novo assunto": a ordem é a mesma, com a conta no limite na frente; quem escolhe é a pessoa.
  const opcoes = app.opcoesNovoAssunto().contas;
  expect(opcoes.map((c) => c.id)).toEqual(['padrao', 'trabalho', 'pessoal', 'extra']);
});

test('sem nenhuma fonte de uso, as contas ficam "sem dados", sem inventar folga', async () => {
  const app = await maquina({ uso: false });
  for (const c of app.quadro({ headless: true, dias: null }).contas) expect(c.uso).toMatchObject({ h5: null, semana: null, semDados: true });
});
