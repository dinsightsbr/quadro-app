// As abas Decisões e Artefatos da conversa, montadas do que o fio já lê: os registros das mensagens do Claude
// (`compartilhado/abasDaConversa.ts`), as perguntas com opções e a resposta da pessoa, os pedidos de permissão já
// decididos e os arquivos que as ações de escrita gravaram. Funções puras: nada aqui lê o disco nem adivinha decisão em
// texto livre.

import path from 'node:path';
import { opcaoRespondida, tipoDoArtefato, type AbasDaConversa, type ArtefatoConstruido, type DecisaoDaConversa, type DecisaoRegistrada, type PerguntaRegistrada } from '../../compartilhado/abasDaConversa.ts';
import { resumoDoPedido } from '../../compartilhado/precisa.ts';
import type { EventoFio } from '../../compartilhado/tipos.ts';

const MAX_RESPOSTA = 300;
/** As linhas "<título> → <opção>" que uma mensagem da pessoa pode trazer (uma por pergunta aberta), e o tamanho de cada. */
const MAX_SETAS = 8;
const MAX_SETA = 420;
/** Quantos marcos uma conversa guarda: além disso, os mais antigos saem (a aba mostra o que é recente). */
export const MAX_MARCOS = 4000;

/** O que interessa às abas, tirado de um evento do fio. `em` é a hora do evento (ISO). */
export type Marco = { em: string | null } & (
  | { t: 'decisao'; id: string; d: DecisaoRegistrada }
  | { t: 'artefato'; arquivo: string; titulo: string | null; registrado: boolean }
  /** O `AskUserQuestion` com a resposta que o resultado trouxe. */
  | { t: 'respondida'; id: string; texto: string; opcoes: string[]; resposta: string }
  /** A pergunta que a sessão registrou: espera a mensagem da pessoa ou a `decisao` de mesmo título. */
  | { t: 'registrada'; id: string; p: PerguntaRegistrada }
  /** `setas`: as linhas "<título> → <opção>" da mensagem, que é como os botões respondem a uma pergunta registrada. */
  | { t: 'dono'; txt: string; setas?: string[] }
  | { t: 'permissao'; id: string; titulo: string; aprovado: boolean }
);

const chave = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
const encurtar = (t: string, max: number) => {
  const linha = t.replace(/\s+/g, ' ').trim();
  return linha.length <= max ? linha : `${linha.slice(0, max - 1).trimEnd()}…`;
};

/**
 * Tira os marcos de uma sequência de eventos do fio, em ordem. Guarda só o que as abas usam: a mensagem da pessoa entra
 * apenas enquanto há uma pergunta registrada sem resposta. `registradas`: a sequência continua outra que pode ter deixado
 * uma dessas perguntas (os eventos ao vivo depois da transcrição).
 */
export function extrator(o: { doDono: (e: EventoFio) => boolean; registradas?: boolean }): (e: EventoFio) => Marco[] {
  let registradas = o.registradas === true;
  return (e) => {
    const marcos: Marco[] = [];
    if (e.k === 'u') {
      if (registradas && o.doDono(e)) {
        const setas = e.txt.split('\n').filter((l) => l.includes('→')).slice(0, MAX_SETAS).map((l) => encurtar(l, MAX_SETA));
        marcos.push({ t: 'dono', em: e.em, txt: encurtar(e.txt, MAX_RESPOSTA), ...(setas.length ? { setas } : {}) });
        registradas = false;
      }
      return marcos;
    }
    if (e.k === 'a') {
      e.registros?.decisoes.forEach((d, n) => marcos.push({ t: 'decisao', em: e.em, id: `${e.id}:d${n}`, d }));
      e.registros?.artefatos.forEach((a) => marcos.push({ t: 'artefato', em: e.em, arquivo: a.arquivo, titulo: a.titulo, registrado: true }));
      e.registros?.perguntas?.forEach((p, n) => {
        marcos.push({ t: 'registrada', em: e.em, id: `${e.id}:p${n}`, p });
        registradas = true;
      });
      return marcos;
    }
    if (e.k === 't') {
      if (e.resultado === 'erro') return marcos;
      if (e.gravou) marcos.push({ t: 'artefato', em: e.em, arquivo: e.gravou, titulo: null, registrado: false });
      if (e.pergunta && e.respostas) {
        e.pergunta.perguntas.forEach((q, n) => {
          const resposta = e.respostas![q.texto];
          if (resposta) marcos.push({ t: 'respondida', em: e.em, id: `${e.id}:q${n}`, texto: q.texto, opcoes: q.opcoes.map((x) => x.rotulo), resposta });
        });
      }
      return marcos;
    }
    if (e.k === 'p' && (e.situacao === 'aprovado' || e.situacao === 'negado')) {
      marcos.push({ t: 'permissao', em: e.em, id: e.pedidoId, titulo: resumoDoPedido(e), aprovado: e.situacao === 'aprovado' });
    }
    return marcos;
  };
}

/** `empate`: na mesma hora (a mesma mensagem), `depois` põe na frente o que veio por último; `antes`, o que veio primeiro. */
const maisNovaPrimeiro = <T extends { em: string | null }>(lista: T[], empate: 'depois' | 'antes' = 'depois'): T[] =>
  lista
    .map((x, i) => ({ x, i }))
    .sort((a, b) => (b.x.em ?? '').localeCompare(a.x.em ?? '') || (empate === 'depois' ? b.i - a.i : a.i - b.i))
    .map(({ x }) => x);

/** As decisões já tomadas, nos dois grupos. A mesma decisão (o mesmo título) registrada de novo troca a anterior. */
export function decisoesDosMarcos(marcos: readonly Marco[]): AbasDaConversa['decisoes'] {
  const registradas = new Map<string, DecisaoDaConversa & { por: 'claude' | 'dono' }>();
  let doDono: DecisaoDaConversa[] = [];
  /** As perguntas registradas sem resposta, pelo título. */
  const esperando = new Map<string, Extract<Marco, { t: 'registrada' }>>();
  /** Os títulos das perguntas registradas que a pessoa já respondeu: a `decisao` de mesmo título é dela. */
  const respondidas = new Set<string>();
  for (const m of marcos) {
    if (m.t === 'decisao') {
      const k = chave(m.d.titulo);
      const antes = registradas.get(k);
      const escolhida = m.d.opcoes[m.d.escolhida]!;
      // O mesmo registro visto duas vezes (na transcrição e ao vivo) não é uma mudança.
      const mesma = antes !== undefined && antes.escolhida !== null && chave(antes.opcoes[antes.escolhida]!) === chave(escolhida);
      const mudancas = (antes?.mudancas ?? 0) + (antes && !mesma ? 1 : 0);
      // A decisão de uma pergunta registrada fecha a pergunta. Se a pessoa já tinha respondido, a decisão é dela (mesmo
      // que a sessão não diga `"por": "dono"`), e a linha da resposta sai: a decisão registrada conta a mesma coisa.
      esperando.delete(k);
      const doDonoPelaResposta = respondidas.has(k);
      if (doDonoPelaResposta) doDono = doDono.filter((d) => d.id !== `resposta:${k}`);
      registradas.delete(k);
      registradas.set(k, { id: `registro:${k}`, origem: 'registro', titulo: m.d.titulo, opcoes: m.d.opcoes, escolhida: m.d.escolhida, porque: m.d.porque, em: mesma ? antes.em : m.em, mutavel: true, por: (mesma && antes.por === 'dono') || doDonoPelaResposta ? 'dono' : m.d.por, ...(mudancas ? { mudancas } : {}) });
    } else if (m.t === 'registrada') {
      const k = chave(m.p.titulo);
      // A mesma pergunta vista duas vezes (na transcrição e ao vivo), ou feita de novo: vale a última.
      esperando.delete(k);
      esperando.set(k, m);
    } else if (m.t === 'dono') {
      // A mensagem da pessoa fecha todas as perguntas registradas: a respondida com uma das opções fica com ela marcada.
      const unica = esperando.size === 1;
      for (const [k, r] of esperando) {
        const escolhida = opcaoRespondida(r.p, (m.setas ?? []).join('\n'), false) ?? (unica ? opcaoRespondida(r.p, m.txt, true) : null);
        doDono = doDono.filter((d) => d.id !== `resposta:${k}`);
        doDono.push({ id: `resposta:${k}`, origem: 'pergunta', titulo: r.p.titulo, opcoes: r.p.opcoes, escolhida, ...(escolhida === null ? { resposta: m.txt } : {}), porque: r.p.porque, em: m.em, mutavel: true });
        respondidas.add(k);
      }
      esperando.clear();
    } else if (m.t === 'respondida') {
      const escolhida = m.opcoes.findIndex((x) => chave(x) === chave(m.resposta));
      doDono.push({ id: `pergunta:${m.id}`, origem: 'pergunta', titulo: m.texto, opcoes: m.opcoes, escolhida: escolhida >= 0 ? escolhida : null, ...(escolhida >= 0 ? {} : { resposta: encurtar(m.resposta, MAX_RESPOSTA) }), porque: null, em: m.em, mutavel: true });
    } else if (m.t === 'permissao') {
      if (doDono.some((d) => d.id === `permissao:${m.id}`)) continue;
      doDono.push({ id: `permissao:${m.id}`, origem: 'permissao', titulo: m.titulo, opcoes: ['Aprovar', 'Negar'], escolhida: m.aprovado ? 0 : 1, porque: null, em: m.em, mutavel: false });
    }
  }
  const semPor = ({ por: _por, ...d }: DecisaoDaConversa & { por: 'claude' | 'dono' }): DecisaoDaConversa => d;
  const todas = [...registradas.values()];
  return {
    doClaude: maisNovaPrimeiro(todas.filter((d) => d.por === 'claude').map(semPor)),
    doDono: maisNovaPrimeiro([...todas.filter((d) => d.por === 'dono').map(semPor), ...doDono]),
  };
}

/**
 * O caminho de um artefato, relativo à raiz (a pasta do assunto), com `/`. null: fica fora da raiz, dentro do `.git`,
 * ou a extensão não é da lista. Só contas com o texto do caminho: quem resolve links e confere o arquivo é a rota.
 */
export function caminhoNaRaiz(bruto: string, cwd: string, raiz: string): string | null {
  if (!bruto || bruto.includes('\0')) return null;
  const absoluto = path.isAbsolute(bruto) ? path.normalize(bruto) : path.resolve(cwd, bruto);
  const rel = path.relative(raiz, absoluto);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const partes = rel.split(path.sep);
  if (partes.includes('.git') || partes.includes('..')) return null;
  if (!tipoDoArtefato(rel)) return null;
  return partes.join('/');
}

/** Os artefatos da conversa, o mais novo primeiro. `pasta` null: o assunto não tem pasta nesta máquina. */
export function artefatosDosMarcos(marcos: readonly Marco[], pasta: { cwd: string; raiz: string } | null): ArtefatoConstruido[] {
  const porCaminho = new Map<string, ArtefatoConstruido>();
  if (pasta) {
    for (const m of marcos) {
      if (m.t !== 'artefato') continue;
      const caminho = caminhoNaRaiz(m.arquivo, pasta.cwd, pasta.raiz);
      const tipo = caminho ? tipoDoArtefato(caminho) : null;
      if (!caminho || !tipo) continue;
      const antes = porCaminho.get(caminho);
      porCaminho.delete(caminho);
      porCaminho.set(caminho, {
        id: caminho,
        caminho,
        nome: caminho.split('/').pop()!,
        titulo: m.titulo ?? antes?.titulo ?? null,
        tipo,
        em: m.em ?? antes?.em ?? null,
        origem: m.registrado || antes?.origem === 'registrado' ? 'registrado' : 'gravado',
      });
    }
  }
  const lista = [...porCaminho.values()];
  // Os artefatos registrados na mesma mensagem ficam na ordem em que a sessão os apresentou.
  return maisNovaPrimeiro(lista, 'antes');
}
