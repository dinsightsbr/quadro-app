// O que o assunto precisa da pessoa. "Precisa de você" só quando há algo a responder: um pedido de permissão ou uma
// pergunta com que a sessão fechou o turno. O turno que só acabou, sem pergunta, é "Aguardando sua mensagem".
//
// A regra da pergunta (`perguntaDoFim`): a última linha não vazia, sem a marcação do Markdown nas pontas, termina com "?"
// (aceitando `)`, aspas, `*`, `_` e `` ` `` depois). A pergunta é a última frase dessa linha.
// O Quadro nega o `AskUserQuestion` às sessões (`servidor/sessoes/sdk.ts`): a sessão pergunta em texto.
//
// A pergunta que a sessão **registra** (o bloco `pergunta`) não depende de como a mensagem termina. Fica aberta até a
// pessoa mandar uma mensagem ou a sessão registrar a `decisao` de mesmo título, e vira um motivo `pergunta` com as
// `opcoes` (`motivoDaPerguntaRegistrada`). Com ela, a pergunta lida do fim do texto não entra.

/**
 * `retomar`: a sessão foi interrompida pelo reinício ou pelo teto, e só anda com a mensagem da pessoa (`interrompida.ts`).
 * `limite`: o turno foi cortado pelo limite da conta (`limiteDaConta.ts`).
 * `acordar`: uma espera armada terminou e o Quadro **não** acordou a sessão (pergunta ou permissão pendente, conta sem
 * limite, teto do dia, correções do CI esgotadas); o texto é fixo, do Quadro (`compartilhado/acordar.ts`), e sai com a
 * próxima mensagem da pessoa.
 */
export type TipoMotivo = 'permissao' | 'pergunta' | 'retomar' | 'limite' | 'acordar';

/**
 * Um motivo de "Precisa de você", numa linha. `desde`: ISO, quando se sabe. `opcoes`: só na pergunta que a sessão
 * **registrou** (o bloco `pergunta` de `compartilhado/abasDaConversa.ts`); aí `texto` é o título dela, `padrao` é uma das
 * opções e `porque`, a linha dela. A tela a chama de "decisão" e mostra as opções em botões.
 */
export type MotivoDoDono = { tipo: TipoMotivo; texto: string; desde: string | null; padrao?: string | null; opcoes?: string[]; porque?: string | null };

/** O motivo de uma pergunta registrada que espera a pessoa. */
export function motivoDaPerguntaRegistrada(p: { titulo: string; opcoes: string[]; padrao: number | null; porque: string | null; em: string | null }): MotivoDoDono {
  return { tipo: 'pergunta', texto: p.titulo, desde: p.em, padrao: p.padrao !== null ? (p.opcoes[p.padrao] ?? null) : null, opcoes: [...p.opcoes], ...(p.porque ? { porque: p.porque } : {}) };
}

/** O motivo é uma pergunta registrada, com as opções (e não a pergunta lida do fim do texto). */
export const ehPerguntaRegistrada = (m: MotivoDoDono): m is MotivoDoDono & { opcoes: string[] } =>
  m.tipo === 'pergunta' && Array.isArray(m.opcoes) && m.opcoes.length >= 2 && m.opcoes.every((o) => typeof o === 'string');

export type PerguntaDoTurno = { texto: string };

const MAX_PERGUNTA = 200;
const MAX_COMANDO = 80;

function encurtar(txt: string, max: number): string {
  const linha = txt.replace(/\s+/g, ' ').trim();
  if (linha.length <= max) return linha;
  const corte = linha.slice(0, max - 1);
  const espaco = corte.lastIndexOf(' ');
  return `${(espaco >= max / 2 ? corte.slice(0, espaco) : corte).trimEnd()}…`;
}

const FECHO = /[)\]"'”’»*_`\s]+$/u;
const MARCAS_DO_COMECO = /^(?:[-*+>]\s+|#{1,6}\s+|\d+[.)]\s+|[*_`]+)+/u;

/** A pergunta com que a última mensagem do turno termina, ou null (a regra está no começo do arquivo). */
export function perguntaDoFim(txt: string): PerguntaDoTurno | null {
  const t = (txt ?? '').trim();
  if (!t) return null;
  if (t.endsWith('```')) return null;
  const linhas = t.split('\n').map((l) => l.trim()).filter(Boolean);
  const ultima = linhas.at(-1) ?? '';
  const semFecho = ultima.replace(FECHO, '');
  if (!semFecho.endsWith('?')) return null;
  const limpa = ultima.replace(MARCAS_DO_COMECO, '').replace(/[*_`]+$/u, '').trim();
  // A última frase: o que vem depois do último fim de frase (". ", "! ", "? ") antes do "?" final.
  const corpo = limpa.slice(0, limpa.lastIndexOf('?'));
  let inicio = 0;
  for (const m of corpo.matchAll(/[.!?…]\s+/gu)) inicio = m.index! + m[0].length;
  const frase = limpa.slice(inicio).trim();
  return frase ? { texto: encurtar(frase, MAX_PERGUNTA) } : null;
}

/** A linha de um pedido de permissão: "Bash · git fetch origin main" (a primeira linha do pedido, sem o nome repetido). */
export function resumoDoPedido(p: { ferramenta: string; txt: string }): string {
  const primeira = (p.txt.split('\n').find((l) => l.trim()) ?? '').trim();
  const semNome = primeira.startsWith(`${p.ferramenta} `) ? primeira.slice(p.ferramenta.length + 1) : primeira === p.ferramenta ? '' : primeira;
  return semNome ? `${p.ferramenta} · ${encurtar(semNome, MAX_COMANDO)}` : p.ferramenta;
}

/** "aprovar 1 comando: Bash · git fetch…" ou "aprovar 2 pedidos: Edit · x.ts e mais 1". */
export function textoDaPermissao(pedidos: { ferramenta: string; txt: string }[]): string {
  const n = pedidos.length;
  if (!n) return 'aprovar um pedido de permissão';
  const comandos = pedidos.every((p) => p.ferramenta === 'Bash');
  const nome = comandos ? (n === 1 ? 'comando' : 'comandos') : n === 1 ? 'pedido' : 'pedidos';
  return `aprovar ${n} ${nome}: ${resumoDoPedido(pedidos[0]!)}${n > 1 ? ` e mais ${n - 1}` : ''}`;
}

/** A linha que o cartão, a lista e o compositor mostram para um motivo. */
export function linhaDoMotivo(m: MotivoDoDono): string {
  if (ehPerguntaRegistrada(m)) return `Precisa de você: decisão · ${m.texto}`;
  // O limite da conta diz tudo sozinho: "Sem limite na conta Trabalho até 14:20".
  if (m.tipo === 'limite') return m.texto ? `${m.texto[0]!.toLocaleUpperCase('pt-BR')}${m.texto.slice(1)}` : 'Sem limite na conta';
  return `Precisa de você: ${m.texto}`;
}
