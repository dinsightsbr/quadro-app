import { corValida } from '../../../compartilhado/cores.ts';
import { esperasDeFora, soEsperaDeFora } from '../../../compartilhado/esperas.ts';
import { ehPerguntaRegistrada, type MotivoDoDono } from '../../../compartilhado/precisa.ts';
import type { Assunto, EstadoCartao } from '../../../compartilhado/tipos.ts';

/** '1 filha', '3 filhas'. */
export function plural(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`;
}

/** 'agora', 'há 5 min', 'há 3 h', 'há 2 d'. */
export function haQuanto(iso: string | null, agora: number): string {
  const t = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(t)) return '';
  const min = Math.floor((agora - t) / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.floor(min / 60)} h`;
  return `há ${Math.floor(min / (24 * 60))} d`;
}

const doisDigitos = (n: number) => String(n).padStart(2, '0');

/** '25/11' para datas de outro dia e '14:32' para as de hoje. */
export function dataCurta(iso: string | null, agora: number): string {
  const t = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const hoje = new Date(agora);
  const hora = `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
  const mesmoDia = d.getFullYear() === hoje.getFullYear() && d.getMonth() === hoje.getMonth() && d.getDate() === hoje.getDate();
  return mesmoDia ? hora : `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)} ${hora}`;
}

/** Cor da conta como variável CSS: a mesma no topo, nos cartões, nas linhas e no fio. */
export function corDaConta(c: { cor: string } | undefined | null): string {
  return c && /^[a-z]+$/.test(c.cor) ? `var(--a-${c.cor})` : 'var(--ink-3)';
}

/**
 * Tom forte da cor que a pessoa deu ao assunto (amostra, minimapa, faixa da filha); null sem cor ou com cor que esta
 * versão não conhece.
 */
export function tomDoAssunto(cor: unknown): string | null {
  const c = corValida(cor);
  return c ? `var(--q-${c})` : null;
}

/** Variáveis CSS da cor do assunto para um elemento: --q (tom forte) e --qbg (fundo do cartão). Sem cor, nenhuma. */
export function varsDaCor(cor: unknown): Record<string, string> {
  const c = corValida(cor);
  return c ? { '--q': `var(--q-${c})`, '--qbg': `var(--q-${c}-bg)` } : {};
}

/**
 * Os estados de um assunto, sempre com a marca (a classe) e a frase. "Trabalhando: turno vivo" só sai do servidor com
 * prova de atividade (`servidor/quadro.ts`, `estadoDoCartao`). A espera por tarefa em segundo plano e o motivo do
 * "Precisa de você" vêm de `rotuloDoAssunto`, que é o que os cartões usam.
 */
export const ROTULO_ESTADO: Record<EstadoCartao, { texto: string; classe: string }> = {
  trabalhando: { texto: 'Trabalhando: turno vivo', classe: 'run' },
  esperando: { texto: 'Precisa de você', classe: 'wait' },
  'aguardando-mensagem': { texto: 'Aguardando sua mensagem', classe: 'idle' },
  parada: { texto: 'Parada: a próxima mensagem retoma', classe: 'parada' },
  aguardando: { texto: 'Aguardando começar', classe: 'queue' },
};

/**
 * O motivo do "Precisa de você" em poucas palavras, para o rótulo do cartão: "1 aprovação", "1 decisão" (a pergunta que
 * a sessão registrou), "1 pergunta", "responder no terminal" (juntos com "e"). Vazio sem motivo
 * (servidor de versão anterior).
 */
export function resumoDoPrecisa(precisa: MotivoDoDono[] | undefined, aprovacoes: number): string {
  const m = precisa ?? [];
  const partes: string[] = [];
  const permissao = m.find((x) => x.tipo === 'permissao');
  if (aprovacoes > 0) partes.push(aprovacoes === 1 ? '1 aprovação' : `${aprovacoes} aprovações`);
  else if (permissao) partes.push(permissao.texto.split(' (')[0]!.trim());
  // A pergunta que a sessão registrou, com as opções, é uma decisão da pessoa: "1 decisão".
  const decisoes = m.filter(ehPerguntaRegistrada).length;
  if (decisoes) partes.push(decisoes === 1 ? '1 decisão' : `${decisoes} decisões`);
  const perguntas = m.filter((x) => x.tipo === 'pergunta').length - decisoes;
  if (perguntas) partes.push(perguntas === 1 ? '1 pergunta' : `${perguntas} perguntas`);
  if (m.some((x) => x.tipo === 'retomar')) partes.push('retomar a sessão');
  // O turno cortado pelo limite da conta: trocar de conta, esperar ou continuar é com a pessoa.
  if (m.some((x) => x.tipo === 'limite')) partes.push('limite da conta');
  // Uma espera armada terminou e o Quadro não acordou a sessão: o motivo está no painel.
  if (m.some((x) => x.tipo === 'acordar')) partes.push('o Quadro não acordou');
  return partes.join(' e ');
}

/** A sessão interrompida pelo reinício ou pelo teto, quando só isso a prende: depende da pessoa, em âmbar. */
export const ROTULO_INTERROMPIDA = { texto: 'Interrompida: retome', classe: 'wait' } as const;

/** O único motivo do "Precisa de você" é retomar a sessão interrompida. */
export const soRetomar = (precisa: MotivoDoDono[] | undefined, aprovacoes = 0): boolean => aprovacoes === 0 && !!precisa?.length && precisa.every((m) => m.tipo === 'retomar');

/**
 * A espera por tarefa em segundo plano é o estado do assunto só enquanto ele não pede a pessoa: a pergunta que a sessão
 * registrou com a tarefa viva põe o assunto em "Precisa de você", e a espera continua à vista (a linha do agora do
 * cartão, a lista de esperas, a faixa do painel).
 */
export const soEsperaATarefa = (a: Pick<Assunto, 'estado' | 'segundoPlano'>): boolean => Boolean(a.segundoPlano) && a.estado !== 'esperando';

/**
 * O rótulo do estado de um assunto, como o cartão, a lista e o cabeçalho do painel devem mostrar: a espera por
 * tarefa em segundo plano ("Esperando 1 tarefa em segundo plano"), "Precisa de você: <motivo>" em âmbar (que vale por
 * cima da espera da tarefa), e os outros pela tabela acima.
 */
export function rotuloDoAssunto(a: Pick<Assunto, 'estado' | 'segundoPlano' | 'precisa' | 'aprovacoes' | 'esperas' | 'foraDoAr'>): { texto: string; classe: string } {
  if (a.segundoPlano && soEsperaATarefa(a)) return { texto: `Esperando ${a.segundoPlano.n} ${a.segundoPlano.n === 1 ? 'tarefa' : 'tarefas'} em segundo plano`, classe: 'fundo' };
  if (a.estado === 'esperando') {
    if (soRetomar(a.precisa, a.aprovacoes)) return { ...ROTULO_INTERROMPIDA };
    const motivo = resumoDoPrecisa(a.precisa, a.aprovacoes);
    return { texto: motivo ? `Precisa de você: ${motivo}` : 'Precisa de você', classe: 'wait' };
  }
  // Parado, sem nada para a pessoa responder, esperando algo de fora: o CI, a revisão ou a janela da conta. Em azul
  // neutro, e não "Aguardando sua mensagem": a vez não é da pessoa.
  if (soEsperaDeFora(a)) {
    const fora = esperasDeFora(a);
    return { texto: `Esperando: ${fora[0]!.alvo}${fora.length > 1 ? ` e mais ${fora.length - 1}` : ''}`, classe: 'espera' };
  }
  return ROTULO_ESTADO[a.estado];
}

/** Fim de um caminho, para caber numa linha: '…/quadro/.claude/worktrees/fase-1'. */
export function caminhoCurto(caminho: string | null, partes = 3): string {
  if (!caminho) return '';
  const p = caminho.split('/').filter(Boolean);
  return p.length <= partes ? caminho : `…/${p.slice(-partes).join('/')}`;
}
