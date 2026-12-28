import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { pastaTemp } from '../testes/apoio.ts';
import { chaveDeGrupoValida, ErroEstado, Estado } from './estado.ts';

const AGORA = new Date('2026-11-25T12:00:00.000Z');

async function novo() {
  const dir = await pastaTemp();
  const arquivo = path.join(dir, 'Quadro', 'estado.json');
  return { dir, arquivo, estado: await Estado.abrir(arquivo) };
}

test('começa vazio quando o arquivo não existe', async () => {
  const { estado } = await novo();
  expect(estado.todos()).toEqual({});
  expect(estado.obter('qualquer')).toEqual({});
});

test('id com nome de propriedade herdada (constructor, hasOwnProperty, __proto__) é um assunto como outro: não acha a função do protótipo nem mexe nela', async () => {
  const { estado, arquivo } = await novo();
  for (const id of ['constructor', 'hasOwnProperty', 'toString', '__proto__']) {
    // Antes, `obter('hasOwnProperty')` achava a função herdada e o structuredClone lançava (GET /par/passagem/hasOwnProperty/andamento: 500).
    expect(estado.obter(id)).toEqual({});
  }
  await estado.editarTitulo('constructor', 'um título');
  await estado.mover([{ id: '__proto__', x: 1, y: 2 }]);
  await estado.reabrir('toString');
  // Nada foi parar no Object nem no protótipo de todo objeto.
  expect((Object as unknown as { titulo?: unknown }).titulo).toBeUndefined();
  expect(({} as { pos?: unknown }).pos).toBeUndefined();
  expect(estado.obter('constructor')).toEqual({ titulo: 'um título' });
  expect(estado.obter('__proto__')).toEqual({ pos: { x: 1, y: 2 } });
  // E relido do arquivo, igual.
  const outro = await Estado.abrir(arquivo);
  expect(outro.obter('constructor')).toEqual({ titulo: 'um título' });
  expect(outro.obter('__proto__')).toEqual({ pos: { x: 1, y: 2 } });
  expect(outro.obter('valueOf')).toEqual({});
});

test('grava e relê objetivo, data, título, posição, pai e fechamento', async () => {
  const { arquivo, estado } = await novo();
  await estado.fixarObjetivo('a', '  Fechar a issue do Pix  ', AGORA);
  await estado.editarTitulo('a', 'Pix parcelado');
  await estado.mover([{ id: 'a', x: 10.4, y: -20.6 }]);
  await estado.definirPai('b', 'a');
  await estado.fechar('c', AGORA);

  const relido = await Estado.abrir(arquivo);
  expect(relido.obter('a')).toEqual({
    objetivo: 'Fechar a issue do Pix',
    objetivoEm: '2026-11-25T12:00:00.000Z',
    titulo: 'Pix parcelado',
    pos: { x: 10, y: -21 },
  });
  expect(relido.obter('b')).toEqual({ pai: 'a' });
  expect(relido.obter('c')).toEqual({ fechadoEm: '2026-11-25T12:00:00.000Z' });
  expect(JSON.parse(await fs.readFile(arquivo, 'utf8')).v).toBe(1);
});

test('gravação atômica: 20 gravações em paralelo, arquivo sempre válido e sem temporário', async () => {
  const { dir, arquivo, estado } = await novo();
  await Promise.all(Array.from({ length: 20 }, (_, i) => estado.mover([{ id: `s${i}`, x: i, y: i * 2 }])));
  const dados = JSON.parse(await fs.readFile(arquivo, 'utf8'));
  expect(Object.keys(dados.assuntos)).toHaveLength(20);
  expect(dados.assuntos.s19.pos).toEqual({ x: 19, y: 38 });
  expect(await fs.readdir(path.join(dir, 'Quadro'))).toEqual(['estado.json']);
});

test('cor do assunto: grava, sobrevive a reabrir o arquivo e sai com null', async () => {
  const { arquivo, estado } = await novo();
  await estado.definirCor('a', 'verde');
  await estado.mover([{ id: 'a', x: 1, y: 2 }]);
  expect((await Estado.abrir(arquivo)).obter('a')).toEqual({ cor: 'verde', pos: { x: 1, y: 2 } });
  await estado.definirCor('a', 'azul');
  expect(estado.obter('a').cor).toBe('azul');
  await estado.definirCor('a', null);
  expect((await Estado.abrir(arquivo)).obter('a')).toEqual({ pos: { x: 1, y: 2 } });
});

test('cor fora da paleta é recusada e nada é gravado', async () => {
  const { estado } = await novo();
  await expect(estado.definirCor('a', 'fucsia' as never)).rejects.toThrow(ErroEstado);
  expect(estado.todos()).toEqual({});
});

test('cor do grupo: grava pela chave do repositório, sobrevive a reabrir o arquivo e sai com null', async () => {
  const { arquivo, estado } = await novo();
  await estado.definirCorDoGrupo('acme/loja', 'verde');
  await estado.definirCorDoGrupo('local:/r/sem remoto', 'rosa');
  await estado.definirCor('a', 'azul');
  const relido = await Estado.abrir(arquivo);
  expect(relido.coresDosGrupos()).toEqual({ 'acme/loja': 'verde', 'local:/r/sem remoto': 'rosa' });
  expect(relido.obter('a')).toEqual({ cor: 'azul' }); // a cor do assunto não se mistura com a do grupo
  await estado.definirCorDoGrupo('acme/loja', 'laranja');
  expect(estado.coresDosGrupos()['acme/loja']).toBe('laranja');
  await estado.definirCorDoGrupo('acme/loja', null);
  await estado.definirCorDoGrupo('nunca/teve', null);
  expect((await Estado.abrir(arquivo)).coresDosGrupos()).toEqual({ 'local:/r/sem remoto': 'rosa' });
  // Sem nenhum grupo com cor, o arquivo volta a ser o de antes: só os assuntos.
  await estado.definirCorDoGrupo('local:/r/sem remoto', null);
  expect(JSON.parse(await fs.readFile(arquivo, 'utf8'))).toEqual({ v: 1, assuntos: { a: { cor: 'azul' } } });
});

test('cor do grupo: cor fora da paleta e chave inválida são recusadas e nada é gravado', async () => {
  const { dir, estado } = await novo();
  await expect(estado.definirCorDoGrupo('acme/loja', 'fucsia' as never)).rejects.toThrow(ErroEstado);
  for (const ruim of ['', '   ', '__proto__', 'constructor', 'sem-barra', 'acme/loja\n', 'a/\u0000b', `pasta:${'x'.repeat(5000)}`, 7, null, undefined, ['acme/loja']]) {
    await expect(estado.definirCorDoGrupo(ruim as never, 'verde'), JSON.stringify(ruim)?.slice(0, 30)).rejects.toThrow(ErroEstado);
    expect(chaveDeGrupoValida(ruim)).toBe(false);
  }
  for (const boa of ['acme/loja', 'local:/r/loja', 'pasta:/tmp/solta', 'sem-pasta']) expect(chaveDeGrupoValida(boa)).toBe(true);
  expect(estado.coresDosGrupos()).toEqual({});
  expect(await fs.readdir(dir)).toEqual([]); // nada foi gravado
});

test('cor do grupo: arquivo de antes dela continua valendo, e o que não é da paleta ou está malformado some sem quebrar', async () => {
  const { arquivo } = await novo();
  await fs.mkdir(path.dirname(arquivo), { recursive: true });
  await fs.writeFile(arquivo, JSON.stringify({ v: 1, assuntos: { a: { cor: 'verde' } } }));
  expect((await Estado.abrir(arquivo)).coresDosGrupos()).toEqual({});
  await fs.writeFile(arquivo, JSON.stringify({ v: 1, assuntos: { a: { cor: 'verde' } }, grupos: { 'acme/loja': { cor: 'fucsia' }, 'acme/api': { cor: 'azul' }, 'acme/x': 'verde', 'acme/y': null } }));
  const estado = await Estado.abrir(arquivo);
  expect(estado.coresDosGrupos()).toEqual({ 'acme/api': 'azul' });
  expect(estado.obter('a')).toEqual({ cor: 'verde' });
  await fs.writeFile(arquivo, JSON.stringify({ v: 1, assuntos: { a: { cor: 'verde' } }, grupos: ['acme/loja'] }));
  const torto = await Estado.abrir(arquivo);
  expect(torto.coresDosGrupos()).toEqual({});
  expect(torto.obter('a')).toEqual({ cor: 'verde' }); // os assuntos não se perdem por causa dos grupos
  await torto.definirCorDoGrupo('acme/loja', 'roxo');
  expect((await Estado.abrir(arquivo)).coresDosGrupos()).toEqual({ 'acme/loja': 'roxo' });
  expect((await fs.readdir(path.dirname(arquivo))).filter((n) => n.includes('corrompido'))).toEqual([]);
});

test('arquivo com modo 0600', async () => {
  const { arquivo, estado } = await novo();
  await estado.fixarObjetivo('a', 'x', AGORA);
  expect((await fs.stat(arquivo)).mode & 0o777).toBe(0o600);
});

test('não deixa um assunto virar filha de si mesmo nem de uma descendente', async () => {
  const { estado } = await novo();
  await estado.definirPai('b', 'a');
  await estado.definirPai('c', 'b');
  await expect(estado.definirPai('a', 'a')).rejects.toThrow(ErroEstado);
  await expect(estado.definirPai('a', 'c')).rejects.toThrow(/ciclo/);
  expect(estado.obter('a')).toEqual({});
  await estado.definirPai('c', 'a'); // mudar de pai é permitido
  expect(estado.obter('c').pai).toBe('a');
});

test('virar filha ou desligar do pai limpa a posição salva, para o layout recolocar o cartão', async () => {
  const { estado } = await novo();
  await estado.mover([{ id: 'b', x: 5, y: 5 }]);
  await estado.definirPai('b', 'a');
  expect(estado.obter('b')).toEqual({ pai: 'a' });
  await estado.mover([{ id: 'b', x: 7, y: 7 }]);
  await estado.definirPai('b', null);
  expect(estado.obter('b')).toEqual({});
});

test('objetivo vazio tira o objetivo; título vazio volta ao original', async () => {
  const { arquivo, estado } = await novo();
  await estado.fixarObjetivo('a', 'x', AGORA);
  await estado.editarTitulo('a', 'y');
  await estado.fixarObjetivo('a', '   ', AGORA);
  await estado.editarTitulo('a', '');
  expect(estado.obter('a')).toEqual({});
  expect(JSON.parse(await fs.readFile(arquivo, 'utf8')).assuntos).toEqual({});
});

test('limparPosicoes tira só as posições', async () => {
  const { estado } = await novo();
  await estado.fixarObjetivo('a', 'x', AGORA);
  await estado.mover([
    { id: 'a', x: 1, y: 2 },
    { id: 'b', x: 3, y: 4 },
  ]);
  await estado.limparPosicoes();
  expect(estado.todos()).toEqual({ a: { objetivo: 'x', objetivoEm: AGORA.toISOString() } });
});

test('posição que não é número é recusada', async () => {
  const { estado } = await novo();
  await expect(estado.mover([{ id: 'a', x: Number.NaN, y: 1 }])).rejects.toThrow(ErroEstado);
  expect(estado.todos()).toEqual({});
});

test('fechar e reabrir', async () => {
  const { estado } = await novo();
  await estado.fechar('a', AGORA);
  expect(estado.obter('a').fechadoEm).toBe(AGORA.toISOString());
  await estado.reabrir('a');
  expect(estado.obter('a')).toEqual({});
});

test('registrarTroca guarda a conta atual e o histórico', async () => {
  const { estado } = await novo();
  await estado.registrarTroca('a', 'app', 'c2', AGORA);
  await estado.registrarTroca('a', 'c2', 'c3', new Date('2026-11-25T13:00:00.000Z'));
  expect(estado.obter('a')).toEqual({
    contaAtual: 'c3',
    trocas: [
      { de: 'app', para: 'c2', em: '2026-11-25T12:00:00.000Z' },
      { de: 'c2', para: 'c3', em: '2026-11-25T13:00:00.000Z' },
    ],
  });
});

test('estado.json corrompido é guardado ao lado e o quadro começa vazio', async () => {
  const { dir, arquivo } = await novo();
  await fs.mkdir(path.dirname(arquivo), { recursive: true });
  await fs.writeFile(arquivo, '{ "v": 1, "assuntos": { quebrado');
  const estado = await Estado.abrir(arquivo);
  expect(estado.todos()).toEqual({});
  const arquivos = await fs.readdir(path.join(dir, 'Quadro'));
  const copia = arquivos.find((n) => n.startsWith('estado.json.corrompido-'));
  expect(copia).toBeDefined();
  expect(await fs.readFile(path.join(dir, 'Quadro', copia!), 'utf8')).toContain('quebrado');
});

test('formato inesperado (lista, versão futura) também é guardado ao lado', async () => {
  const { dir, arquivo } = await novo();
  await fs.mkdir(path.dirname(arquivo), { recursive: true });
  await fs.writeFile(arquivo, JSON.stringify({ v: 99, assuntos: {} }));
  expect((await Estado.abrir(arquivo)).todos()).toEqual({});
  expect((await fs.readdir(path.join(dir, 'Quadro'))).some((n) => n.startsWith('estado.json.corrompido-'))).toBe(true);
});

test('obter devolve cópia: mexer nela não muda o estado', async () => {
  const { estado } = await novo();
  await estado.mover([{ id: 'a', x: 1, y: 1 }]);
  estado.obter('a').pos!.x = 999;
  expect(estado.obter('a').pos).toEqual({ x: 1, y: 1 });
});
