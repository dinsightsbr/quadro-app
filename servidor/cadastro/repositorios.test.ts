// O clone de um repositório na máquina que recebe um assunto, pelo `gh repo clone` (o login dela). O `gh` é de mentira (um
// `Rodar` que anota e cria a pasta com `git init`), numa pasta de casa temporária. Clone que existe com o origin certo
// fica; com outro origin, não é tocado; em simulação nada roda.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Rodar } from '../exec.ts';
import { rodar as rodarDeVerdade } from '../exec.ts';
import { clonarUm, estadoDoRepositorio, lugarDoClone } from './repositorios.ts';

let home: string;
beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'q-cadastro-'));
});
afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true });
});

function git(pasta: string, origin: string) {
  execFileSync('git', ['init', '-q', pasta]);
  execFileSync('git', ['-C', pasta, 'remote', 'add', 'origin', origin]);
}

/** O `gh` de mentira: `gh repo clone <repo> <pasta>` cria a pasta como um clone com o origin do GitHub. O git é de verdade. */
function ghFalso(falhar: string[] = []) {
  const clones: string[][] = [];
  const rodar: Rodar = async (cmd, args, o) => {
    if (cmd === 'gh') {
      clones.push(args);
      const [, , repo, pasta] = args;
      if (falhar.includes(repo!)) return { codigo: 1, saida: '', erro: 'GraphQL: Could not resolve to a Repository\nmais uma linha' };
      git(pasta!, `https://github.com/${repo}.git`);
      return { codigo: 0, saida: '', erro: '' };
    }
    return rodarDeVerdade(cmd, args, o);
  };
  return { rodar, clones };
}

test('o lugar do clone: a pasta sai do nome, sempre dentro da pasta dos clones; o que não é dono/nome não serve', () => {
  expect(lugarDoClone(' exemplo/loja ')).toEqual({ caminho: '~/Code/loja', repo: 'exemplo/loja' });
  for (const ruim of ['', 'loja', 'exemplo/', '/loja', 'exemplo/..', 'exemplo/.', '../loja', 'exemplo/loja/../..', '-x/loja', 'exemplo/-loja', 'exemplo/lo ja', 'https://github.com/exemplo/loja', 'local:/tmp/loja', 'exemplo/lo\nja']) {
    expect(lugarDoClone(ruim), ruim).toBeNull();
  }
});

test('o estado: clonado (origin certo, https ou ssh), falta, outro origin; só lê', async () => {
  git(path.join(home, 'Code', 'um'), 'git@github.com:dono/um.git');
  git(path.join(home, 'Code', 'dois'), 'https://github.com/outro/dois.git');
  const { rodar, clones } = ghFalso();
  const estado = async (chave: string) => (await estadoDoRepositorio({ rodar, git: 'git', home }, lugarDoClone(chave)!)).estado;
  expect([await estado('dono/um'), await estado('dono/dois'), await estado('dono/tres')]).toEqual(['clonado', 'outro', 'falta']);
  expect(clones).toEqual([]);
});

test('clonar um: pelo gh repo clone e sem shell, na pasta dos clones; já clonado, não roda de novo', async () => {
  const { rodar, clones } = ghFalso();
  const d = { rodar, git: 'git', gh: 'gh', home, simular: false };
  const r = await clonarUm(d, lugarDoClone('dono/extra-um')!);
  expect(clones).toEqual([['repo', 'clone', 'dono/extra-um', path.join(home, 'Code', 'extra-um')]]);
  expect(r).toMatchObject({ ok: true, simulado: false, item: { estado: 'clonado', caminho: '~/Code/extra-um' } });
  expect(r.mensagem).toMatch(/dono\/extra-um clonado em ~\/Code\/extra-um/);
  const de_novo = await clonarUm(d, lugarDoClone('dono/extra-um')!);
  expect(clones).toHaveLength(1);
  expect(de_novo).toMatchObject({ ok: true, item: { estado: 'clonado' } });
  expect(de_novo.mensagem).toMatch(/já está/);
});

test('clonar um: a pasta com outro origin não é tocada, e o erro diz isso', async () => {
  git(path.join(home, 'Code', 'ajustes'), 'https://github.com/outro/ajustes.git');
  const { rodar, clones } = ghFalso();
  const r = await clonarUm({ rodar, git: 'git', gh: 'gh', home, simular: false }, lugarDoClone('dono/ajustes')!);
  expect(clones).toEqual([]);
  expect(r).toMatchObject({ ok: false, item: { estado: 'outro' } });
  expect(r.mensagem).toMatch(/~\/Code\/ajustes já existe com outro origin/);
});

test.each([
  ['gh sem login', { codigo: 4, saida: '', erro: 'To get started with GitHub CLI, please run:  gh auth login' }, /o gh dessa máquina está sem login/],
  ['sem rede', { codigo: 1, saida: '', erro: 'error connecting to api.github.com\ncheck your internet connection' }, /sem rede/],
  ['sem rede (git)', { codigo: 128, saida: '', erro: "fatal: unable to access 'https://github.com/x/y/': Could not resolve host: github.com" }, /sem rede/],
  ['repositório sem acesso', { codigo: 1, saida: '', erro: 'GraphQL: Could not resolve to a Repository with the name' }, /não existe ou o login do gh de lá não tem acesso/],
  ['gh ausente', { codigo: 127, saida: '', erro: 'spawn gh ENOENT' }, /o gh não está instalado/],
  ['passou do prazo', { codigo: 124, saida: '', erro: 'killed' }, /passou do prazo/],
  ['outro erro', { codigo: 1, saida: '', erro: 'algo estranho\nsegunda' }, /gh repo clone falhou: algo estranho\.?$/],
])('clonar um: %s vira erro em português, e a pasta não é criada', async (_, resposta, texto) => {
  const rodar: Rodar = async (cmd, args, o) => (cmd === 'gh' ? resposta : rodarDeVerdade(cmd, args, o));
  const r = await clonarUm({ rodar, git: 'git', gh: 'gh', home, simular: false }, lugarDoClone('Org/loja')!);
  expect(r.ok).toBe(false);
  expect(r.item?.estado).toBe('erro');
  expect(r.mensagem).toMatch(texto);
  expect(r.item?.texto).toMatch(texto);
});

test('clonar um em simulação só descreve: nenhum gh roda e nenhuma pasta é criada', async () => {
  const { rodar, clones } = ghFalso();
  const r = await clonarUm({ rodar, git: 'git', gh: 'gh', home, simular: true }, lugarDoClone('Org/loja')!);
  expect(r).toMatchObject({ ok: true, simulado: true, item: { estado: 'falta' } });
  expect(r.passos).toEqual([`gh repo clone Org/loja ${path.join(home, 'Code', 'loja')}`]);
  expect(clones).toEqual([]);
  expect(await fs.readdir(home)).toEqual([]);
});
