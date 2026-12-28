// Onde está o `claude` desta máquina. O comando que outra máquina roda aqui por `ssh` (sem shell de login) tem
// o PATH do sshd, sem o `~/.local/bin` em que o instalador do Claude Code põe o binário: por isso a máquina do
// assunto devolve o caminho absoluto dele, e não só o nome.

import fs from 'node:fs/promises';
import path from 'node:path';

async function executavel(arquivo: string): Promise<boolean> {
  try {
    if (!(await fs.stat(arquivo)).isFile()) return false;
    await fs.access(arquivo, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * O caminho absoluto do `claude` desta máquina, ou null se não achou ("não sei" não vira um nome solto no comando).
 * `configurado` é o `QUADRO_CLAUDE` (ou `claude`): com caminho absoluto, vale só ele. Com um nome simples, a busca é,
 * nesta ordem: `~/.local/bin` (onde o instalador põe, e que costuma vir na frente no PATH da pessoa), o PATH do
 * servidor e os outros lugares de instalação conhecidos. O link não é resolvido: é ele que continua valendo quando
 * o Claude Code se atualiza.
 */
export async function acharClaude(o: { configurado: string; path: string | undefined; home: string }): Promise<string | null> {
  const nome = o.configurado || 'claude';
  if (path.isAbsolute(nome)) return (await executavel(nome)) ? nome : null;
  if (nome.includes('/')) return null;
  const pastas = [
    path.join(o.home, '.local', 'bin'),
    ...(o.path ?? '').split(':').filter((p) => path.isAbsolute(p)),
    path.join(o.home, '.claude', 'local'),
    '/usr/local/bin',
    '/opt/homebrew/bin',
  ];
  for (const pasta of pastas) {
    const candidato = path.join(pasta, nome);
    if (await executavel(candidato)) return candidato;
  }
  return null;
}
