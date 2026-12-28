// O que o cartão do Mapa mostra: uma coisa só quando o título repete o objetivo, o estado curto e sempre igual, e o
// lugar fixo de cada zona (quantas linhas a zona do "agora" tem e como elas se dividem).

import { expect, test } from 'vitest';
import type { Assunto } from '../../../compartilhado/tipos.ts';
import { dividirZona, estadoCurto, linhasDaZona, textoDoCartao, tituloParaMostrar, tituloRepeteObjetivo } from './cartao.ts';

const OBJETIVO = 'A loja deu "pode subir" (12/05/2026) para as duas versões do PR #148, teste e produção, e a tabela de preços entra junto com a versão';

test('o título que é só o começo do objetivo (ou igual a ele) repete o objetivo', () => {
  expect(tituloRepeteObjetivo('A loja deu "pode subir" (12/05/2026) pa…', OBJETIVO)).toBe(true);
  expect(tituloRepeteObjetivo('A loja deu "pode subir" (12/05/2026) para as duas versões do PR #148, teste e…', OBJETIVO)).toBe(true);
  expect(tituloRepeteObjetivo(OBJETIVO, OBJETIVO)).toBe(true);
  // Espaços, quebras de linha e caixa não fazem diferença: o servidor colapsa os espaços ao cortar.
  expect(tituloRepeteObjetivo('arrumar o   login do site', 'Arrumar o login\ndo site, sem erro 500')).toBe(true);
  expect(tituloRepeteObjetivo('https://claude.ai/code/cshk_01', 'https://claude.ai/code/cshk_01')).toBe(true);
  // O título que contém o objetivo inteiro também repete.
  expect(tituloRepeteObjetivo('Login sem erro 500 e com teste', 'Login sem erro 500')).toBe(true);
});

test('título de verdade e objetivo diferente não se repetem', () => {
  expect(tituloRepeteObjetivo('Cadastro com validação por SMS', 'Validar o número por SMS antes de criar a conta')).toBe(false);
  expect(tituloRepeteObjetivo('Arrumar o login', 'Login sem erro 500')).toBe(false);
  expect(tituloRepeteObjetivo('Arrumar o login', null)).toBe(false);
  expect(tituloRepeteObjetivo('', '   ')).toBe(false);
});

test('título repetido: o cartão mostra só o objetivo, inteiro, como texto principal', () => {
  const t = textoDoCartao({ titulo: 'A loja deu "pode subir" (12/05/2026) pa…', objetivo: OBJETIVO }, false);
  expect(t.modo).toBe('objetivo');
  expect(t.principal).toBe(OBJETIVO);
  expect(t.titulo).toBeNull();
  expect(t.dica).toBe(OBJETIVO);
});

test('título de verdade sem objetivo: só o título, sem a caixa "Sem objetivo fixado"', () => {
  const t = textoDoCartao({ titulo: 'Cadastro com validação por SMS', objetivo: null }, false);
  expect(t).toEqual({ modo: 'titulo', principal: 'Cadastro com validação por SMS', titulo: 'Cadastro com validação por SMS', objetivo: null, dica: 'Cadastro com validação por SMS' });
});

test('título e objetivo diferentes: o título em cima e o objetivo embaixo', () => {
  const t = textoDoCartao({ titulo: 'Arrumar o login', objetivo: 'Login sem erro 500' }, false);
  expect(t.modo).toBe('ambos');
  expect(t.principal).toBe('Arrumar o login');
  expect(t.titulo).toBe('Arrumar o login');
  expect(t.objetivo).toBe('Login sem erro 500');
});

test('o título que contém o objetivo inteiro fica sozinho (o objetivo não acrescenta nada)', () => {
  const t = textoDoCartao({ titulo: 'Login sem erro 500 e com teste', objetivo: 'Login sem erro 500' }, false);
  expect(t.modo).toBe('titulo');
  expect(t.principal).toBe('Login sem erro 500 e com teste');
});

test('a filha mostra só o título (o objetivo é o da raiz)', () => {
  expect(textoDoCartao({ titulo: 'Testes do login', objetivo: 'Testes do login' }, true).modo).toBe('titulo');
});

test('o título que é só um endereço aparece sem o esquema, a consulta e a âncora; o dado não muda', () => {
  expect(tituloParaMostrar('https://claude.ai/code/cshk_01ABC?x=1#fim')).toBe('claude.ai/code/cshk_01ABC');
  expect(tituloParaMostrar('http://www.exemplo.com.br/')).toBe('exemplo.com.br');
  // Cortado pelo servidor: as reticências ficam.
  expect(tituloParaMostrar('https://claude.ai/code/cshk_01ABCDEFGHIJ…')).toBe('claude.ai/code/cshk_01ABCDEFGHIJ…');
  // Endereço no meio de uma frase não é mexido.
  expect(tituloParaMostrar('Ver https://exemplo.com/a e arrumar')).toBe('Ver https://exemplo.com/a e arrumar');
  // O cartão com o endereço no título e no objetivo: uma coisa só, sem o esquema, e o endereço inteiro na dica.
  const t = textoDoCartao({ titulo: 'https://claude.ai/code/cshk_01ABC', objetivo: 'https://claude.ai/code/cshk_01ABC' }, false);
  expect(t.modo).toBe('objetivo');
  expect(t.principal).toBe('claude.ai/code/cshk_01ABC');
  expect(t.dica).toBe('https://claude.ai/code/cshk_01ABC');
});

test('a primeira mensagem crua como título: sem a marcação do começo e numa linha só', () => {
  expect(tituloParaMostrar('## Arrumar   o login\ndo site')).toBe('Arrumar o login do site');
  expect(tituloParaMostrar('- conferir o deploy')).toBe('conferir o deploy');
  // "#123" é o número de uma issue, não um título de Markdown.
  expect(tituloParaMostrar('#123 Login sem erro 500')).toBe('#123 Login sem erro 500');
  expect(tituloParaMostrar('   ')).toBe('Sem título');
});

const assunto = (extra: Partial<Assunto>): Pick<Assunto, 'estado' | 'segundoPlano' | 'precisa' | 'aprovacoes'> => ({ estado: 'parada', aprovacoes: 0, ...extra }) as Assunto;

test('o estado do cartão é curto e sempre igual por estado; a frase inteira fica na dica', () => {
  expect(estadoCurto(assunto({ estado: 'trabalhando' }))).toEqual({ texto: 'Trabalhando', classe: 'run', dica: 'Trabalhando: turno vivo', pede: false });
  expect(estadoCurto(assunto({ estado: 'parada' }))).toEqual({ texto: 'Parada', classe: 'parada', dica: 'Parada: a próxima mensagem retoma', pede: false });
  expect(estadoCurto(assunto({ estado: 'aguardando-mensagem' }))).toMatchObject({ texto: 'Aguardando sua mensagem', classe: 'idle', pede: false });
  expect(estadoCurto(assunto({ estado: 'aguardando' }))).toMatchObject({ texto: 'Aguardando começar', classe: 'queue', pede: false });
  expect(estadoCurto(assunto({ estado: 'trabalhando', segundoPlano: { n: 3, descricao: 'x', desde: '' } }))).toEqual({ texto: 'Em segundo plano', classe: 'fundo', dica: 'Esperando 3 tarefas em segundo plano', pede: false });
});

test('precisa da pessoa: "Precisa de você", igual para qualquer motivo, com o motivo na dica', () => {
  const pergunta = estadoCurto(assunto({ estado: 'esperando', precisa: [{ tipo: 'pergunta', texto: 'Sigo com a A?', desde: null }] }));
  expect(pergunta).toEqual({ texto: 'Precisa de você', classe: 'wait', dica: 'Precisa de você: 1 pergunta', pede: true });
  const decisao = estadoCurto(assunto({ estado: 'esperando', aprovacoes: 2, precisa: [{ tipo: 'permissao', texto: 'aprovar 2 comandos', desde: null }, { tipo: 'pergunta', texto: 'E depois?', desde: null }] }));
  expect(decisao.texto).toBe('Precisa de você');
  expect(decisao.dica).toBe('Precisa de você: 2 aprovações e 1 pergunta');
  // Servidor de versão anterior: sem motivo.
  expect(estadoCurto(assunto({ estado: 'esperando' }))).toEqual({ texto: 'Precisa de você', classe: 'wait', dica: 'Precisa de você', pede: true });
  // A interrompida pelo reinício também depende da pessoa.
  expect(estadoCurto(assunto({ estado: 'esperando', precisa: [{ tipo: 'retomar', texto: 'retomar', desde: null }] }))).toEqual({ texto: 'Interrompida', classe: 'wait', dica: 'Interrompida: retome', pede: true });
});

test('a zona do "agora" tem um número fixo de linhas por desenho do cartão', () => {
  expect(linhasDaZona({ modo: 'ambos', filha: false, comElo: true, comRodape: false })).toBe(2);
  expect(linhasDaZona({ modo: 'objetivo', filha: false, comElo: true, comRodape: false })).toBe(2);
  expect(linhasDaZona({ modo: 'objetivo', filha: false, comElo: false, comRodape: false })).toBe(3);
  expect(linhasDaZona({ modo: 'titulo', filha: false, comElo: true, comRodape: false })).toBe(4);
  expect(linhasDaZona({ modo: 'titulo', filha: false, comElo: false, comRodape: false })).toBe(5);
  expect(linhasDaZona({ modo: 'titulo', filha: true, comElo: false, comRodape: false })).toBe(2);
  expect(linhasDaZona({ modo: 'titulo', filha: true, comElo: false, comRodape: true })).toBe(1);
});

test('a zona divide as linhas entre os motivos da pessoa e a frase do agora, sem passar do total', () => {
  const m = (n: number) => Array.from({ length: n }, (_, i) => ({ tipo: 'pergunta' as const, texto: `p${i}`, desde: null }));
  expect(dividirZona(2, [])).toEqual({ motivos: [], mais: 0, esperas: 0, agora: 2});
  expect(dividirZona(2, m(1))).toMatchObject({ mais: 0, agora: 1 });
  expect(dividirZona(2, m(1)).motivos).toHaveLength(1);
  // Dois motivos numa zona de duas linhas: os dois, sem a frase.
  expect(dividirZona(2, m(2))).toMatchObject({ mais: 0, agora: 0 });
  // Três motivos: os dois primeiros à vista, e o terceiro contado.
  const tres = dividirZona(4, m(3));
  expect(tres.motivos.map((x) => x.texto)).toEqual(['p0', 'p1']);
  expect(tres.mais).toBe(1);
  expect(tres.agora).toBe(2);
  // A filha com rodapé tem uma linha só: o motivo fica com ela.
  expect(dividirZona(1, m(2))).toMatchObject({ mais: 1, agora: 0 });
  expect(dividirZona(1, m(2)).motivos).toHaveLength(1);
});
