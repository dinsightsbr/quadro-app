// "Espera você": o que as sessões pedem, montado do quadro que a tela já tem (`/api/quadro`), sem rota própria. Um item
// por assunto, com o motivo que mais trava na frente: a permissão (o turno está parado no meio), a pergunta, o limite da
// conta, o erro e o turno que acabou. O turno que acabou (bem ou com erro) sai da lista quando a pessoa abre o assunto,
// pela mesma regra da faixa das conversas em andamento.

import type { MotivoDoDono } from '../../../compartilhado/precisa.ts';
import type { Assunto } from '../../../compartilhado/tipos.ts';
import { montarAndamento, type Vistos } from '../navegacao/andamento.ts';

export type TipoDeEspera = 'permissao' | 'pergunta' | 'limite' | 'erro' | 'turno';

export type ItemQueEspera = {
  /** O id do assunto no quadro juntado (`<máquina>:<id>` nas pareadas). */
  id: string;
  tipo: TipoDeEspera;
  assunto: Assunto;
  /** O título como o cartão o mostra. */
  titulo: string;
  /** Desde quando (ISO); null quando não se sabe. */
  desde: string | null;
  motivos: MotivoDoDono[];
};

export const ROTULO_DA_ESPERA: Readonly<Record<TipoDeEspera, string>> = {
  permissao: 'Pedido de permissão',
  pergunta: 'Pergunta da sessão',
  limite: 'Limite da conta',
  erro: 'Erro',
  turno: 'Turno que acabou',
};

const ORDEM: Readonly<Record<TipoDeEspera, number>> = { permissao: 0, pergunta: 1, limite: 2, erro: 3, turno: 4 };

/** O fim de turno com erro, como o servidor o escreve ("O turno terminou com erro: …", "O turno parou: …"). */
const TURNO_COM_ERRO = /^O turno (?:terminou com erro|parou)\b/u;

/** O tipo de quem pede resposta, pelos motivos do assunto. */
function tipoDoPedido(a: Pick<Assunto, 'aprovacoes' | 'precisa'>): TipoDeEspera {
  const tem = (t: MotivoDoDono['tipo']) => a.precisa?.some((m) => m.tipo === t) === true;
  if (a.aprovacoes > 0 || tem('permissao')) return 'permissao';
  if (tem('pergunta')) return 'pergunta';
  if (tem('limite')) return 'limite';
  // A sessão interrompida no meio e a espera que terminou sem o Quadro conseguir acordar a sessão.
  if (tem('retomar') || tem('acordar')) return 'erro';
  return 'pergunta';
}

/** `aberto`: o assunto com o painel à vista (o turno que acaba na frente da pessoa não vira item). */
export function montarEspera(assuntos: readonly Assunto[], o: { vistos: Vistos; agora: number; aberto: string | null }): ItemQueEspera[] {
  const porId = new Map(assuntos.map((a) => [a.id, a]));
  return montarAndamento(assuntos, o)
    .flatMap((i): ItemQueEspera[] => {
      if (i.sinal !== 'pede' && i.sinal !== 'novo') return [];
      const assunto = porId.get(i.id)!;
      const tipo = i.sinal === 'pede' ? tipoDoPedido(assunto) : TURNO_COM_ERRO.test(assunto.agora ?? '') ? 'erro' : 'turno';
      return [{ id: i.id, tipo, assunto, titulo: i.titulo, desde: i.desde, motivos: assunto.precisa ?? [] }];
    })
    .map((item, n) => ({ item, n }))
    .sort((x, y) => ORDEM[x.item.tipo] - ORDEM[y.item.tipo] || x.n - y.n)
    .map((x) => x.item);
}
