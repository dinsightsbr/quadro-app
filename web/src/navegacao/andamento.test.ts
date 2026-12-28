// As conversas em andamento, sem React: quem entra na faixa, em que ordem, o motivo curto de quem precisa da pessoa, o
// "novo" (terminou e a pessoa ainda não abriu), a dica e a conta do "+N".

import { expect, test } from 'vitest';
import type { MotivoDoDono } from '../../../compartilhado/precisa.ts';
import type { Assunto } from '../../../compartilhado/tipos.ts';
import { CHAVE_VISTOS, contarForaDaVista, dicaDoItem, guardarVistos, JANELA_DO_NOVO_MS, lerVistos, marcarVisto, montarAndamento, motivoCurto, rotuloDoItem, type Vistos } from './andamento.ts';

const AGORA = Date.parse('2026-12-10T22:00:00.000Z');
const ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();

function assunto(id: string, mais: Partial<Assunto> = {}): Assunto {
  return {
    id,
    sessionId: id,
    titulo: `Assunto ${id}`,
    tituloEditado: true,
    objetivo: null,
    objetivoEm: null,
    estado: 'parada',
    processo: false,
    contaId: 'pessoal',
    contas: ['pessoal'],
    repo: { chave: 'acme/loja', nome: 'loja', dono: 'acme', raiz: '/r/loja' },
    cwd: '/r/loja',
    branch: null,
    maquina: 'Notebook',
    pai: null,
    filhas: [],
    pos: null,
    cor: null,
    agora: '',
    primeiraData: ha(600),
    ultimaData: ha(30),
    mensagens: 4,
    origem: 'interativa',
    prs: { total: 0, mergeados: 0 },
    artefatos: 0,
    antiga: false,
    quadro: true,
    aprovacoes: 0,
    ...mais,
  };
}

const motivo = (tipo: MotivoDoDono['tipo'], texto: string, mais: Partial<MotivoDoDono> = {}): MotivoDoDono => ({ tipo, texto, desde: ha(5), ...mais });
/** A pessoa usa o Quadro desde ontem: tudo o que terminou depois disso e ela não abriu é novo. */
const VISTOS: Vistos = { base: ha(24 * 60), ids: {} };
const montar = (assuntos: Assunto[], o: { vistos?: Vistos; aberto?: string | null } = {}) => montarAndamento(assuntos, { vistos: o.vistos ?? VISTOS, agora: AGORA, aberto: o.aberto ?? null });

test('entra quem precisa da pessoa, quem trabalha e quem terminou há pouco sem ser aberto; o resto fica de fora', () => {
  const itens = montar([
    assunto('parada-antiga', { estado: 'parada', ultimaData: ha(3 * 24 * 60) }),
    assunto('trabalha', { estado: 'trabalhando', processo: true }),
    assunto('pede', { estado: 'esperando', precisa: [motivo('pergunta', 'Sigo com a A?')] }),
    assunto('terminou', { estado: 'aguardando-mensagem', ultimaData: ha(12) }),
    assunto('fundo', { estado: 'aguardando-mensagem', primeiraData: ha(60), segundoPlano: { n: 1, descricao: 'vigia dos testes', desde: ha(40) } }),
    assunto('nao-comecou', { estado: 'aguardando', origem: 'pendente', ultimaData: null }),
  ]);
  expect(itens.map((i) => [i.id, i.sinal])).toEqual([
    ['pede', 'pede'],
    ['trabalha', 'trabalha'],
    ['fundo', 'fundo'],
    ['terminou', 'novo'],
  ]);
});

test('a ordem: quem precisa da pessoa primeiro (o que espera há mais tempo na frente), depois quem trabalha (a conversa mais antiga na frente, sem trocar de lugar a cada mensagem), depois os novos (o que terminou por último na frente)', () => {
  const itens = montar([
    assunto('novo-velho', { estado: 'parada', ultimaData: ha(90) }),
    assunto('trab-nova', { estado: 'trabalhando', primeiraData: ha(10), ultimaData: ha(0) }),
    assunto('pede-recente', { estado: 'esperando', precisa: [motivo('pergunta', 'A?', { desde: ha(2) })] }),
    assunto('novo-recente', { estado: 'aguardando-mensagem', ultimaData: ha(3) }),
    assunto('trab-antiga', { estado: 'trabalhando', primeiraData: ha(500), ultimaData: ha(1) }),
    assunto('pede-antigo', { estado: 'esperando', aprovacoes: 1, precisa: [motivo('permissao', 'aprovar 1 comando: Bash · npm test', { desde: ha(50) })] }),
  ]);
  expect(itens.map((i) => i.id)).toEqual(['pede-antigo', 'pede-recente', 'trab-antiga', 'trab-nova', 'novo-recente', 'novo-velho']);
});

test('a sessão headless e a máquina fora do ar não entram: a faixa é das conversas, com o estado de agora', () => {
  const itens = montar([
    assunto('headless', { estado: 'trabalhando', origem: 'headless' }),
    assunto('headless-parada', { estado: 'esperando', origem: 'headless', precisa: [motivo('permissao', 'conferir a sessão (o processo segue vivo)')] }),
    assunto('fora', { estado: 'trabalhando', foraDoAr: true }),
    assunto('conversa', { estado: 'trabalhando' }),
  ]);
  expect(itens.map((i) => i.id)).toEqual(['conversa']);
});

test('o motivo curto de quem precisa da pessoa: aprovação, decisão, pergunta, terminal e retomar; com mais de um, o primeiro e a conta do resto', () => {
  expect(motivoCurto(assunto('a', { estado: 'esperando', aprovacoes: 1, precisa: [motivo('permissao', 'aprovar 1 comando: Bash · npm test')] }))).toBe('aprovação');
  expect(motivoCurto(assunto('a', { estado: 'esperando', aprovacoes: 3 }))).toBe('3 aprovações');
  expect(motivoCurto(assunto('a', { estado: 'esperando', precisa: [motivo('pergunta', 'Onde mostrar o aviso', { opcoes: ['No cartão', 'No painel'] })] }))).toBe('decisão');
  expect(motivoCurto(assunto('a', { estado: 'esperando', precisa: [motivo('pergunta', 'Sigo com a A?')] }))).toBe('pergunta');
  expect(motivoCurto(assunto('a', { estado: 'esperando', precisa: [motivo('permissao', 'responder no terminal (parado há mais de 1 h em Bash; talvez um pedido de permissão)')] }))).toBe('terminal');
  expect(motivoCurto(assunto('a', { estado: 'esperando', precisa: [motivo('retomar', 'retomar a sessão interrompida pelo reinício')] }))).toBe('retomar');
  expect(motivoCurto(assunto('a', { estado: 'esperando', aprovacoes: 1, precisa: [motivo('permissao', 'aprovar 1 comando'), motivo('pergunta', 'Sigo?')] }))).toBe('aprovação +1');
  // Servidor de versão anterior: "Precisa de você" sem motivo.
  expect(motivoCurto(assunto('a', { estado: 'esperando' }))).toBe('você');
});

test('o item leva o título como o cartão o mostra (uma coisa só quando o título repete o objetivo), a marca curta e o estado por extenso', () => {
  const [pede, trabalha, fundo, novo] = montar([
    assunto('p', { titulo: 'A loja deu "pode subir" para as duas…', objetivo: 'A loja deu "pode subir" para as duas versões do PR #148', estado: 'esperando', aprovacoes: 1, precisa: [motivo('permissao', 'aprovar 1 comando: Bash · npm test')] }),
    assunto('t', { titulo: '## Arrumar   o login', estado: 'trabalhando' }),
    assunto('f', { estado: 'aguardando-mensagem', primeiraData: ha(60), segundoPlano: { n: 2, descricao: 'vigia', desde: ha(40) } }),
    assunto('n', { estado: 'aguardando-mensagem', ultimaData: ha(7) }),
  ]);
  expect([pede!.titulo, pede!.marca, pede!.estado]).toEqual(['A loja deu "pode subir" para as duas versões do PR #148', 'aprovação', 'Precisa de você: 1 aprovação']);
  expect([trabalha!.titulo, trabalha!.marca, trabalha!.estado]).toEqual(['Arrumar o login', 'trabalhando', 'Trabalhando: turno vivo']);
  expect([fundo!.marca, fundo!.estado]).toEqual(['2º plano', 'Esperando 2 tarefas em segundo plano']);
  expect([novo!.marca, novo!.estado]).toEqual(['novo', 'Terminou, e você ainda não abriu (aguardando sua mensagem)']);
});

test('a filha mostra só o título dela: o objetivo é o da raiz', () => {
  const [item] = montar([assunto('filha', { pai: 'raiz', titulo: 'Investigar o teste instável', objetivo: 'Arrumar o login', estado: 'trabalhando' })]);
  expect(item!.titulo).toBe('Investigar o teste instável');
});

test('novo: só a sessão do Quadro que terminou dentro da janela, depois da primeira vez da pessoa neste navegador, e que ela não abriu desde então', () => {
  const terminou = (id: string, mais: Partial<Assunto> = {}) => assunto(id, { estado: 'aguardando-mensagem', ultimaData: ha(20), ...mais });
  const ids = (assuntos: Assunto[], vistos: Vistos = VISTOS, aberto: string | null = null) => montar(assuntos, { vistos, aberto }).map((i) => i.id);
  expect(ids([terminou('a'), terminou('parada', { estado: 'parada' })])).toEqual(['a', 'parada']);
  // A conversa de fora do Quadro (terminal, app): a resposta aparece onde a pessoa conversa, e o Quadro não sabe se ela
  // leu.
  expect(ids([terminou('de-fora', { quadro: false })])).toEqual([]);
  // Terminou há mais tempo que a janela: já não é "há pouco".
  expect(ids([terminou('velha', { ultimaData: new Date(AGORA - JANELA_DO_NOVO_MS - 60_000).toISOString() })])).toEqual([]);
  // A pessoa abriu depois de ela terminar: deixou de ser nova. Se ela andou de novo depois disso, volta a ser.
  expect(ids([terminou('a')], { base: VISTOS.base, ids: { a: ha(20) } })).toEqual([]);
  expect(ids([terminou('a', { ultimaData: ha(5) })], { base: VISTOS.base, ids: { a: ha(20) } })).toEqual(['a']);
  // A que está aberta agora não é nova, mesmo antes de a marca ser gravada.
  expect(ids([terminou('a')], VISTOS, 'a')).toEqual([]);
  // A primeira vez neste navegador: o que terminou antes de a pessoa chegar não vira uma fila de "novos".
  expect(ids([terminou('a')], { base: ha(10), ids: {} })).toEqual([]);
  // Sem data, não há como saber: não é nova.
  expect(ids([terminou('sem-data', { ultimaData: null })])).toEqual([]);
});

test('os vistos ficam no navegador: a primeira leitura grava a base, abrir um assunto grava a data dele, e o que saiu da janela é esquecido', () => {
  const guardado = new Map<string, string>();
  const onde = { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v) };
  const primeira = lerVistos(onde, AGORA);
  expect(primeira).toEqual({ base: new Date(AGORA).toISOString(), ids: {} });
  // A base não anda nas leituras seguintes.
  expect(lerVistos(onde, AGORA + 60_000).base).toBe(primeira.base);
  const com = marcarVisto(primeira, 'a', ha(3));
  expect(com.ids).toEqual({ a: ha(3) });
  // O mesmo assunto com a mesma data: o mesmo objeto (nada a gravar nem a redesenhar).
  expect(marcarVisto(com, 'a', ha(3))).toBe(com);
  // A data só anda para a frente.
  expect(marcarVisto(com, 'a', ha(9))).toBe(com);
  guardarVistos({ base: com.base, ids: { ...com.ids, velho: new Date(AGORA - JANELA_DO_NOVO_MS - 60_000).toISOString() } }, onde, AGORA);
  expect(JSON.parse(guardado.get(CHAVE_VISTOS)!)).toEqual({ base: com.base, ids: { a: ha(3) } });
  expect(lerVistos(onde, AGORA).ids).toEqual({ a: ha(3) });
  // O que está guardado não é o que se espera: começa de novo, sem quebrar.
  guardado.set(CHAVE_VISTOS, '{"base":12,"ids":[1]}');
  expect(lerVistos(onde, AGORA)).toEqual({ base: new Date(AGORA).toISOString(), ids: {} });
  // Sem armazenamento (bloqueado): vale só nesta página.
  expect(lerVistos(null, AGORA)).toEqual({ base: new Date(AGORA).toISOString(), ids: {} });
});

test('a dica: o título inteiro, o estado por extenso com há quanto tempo, a conta e a máquina', () => {
  const [pede, trabalha, fundo, novo] = montar([
    assunto('p', { titulo: 'Dependências do checkout', estado: 'esperando', aprovacoes: 1, precisa: [motivo('permissao', 'aprovar 1 comando: Bash · npm test', { desde: ha(5) })] }),
    assunto('t', { estado: 'trabalhando', ultimaData: ha(2), maquina: 'Servidor' }),
    assunto('f', { estado: 'aguardando-mensagem', primeiraData: ha(200), segundoPlano: { n: 1, descricao: 'vigia', desde: ha(130) } }),
    assunto('n', { estado: 'parada', ultimaData: ha(45) }),
  ]);
  expect(dicaDoItem(pede!, AGORA, 'Pessoal')).toBe('Dependências do checkout\nPrecisa de você: 1 aprovação, há 5 min\nConta Pessoal · Notebook');
  expect(dicaDoItem(trabalha!, AGORA, 'Pessoal · Servidor')).toBe('Assunto t\nTrabalhando: turno vivo, última atividade há 2 min\nConta Pessoal · Servidor · Servidor');
  expect(dicaDoItem(fundo!, AGORA, 'Pessoal')).toBe('Assunto f\nEsperando 1 tarefa em segundo plano, há 2 h 10 min\nConta Pessoal · Notebook');
  expect(dicaDoItem(novo!, AGORA, null)).toBe('Assunto n\nTerminou, e você ainda não abriu (parada: a próxima mensagem retoma), há 45 min\nNotebook');
  // O que o leitor de tela ouve: tudo numa frase.
  expect(rotuloDoItem(pede!, AGORA, 'Pessoal')).toBe('Dependências do checkout: Precisa de você: 1 aprovação, há 5 min. Conta Pessoal · Notebook');
});

test('o "+N": quantas fichas não estão inteiras à vista na faixa', () => {
  const janela = { esq: 100, dir: 500 };
  const ficha = (esq: number, largura = 100) => ({ esq, dir: esq + largura });
  expect(contarForaDaVista([ficha(100), ficha(204), ficha(308)], janela)).toBe(0);
  // A que passa da borda direita, mesmo aparecendo um pedaço, e as que ficaram para trás na rolagem.
  expect(contarForaDaVista([ficha(100), ficha(204), ficha(308), ficha(412), ficha(516)], janela)).toBe(2);
  expect(contarForaDaVista([ficha(-108), ficha(-4), ficha(100)], janela)).toBe(2);
  // Meio pixel de arredondamento não conta.
  expect(contarForaDaVista([ficha(99.6), ficha(400.4)], janela)).toBe(0);
  // Sem medida (a página ainda sem tamanho): nada a contar.
  expect(contarForaDaVista([ficha(0, 0), ficha(0, 0)], { esq: 0, dir: 0 })).toBe(0);
});
