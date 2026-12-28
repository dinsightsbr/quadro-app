// A hora como a tela e o servidor a mostram: sempre no fuso da máquina que está mostrando.

const formatoHora = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const doisDigitos = (n: number) => String(n).padStart(2, '0');

/** "17:00" no mesmo dia de `agora`; "qui 03/12 10:00" em outro. Vazio sem data. */
export function quando(iso: string | null | undefined, agora: number): string {
  const t = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const hora = formatoHora.format(d);
  if (d.toDateString() === new Date(agora).toDateString()) return hora;
  return `${DIAS[d.getDay()]} ${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)} ${hora}`;
}
