// @vitest-environment jsdom
// O link que vem de fora (da conversa, do GitHub, de outra máquina) e aponta para o próprio Quadro não vira link clicável.

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vitest';
import { Markdown } from '../leitura/Markdown.tsx';
import { LinkDeFora, podeVirarLink } from './LinkDeFora.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAGINA = { host: '127.0.0.1:4327', port: '4327', protocol: 'http:' };

test('o próprio Quadro, por qualquer nome desta máquina, não é link; o resto do mundo e as outras portas são', () => {
  const doQuadro = ['127.0.0.1', 'localhost', 'LOCALHOST', 'localhost.', 'x.localhost', '127.1', '127.0.0.2', '2130706433', '0x7f.1', '0.0.0.0', '[::1]', '[::]', '[::ffff:127.0.0.1]', 'fulano:senha@127.0.0.1'];
  for (const host of doQuadro) for (const protocolo of ['http', 'https']) expect([host, podeVirarLink(`${protocolo}://${host}:4327/api/m/servidor/pagina`, PAGINA)]).toEqual([host, false]);
  const naoSaoLink = ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '/api/m/servidor/pagina', '//127.0.0.1:4327/api', 'http:/api/m/x', 'http:api/m/x', ' http://exemplo.com', 'http://', 'java\nscript:x', '', null, undefined, 7];
  for (const url of naoSaoLink) expect([url, podeVirarLink(url, PAGINA)]).toEqual([url, false]);
  for (const url of ['https://github.com/exemplo/loja/pull/1', 'http://localhost:3000/', 'http://127.0.0.1:43270/', 'mailto:voce@exemplo.com', 'https://exemplo.com:4327/', 'https://127.0.0.1.exemplo.com:4327/']) expect([url, podeVirarLink(url, PAGINA)]).toEqual([url, true]);
  // Sem porta no endereço da página: vale a do protocolo.
  expect(podeVirarLink('http://localhost/api', { host: '127.0.0.1', port: '', protocol: 'http:' })).toBe(false);
});

async function desenhar(o: React.ReactNode): Promise<HTMLElement> {
  const div = document.createElement('div');
  const raiz = createRoot(div);
  await act(async () => raiz.render(o));
  return div;
}

test('na conversa e nas telas, o endereço do Quadro fica como texto; o de fora abre noutra aba', async () => {
  const md = await desenhar(<Markdown texto={`Veja [o relatório](${location.origin}/api/m/servidor/pagina), ${location.origin}/api/x e [o PR](https://github.com/exemplo/loja/pull/1)`} />);
  expect([...md.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.target, a.rel])).toEqual([['https://github.com/exemplo/loja/pull/1', '_blank', 'noreferrer noopener']]);
  expect(md.textContent).toContain('o relatório');
  const pr = await desenhar(<LinkDeFora className="ci-ref" title="PR" href={`${location.origin}/api/m/servidor/pagina`}>#12</LinkDeFora>);
  expect(pr.innerHTML).toBe('<span class="ci-ref" title="PR">#12</span>');
});
