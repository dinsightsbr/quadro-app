// A lista de modelos lida de carona quando uma sessão abre: nunca atrasa nem derruba a sessão.

import { afterEach, expect, test, vi } from 'vitest';
import { esperarAte, UUID_A, UUID_B } from '../../testes/apoio.ts';
import { LISTA_REAL } from '../../testes/modelosDoSdk.ts';
import { assistente, inicio, resultado, sdkFalso, type ConsultaFalsa, type LeituraFalsa } from '../../testes/sdkFalso.ts';
import { GerenteSessoes, PRAZO_DOS_MODELOS_MS, type Abertura } from './gerente.ts';

afterEach(() => vi.useRealTimers());

const LEITURA: LeituraFalsa = { modelos: LISTA_REAL, versao: '2.1.117' };

function montar(o: { modelos?: LeituraFalsa | null; aoAbrir?: (c: ConsultaFalsa) => void; semDestino?: boolean } = {}) {
  const sdk = sdkFalso({ modelos: o.modelos === undefined ? LEITURA : o.modelos, ...(o.aoAbrir ? { aoAbrir: o.aoAbrir } : {}) });
  const lidas: { conta: string; l: LeituraFalsa }[] = [];
  const versoes: [string, string][] = [];
  const gerente = new GerenteSessoes({
    abrir: sdk.abrir,
    env: { PATH: '/usr/bin' },
    agora: () => Date.parse('2026-12-23T13:00:00Z'),
    ociosaMs: 0,
    avisar: () => {},
    ...(o.semDestino ? {} : { modelos: { lida: (conta, l) => lidas.push({ conta, l }), versao: (c, v) => versoes.push([c, v]) } }),
  });
  const base: Abertura = { assuntoId: UUID_A, contaId: 'trabalho', pastaConta: '/contas/trabalho', cwd: '/r/loja', modo: 'default', tipo: 'nova' };
  return { sdk, gerente, base, lidas, versoes };
}

test('quando a sessão abre, o gerente pede a lista de modelos uma vez e a entrega com a conta', async () => {
  const { sdk, gerente, base, lidas } = montar();
  gerente.abrir(base);
  // A sessão já está aberta: ninguém esperou pela lista.
  expect(gerente.viva(UUID_A)).toBeDefined();
  expect(lidas).toEqual([]);
  await esperarAte(() => lidas.length === 1, { descricao: 'a lista de modelos chegar' });
  expect(lidas[0]).toEqual({ conta: 'trabalho', l: LEITURA });
  expect(sdk.consultas[0]!.leiturasDeModelos).toBe(1);
  // Um turno inteiro não pede de novo: é uma leitura por abertura.
  gerente.enviar(UUID_A, 'Oi');
  sdk.consultas[0]!.emitir(inicio());
  sdk.consultas[0]!.emitir(assistente([{ type: 'text', text: 'ok' }]));
  sdk.consultas[0]!.emitir(resultado());
  await esperarAte(() => gerente.viva(UUID_A)?.emTurno === false, { descricao: 'o turno terminar' });
  expect(sdk.consultas[0]!.leiturasDeModelos).toBe(1);
  // Nada foi mandado à sessão além da mensagem da pessoa.
  expect(sdk.consultas[0]!.enviadas).toEqual(['Oi']);
  expect(sdk.consultas[0]!.modos).toEqual([]);
  expect(sdk.consultas[0]!.esforcos).toEqual([]);
});

test('a leitura que falha não derruba nem atrasa a sessão, e nada é entregue', async () => {
  const { sdk, gerente, base, lidas } = montar({ modelos: null });
  gerente.abrir(base);
  gerente.enviar(UUID_A, 'Oi');
  sdk.consultas[0]!.emitir(inicio());
  sdk.consultas[0]!.emitir(resultado());
  await esperarAte(() => gerente.viva(UUID_A)?.emTurno === false, { descricao: 'o turno terminar' });
  expect(sdk.consultas[0]!.leiturasDeModelos).toBe(1);
  expect(lidas).toEqual([]);
  expect(gerente.ultimoErro(UUID_A)).toBeUndefined();
});

test('quem recebe a lista e falha também não atrapalha a sessão', async () => {
  const sdk = sdkFalso({ modelos: LEITURA });
  let chamadas = 0;
  const gerente = new GerenteSessoes({ abrir: sdk.abrir, env: { PATH: '/usr/bin' }, agora: () => 0, ociosaMs: 0, avisar: () => {}, modelos: { lida: () => ((chamadas += 1), (() => { throw new Error('disco cheio'); })()), versao: () => { throw new Error('x'); } } });
  gerente.abrir({ assuntoId: UUID_A, contaId: 'trabalho', pastaConta: '/contas/trabalho', cwd: '/r/loja', modo: 'default', tipo: 'nova' });
  await esperarAte(() => chamadas === 1, { descricao: 'a lista ser entregue' });
  gerente.enviar(UUID_A, 'Oi');
  sdk.consultas[0]!.emitir({ ...inicio(), claude_code_version: '2.1.117' });
  sdk.consultas[0]!.emitir(resultado());
  await esperarAte(() => gerente.viva(UUID_A)?.emTurno === false, { descricao: 'o turno terminar' });
  expect(gerente.viva(UUID_A)).toMatchObject({ estado: 'aguardando-mensagem' });
});

test('a leitura que demora: a sessão trabalha enquanto isso, e a lista entra quando chega', async () => {
  let soltar!: (l: LeituraFalsa) => void;
  const portao = new Promise<LeituraFalsa>((ok) => (soltar = ok));
  const { sdk, gerente, base, lidas } = montar({ aoAbrir: (c) => (c.modelosDoSdk = () => portao) });
  gerente.abrir(base);
  gerente.enviar(UUID_A, 'Oi');
  sdk.consultas[0]!.emitir(inicio());
  sdk.consultas[0]!.emitir(resultado());
  await esperarAte(() => gerente.viva(UUID_A)?.emTurno === false, { descricao: 'o turno terminar com a lista ainda pendente' });
  expect(lidas).toEqual([]);
  soltar(LEITURA);
  await esperarAte(() => lidas.length === 1, { descricao: 'a lista chegar depois' });
});

test('a leitura que não responde no prazo é abandonada: nem a resposta atrasada entra', async () => {
  vi.useFakeTimers();
  let soltar!: (l: LeituraFalsa) => void;
  const portao = new Promise<LeituraFalsa>((ok) => (soltar = ok));
  const { gerente, base, lidas } = montar({ aoAbrir: (c) => (c.modelosDoSdk = () => portao) });
  gerente.abrir(base);
  await vi.advanceTimersByTimeAsync(PRAZO_DOS_MODELOS_MS + 1);
  soltar(LEITURA);
  await vi.advanceTimersByTimeAsync(10);
  expect(lidas).toEqual([]);
  expect(gerente.viva(UUID_A)).toBeDefined();
});

test('a sessão que sai antes de a lista chegar não deixa nada pendurado', async () => {
  const { sdk, gerente, base, lidas } = montar({ aoAbrir: (c) => (c.modelosDoSdk = () => new Promise<LeituraFalsa>((_, erro) => setTimeout(() => erro(new Error('o processo saiu')), 5))) });
  gerente.abrir(base);
  expect(await gerente.encerrar(UUID_A)).toBe(true);
  await esperarAte(() => sdk.consultas[0]!.encerrada, { descricao: 'a consulta encerrar' });
  await new Promise((ok) => setTimeout(ok, 20));
  expect(lidas).toEqual([]);
  expect(gerente.viva(UUID_A)).toBeUndefined();
});

test('sem conta (ou sem quem receba) a lista nem é pedida; cada conta entrega a sua', async () => {
  const semConta = montar();
  semConta.gerente.abrir({ assuntoId: UUID_A, pastaConta: null, cwd: '/r/loja', modo: 'default', tipo: 'nova' });
  const semDestino = montar({ semDestino: true });
  semDestino.gerente.abrir(semDestino.base);
  const duas = montar();
  duas.gerente.abrir(duas.base);
  duas.gerente.abrir({ ...duas.base, assuntoId: UUID_B, contaId: 'api-teste', pastaConta: '/dados/contas-api/api-teste' });
  await esperarAte(() => duas.lidas.length === 2, { descricao: 'as duas listas chegarem' });
  expect(duas.lidas.map((x) => x.conta).sort()).toEqual(['api-teste', 'trabalho']);
  expect(semConta.sdk.consultas[0]!.leiturasDeModelos).toBe(0);
  expect(semDestino.sdk.consultas[0]!.leiturasDeModelos).toBe(0);
});

test('a versão do Claude Code que o init do turno informa vai para quem guarda a lista', async () => {
  const { sdk, gerente, base, versoes } = montar();
  gerente.abrir(base);
  gerente.enviar(UUID_A, 'Oi');
  sdk.consultas[0]!.emitir({ ...inicio(), claude_code_version: '2.1.117' });
  sdk.consultas[0]!.emitir({ ...inicio(), claude_code_version: 7 });
  sdk.consultas[0]!.emitir(resultado());
  await esperarAte(() => gerente.viva(UUID_A)?.emTurno === false, { descricao: 'o turno terminar' });
  expect(versoes).toEqual([['trabalho', '2.1.117']]);
});
