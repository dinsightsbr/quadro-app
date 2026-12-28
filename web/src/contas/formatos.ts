// Os textos da tela "Contas". Só funções puras.

/** Quanto falta até `iso`: '30 min', '35 h', '4 d 18 h'; 'já passou'; '' quando não é uma data. */
export function faltam(iso: string | null | undefined, agora: number): string {
  const t = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(t)) return '';
  const min = Math.floor((t - agora) / 60_000);
  if (min <= 0) return 'já passou';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

/** Há quanto tempo a leitura de uso saiu; null sem leitura. */
export function idadeDaLeitura(iso: string | null | undefined, agora: number): string | null {
  const t = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(t)) return null;
  const min = Math.max(0, Math.floor((agora - t) / 60_000));
  return min < 1 ? 'agora' : min < 60 ? `há ${min} min` : min < 48 * 60 ? `há ${Math.floor(min / 60)} h` : `há ${Math.floor(min / 1440)} d`;
}
