// As datas e as horas do acordar num fuso: o dia da conta de acordadas e a próxima vez que o relógio marca uma hora.

const formatos = new Map<string, Intl.DateTimeFormat>();

/** Ano, mês, dia, hora, minuto e segundo do instante no fuso (o formatador de cada fuso fica guardado). */
export function partes(ms: number, fuso: string) {
  let f = formatos.get(fuso);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    formatos.set(fuso, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { ano: Number(p.year), mes: Number(p.month), dia: Number(p.day), hora: Number(p.hour), minuto: Number(p.minute), segundo: Number(p.second) };
}

const z = (n: number) => String(n).padStart(2, '0');

/** `AAAA-MM-DD` do instante, no fuso. */
export function diaNoFuso(ms: number, fuso: string): string {
  const p = partes(ms, fuso);
  return `${p.ano}-${z(p.mes)}-${z(p.dia)}`;
}

/** `AAAA-MM-DD` mais `n` dias (pelo calendário, sem fuso). */
export function somarDias(dia: string, n: number): string {
  const [a, m, d] = dia.split('-').map(Number);
  const t = new Date(Date.UTC(a!, m! - 1, d! + n));
  return `${t.getUTCFullYear()}-${z(t.getUTCMonth() + 1)}-${z(t.getUTCDate())}`;
}

/** O instante de `dia` às `hora` (`HH:MM`) no fuso. */
export function instante(dia: string, hora: string, fuso: string): number {
  const [a, m, d] = dia.split('-').map(Number);
  const [hh, mm] = hora.split(':').map(Number);
  const comoUtc = Date.UTC(a!, m! - 1, d!, hh!, mm!);
  // Duas voltas acertam o deslocamento também perto de uma troca de horário.
  let t = comoUtc;
  for (let i = 0; i < 2; i++) {
    const p = partes(t, fuso);
    const desl = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo) - Math.floor(t / 1000) * 1000;
    t = comoUtc - desl;
  }
  return t;
}
