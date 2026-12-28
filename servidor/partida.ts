// O que a partida confere antes de subir: a interface montada e as ferramentas no PATH. Uma linha por falta, com o que
// deixa de funcionar. Só a interface impede a partida (em simular, nem ela: no desenvolvimento quem a serve é o Vite).

import fs from 'node:fs/promises';
import path from 'node:path';
import type { Config } from './config.ts';

/** O comando está no PATH (ou é um caminho que existe e é executável)? */
async function noPath(comando: string, pathDoAmbiente: string | undefined): Promise<boolean> {
  const candidatos = comando.includes('/') ? [comando] : (pathDoAmbiente ?? '').split(path.delimiter).filter(Boolean).map((p) => path.join(p, comando));
  for (const c of candidatos) {
    if (await fs.access(c, fs.constants.X_OK).then(() => true, () => false)) return true;
  }
  return false;
}

export async function conferirPartida(cfg: Pick<Config, 'pastaWeb' | 'simular' | 'bin'>, env: NodeJS.ProcessEnv): Promise<{ avisos: string[]; impede: boolean }> {
  const avisos: string[] = [];
  const semInterface = !(await fs.stat(path.join(cfg.pastaWeb, 'index.html')).then((i) => i.isFile(), () => false));
  if (semInterface) avisos.push('A interface ainda não foi montada. Rode: npm run build');
  const ferramentas: [nome: string, comando: string, semEla: string][] = [
    ['git', cfg.bin.git, 'o Quadro não cria branch nem worktree, e os assuntos novos rodam direto na pasta'],
    ['gh', cfg.bin.gh, 'issues, PRs e CI não aparecem (opcional: https://cli.github.com, depois gh auth login)'],
    ['python3', cfg.bin.python, 'os terminais dentro do Quadro não abrem (opcional)'],
  ];
  for (const [nome, comando, semEla] of ferramentas) {
    if (!(await noPath(comando, env.PATH))) avisos.push(`Não achei ${nome} no PATH: ${semEla}.`);
  }
  return { avisos, impede: semInterface && !cfg.simular };
}
