const LEMBRETE = /<system-reminder>[\s\S]*?<\/system-reminder>/g;
const SO_COMANDO = /^<(command-[a-z]+|local-command-[a-z]+|bash-(input|stdout|stderr))>/;

/** Tira os blocos que o Claude Code injeta na mensagem do usuário e os espaços das pontas. */
export function limparTextoUsuario(txt: string): string {
  return txt.replace(LEMBRETE, '').trim();
}

/** A mensagem é só um comando do Claude Code (`/clear`, saída de `!ls`…) ou ficou vazia depois da limpeza. */
export function ehSoComando(txt: string): boolean {
  const limpo = limparTextoUsuario(txt);
  return limpo === '' || SO_COMANDO.test(limpo);
}

/** Corta em `max` caracteres (com as reticências dentro do limite); o que cabe fica como está, sem mexer nos espaços. */
export const cortar = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

/** Uma linha só, com espaços colapsados; se passar de `max`, corta na palavra e põe reticências. */
export function encurtar(txt: string, max: number): string {
  const linha = txt.replace(/\s+/g, ' ').trim();
  if (linha.length <= max) return linha;
  const corte = linha.slice(0, Math.max(1, max - 1));
  const espaco = corte.lastIndexOf(' ');
  return `${(espaco >= max / 2 ? corte.slice(0, espaco) : corte).trimEnd()}…`;
}

function texto(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

function caminhoCurto(p: string): string {
  return p.split('/').filter(Boolean).slice(-2).join('/');
}

const MAX_ACAO = 120;

/** Resumo de uma ação do Claude (bloco tool_use) em uma linha: "Bash: Roda os testes". */
export function resumirAcao(nome: string, input: unknown): string {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  if (nome.startsWith('mcp__')) {
    const [, servidor, ...resto] = nome.split('__');
    return `${servidor}: ${resto.join('__')}`;
  }
  let detalhe: string | null = null;
  if (nome === 'Bash') detalhe = texto(i.description) ?? texto(i.command)?.split('\n')[0] ?? null;
  else if (nome === 'TaskCreate') detalhe = texto(i.subject);
  else if (nome === 'TaskUpdate' || nome === 'TaskGet') detalhe = texto(i.subject) ?? (texto(i.taskId) ? `#${i.taskId as string}${texto(i.status) ? ` ${i.status as string}` : ''}` : null);
  else if (texto(i.file_path)) detalhe = caminhoCurto(i.file_path as string);
  else if (texto(i.notebook_path)) detalhe = caminhoCurto(i.notebook_path as string);
  else detalhe = texto(i.pattern) ?? texto(i.url) ?? texto(i.query) ?? texto(i.description) ?? texto(i.skill) ?? texto(i.subject);
  return detalhe ? `${nome}: ${encurtar(detalhe, MAX_ACAO)}` : nome;
}
