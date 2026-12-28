// A transcrição de fala do navegador (`SpeechRecognition`, ou `webkitSpeechRecognition` no Safari e no Chrome). Sem
// chave nem serviço do Quadro: quem transcreve é o navegador (no Safari, o do sistema). O texto nunca é mandado
// sozinho: vai para o campo, editável, e a pessoa decide se envia.

/** O pedaço da API que o Quadro usa, para os testes trocarem por um de mentira. */
export type Reconhecedor = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type Construtor = new () => Reconhecedor;

export function construtorDaFala(janela: unknown = typeof window === 'undefined' ? undefined : window): Construtor | null {
  const w = janela as { SpeechRecognition?: Construtor; webkitSpeechRecognition?: Construtor } | undefined;
  return w?.SpeechRecognition ?? w?.webkitSpeechRecognition ?? null;
}

/** O texto dos resultados até aqui, na ordem (os finais e o provisório do fim), a partir do resultado `desde`. */
export function textoFalado(results: ArrayLike<ArrayLike<{ transcript: string }>>, desde = 0): string {
  const partes: string[] = [];
  for (let i = Math.max(0, desde); i < results.length; i += 1) {
    const t = results[i]?.[0]?.transcript?.trim();
    if (t) partes.push(t);
  }
  return partes.join(' ');
}

/** Junta o que foi falado ao que já estava no campo, com um espaço (ou a quebra de linha que já havia). */
export function juntarAoCampo(antes: string, falado: string): string {
  if (!falado) return antes;
  if (!antes) return falado;
  return /\s$/.test(antes) ? `${antes}${falado}` : `${antes} ${falado}`;
}

/**
 * O que a escuta de um campo já juntou. O campo é sempre `base` mais o que foi falado desde o resultado `pular`. Cada
 * evento do reconhecedor traz a lista inteira dos resultados, e o campo era refeito a partir dela, sem olhar o que já
 * estava lá: um evento com a lista vazia, mais curta ou recomeçada (o que não dá para conferir no WebKit sem um
 * microfone de verdade) apagava do campo o que a pessoa tinha acabado de falar.
 */
export type Ditado = {
  /** O texto do campo antes da fala (ou o que a pessoa deixou nele ao mexer com a escuta ligada). */
  base: string;
  /** Quantos resultados já fazem parte de `base`. */
  pular: number;
  /** Quantos resultados o último evento trouxe. */
  vistos: number;
  /** O que foi falado depois de `base` e está no campo. */
  falado: string;
};

export const novoDitado = (base: string): Ditado => ({ base, pular: 0, vistos: 0, falado: '' });

/** A pessoa mexeu no campo com a escuta ligada: o que for falado depois entra no fim do texto novo. */
export function reancorarDitado(d: Ditado, texto: string): void {
  d.base = texto;
  d.pular = d.vistos;
  d.falado = '';
}

const comeco = (t: string): string => t.slice(0, 16).toLocaleLowerCase('pt-BR');
/** Os dois textos são a mesma fala (um é a revisão do outro), e não uma fala nova. */
const mesmaFala = (a: string, b: string): boolean => a !== '' && b !== '' && (a.toLocaleLowerCase('pt-BR').startsWith(comeco(b)) || b.toLocaleLowerCase('pt-BR').startsWith(comeco(a)));

/** Quanto do que já estava no campo o fim da fala pode encurtar: revisar a transcrição é normal; perder mais da metade, não. */
const MENOR_REVISAO = 0.5;

/**
 * Um evento de resultados do reconhecedor. Devolve o texto novo do campo, ou null quando o evento não mexe nele.
 * Nunca apaga o que já foi falado:
 * - a lista que chega vazia (ou só com resultados vazios) depois de já ter trazido fala é ignorada;
 * - a lista que recomeça (menos resultados que antes, com outra fala: o reconhecedor reiniciou por dentro depois de uma
 *   pausa) guarda no campo o que já tinha sido dito e segue com a fala nova depois;
 * - depois do "parar" (`fechando`), o fim da fala só entra se não encurtar o campo para menos da metade.
 */
export function aplicarResultados(d: Ditado, results: ArrayLike<ArrayLike<{ transcript: string }>>, fechando = false): string | null {
  const n = results.length;
  let falado = textoFalado(results, d.pular);
  if (n < d.vistos || n < d.pular) {
    const tudo = textoFalado(results, 0);
    if (d.pular > 0 || !mesmaFala(tudo, d.falado)) {
      // A lista recomeçou: o que já foi dito passa a fazer parte do campo, e a fala nova entra depois.
      if (!tudo) return null;
      d.base = juntarAoCampo(d.base, d.falado);
      d.pular = 0;
      d.falado = '';
    }
    falado = textoFalado(results, d.pular);
  }
  if (!falado && d.falado) return null;
  if (fechando && falado.length < d.falado.length * MENOR_REVISAO) return null;
  d.vistos = n;
  d.falado = falado;
  return juntarAoCampo(d.base, falado);
}

const ERROS: Record<string, string> = {
  'not-allowed': 'O navegador não deixou usar o microfone. Libere o microfone para esta página e tente de novo.',
  'service-not-allowed': 'A transcrição do navegador está desligada nesta página.',
  'audio-capture': 'Não achei um microfone.',
  network: 'A transcrição do navegador precisou da rede e não conseguiu.',
  'language-not-supported': 'O navegador não transcreve português.',
};

/** A mensagem para a pessoa; `no-speech` e `aborted` não são erro dela (parou sem falar, ou o Quadro parou). */
export function mensagemDoErro(erro: string): string | null {
  if (erro === 'no-speech' || erro === 'aborted') return null;
  return ERROS[erro] ?? `A transcrição parou (${erro}).`;
}

/** Quanto o botão precisa ficar apertado para valer como "segurar para falar": soltar depois disso para de ouvir. */
export const SEGURAR_MS = 400;

/** Depois de chegar fala, por quanto tempo as barras do botão ficam altas (o reconhecedor entrega a fala aos pedaços). */
export const FALANDO_MS = 1200;

/** O cronômetro do botão enquanto ouve: `m:ss`. */
export function tempoDeFala(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * O que um aperto do botão faz ao soltar. Um clique começa a ouvir e outro para; quem segura fala enquanto segura.
 * `comecou`: foi este aperto que começou a ouvir (senão, já ouvia, e o aperto é para parar).
 */
export function pararAoSoltar(aperto: { comecou: boolean; em: number }, agora: number): boolean {
  return !aperto.comecou || agora - aperto.em >= SEGURAR_MS;
}
