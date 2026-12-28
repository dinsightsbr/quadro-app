// O que não mudou continua sendo o mesmo objeto: é assim que o quadro deixa de refazer todos os cartões e o painel
// deixa de reler o assunto a cada aviso do servidor. Com centenas de sessões headless trabalhando, o servidor avisa a
// cada ciclo de 5 s, quase sempre sem nada de novo à vista.

import { expect, test } from 'vitest';
import type { Assunto, MaquinaInfo, Quadro } from '../../../compartilhado/tipos.ts';
import type { NoQuadro } from './nos.tsx';
import { familiaMudou, reaproveitarNos, reaproveitarQuadro } from './reaproveitar.ts';

const assunto = (id: string, extra: Partial<Assunto> = {}): Assunto => ({ id, titulo: `Assunto ${id}`, pai: null, filhas: [], agora: 'Feito.', ...extra }) as Assunto;
const quadro = (assuntos: Assunto[], extra: Partial<Quadro> = {}): Quadro =>
  ({ geradoEm: new Date().toISOString(), simular: true, maquina: 'Notebook', contas: [{ id: 'A1', nome: 'Trabalho', uso: { h5: 10 } }], assuntos, tarefas: [], ocultos: { headless: 4, antigas: 2 }, fechados: 0, dias: 14, ...extra }) as unknown as Quadro;
/** O mesmo quadro como chega de outra leitura: objetos novos, com outra hora. */
const relido = (q: Quadro, geradoEm = 'depois'): Quadro => ({ ...(JSON.parse(JSON.stringify(q)) as Quadro), geradoEm });

test('leitura igual à anterior (só a hora muda): é o mesmo quadro, e nada precisa ser refeito', () => {
  const antes = quadro([assunto('a'), assunto('b')]);
  expect(reaproveitarQuadro(antes, relido(antes))).toBe(antes);
  expect(reaproveitarQuadro(null, antes)).toBe(antes);
});

test('um assunto mudou: só ele é objeto novo; os outros e as contas continuam os mesmos', () => {
  const antes = quadro([assunto('a'), assunto('b'), assunto('c')]);
  const novo = relido(antes);
  novo.assuntos[1] = assunto('b', { agora: 'Rodando os testes' });
  const r = reaproveitarQuadro(antes, novo);
  expect(r).not.toBe(antes);
  expect(r.assuntos[0]).toBe(antes.assuntos[0]);
  expect(r.assuntos[1]).not.toBe(antes.assuntos[1]);
  expect(r.assuntos[1]!.agora).toBe('Rodando os testes');
  expect(r.assuntos[2]).toBe(antes.assuntos[2]);
  expect(r.contas).toBe(antes.contas);
  expect(r.geradoEm).toBe('depois');
});

test('assunto que chegou, que saiu ou que trocou de ordem: a lista é nova, mas os iguais são reaproveitados', () => {
  const antes = quadro([assunto('a'), assunto('b')]);
  const comMais = reaproveitarQuadro(antes, relido(quadro([assunto('a'), assunto('b'), assunto('c')])));
  expect(comMais.assuntos).toHaveLength(3);
  expect(comMais.assuntos[0]).toBe(antes.assuntos[0]);
  const comMenos = reaproveitarQuadro(antes, relido(quadro([assunto('b')])));
  expect(comMenos.assuntos).toEqual([antes.assuntos[1]]);
  expect(comMenos.assuntos[0]).toBe(antes.assuntos[1]);
  const trocado = reaproveitarQuadro(antes, relido(quadro([assunto('b'), assunto('a')])));
  expect(trocado.assuntos).not.toBe(antes.assuntos);
  expect(trocado.assuntos.map((a) => a.id)).toEqual(['b', 'a']);
});

test('o que não é lista também conta: os ocultos mudaram, o quadro é outro (com os mesmos assuntos)', () => {
  const antes = quadro([assunto('a')]);
  const r = reaproveitarQuadro(antes, relido(quadro([assunto('a')], { ocultos: { headless: 5, antigas: 2, arquivadas: 0 } })));
  expect(r).not.toBe(antes);
  expect(r.ocultos.headless).toBe(5);
  expect(r.assuntos).toBe(antes.assuntos);
});

test('outras máquinas: o "visto em" e a hora do quadro delas não refazem o quadro; o estado delas, sim', () => {
  // Cada máquina pareada responde a cada 5 s com outro "visto em" e outra hora de montagem, que a tela não mostra.
  const servidor = (estado: MaquinaInfo['estado'], vistoEm: string, geradoEm: string): MaquinaInfo => ({ id: 'servidor', nome: 'Servidor', local: false, estado, vistoEm, host: 'servidor', motivo: null, quadro: quadro([assunto('v')], { geradoEm }) });
  const com = (m: MaquinaInfo) => quadro([assunto('a')], { maquinas: [{ id: 'local', nome: 'Notebook', local: true, estado: 'ligada', vistoEm: null, host: null, motivo: null }, m] });
  const antes = com(servidor('ligada', '2026-11-27T10:00:00.000Z', '2026-11-27T10:00:00.000Z'));
  expect(reaproveitarQuadro(antes, relido(com(servidor('ligada', '2026-11-27T10:00:05.000Z', '2026-11-27T10:00:04.000Z'))))).toBe(antes);
  const fora = reaproveitarQuadro(antes, relido(com(servidor('fora do ar', '2026-11-27T10:00:05.000Z', '2026-11-27T10:00:04.000Z'))));
  expect(fora).not.toBe(antes);
  expect(fora.maquinas![1]!.estado).toBe('fora do ar');
  expect(fora.assuntos).toBe(antes.assuntos);
});

test('o painel só relê quando muda a família do assunto aberto', () => {
  const pai = assunto('pai', { filhas: ['filha'] });
  const filha = assunto('filha', { pai: 'pai' });
  const outro = assunto('outro');
  const antes = quadro([pai, filha, outro]);
  const com = (mudar: (q: Quadro) => void): Quadro => {
    const novo = relido(antes);
    mudar(novo);
    return reaproveitarQuadro(antes, novo);
  };
  expect(familiaMudou(antes, reaproveitarQuadro(antes, relido(antes)), 'pai')).toBe(false);
  // Outro assunto mudou: o painel aberto não tem nada a reler.
  const soOutro = com((q) => void (q.assuntos[2] = assunto('outro', { agora: 'Trabalhando' })));
  expect(soOutro).not.toBe(antes);
  expect(familiaMudou(antes, soOutro, 'pai')).toBe(false);
  expect(familiaMudou(antes, soOutro, 'filha')).toBe(false);
  expect(familiaMudou(antes, soOutro, 'outro')).toBe(true);
  // A filha mudou: relê quem está com ela ou com o pai aberto.
  const aFilha = com((q) => void (q.assuntos[1] = assunto('filha', { pai: 'pai', agora: 'Trabalhando' })));
  expect(familiaMudou(antes, aFilha, 'pai')).toBe(true);
  expect(familiaMudou(antes, aFilha, 'filha')).toBe(true);
  expect(familiaMudou(antes, aFilha, 'outro')).toBe(false);
  // O uso das contas mudou: o painel mostra os medidores da conta e a lista de "Continuar em outra conta".
  const outroUso = com((q) => void (q.contas[0] = { ...q.contas[0]!, uso: { h5: 55 } } as Quadro['contas'][number]));
  expect(familiaMudou(antes, outroUso, 'outro')).toBe(true);
  // Sem painel de assunto não há o que reler; sem leitura anterior, ou com o assunto fora do quadro, relê.
  expect(familiaMudou(antes, aFilha, null)).toBe(false);
  expect(familiaMudou(null, antes, 'pai')).toBe(true);
  expect(familiaMudou(antes, soOutro, 'fora-do-quadro')).toBe(true);
});

test('nós do quadro: o cartão que não mudou é o mesmo objeto, e a lista também quando nada mudou', () => {
  const a = assunto('a');
  const b = assunto('b');
  const aoColorir = () => {};
  const cartao = (x: Assunto, extra: object = {}, pos = { x: 10, y: 20 }): NoQuadro =>
    ({ id: x.id, type: 'assunto', position: pos, width: 304, height: 252, zIndex: 1, data: { assunto: x, cor: '#123', sigla: 'Tr', conta: 'Trabalho', filha: false, selecionado: false, apagado: false, alvo: false, aoColorir, ...extra } }) as NoQuadro;
  const regiao = (w: number): NoQuadro => ({ id: 'regiao:r', type: 'regiao', position: { x: 0, y: 0 }, width: w, height: 300, data: { regiao: { chave: 'r', nome: 'r', x: 0, y: 0, w, h: 300, assuntos: 2, filhas: 0 } } }) as NoQuadro;
  // O React Flow guarda a medida no nó que está na tela: reaproveitar o nó guarda a medida junto.
  const atuais = [regiao(700), { ...cartao(a), measured: { width: 304, height: 252 } }, cartao(b)] as NoQuadro[];

  expect(reaproveitarNos(atuais, [regiao(700), cartao(a), cartao(b)])).toBe(atuais);

  const buscando = reaproveitarNos(atuais, [regiao(700), cartao(a), cartao(b, { apagado: true })]);
  expect(buscando).not.toBe(atuais);
  expect(buscando[0]).toBe(atuais[0]);
  expect(buscando[1]).toBe(atuais[1]);
  expect(buscando[2]).not.toBe(atuais[2]);
  expect((buscando[2]!.data as { apagado: boolean }).apagado).toBe(true);

  // Outro lugar, outro assunto (objeto novo) ou outra área: o nó é novo.
  expect(reaproveitarNos(atuais, [regiao(700), cartao(a, {}, { x: 11, y: 20 }), cartao(b)])[1]).not.toBe(atuais[1]);
  expect(reaproveitarNos(atuais, [regiao(700), cartao(assunto('a', { agora: 'Outra coisa' })), cartao(b)])[1]).not.toBe(atuais[1]);
  expect(reaproveitarNos(atuais, [regiao(900), cartao(a), cartao(b)])[0]).not.toBe(atuais[0]);
  // Cartão que saiu: a lista encolhe e os que ficam são os mesmos.
  const semB = reaproveitarNos(atuais, [regiao(700), cartao(a)]);
  expect(semB).toHaveLength(2);
  expect(semB[1]).toBe(atuais[1]);
});

test('nós do quadro: o grupo que ganhou, trocou ou perdeu a cor é refeito; com a mesma cor, é o mesmo objeto', () => {
  const aoColorir = () => {};
  const no = (cor: 'verde' | 'azul' | null, fn: () => void = aoColorir): NoQuadro => ({
    id: 'regiao:acme/loja',
    type: 'regiao',
    position: { x: 0, y: 0 },
    width: 400,
    height: 300,
    data: { regiao: { chave: 'acme/loja', nome: 'loja', x: 0, y: 0, w: 400, h: 300, assuntos: 1, filhas: 0 }, cor, aoColorir: fn },
  });
  const semCor = [no(null)];
  expect(reaproveitarNos(semCor, [no(null)])).toBe(semCor);
  const comCor = reaproveitarNos(semCor, [no('verde')]);
  expect(comCor[0]).not.toBe(semCor[0]);
  expect(comCor[0]!.data).toMatchObject({ cor: 'verde' });
  expect(reaproveitarNos(comCor, [no('verde')])).toBe(comCor);
  expect(reaproveitarNos(comCor, [no('azul')])[0]!.data).toMatchObject({ cor: 'azul' });
  expect(reaproveitarNos(comCor, [no(null)])[0]!.data).toMatchObject({ cor: null });
  // A função de colorir também conta: com outra, o grupo é refeito para chamar a nova.
  expect(reaproveitarNos(comCor, [no('verde', () => {})])[0]).not.toBe(comCor[0]);
});
