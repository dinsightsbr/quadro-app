// As rotas das abas da conversa: a leitura das abas (JSON) e os bytes de um artefato, que é conteúdo feito pelo modelo
// e sai com a política própria (sandbox, sem rede), só para o quadro desta máquina. Os caminhos, os links e os tetos
// ficam em `servidor/abas/abas.test.ts`.

import type http from 'node:http';
import { afterEach, expect, test, vi } from 'vitest';
import { cspDoArtefato } from './abas/arquivo.ts';
import { ErroApp, type App } from './app.ts';
import { lerConfig } from './config.ts';
import { POLITICA_CSP } from './csp.ts';
import { criarServidorHttp, escutar, rotasDaTabela } from './http.ts';
import { entradaAberta } from '../testes/entrada.ts';

const ABAS_VAZIAS = { decisoes: { doClaude: [], doDono: [] }, artefatos: [] };
const ID = '11111111-1111-4111-8111-111111111111';
let servidor: http.Server | null = null;
afterEach(async () => {
  servidor?.closeAllConnections();
  await new Promise((ok) => (servidor ? servidor.close(ok) : ok(null)));
  servidor = null;
});

async function subir() {
  const app = {
    abasDaConversa: vi.fn(async (id: string) => (id === ID ? ABAS_VAZIAS : null)),
    artefato: vi.fn(async (_id: string, caminho: string) => {
      if (caminho === 'docs/tela.html') return { tipo: 'html', mime: 'text/html; charset=utf-8', dados: Buffer.from('<script>fetch("/api/quadro")</script><h1>Agendar</h1>') };
      if (caminho === 'manual.pdf') return { tipo: 'pdf', mime: 'application/pdf', dados: Buffer.from('%PDF-1.7') };
      throw new ErroApp(404, 'Este arquivo não é um artefato desta conversa.');
    }),
    aoMudar: () => () => {},
  };
  servidor = criarServidorHttp(app as unknown as App, lerConfig({ QUADRO_SIMULAR: '1' }, '/tmp'), { entrada: entradaAberta });
  const { port } = await escutar(servidor, 0);
  return { app, base: `http://127.0.0.1:${port}/api` };
}

test('a leitura das abas responde em JSON, e o assunto que não existe dá 404', async () => {
  const { base } = await subir();
  const r = await fetch(`${base}/assuntos/${ID}/abas`);
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual(ABAS_VAZIAS);
  expect((await fetch(`${base}/assuntos/22222222-2222-4222-8222-222222222222/abas`)).status).toBe(404);
});

test('o artefato sai com a política dele no lugar da do Quadro: sandbox, sem rede, nosniff e sem cache', async () => {
  const { app, base } = await subir();
  const r = await fetch(`${base}/assuntos/${ID}/artefato?c=${encodeURIComponent('docs/tela.html')}`);
  expect(r.status).toBe(200);
  expect(app.artefato).toHaveBeenCalledWith(ID, 'docs/tela.html');
  expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8');
  const csp = r.headers.get('content-security-policy')!;
  expect(csp).toBe(cspDoArtefato('html'));
  // Uma política só, e não a do Quadro (que deixaria o documento ler a API pela mesma origem).
  expect(csp).not.toBe(POLITICA_CSP);
  expect(csp.startsWith('sandbox; ')).toBe(true);
  expect(csp).toContain("default-src 'none'");
  expect(csp).not.toMatch(/script-src|connect-src|allow-/);
  expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  expect(r.headers.get('referrer-policy')).toBe('no-referrer');
  expect(r.headers.get('cache-control')).toBe('no-store');
  expect(r.headers.get('set-cookie')).toBeNull();
  expect(await r.text()).toContain('<h1>Agendar</h1>');

  const pdf = await fetch(`${base}/assuntos/${ID}/artefato?c=manual.pdf`);
  expect(pdf.headers.get('content-type')).toBe('application/pdf');
  expect(pdf.headers.get('content-security-policy')).toBe(cspDoArtefato('pdf'));
  expect(pdf.headers.get('x-content-type-options')).toBe('nosniff');
});

test('sem o caminho, com caminho que a conversa não listou ou com outro método, nada sai', async () => {
  const { app, base } = await subir();
  expect((await fetch(`${base}/assuntos/${ID}/artefato`)).status).toBe(400);
  expect(app.artefato).not.toHaveBeenCalled();
  const fora = await fetch(`${base}/assuntos/${ID}/artefato?c=${encodeURIComponent('../../.ssh/id_rsa')}`);
  expect(fora.status).toBe(404);
  // O erro é JSON, com a política de sempre: nada do arquivo, nem o caminho de volta.
  expect(fora.headers.get('content-type')).toContain('application/json');
  expect(await fora.text()).not.toContain('id_rsa');
  expect((await fetch(`${base}/assuntos/${ID}/artefato?c=docs/tela.html`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(404);
});

test('a rota dos bytes é só do quadro desta máquina: para o par ela não existe', () => {
  const caminho = `/assuntos/${ID}/artefato`;
  const rota = rotasDaTabela().find((r) => r.metodo === 'GET' && r.re.test(caminho));
  expect(rota?.local).toBe(true);
  // A leitura das abas (JSON) vale também pelo par, como o fio.
  expect(rotasDaTabela().find((r) => r.metodo === 'GET' && r.re.test(`/assuntos/${ID}/abas`))?.local).toBe(false);
});

test('a página do Quadro só ganhou o frame-src do próprio servidor: o resto da política não afrouxou', () => {
  const diretivas = new Map(POLITICA_CSP.split('; ').map((d) => [d.split(' ')[0]!, d.split(' ').slice(1).join(' ')]));
  expect(diretivas.get('frame-src')).toBe("'self'");
  expect(diretivas.get('script-src')).toBe("'self'");
  expect(diretivas.get('style-src')).toBe("'self'");
  expect(diretivas.get('connect-src')).toBe("'self'");
  expect(diretivas.get('frame-ancestors')).toBe("'none'");
  expect(diretivas.get('object-src')).toBe("'none'");
  expect(POLITICA_CSP).not.toMatch(/unsafe-inline|unsafe-eval|https?:|\*/);
});
