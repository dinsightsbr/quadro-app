// Apoio dos testes das ações de terminal: roda num /bin/sh de verdade a linha que o Quadro mandaria para a janela
// do Terminal, para conferir que nada escapa das aspas. Nenhum `ssh` e nenhum `claude` de verdade rodam: o `ssh` é
// uma função do próprio shell (e o PATH fica vazio, então o binário de verdade nem seria achado) e o `claude` é um
// script de mentira numa pasta temporária. Os dois só devolvem o que receberam.

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

type Saida = { codigo: number; saida: string; erro: string };

function sh(script: string, cwd: string): Promise<Saida> {
  return new Promise((resolve) => {
    execFile('/bin/sh', ['-c', script], { cwd, env: { PATH: '/nao-existe' }, timeout: 10_000, encoding: 'utf8' }, (falha, saida, erro) => {
      resolve({ codigo: falha ? (typeof falha.code === 'number' ? falha.code : 1) : 0, saida, erro });
    });
  });
}

const partes = (saida: string): string[] => saida.split('\0').slice(0, -1);

/**
 * A linha que iria para a janela do Terminal, interpretada por um shell de verdade com um `ssh` que só devolve os
 * argumentos que recebeu. `cwd` é onde a linha roda (uma pasta temporária: se algo escapar das aspas, é nela que
 * aparece).
 */
export async function argumentosDoSsh(linha: string, cwd: string): Promise<string[]> {
  if (!/^ssh /.test(linha)) throw new Error('a linha não começa com "ssh ": o teste não roda nada que não seja o ssh de mentira');
  const r = await sh(`ssh() { printf '%s\\0' "$@"; }\n${linha}`, cwd);
  if (r.codigo !== 0) throw new Error(`o shell recusou a linha: ${r.erro}`);
  return partes(r.saida);
}

/** Um `claude` de mentira (script sh, executável) que só devolve a pasta em que rodou, a conta e os argumentos. */
export async function claudeFalso(arquivo: string): Promise<string> {
  await fs.mkdir(path.dirname(arquivo), { recursive: true });
  await fs.writeFile(arquivo, `#!/bin/sh\nprintf '%s\\0' "$PWD" "\${CLAUDE_CONFIG_DIR-sem conta}" "$@"\n`, { mode: 0o755 });
  return arquivo;
}

/**
 * O comando "de lá" (o que o ssh entregaria ao shell da outra máquina), interpretado por um shell de verdade. O
 * `claude` do comando tem de ser um `claudeFalso`: devolve a pasta, a conta e os argumentos com que ele foi chamado.
 */
export async function rodarLa(comando: string, cwd: string): Promise<{ pasta: string; conta: string; args: string[] }> {
  const r = await sh(comando, cwd);
  if (r.codigo !== 0) throw new Error(`o shell de lá recusou o comando: ${r.erro}`);
  const [pasta, conta, ...args] = partes(r.saida);
  return { pasta: pasta ?? '', conta: conta ?? '', args };
}
