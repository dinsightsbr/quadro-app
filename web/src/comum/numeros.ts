// Horas, dinheiro e duração das telas Contas e Custos. As horas vão no fuso de quem olha a tela.

const formato = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const soHora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

const partes = (f: Intl.DateTimeFormat, t: number): Record<string, string> => Object.fromEntries(f.formatToParts(new Date(t)).map((p) => [p.type, p.value]));

/** '02/12 06:15'; '' quando não é uma data. */
export function diaEHora(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(t)) return '';
  const p = partes(formato, t);
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

/** '06:15:42', para "lido às". */
export function horaCurta(t: number): string {
  const p = partes(soHora, t);
  return `${p.hour}:${p.minute}:${p.second}`;
}

/** 'US$ 3,50'. */
export const usd = (n: number | null | undefined): string => `US$ ${(typeof n === 'number' && Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** '900 ms', '12,4 s', '3 min'. */
export function duracao(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
  return `${Math.round(ms / 60_000)} min`;
}

/** Só link https vira link na tela (o texto vem do GitHub). */
export const linkSeguro = (url: unknown): string | null => (typeof url === 'string' && /^https:\/\//.test(url) ? url : null);
