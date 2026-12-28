// O que o código da página não pode fazer por conta própria: varre `web/src`, fora os testes, e diz o arquivo que fugiu.

import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';

const RAIZ = path.join(import.meta.dirname, '..', 'web', 'src');

/** Os arquivos da página em que o texto casa, com o caminho a partir de `web/src`. */
async function arquivosCom(re: RegExp): Promise<string[]> {
  const achados: string[] = [];
  for (const nome of await fs.readdir(RAIZ, { recursive: true })) {
    if (!/\.tsx?$/.test(nome) || /\.test\.tsx?$/.test(nome) || nome.startsWith(`testes${path.sep}`)) continue;
    if (re.test(await fs.readFile(path.join(RAIZ, nome), 'utf8'))) achados.push(nome.split(path.sep).join('/'));
  }
  return achados.sort();
}

test('nenhum pedido à rede por fora do pedirApi: o segredo da sessão vai em todos, e o EventSource não o mandaria', async () => {
  expect(await arquivosCom(/\bfetch\s*\(/)).toEqual(['comum/pedirApi.ts']);
  expect(await arquivosCom(/new EventSource|XMLHttpRequest|sendBeacon|new WebSocket|(?:globalThis|window|self)\.fetch|=\s*fetch\b/)).toEqual([]);
  // Os bytes que o navegador abre por endereço passam pelo bilhete: nenhum `src` nem `href` montado com o caminho da rota.
  expect(await arquivosCom(/<(?:img|iframe)\b/)).toEqual(['comum/bytes.tsx']);
  expect(await arquivosCom(/(?:src|href)=\{(?:url|item\.url|onde|api\.url)/)).toEqual(['comum/bytes.tsx']);
});

test('nenhuma tela desenha link para outra aba por fora do LinkDeFora', async () => {
  // O dos artefatos é o endereço dos bytes deste servidor, montado pela própria tela.
  expect(await arquivosCom(/target=|window\.open|location\.(?:href|assign|replace)\b\s*[=(]/)).toEqual(['comum/LinkDeFora.tsx', 'painel/ArtefatosDaConversa.tsx']);
});
