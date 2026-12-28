// A lógica das abas da conversa, sem tela: que abas há, o que espera a pessoa, as mensagens que "Mandar para o chat"
// monta e os comentários de um artefato, guardados no navegador.

import type { ArtefatoConstruido, DecisaoDaConversa } from '../../../compartilhado/abasDaConversa.ts';
import { ehPerguntaRegistrada, resumoDoPedido, type MotivoDoDono } from '../../../compartilhado/precisa.ts';
import type { EventoFio, ItemTarefa } from '../../../compartilhado/tipos.ts';
import type { PerguntaPendente } from '../leitura/leitura.ts';

export type Aba = 'conversa' | 'artefatos' | 'decisoes' | 'tarefas';
export type DefAba = { id: Aba; nome: string; n: string | null; /** Em âmbar: há algo esperando a pessoa. */ pede?: boolean; /** O nome lido (com a contagem por extenso). */ rotulo: string };

/** O que espera a pessoa nesta conversa, para o grupo "Esperando você" e a contagem da aba. */
export type Pendente =
  | { tipo: 'pergunta'; id: string; pendente: PerguntaPendente }
  /** A pergunta com que o turno acabou, em texto, sem opções: responde-se pelo campo. */
  | { tipo: 'texto'; id: string; texto: string }
  /** Um pedido de permissão: aprova-se na conversa, onde o pedido aparece inteiro. */
  | { tipo: 'permissao'; id: string; titulo: string; em: string | null };

export function pendentesDaConversa(eventos: readonly EventoFio[], pergunta: PerguntaPendente | null, precisa: readonly MotivoDoDono[] | undefined): Pendente[] {
  const lista: Pendente[] = [];
  if (pergunta) lista.push({ tipo: 'pergunta', id: pergunta.id, pendente: pergunta });
  else {
    // A pergunta registrada tem as opções e aparece como `pergunta`: aqui, só a que a sessão fez em texto.
    const emTexto = precisa?.find((m) => m.tipo === 'pergunta' && !ehPerguntaRegistrada(m));
    if (emTexto) lista.push({ tipo: 'texto', id: `texto:${emTexto.desde ?? ''}`, texto: emTexto.texto });
  }
  for (const e of eventos) if (e.k === 'p' && e.situacao === 'pendente') lista.push({ tipo: 'permissao', id: e.pedidoId, titulo: resumoDoPedido(e), em: e.em });
  return lista;
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * As abas e a contagem de cada uma. No painel largo e na tela cheia as tarefas já têm a coluna ao lado do fio, e a aba
 * Tarefas não aparece.
 */
export function abasDoPainel(o: { artefatos: number | null; decididas: number | null; esperando: number; tarefas: ItemTarefa[] | null; comTarefas: boolean }): DefAba[] {
  const abas: DefAba[] = [{ id: 'conversa', nome: 'Conversa', n: null, rotulo: 'Conversa' }];
  abas.push({ id: 'artefatos', nome: 'Artefatos', n: o.artefatos ? String(o.artefatos) : null, rotulo: o.artefatos ? `Artefatos: ${o.artefatos}` : 'Artefatos' });
  const total = (o.decididas ?? 0) + o.esperando;
  if (o.esperando > 0) abas.push({ id: 'decisoes', nome: 'Decisões', n: `${o.esperando} espera`, pede: true, rotulo: `Decisões: ${plural(o.esperando, 'espera você', 'esperam você')}, ${total} no total` });
  else abas.push({ id: 'decisoes', nome: 'Decisões', n: total ? String(total) : null, rotulo: total ? `Decisões: ${total}` : 'Decisões' });
  if (o.comTarefas) {
    const feitas = o.tarefas?.filter((t) => t.estado === 'feita').length ?? 0;
    const n = o.tarefas?.length ? `${feitas} de ${o.tarefas.length}` : null;
    abas.push({ id: 'tarefas', nome: 'Tarefas', n, rotulo: n ? `Tarefas: ${feitas} de ${o.tarefas!.length} feitas` : 'Tarefas' });
  }
  return abas;
}

/**
 * Muda quando o fio ganhou algo que pode mexer nas abas (um registro, uma gravação, uma mensagem da pessoa, um pedido
 * decidido, o fim de um turno): é quando a tela relê as abas no servidor.
 */
export function marcaDasAbas(eventos: readonly EventoFio[]): string {
  let n = 0;
  let ultimo = '';
  for (const e of eventos) {
    // A mensagem da pessoa (`u`) conta: é ela que passa a pergunta registrada de "Esperando você" para "Você decidiu".
    const conta = (e.k === 'a' && e.registros) || (e.k === 't' && (e.gravou || e.respostas)) || e.k === 'u' || e.k === 'r' || (e.k === 'p' && e.situacao !== 'pendente');
    if (!conta) continue;
    n += 1;
    ultimo = `${e.id}:${e.k === 'p' ? e.situacao : e.k === 't' ? (e.resultado ?? '') : ''}`;
  }
  return `${n}:${ultimo}`;
}

/**
 * A mensagem da pessoa que pede para mudar uma decisão já tomada. Vai pela rota de mensagem de sempre, com o clique
 * dela.
 */
export function mensagemDeMudanca(d: DecisaoDaConversa, opcao: number): string {
  const nova = d.opcoes[opcao] ?? '';
  const antes = d.escolhida !== null ? d.opcoes[d.escolhida] : (d.resposta ?? null);
  const linhas = [`Quero mudar esta decisão: "${d.titulo}".`, antes ? `Antes: "${antes}".` : null, `Agora: "${nova}".`];
  if (d.origem === 'registro') linhas.push('Ajuste o que já foi feito com a opção anterior e registre a decisão de novo (o mesmo título, a nova escolhida e "por": "dono").');
  else linhas.push('Ajuste o que já foi feito com a resposta anterior.');
  return linhas.filter(Boolean).join('\n');
}

// ---------- comentários de um artefato ----------

/** `x` e `y`: a posição do ponto em % da área do artefato no visor (do canto de cima à esquerda); null: comentário sem ponto. */
export type Comentario = { x: number | null; y: number | null; texto: string };

export const MAX_COMENTARIOS = 40;
export const MAX_TEXTO_DO_COMENTARIO = 1000;
const chaveDosComentarios = (assuntoId: string, artefatoId: string) => `quadro.comentarios:${assuntoId}:${artefatoId}`;
const porcento = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v * 10) / 10)) : null);

/** Confere o que veio do navegador (ou de onde for): só comentários com texto, com a posição entre 0 e 100. */
export function comentariosValidos(v: unknown): Comentario[] {
  if (!Array.isArray(v)) return [];
  const lista: Comentario[] = [];
  for (const bruto of v) {
    if (!bruto || typeof bruto !== 'object') continue;
    const c = bruto as Partial<Comentario>;
    const texto = typeof c.texto === 'string' ? c.texto.trim().slice(0, MAX_TEXTO_DO_COMENTARIO) : '';
    if (!texto) continue;
    const x = porcento(c.x);
    const y = porcento(c.y);
    lista.push(x === null || y === null ? { x: null, y: null, texto } : { x, y, texto });
    if (lista.length >= MAX_COMENTARIOS) break;
  }
  return lista;
}

export function lerComentarios(assuntoId: string, artefatoId: string): Comentario[] {
  try {
    return comentariosValidos(JSON.parse(localStorage.getItem(chaveDosComentarios(assuntoId, artefatoId)) ?? '[]'));
  } catch {
    return [];
  }
}

export function guardarComentarios(assuntoId: string, artefatoId: string, lista: Comentario[]): void {
  try {
    const validos = comentariosValidos(lista);
    if (validos.length) localStorage.setItem(chaveDosComentarios(assuntoId, artefatoId), JSON.stringify(validos));
    else localStorage.removeItem(chaveDosComentarios(assuntoId, artefatoId));
  } catch {
    // sem armazenamento (janela privada): os comentários valem só enquanto a aba está aberta
  }
}

/** A mensagem da pessoa com os comentários numerados de um artefato, para a sessão (ou para a filha nova). */
export function mensagemDosComentarios(a: Pick<ArtefatoConstruido, 'caminho' | 'titulo'>, comentarios: readonly Comentario[]): string {
  const n = (v: number) => String(Math.round(v)).replace('.', ',');
  const linhas = comentarios.map((c, i) => `${i + 1}. ${c.x !== null && c.y !== null ? `(ponto a ${n(c.x)}% da largura e ${n(c.y)}% da altura) ` : '(sem ponto) '}${c.texto.replace(/\s*\n\s*/g, ' ')}`);
  const comPonto = comentarios.some((c) => c.x !== null);
  return [
    `Comentários sobre o artefato \`${a.caminho}\`${a.titulo ? ` ("${a.titulo}")` : ''}:`,
    '',
    ...linhas,
    ...(comPonto ? ['', 'As posições são em porcentagem da área do artefato como ele aparece no visor do Quadro, a partir do canto de cima à esquerda.'] : []),
  ].join('\n');
}

/**
 * Escreve num campo de texto controlado pelo React como se a pessoa tivesse digitado (o valor pelo setter nativo e o
 * evento `input`): é como o "Nova filha" já aberto recebe o texto dos comentários, sem enviar nada.
 */
export function preencherCampo(campo: HTMLTextAreaElement, texto: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (setter) setter.call(campo, texto);
  else campo.value = texto;
  campo.dispatchEvent(new Event('input', { bubbles: true }));
}
