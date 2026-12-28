// O comando de um bloco de código ("Rodar no terminal"): o que vai para a linha do shell e o que fica só com
// "Copiar". O texto é do modelo: nada com quebra de linha ou caractere de controle é escrito.

import { expect, test } from 'vitest';
import { comandoDoBloco, ehBlocoDeShell, MAX_COMANDO, recusaDoComando } from './comandoDoBloco.ts';

const cmd = (texto: string, lang: string | null = 'bash') => comandoDoBloco(texto, lang).comando;
const motivo = (texto: string, lang: string | null = 'bash') => comandoDoBloco(texto, lang).motivo;

test('só os blocos de shell valem: sh, bash, zsh, shell e console', () => {
  for (const lang of ['sh', 'bash', 'zsh', 'shell', 'console', 'Bash', ' sh ']) expect(ehBlocoDeShell(lang)).toBe(true);
  for (const lang of [null, undefined, '', 'ts', 'json', 'python', 'powershell', 'shellscript']) expect(ehBlocoDeShell(lang)).toBe(false);
  expect(motivo('npm test', 'ts')).toMatch(/Só blocos de shell/);
  expect(motivo('npm test', null)).toMatch(/Só blocos de shell/);
});

test('uma linha vira o comando, sem as bordas, as linhas vazias, os comentários e o prompt de exemplo', () => {
  expect(cmd('npm run migrar -- --clinica 12 --so-horarios')).toBe('npm run migrar -- --clinica 12 --so-horarios');
  expect(cmd('\n  npm test  \n\n')).toBe('npm test');
  expect(cmd('# instala as dependências\nnpm ci\n')).toBe('npm ci');
  expect(cmd('$ npm test')).toBe('npm test');
  expect(cmd('% npm test', 'zsh')).toBe('npm test');
  // A variável no começo não é prompt: não há espaço depois do cifrão.
  expect(cmd('$EDITOR notas.md')).toBe('$EDITOR notas.md');
  expect(cmd('npm test\r\n')).toBe('npm test');
});

test('o comentário no fim da linha sai (no zsh interativo ele viraria argumento); o # que não começa palavra fica', () => {
  expect(cmd('npm test # roda tudo')).toBe('npm test');
  expect(cmd('curl -s https://exemplo.invalid/#secao')).toBe('curl -s https://exemplo.invalid/#secao');
  expect(cmd('echo "# não é comentário" a#b')).toBe('echo "# não é comentário" a#b');
  expect(cmd("grep '# titulo' LEIAME.md # acha os títulos")).toBe("grep '# titulo' LEIAME.md");
  expect(cmd('echo a \\# b')).toBe('echo a \\# b');
});

test('a linha quebrada com barra no fim é juntada, como o shell faz', () => {
  expect(cmd('docker run \\\n  -p 80:80 \\\n  nginx')).toBe('docker run   -p 80:80   nginx');
  expect(cmd("curl -X POST \\\n  -H 'Content-Type: application/json' \\\n  -d '{\"a\": 1}' \\\n  https://exemplo.invalid")).toBe("curl -X POST   -H 'Content-Type: application/json'   -d '{\"a\": 1}'   https://exemplo.invalid");
  // Dentro de aspas duplas a barra também continua a linha.
  expect(cmd('echo "um \\\ndois"')).toBe('echo "um dois"');
  // A barra dobrada no fim é uma barra de verdade: a linha acaba ali, e são dois comandos.
  expect(motivo('echo a \\\\\necho b')).toMatch(/2 comandos/);
  // A barra no fim de um comentário não continua nada.
  expect(cmd('# explica \\\nnpm ci')).toBe('npm ci');
});

test('mais de um comando, ou um comando que não cabe numa linha, fica só com "Copiar" e diz por quê', () => {
  expect(motivo('cd app\nnpm ci\nnpm test')).toMatch(/3 comandos.*só escreve um, sem Enter/);
  expect(motivo("echo 'um\ndois'")).toMatch(/quebra de linha dentro de aspas/);
  expect(motivo('echo "um\ndois"')).toMatch(/quebra de linha dentro de aspas/);
  expect(motivo('cat <<EOF\nnome: x\nEOF')).toMatch(/não cabe numa linha/);
  expect(motivo('# só um comentário\n\n')).toMatch(/não tem comando/);
  expect(motivo('')).toMatch(/não tem comando/);
});

test('com substituição de comando, crase, heredoc ou $\'…\', o texto vai como está, e só se for uma linha', () => {
  expect(cmd('echo "$(git rev-parse --short HEAD) # não corta"')).toBe('echo "$(git rev-parse --short HEAD) # não corta"');
  expect(cmd('# a versão\necho `node -v`')).toBe('echo `node -v`');
  expect(cmd("printf $'a\\tb'")).toBe("printf $'a\\tb'");
  expect(motivo('x=$(pwd)\necho $x')).toMatch(/não cabe numa linha/);
});

test('console: com prompt, só as linhas de comando valem (a saída sai); sem prompt, é um bloco de shell comum', () => {
  expect(cmd('$ npm test\n\n> quadro@1.0.0 test\n> vitest run\n\n Tests  412 passed', 'console')).toBe('npm test');
  expect(cmd('$ docker run \\\n>   -p 80:80 \\\n>   nginx\nabc123', 'console')).toBe('docker run   -p 80:80   nginx');
  expect(motivo('$ npm ci\nadded 10 packages\n$ npm test', 'console')).toMatch(/2 comandos/);
  expect(cmd('npm test', 'console')).toBe('npm test');
});

test('o que não pode ir para o terminal: quebra de linha, Tab, Esc, controles de 8 bits, marcas de direção e texto grande demais', () => {
  expect(recusaDoComando('npm test')).toBeNull();
  expect(recusaDoComando('echo "olá, ação" 🙂 | grep -c á')).toBeNull();
  for (const ruim of ['', '   ', 'a\nb', 'a\rb', 'a\tb', 'a\u001b[2Jb', 'a\u0003', 'a\u007fb', 'a\u009b31mb', 'a\u{2028}b', 'a\u{202e}b', 'a\u{2066}b', 'a\u{200b}b', 'x'.repeat(MAX_COMANDO + 1)]) {
    expect(recusaDoComando(ruim), JSON.stringify(ruim.slice(0, 12))).toBeTruthy();
  }
  for (const naoTexto of [null, undefined, 7, ['npm test'], { comando: 'x' }]) expect(recusaDoComando(naoTexto)).toBeTruthy();
  expect(recusaDoComando('x'.repeat(MAX_COMANDO))).toBeNull();
  // No bloco, o Tab no meio da linha recusa (no shell, ele completaria); nas bordas, sai com os espaços.
  expect(motivo('npm\ttest')).toMatch(/caractere de controle/);
  expect(cmd('\tnpm test\t')).toBe('npm test');
  expect(motivo(`echo ${'x'.repeat(MAX_COMANDO)}`)).toMatch(/passa de 4\.000 caracteres/);
});
