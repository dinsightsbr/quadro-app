// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { guardarSegredo, pedirApi, pedirPagina } from './pedirApi.ts';

const SEGREDO = 'S'.repeat(43);
const pedidos: [string, unknown][] = [];
beforeEach(() => {
  localStorage.clear();
  guardarSegredo(null);
  pedidos.length = 0;
  vi.stubGlobal('fetch', async (url: string, o: unknown) => (pedidos.push([url, o]), new Response('{}')));
});
afterEach(() => vi.unstubAllGlobals());

test('todo pedido a /api leva o segredo, junto dos cabeçalhos de quem pediu; sem segredo, o pedido vai como está', async () => {
  await pedirApi('/api/saude');
  guardarSegredo(SEGREDO);
  await pedirApi('/api/saude');
  await pedirApi('/api/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  guardarSegredo(null);
  await pedirApi('/api/saude', { cache: 'no-store' });
  expect(pedidos).toEqual([
    ['/api/saude', undefined],
    ['/api/saude', { headers: { 'X-Quadro-Segredo': SEGREDO } }],
    ['/api/x', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Quadro-Segredo': SEGREDO }, body: '{}' }],
    ['/api/saude', { cache: 'no-store' }],
  ]);
});

test('o segredo não sai de /api: outro endereço é recusado, e a página é pedida sem ele', async () => {
  guardarSegredo(SEGREDO);
  for (const url of ['http://127.0.0.1:9/api/x', '//mau.example/api/', '/', 'api/x', '/apix']) await expect(pedirApi(url)).rejects.toThrow('/api/');
  expect(pedidos).toEqual([]);
  await pedirPagina();
  expect(JSON.stringify(pedidos)).not.toContain(SEGREDO);
});

test('só a forma certa é guardada; com o armazenamento bloqueado, vale na memória até sair', async () => {
  for (const ruim of [undefined, 7, '', 'curto', `${SEGREDO}x`, `${SEGREDO.slice(1)}\n`]) {
    guardarSegredo(ruim);
    expect(localStorage.length).toBe(0);
  }
  localStorage.setItem('quadro.segredo', 'adulterado\r\nX: y');
  await pedirApi('/api/saude');
  expect(pedidos.at(-1)![1]).toBeUndefined();
  const bloqueado = () => {
    throw new DOMException('bloqueado', 'SecurityError');
  };
  vi.stubGlobal('localStorage', { getItem: bloqueado, setItem: bloqueado, removeItem: bloqueado });
  guardarSegredo(SEGREDO);
  await pedirApi('/api/saude');
  expect(pedidos.at(-1)![1]).toEqual({ headers: { 'X-Quadro-Segredo': SEGREDO } });
  guardarSegredo(null);
  await pedirApi('/api/saude');
  expect(pedidos.at(-1)![1]).toBeUndefined();
});
