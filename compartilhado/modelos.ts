// Os modelos que o Quadro oferece no "Novo assunto" e no seletor da sessão. A lista vem do Claude Code de cada conta
// (`supportedModels()` do Claude Agent SDK, lida de carona quando uma sessão do Quadro abre;
// `servidor/sessoes/modelos.ts`). A lista fixa daqui é só a reserva.
//
// A lista lida é DADO DE FORA: aqui ela é conferida (forma, tamanho, caracteres de id), a linha `default` sai, o apelido
// e o id exato viram uma opção só, e o que o Quadro grava e manda como modelo continua sendo o id exato.

import { nomeDoModelo, partesDoModelo } from './custos.ts';
import type { UsoConta } from './tipos.ts';

export type ModeloDoQuadro = { id: string; nome: string };

/** Um modelo da lista lida. `anterior`: há um apelido da mesma família apontando para uma versão mais nova. */
export type ModeloLido = ModeloDoQuadro & { anterior?: true };

export const FABLE = 'claude-fable-5-2';

/**
 * A forma de nome de modelo que o servidor aceita num pedido (letras, números e `_ . : [ ] -`, até 80 caracteres). Nada
 * além disso vira `--model`; a lista lida do Claude Code passa pela mesma conferência.
 */
export const FORMA_DE_MODELO = /^[\w.:[\]-]{1,80}$/;
export const ehNomeDeModelo = (v: unknown): v is string => typeof v === 'string' && FORMA_DE_MODELO.test(v);

/**
 * A reserva: uma lista fixa. Vale quando esta máquina ainda não tem leitura nenhuma do Claude Code (Quadro
 * recém-instalado, simular) e quando o servidor do assunto é de versão anterior e não manda a lista.
 */
export const MODELOS_DE_RESERVA: readonly ModeloDoQuadro[] = [FABLE, 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'].map((id) => ({ id, nome: nomeDoModelo(id) ?? id }));

/**
 * A lista de modelos de uma conta, como o servidor a guarda e a API a entrega. `padrao`: o modelo da linha `default` (o
 * que "Padrão da conta" quer dizer nesta conta). `versao`: a do Claude Code que respondeu. `deOutraConta`: esta conta
 * ainda não abriu sessão pelo Quadro, e a lista é a leitura mais recente de outra conta desta máquina.
 */
export type ModelosDaConta = {
  modelos: ModeloLido[];
  padrao: ModeloDoQuadro | null;
  lidoEm: string;
  versao: string | null;
  deOutraConta?: true;
};

/** Mais linhas do que isto não é uma lista de modelos: nada dela entra. */
export const MAX_LINHAS_DO_SDK = 80;
/** O teto de opções que ficam de uma leitura. */
export const MAX_MODELOS = 40;
const MAX_NOME = 40;
const MARCA = /\[([A-Za-z0-9]{1,8})\]$/;

/** O nome que veio de fora, como texto de uma linha: sem caractere de controle nem marca de direção, e curto. */
function nomeLimpo(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t ? t.slice(0, MAX_NOME) : null;
}

/** O nome à vista: o de `nomeDoModelo` quando ele reconhece o id; senão o `displayName`, como texto. A variante leva a marca. */
function nomeAVista(id: string, displayName: string): string {
  const marca = MARCA.exec(id)?.[1] ?? null;
  const semMarca = marca ? id.slice(0, id.length - marca.length - 2) : id;
  const reconhecido = nomeDoModelo(semMarca);
  const base = reconhecido && reconhecido !== semMarca ? reconhecido : displayName;
  return marca && !base.toLowerCase().includes(marca.toLowerCase()) ? `${base} (${marca.toUpperCase()})` : base;
}

const maior = (a: { maior: number; menor: number | null }, b: { maior: number; menor: number | null }) => a.maior > b.maior || (a.maior === b.maior && (a.menor ?? 0) > (b.menor ?? 0));

/**
 * Da resposta de `supportedModels()` (dado de fora) às opções do Quadro. A linha `default` sai e vira `padrao`; o apelido
 * (`opus`) e o id exato dele (`resolvedModel`) viram uma opção só, com o id exato; sem repetição, na ordem em que vieram.
 * A variante (`opus[1m]`, se vier) fica como opção à parte, com a marca no id e no nome: é outro contexto e outro preço,
 * e a pessoa escolhe sabendo. Linha de forma ruim (campo que não é texto, id fora de `FORMA_DE_MODELO`) não entra; lista
 * que não é lista, vazia ou enorme é null (fica a leitura anterior).
 */
export function lerModelosDoSdk(bruto: unknown): { modelos: ModeloLido[]; padrao: ModeloDoQuadro | null } | null {
  if (!Array.isArray(bruto) || bruto.length === 0 || bruto.length > MAX_LINHAS_DO_SDK) return null;
  const modelos: ModeloLido[] = [];
  /** A versão mais nova que um apelido aponta, por família. */
  const atuais = new Map<string, { maior: number; menor: number | null }>();
  /** As linhas que vieram pelo id exato (não por apelido): candidatas a "anterior". */
  const porId = new Set<string>();
  let padrao: ModeloDoQuadro | null = null;
  for (const linha of bruto) {
    if (!linha || typeof linha !== 'object') continue;
    const { value, resolvedModel, displayName } = linha as Record<string, unknown>;
    if (!ehNomeDeModelo(value)) continue;
    if (resolvedModel !== undefined && resolvedModel !== null && !ehNomeDeModelo(resolvedModel)) continue;
    const nome = nomeLimpo(displayName);
    if (!nome) continue;
    const resolvido = typeof resolvedModel === 'string' ? resolvedModel : null;
    if (value === 'default') {
      if (resolvido && !padrao) padrao = { id: resolvido, nome: nomeAVista(resolvido, resolvido) };
      continue;
    }
    // A marca da variante (`[1m]`) que veio só no apelido vai para o id exato também.
    const marca = MARCA.exec(value)?.[0] ?? '';
    const id = resolvido ? (marca && !MARCA.test(resolvido) ? `${resolvido}${marca}` : resolvido) : value;
    if (!ehNomeDeModelo(id) || modelos.some((m) => m.id === id)) continue;
    const partes = partesDoModelo(id);
    if (partesDoModelo(value)) porId.add(id);
    else if (partes) {
      const ja = atuais.get(partes.familia);
      if (!ja || maior(partes, ja)) atuais.set(partes.familia, partes);
    }
    modelos.push({ id, nome: nomeAVista(id, nome) });
    if (modelos.length >= MAX_MODELOS) break;
  }
  if (!modelos.length) return null;
  for (const m of modelos) {
    const partes = porId.has(m.id) ? partesDoModelo(m.id) : null;
    const atual = partes ? atuais.get(partes.familia) : undefined;
    if (partes && atual && maior(atual, partes)) m.anterior = true;
  }
  return { modelos, padrao };
}

const ehModelo = (v: unknown): v is ModeloDoQuadro => !!v && typeof v === 'object' && ehNomeDeModelo((v as ModeloDoQuadro).id) && nomeLimpo((v as ModeloDoQuadro).nome) === (v as ModeloDoQuadro).nome;

/**
 * A lista de uma conta lida de volta (do arquivo da pasta de dados, ou da API de outra máquina): a mesma conferência de
 * forma. O que não confere é null, e quem pediu fica sem leitura (vale a reserva).
 */
export function lerModelosDaConta(v: unknown): ModelosDaConta | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.modelos) || o.modelos.length === 0 || o.modelos.length > MAX_MODELOS || !o.modelos.every(ehModelo)) return null;
  if (typeof o.lidoEm !== 'string' || Number.isNaN(Date.parse(o.lidoEm))) return null;
  if (o.padrao !== null && o.padrao !== undefined && !ehModelo(o.padrao)) return null;
  const versao = typeof o.versao === 'string' && /^[\w.+-]{1,40}$/.test(o.versao) ? o.versao : null;
  const vistos = new Set<string>();
  const modelos: ModeloLido[] = [];
  for (const m of o.modelos as ModeloLido[]) {
    if (vistos.has(m.id)) continue;
    vistos.add(m.id);
    modelos.push({ id: m.id, nome: m.nome, ...(m.anterior === true ? { anterior: true as const } : {}) });
  }
  const padrao = ehModelo(o.padrao) ? { id: o.padrao.id, nome: o.padrao.nome } : null;
  return { modelos, padrao, lidoEm: o.lidoEm, versao, ...(o.deOutraConta === true ? { deOutraConta: true as const } : {}) };
}

/** Em que grupo do seletor a opção aparece. */
export type GrupoDeModelo = 'atuais' | 'anteriores' | 'vistos';

/** Uma opção do seletor: `pode` false fica à vista e desligada, e o rótulo leva o motivo. */
export type OpcaoDeModelo = ModeloDoQuadro & { pode: boolean; motivo: string | null; rotulo: string; grupo: GrupoDeModelo };

const ehFable = (rotulo: string) => /fable/i.test(rotulo);

/**
 * O que a conta diz de cada modelo, pela leitura de uso (`UsoConta.outras`, as janelas por modelo). A conta com leitura e
 * sem a semana do Fable não tem o Fable; com a semana cheia, também não parte nele. Sem leitura (sem uso, "sem dados",
 * sem as janelas), não se sabe, e nada fica desligado. Vale por cima da lista lida.
 */
export function motivoSemModelo(id: string, uso: UsoConta | null | undefined): string | null {
  if (!/fable/i.test(id)) return null;
  if (!uso || uso.semDados || (uso.h5 === null && uso.semana === null)) return null;
  const semana = uso.outras.find((o) => ehFable(o.rotulo));
  if (!semana) return 'esta conta não tem a semana do Fable na leitura de uso';
  if (semana.uso >= 100) return `semana do Fable cheia nesta conta (${semana.uso}%)`;
  return null;
}

/**
 * As opções do seletor. `lista`: a da conta (lida do Claude Code); sem ela, a reserva. `vistos`: os modelos vistos em
 * uso nesta máquina que a lista não tem, num grupo à parte.
 */
export function opcoesDeModelo(uso: UsoConta | null | undefined, lista?: readonly ModeloLido[] | null, vistos?: readonly ModeloDoQuadro[] | null): OpcaoDeModelo[] {
  const base: readonly ModeloLido[] = lista?.length ? lista : MODELOS_DE_RESERVA;
  const todos: (ModeloDoQuadro & { grupo: GrupoDeModelo })[] = base.map((m) => ({ id: m.id, nome: m.nome, grupo: m.anterior ? ('anteriores' as const) : ('atuais' as const) }));
  for (const v of vistos ?? []) if (!todos.some((m) => m.id === v.id)) todos.push({ id: v.id, nome: v.nome, grupo: 'vistos' });
  return todos.map((m) => {
    const motivo = motivoSemModelo(m.id, uso);
    return { ...m, pode: motivo === null, motivo, rotulo: motivo ? `${m.nome} (${motivo})` : m.nome };
  });
}

/** O nome para mostrar de um modelo qualquer (o apelido `opus` de uma sessão antiga vira "Opus"). */
export const nomeParaMostrar = (id: string, lista?: readonly ModeloDoQuadro[] | null): string => lista?.find((m) => m.id === id)?.nome ?? MODELOS_DE_RESERVA.find((m) => m.id === id)?.nome ?? nomeDoModelo(id) ?? id;

/** No máximo isto de modelos "vistos em uso" no seletor. */
export const MAX_VISTOS = 6;

/**
 * Os modelos vistos em uso nesta máquina (o livro de custos já guarda o modelo de cada execução) que a lista não tem:
 * só id com forma de id de modelo do Claude (`partesDoModelo` o reconhece: família e versão), e só o que não repete o
 * nome de um modelo da lista (`claude-opus-5-5-20261001` é o "Opus 5.5" que já está lá).
 */
export function modelosVistos(emUso: Iterable<string>, lista: readonly ModeloDoQuadro[], max = MAX_VISTOS): ModeloDoQuadro[] {
  const nomes = new Set(lista.map((m) => m.nome));
  const ids = new Set(lista.map((m) => m.id));
  const vistos: ModeloDoQuadro[] = [];
  for (const bruto of emUso) {
    if (vistos.length >= max) break;
    if (!ehNomeDeModelo(bruto) || !partesDoModelo(bruto)) continue;
    const id = bruto.toLowerCase();
    const nome = nomeAVista(id, id);
    if (ids.has(id) || nomes.has(nome)) continue;
    ids.add(id);
    nomes.add(nome);
    vistos.push({ id, nome });
  }
  return vistos;
}

const DIA_E_HORA = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** De quando é a lista e de que Claude Code veio, para a dica do seletor: a pessoa vê se ela está velha. */
export function dicaDosModelos(m: ModelosDaConta | null | undefined): string {
  if (!m) return 'Lista fixa do Quadro: esta máquina ainda não leu os modelos do Claude Code (a leitura acontece quando uma sessão do Quadro abre).';
  const quando = DIA_E_HORA.format(new Date(m.lidoEm)).replace(',', ' às');
  const deOnde = m.deOutraConta ? ', em outra conta desta máquina (esta conta ainda não abriu sessão pelo Quadro)' : '';
  return `Lista de modelos do Claude Code${m.versao ? ` ${m.versao}` : ''}, lida em ${quando}${deOnde}. Ela se atualiza quando uma sessão do Quadro abre.`;
}
