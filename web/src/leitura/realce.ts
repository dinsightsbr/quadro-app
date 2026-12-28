// Realce simples do código em bloco: palavra-chave, texto entre aspas, número e comentário, por família de
// linguagem. Não é um analisador: errar uma cor não muda o texto, que sai sempre inteiro e como veio.

export type Pedaco = { t: 'k' | 's' | 'n' | 'c' | null; v: string };

type Familia = { comentarios: string[]; aspas: string[]; chaves: string[]; semCaixa?: boolean };

const C_LIKE = ['//[^\\n]*', '/\\*[\\s\\S]*?\\*/'];
const HASH = ['#[^\\n]*'];
const ASPAS = ['"(?:\\\\.|[^"\\\\\\n])*"', "'(?:\\\\.|[^'\\\\\\n])*'"];

const JS = 'const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of this super null undefined true false type interface enum as implements readonly public private protected static yield void delete';
const PY = 'def return if elif else for while in not and or is import from as class try except finally raise with lambda yield pass break continue None True False async await global nonlocal assert del print self';
const SH = 'if then else elif fi for while do done case esac in function return export local readonly echo exit set unset source cd test true false';
const SQL = 'select from where and or not insert into values update set delete create table alter drop index join left right inner outer on group by order having limit offset as distinct union all null is in exists case when then else end primary key references default begin commit rollback grant revoke function returns language policy';
const GO = 'func package import return if else for range switch case break continue go defer select chan map struct interface type var const nil true false';
const RUST = 'fn let mut pub use mod struct enum impl trait match if else for while loop return break continue as self Self crate super where async await move ref true false None Some Ok Err';
const SWIFT = 'func let var return if else guard for while repeat switch case break continue import struct class enum protocol extension self Self init deinit throws throw try catch defer in nil true false public private internal static';

const FAMILIAS: Record<string, Familia> = {
  js: { comentarios: C_LIKE, aspas: [...ASPAS, '`(?:\\\\.|[^`\\\\])*`'], chaves: JS.split(' ') },
  py: { comentarios: HASH, aspas: ['"""[\\s\\S]*?"""', "'''[\\s\\S]*?'''", ...ASPAS], chaves: PY.split(' ') },
  sh: { comentarios: HASH, aspas: ASPAS, chaves: SH.split(' ') },
  sql: { comentarios: ['--[^\\n]*', '/\\*[\\s\\S]*?\\*/'], aspas: ASPAS, chaves: SQL.split(' '), semCaixa: true },
  json: { comentarios: [], aspas: ['"(?:\\\\.|[^"\\\\\\n])*"'], chaves: ['true', 'false', 'null'] },
  yaml: { comentarios: HASH, aspas: ASPAS, chaves: ['true', 'false', 'null', 'yes', 'no'] },
  go: { comentarios: C_LIKE, aspas: [...ASPAS, '`[^`]*`'], chaves: GO.split(' ') },
  rust: { comentarios: C_LIKE, aspas: ['"(?:\\\\.|[^"\\\\])*"'], chaves: RUST.split(' ') },
  swift: { comentarios: C_LIKE, aspas: ['"(?:\\\\.|[^"\\\\\\n])*"'], chaves: SWIFT.split(' ') },
  css: { comentarios: ['/\\*[\\s\\S]*?\\*/'], aspas: ASPAS, chaves: ['important', 'inherit', 'initial', 'none', 'auto'] },
};

const APELIDOS: Record<string, string> = {
  js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', tsx: 'js', typescript: 'js', javascript: 'js', java: 'js', kotlin: 'js', kt: 'js', c: 'js', cpp: 'js', 'c++': 'js', cs: 'js', csharp: 'js', dart: 'js', php: 'js',
  py: 'py', python: 'py', rb: 'py', ruby: 'py',
  sh: 'sh', bash: 'sh', zsh: 'sh', shell: 'sh', console: 'sh', dockerfile: 'sh', make: 'sh', makefile: 'sh', toml: 'yaml', ini: 'yaml',
  sql: 'sql', psql: 'sql', postgres: 'sql', postgresql: 'sql', plpgsql: 'sql',
  json: 'json', jsonc: 'js', json5: 'js',
  yaml: 'yaml', yml: 'yaml',
  go: 'go', golang: 'go', rust: 'rust', rs: 'rust', swift: 'swift', css: 'css', scss: 'css', less: 'css',
};

const cache = new Map<string, RegExp>();

function padrao(nome: string, f: Familia): RegExp {
  const pronto = cache.get(nome);
  if (pronto) return pronto;
  const grupos = [
    f.comentarios.length ? `(${f.comentarios.join('|')})` : '(?!)',
    `(${f.aspas.join('|')})`,
    '(\\b\\d+(?:\\.\\d+)?\\b)',
    f.chaves.length ? `(\\b(?:${f.chaves.join('|')})\\b)` : '(?!)',
  ];
  const r = new RegExp(grupos.join('|'), f.semCaixa ? 'gi' : 'g');
  cache.set(nome, r);
  return r;
}

export function realcar(codigo: string, lang: string | null): Pedaco[] {
  const nome = lang ? APELIDOS[lang.toLowerCase()] : undefined;
  const f = nome ? FAMILIAS[nome] : undefined;
  if (!nome || !f || codigo.length > 60_000) return [{ t: null, v: codigo }];
  const r = padrao(nome, f);
  r.lastIndex = 0;
  const saida: Pedaco[] = [];
  let ultimo = 0;
  for (let m = r.exec(codigo); m; m = r.exec(codigo)) {
    if (m[0] === '') {
      r.lastIndex += 1;
      continue;
    }
    if (m.index > ultimo) saida.push({ t: null, v: codigo.slice(ultimo, m.index) });
    saida.push({ t: m[1] !== undefined ? 'c' : m[2] !== undefined ? 's' : m[3] !== undefined ? 'n' : 'k', v: m[0] });
    ultimo = m.index + m[0].length;
  }
  if (ultimo < codigo.length) saida.push({ t: null, v: codigo.slice(ultimo) });
  return saida;
}
