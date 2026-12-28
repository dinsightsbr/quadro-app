// As abas da conversa: Artefatos e Decisões.
//
// Nada aqui adivinha lendo texto livre. A sessão REGISTRA num formato fixo, dentro de uma mensagem dela, num bloco de
// código com a língua `decisao` ou `artefato` e um objeto JSON:
//
//   ```decisao
//   {"titulo": "Onde guardar o mapa das regras", "opcoes": ["docs/regras.md", "Comentário no PR"], "escolhida": "docs/regras.md", "porque": "O repositório já tem a pasta docs/."}
//   ```
//
//   ```artefato
//   {"arquivo": "docs/tela-agendamento.html", "titulo": "Tela de agendamento, proposta v2"}
//   ```
//
// E a pergunta que espera a pessoa (a sessão termina o turno esperando a escolha dela):
//
//   ```pergunta
//   {"titulo": "Onde mostrar o frete", "opcoes": ["No carrinho", "Na página do produto", "Nos dois"], "padrao": "No carrinho", "porque": "É onde o cliente já olha o total."}
//   ```
//
// Bloco fora do formato (JSON inválido, sem título, com menos de duas opções, com a escolhida fora das opções) não
// vira nada: continua um bloco de código no fio. A instrução que faz a sessão registrar é `INSTRUCAO_DE_REGISTRO`
// (o Quadro a acrescenta ao prompt de sistema das sessões dele).

import { REGRA_DO_CI } from './acordar.ts';

export const MAX_TITULO_DA_DECISAO = 200;
export const MAX_OPCAO_DA_DECISAO = 200;
export const MAX_OPCOES_DA_DECISAO = 8;
export const MAX_PORQUE_DA_DECISAO = 400;
export const MAX_CAMINHO_DO_ARTEFATO = 1000;
/** Quantos registros uma mensagem pode trazer: o resto é ignorado. */
export const MAX_REGISTROS_POR_MENSAGEM = 12;

/** Uma decisão que a sessão registrou. `por`: `dono` quando ela registra de novo a pedido da pessoa (a mudança). */
export type DecisaoRegistrada = { titulo: string; opcoes: string[]; escolhida: number; porque: string | null; por: 'claude' | 'dono' };
/** Um arquivo que a sessão diz ter construído para a pessoa olhar. O caminho ainda não foi conferido: quem confere é o servidor. */
export type ArtefatoRegistrado = { arquivo: string; titulo: string | null };
/**
 * Uma pergunta que a sessão registrou: ela termina o turno esperando a pessoa escolher. `padrao`: o índice da
 * opção que ela recomenda, ou null. Fica pendente até a pessoa mandar uma mensagem ou a sessão registrar a `decisao` de
 * mesmo título.
 */
export type PerguntaRegistrada = { titulo: string; opcoes: string[]; padrao: number | null; porque: string | null };
/**
 * Uma espera que a sessão registrou: ela termina o turno esperando algo **de fora**, de um dos tipos que o Quadro sabe
 * conferir sozinho: o CI ou a revisão de um PR (só o número) ou um horário (`HH:MM`). Nada de texto livre como condição.
 * A espera aparece na tela com o botão de acordar; **ela não acorda nada sozinha**. Fica aberta até a mensagem seguinte.
 */
export type EsperaRegistrada = { tipo: 'ci' | 'revisao'; pr: number } | { tipo: 'horario'; hora: string };
/** `perguntas` e `esperas` só vêm quando a mensagem traz alguma (o servidor de versão anterior não manda os campos). */
export type RegistrosDaMensagem = { decisoes: DecisaoRegistrada[]; artefatos: ArtefatoRegistrado[]; perguntas?: PerguntaRegistrada[]; esperas?: EsperaRegistrada[] };

type Reg = Record<string, unknown>;
const obj = (v: unknown): Reg | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Reg) : null);
const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};
const chave = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();

/** A mesma decisão (e a pergunta dela) é o mesmo título, sem contar caixa nem espaços. */
export const chaveDoTitulo = chave;

/** O objeto de um bloco `decisao` ou `pergunta`, com o título e as opções conferidos. null: fora do formato. */
function tituloEOpcoes(json: string): { o: Reg; titulo: string; opcoes: string[] } | null {
  let o: Reg | null;
  try {
    o = obj(JSON.parse(json));
  } catch {
    return null;
  }
  if (!o) return null;
  const titulo = texto(o.titulo, MAX_TITULO_DA_DECISAO);
  if (!titulo || !Array.isArray(o.opcoes) || o.opcoes.length > MAX_OPCOES_DA_DECISAO) return null;
  const opcoes: string[] = [];
  for (const bruta of o.opcoes) {
    const op = texto(bruta, MAX_OPCAO_DA_DECISAO);
    if (!op || opcoes.some((x) => chave(x) === chave(op))) return null;
    opcoes.push(op);
  }
  return opcoes.length < 2 ? null : { o, titulo, opcoes };
}

/** O índice de uma opção dita pelo texto dela (ou pelo índice, a partir de 0). -1: não é uma das opções. */
const indiceDaOpcao = (v: unknown, opcoes: string[]): number => {
  const i = typeof v === 'number' ? (Number.isInteger(v) ? v : -1) : typeof v === 'string' ? opcoes.findIndex((x) => chave(x) === chave(v)) : -1;
  return i >= 0 && i < opcoes.length ? i : -1;
};

/** Lê o JSON de um bloco `decisao`. null: fora do formato. */
export function lerDecisaoRegistrada(json: string): DecisaoRegistrada | null {
  const lido = tituloEOpcoes(json);
  if (!lido) return null;
  const { o, titulo, opcoes } = lido;
  // A escolhida é o texto de uma das opções (ou o índice dela, a partir de 0).
  const escolhida = indiceDaOpcao(o.escolhida, opcoes);
  if (escolhida < 0) return null;
  return { titulo, opcoes, escolhida, porque: texto(o.porque, MAX_PORQUE_DA_DECISAO), por: o.por === 'dono' ? 'dono' : 'claude' };
}

/**
 * Lê o JSON de um bloco `pergunta`. null: fora do formato. O `padrao` é opcional: o que não é uma das opções fica sem
 * recomendada (a pergunta continua valendo: perdê-la por causa do padrão seria pior).
 */
export function lerPerguntaRegistrada(json: string): PerguntaRegistrada | null {
  const lido = tituloEOpcoes(json);
  if (!lido) return null;
  const padrao = indiceDaOpcao(lido.o.padrao, lido.opcoes);
  return { titulo: lido.titulo, opcoes: lido.opcoes, padrao: padrao >= 0 ? padrao : null, porque: texto(lido.o.porque, MAX_PORQUE_DA_DECISAO) };
}

/** Lê o JSON de um bloco `artefato`. null: fora do formato. */
export function lerArtefatoRegistrado(json: string): ArtefatoRegistrado | null {
  let o: Reg | null;
  try {
    o = obj(JSON.parse(json));
  } catch {
    return null;
  }
  if (!o || typeof o.arquivo !== 'string') return null;
  const arquivo = o.arquivo.trim();
  // Caractere de controle no caminho (também a quebra de linha) não é nome de arquivo que se mostre.
  if (!arquivo || arquivo.length > MAX_CAMINHO_DO_ARTEFATO || /[\u0000-\u001f\u007f]/.test(arquivo)) return null;
  if (!tipoDoArtefato(arquivo)) return null;
  return { arquivo, titulo: texto(o.titulo, MAX_TITULO_DA_DECISAO) };
}

/**
 * Lê o JSON de um bloco `espera`. null: fora do formato. Estrito de propósito: só `tipo` e o alvo do tipo (`pr`, um
 * inteiro positivo, ou `hora`, `HH:MM`); chave a mais, tipo desconhecido ou texto no lugar do número não vira nada.
 */
export function lerEsperaRegistrada(json: string): EsperaRegistrada | null {
  let o: Reg | null;
  try {
    o = obj(JSON.parse(json));
  } catch {
    return null;
  }
  if (!o) return null;
  const chaves = Object.keys(o).sort().join(',');
  if ((o.tipo === 'ci' || o.tipo === 'revisao') && chaves === 'pr,tipo' && typeof o.pr === 'number' && Number.isSafeInteger(o.pr) && o.pr > 0 && o.pr < 1e9) return { tipo: o.tipo, pr: o.pr };
  if (o.tipo === 'horario' && chaves === 'hora,tipo' && typeof o.hora === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(o.hora)) return { tipo: 'horario', hora: o.hora };
  return null;
}

/** A mesma espera: o mesmo tipo e o mesmo alvo. */
export const chaveDaEsperaRegistrada = (e: EsperaRegistrada): string => (e.tipo === 'horario' ? `horario:${e.hora}` : `${e.tipo}:${e.pr}`);

/** Uma espera registrada que ainda vale. `em`: quando a sessão a registrou (ISO). */
export type EsperaAberta = EsperaRegistrada & { em: string | null };
export const MAX_ESPERAS_ABERTAS = 4;

/**
 * As esperas abertas depois de uma mensagem da sessão com estes registros: a de mesma chave troca a anterior. Sem
 * mudança, devolve a mesma lista. A mensagem seguinte (da pessoa ou do Quadro) fecha todas (quem sabe disso é quem chama).
 */
export function aplicarEsperas(abertas: readonly EsperaAberta[], r: RegistrosDaMensagem | null | undefined, em: string | null): readonly EsperaAberta[] {
  if (!r?.esperas?.length) return abertas;
  const novas = new Set(r.esperas.map(chaveDaEsperaRegistrada));
  return [...abertas.filter((e) => !novas.has(chaveDaEsperaRegistrada(e))), ...r.esperas.map((e) => ({ ...e, em }))].slice(-MAX_ESPERAS_ABERTAS);
}

/** "CI do PR #12", "revisão do PR #12", "21:00": a espera registrada numa linha (a do fio). */
export const textoDaEsperaRegistrada = (e: EsperaRegistrada): string => (e.tipo === 'horario' ? `o horário ${e.hora}` : `${e.tipo === 'ci' ? 'o CI' : 'a revisão'} do PR #${e.pr}`);

type TipoDeRegistro = 'decisao' | 'artefato' | 'pergunta' | 'espera';
const CERCA = /^ {0,3}(`{3,})[ \t]*(decisao|artefato|pergunta|espera)[ \t]*$/;

/**
 * O texto da mensagem sem os blocos de registro (o cartão mostra uma linha dela, e o JSON não diz nada a quem lê). Os
 * outros blocos de código ficam, com o que houver dentro. Um bloco de registro que não fechou também sai.
 */
export function semRegistros(txt: string): string {
  const fica: string[] = [];
  let dentro: { cerca: string; registro: boolean } | null = null;
  for (const bruta of txt.split('\n')) {
    const linha = bruta.replace(/\r$/, '');
    if (!dentro) {
      const m = CERCA.exec(linha);
      const cerca = m?.[1] ?? /^ {0,3}(`{3,})/.exec(linha)?.[1];
      if (cerca) dentro = { cerca, registro: Boolean(m) };
      if (!m) fica.push(linha);
      continue;
    }
    const fecha = /^ {0,3}(`{3,})[ \t]*$/.exec(linha);
    if (!dentro.registro) fica.push(linha);
    if (fecha && fecha[1]!.length >= dentro.cerca.length) dentro = null;
  }
  return fica.join('\n').trim();
}
/** O que o cartão mostra de uma mensagem do Claude: o texto sem os registros ou, se ela só tinha registro, um aviso disso. */
export const falaDoCartao = (txt: string): string => semRegistros(txt) || 'Deixou um registro na conversa';

/**
 * Os registros de uma mensagem do Claude: os blocos ```decisao, ```artefato e ```pergunta que fecham (bloco sem a cerca
 * de baixo, de mensagem pela metade, não vale). null quando a mensagem não traz nenhum.
 */
export function registrosDoTexto(txt: string): RegistrosDaMensagem | null {
  if (!txt.includes('```decisao') && !txt.includes('```artefato') && !txt.includes('```pergunta') && !txt.includes('```espera') && !/```[ \t]+(decisao|artefato|pergunta|espera)/.test(txt)) return null;
  const linhas = txt.split('\n');
  const r: RegistrosDaMensagem = { decisoes: [], artefatos: [] };
  let perguntas: PerguntaRegistrada[] = [];
  let esperas: EsperaRegistrada[] = [];
  let dentro: { cerca: string; tipo: TipoDeRegistro | null; corpo: string[] } | null = null;
  for (const bruta of linhas) {
    const linha = bruta.replace(/\r$/, '');
    if (!dentro) {
      const m = CERCA.exec(linha);
      if (m) dentro = { cerca: m[1]!, tipo: m[2] as TipoDeRegistro, corpo: [] };
      else {
        // Outro bloco de código: o que há dentro dele (um exemplo do formato, por exemplo) não é registro.
        const outra = /^ {0,3}(`{3,})/.exec(linha);
        if (outra) dentro = { cerca: outra[1]!, tipo: null, corpo: [] };
      }
      continue;
    }
    const fecha = /^ {0,3}(`{3,})[ \t]*$/.exec(linha);
    if (!fecha || fecha[1]!.length < dentro.cerca.length) {
      dentro.corpo.push(linha);
      continue;
    }
    if (dentro.tipo && r.decisoes.length + r.artefatos.length + perguntas.length + esperas.length < MAX_REGISTROS_POR_MENSAGEM) {
      const json = dentro.corpo.join('\n');
      if (dentro.tipo === 'espera') {
        const e = lerEsperaRegistrada(json);
        // A mesma espera duas vezes na mensagem: vale uma.
        if (e) esperas = [...esperas.filter((x) => chaveDaEsperaRegistrada(x) !== chaveDaEsperaRegistrada(e)), e].slice(-MAX_ESPERAS_ABERTAS);
      } else if (dentro.tipo === 'decisao') {
        const d = lerDecisaoRegistrada(json);
        if (d) r.decisoes.push(d);
      } else if (dentro.tipo === 'pergunta') {
        const p = lerPerguntaRegistrada(json);
        // A mesma pergunta (o mesmo título) duas vezes na mensagem: vale a última.
        if (p) perguntas = [...perguntas.filter((x) => chave(x.titulo) !== chave(p.titulo)), p];
      } else {
        const a = lerArtefatoRegistrado(json);
        if (a) r.artefatos.push(a);
      }
    }
    dentro = null;
  }
  if (perguntas.length) r.perguntas = perguntas;
  if (esperas.length) r.esperas = esperas;
  return r.decisoes.length || r.artefatos.length || perguntas.length || esperas.length ? r : null;
}

// ---------- perguntas que esperam a pessoa ----------

/** Uma pergunta registrada que ainda espera a pessoa. `em`: quando a sessão a registrou (ISO). */
export type PerguntaAberta = PerguntaRegistrada & { em: string | null };
/** Quantas perguntas ficam abertas ao mesmo tempo numa conversa: além disso, as mais antigas saem. */
export const MAX_PERGUNTAS_ABERTAS = 4;

/**
 * As perguntas abertas depois de uma mensagem da sessão com estes registros: a `decisao` de mesmo título fecha a
 * pergunta, e a `pergunta` registrada entra (a de mesmo título troca a anterior). Sem mudança, devolve a mesma lista.
 * A mensagem da pessoa fecha todas (quem sabe disso é quem chama).
 */
export function aplicarRegistros(abertas: readonly PerguntaAberta[], r: RegistrosDaMensagem | null | undefined, em: string | null): readonly PerguntaAberta[] {
  if (!r || (!r.perguntas?.length && (!abertas.length || !r.decisoes.length))) return abertas;
  const decididas = new Set(r.decisoes.map((d) => chave(d.titulo)));
  const novas = new Set((r.perguntas ?? []).map((p) => chave(p.titulo)));
  const ficam = abertas.filter((p) => !decididas.has(chave(p.titulo)) && !novas.has(chave(p.titulo)));
  if (ficam.length === abertas.length && !r.perguntas?.length) return abertas;
  return [...ficam, ...(r.perguntas ?? []).map((p) => ({ ...p, em }))].slice(-MAX_PERGUNTAS_ABERTAS);
}

/** A resposta da pessoa a uma pergunta registrada, como os botões a mandam: "<título> → <opção>". */
export const respostaDaPergunta = (titulo: string, opcao: string): string => `${titulo} → ${opcao}`;

/**
 * A opção que a mensagem da pessoa escolheu para a pergunta: a linha "<título> → <opção>" (a dos botões) ou, quando a
 * pergunta é a única aberta, a mensagem que é só o texto de uma opção. null: a resposta foi outra coisa.
 */
export function opcaoRespondida(p: Pick<PerguntaRegistrada, 'titulo' | 'opcoes'>, mensagem: string, unica: boolean): number | null {
  const prefixo = `${chave(p.titulo)} → `;
  for (const linha of mensagem.split('\n')) {
    const l = chave(linha);
    if (!l.startsWith(prefixo)) continue;
    const i = p.opcoes.findIndex((o) => chave(o) === l.slice(prefixo.length));
    if (i >= 0) return i;
  }
  if (!unica) return null;
  const i = p.opcoes.findIndex((o) => chave(o) === chave(mensagem));
  return i >= 0 ? i : null;
}

// ---------- artefatos ----------

export type TipoDeArtefato = 'html' | 'svg' | 'imagem' | 'markdown' | 'pdf';

/** As extensões "de se ver", e só elas: a lista da aba e a rota dos bytes usam a mesma tabela. */
export const EXTENSOES_DE_ARTEFATO: Readonly<Record<string, TipoDeArtefato>> = {
  html: 'html',
  htm: 'html',
  svg: 'svg',
  png: 'imagem',
  jpg: 'imagem',
  jpeg: 'imagem',
  webp: 'imagem',
  gif: 'imagem',
  md: 'markdown',
  pdf: 'pdf',
};

export const NOMES_DOS_TIPOS: Record<TipoDeArtefato, string> = { html: 'HTML', svg: 'SVG', imagem: 'Imagem', markdown: 'Markdown', pdf: 'PDF' };

/** O tipo pelo nome do arquivo, ou null quando a extensão não é da lista. */
export function tipoDoArtefato(caminho: string): TipoDeArtefato | null {
  const nome = caminho.split(/[\\/]/).pop() ?? '';
  const ponto = nome.lastIndexOf('.');
  if (ponto <= 0) return null;
  return EXTENSOES_DE_ARTEFATO[nome.slice(ponto + 1).toLowerCase()] ?? null;
}

/** Um item da aba Artefatos. */
export type ArtefatoConstruido = {
  /** Estável na conversa: o caminho relativo à pasta do assunto, ou `imagem:<id>` para uma imagem gerada. */
  id: string;
  /** Relativo à pasta do assunto, com `/`. É o que a rota dos bytes recebe. */
  caminho: string;
  nome: string;
  /** O título que a sessão deu ao registrar; null: só o nome do arquivo. */
  titulo: string | null;
  tipo: TipoDeArtefato;
  /** ISO: a última vez que a sessão gravou ou registrou. */
  em: string | null;
  /** `gravado`: uma chamada de escrita da sessão. `registrado`: o bloco `artefato`. `imagem`: uma imagem gerada. */
  origem: 'gravado' | 'registrado';
};

// ---------- decisões ----------

/** Uma linha da aba Decisões, já decidida. As pendentes saem do fio que a tela já tem. */
export type DecisaoDaConversa = {
  id: string;
  /** `registro`: a sessão registrou. `pergunta`: a resposta da pessoa a uma pergunta com opções. `permissao`: um pedido já decidido. */
  origem: 'registro' | 'pergunta' | 'permissao';
  titulo: string;
  opcoes: string[];
  /** O índice em `opcoes`; null: a pessoa respondeu outra coisa (em `resposta`). */
  escolhida: number | null;
  /** O que a pessoa escreveu, quando não foi uma das opções. */
  resposta?: string;
  porque: string | null;
  em: string | null;
  /** Dá para pedir outra opção. Pedido de permissão já decidido não muda: é só histórico. */
  mutavel: boolean;
  /** Quantas vezes a mesma decisão (o mesmo título) já tinha sido registrada com outra escolha. */
  mudancas?: number;
};

export type AbasDaConversa = {
  decisoes: {
    /** O Claude decidiu sozinho, a mais nova primeiro. */
    doClaude: DecisaoDaConversa[];
    /** Você decidiu: respostas a perguntas, decisões mudadas a seu pedido e permissões, a mais nova primeiro. */
    doDono: DecisaoDaConversa[];
  };
  artefatos: ArtefatoConstruido[];
};


const ehDecisao = (v: unknown): v is DecisaoDaConversa => {
  const d = obj(v);
  if (!d || typeof d.id !== 'string' || typeof d.titulo !== 'string' || !Array.isArray(d.opcoes) || !d.opcoes.every((x) => typeof x === 'string')) return false;
  return d.escolhida === null || (typeof d.escolhida === 'number' && Number.isInteger(d.escolhida) && d.escolhida >= 0 && d.escolhida < d.opcoes.length);
};
const ehArtefato = (v: unknown): v is ArtefatoConstruido => {
  const a = obj(v);
  return !!a && typeof a.id === 'string' && typeof a.caminho === 'string' && typeof a.nome === 'string' && typeof a.tipo === 'string' && a.tipo in NOMES_DOS_TIPOS;
};

/**
 * Confere a forma do que veio do servidor (o desta máquina ou, pelo repasse, o de outra, que pode ser de outra versão):
 * o item fora do formato fica de fora, e o campo que falta vira lista vazia.
 */
export function lerAbasDaConversa(v: unknown): AbasDaConversa {
  const o = obj(v);
  const d = obj(o?.decisoes);
  const lista = <T>(x: unknown, eh: (i: unknown) => i is T): T[] => (Array.isArray(x) ? x.filter(eh) : []);
  return { decisoes: { doClaude: lista(d?.doClaude, ehDecisao), doDono: lista(d?.doDono, ehDecisao) }, artefatos: lista(o?.artefatos, ehArtefato) };
}

/**
 * O que o Quadro acrescenta ao prompt de sistema das sessões dele (`servidor/sessoes/sdk.ts`). Curto de propósito: vai
 * em toda sessão.
 */
export const INSTRUCAO_DE_REGISTRO = [
  '# Registro para o Quadro',
  '',
  'Esta sessão roda no Quadro, que mostra à pessoa as abas Decisões e Artefatos da conversa e avisa no cartão do assunto quando você espera por ela. Só vale o que você registrar, num bloco de código com a língua indicada e um objeto JSON numa mensagem sua.',
  '',
  'Decisão: quando você escolher sozinho entre alternativas de verdade, e a pessoa poderia querer outra (onde guardar algo, que abordagem ou biblioteca usar, o que deixar de fora, a ordem do trabalho), registre na hora:',
  '',
  '```decisao',
  '{"titulo": "o que foi decidido, em poucas palavras", "opcoes": ["a escolhida", "outra alternativa"], "escolhida": "a escolhida", "porque": "uma linha"}',
  '```',
  '',
  'De 2 a 8 opções, e `escolhida` igual ao texto de uma delas. Não registre o que não tinha alternativa, nem cada passo do trabalho. Se a pessoa pedir para mudar uma decisão registrada, mude o que for preciso e registre de novo com o mesmo `titulo`, a nova `escolhida` e `"por": "dono"`.',
  '',
  'Pergunta: se você vai terminar o turno esperando a pessoa escolher entre alternativas, ou dar o ok para algo caro de desfazer, não pergunte só em texto. Explique no texto e registre, uma pergunta por decisão:',
  '',
  '```pergunta',
  '{"titulo": "o que ele precisa decidir, em poucas palavras", "opcoes": ["a que você recomenda", "outra alternativa"], "padrao": "a que você recomenda", "porque": "uma linha"}',
  '```',
  '',
  'As opções viram botões, e o cartão passa a dizer que precisa dele. Para um ok, as opções dizem o que acontece em cada caso ("Aplicar agora", "Não aplicar"). A resposta chega como mensagem dele ("título → opção"): siga por ela, sem registrar de novo. Se a mensagem fecha com o relatório fixo, preencha também a `pergunta` dele.',
  '',
  'Artefato: quando você construir algo para a pessoa olhar (tela, wireframe, diagrama, captura, documento) em .html, .svg, .png, .jpg, .webp, .gif, .md ou .pdf dentro da pasta de trabalho, registre:',
  '',
  '```artefato',
  '{"arquivo": "caminho/relativo/a/pasta/de/trabalho.html", "titulo": "nome curto"}',
  '```',
  '',
  'O HTML abre sem rede e sem scripts: um arquivo só, com o CSS dentro dele.',
  '',
  // A espera por algo de fora, num formato que o Quadro confere sozinho.
  'Espera: se você vai terminar o turno esperando o CI ou a revisão de um PR, ou um horário, registre, sem texto livre:',
  '',
  '```espera',
  '{"tipo": "ci", "pr": 12}',
  '```',
  '',
  'Tipos: `ci` e `revisao` (com `pr`) e `horario` (com `hora`, "HH:MM"). A pessoa vê a espera e decide se arma a acordada: a espera registrada não acorda nada sozinha. Para esperar a pessoa, use `pergunta`.',
  '',
  // Depois do push a sessão não vigia o CI: a pessoa pode armar a acordada no Quadro.
  REGRA_DO_CI,
].join('\n');

/**
 * A versão da instrução. O Quadro marca em cada sessão dele a versão que ela já recebeu (`sdk.registro`, no
 * `estado.json`): a sessão que nasce agora a recebe no prompt de sistema, e a que já existia, uma vez, na frente da
 * próxima mensagem da pessoa (`LEMBRETE_DE_REGISTRO`). Mude o número ao mudar a instrução.
 */
export const VERSAO_DA_INSTRUCAO_DE_REGISTRO = 4;

/**
 * A instrução para a sessão que já existia: vai na frente da próxima mensagem da pessoa, uma vez. É um texto fixo, sem
 * nada da pessoa, da máquina, de permissões nem de credencial. Vai como lembrete de sistema, que o fio e o resumo da
 * conversa já tiram do texto da pessoa (`limparTextoUsuario`).
 */
export const LEMBRETE_DE_REGISTRO = `<system-reminder>\nNota do Quadro (o programa que conduz esta sessão), e não da pessoa: a instrução abaixo vale daqui em diante nesta conversa. Não responda a esta nota; siga com a mensagem da pessoa, que vem a seguir.\n\n${INSTRUCAO_DE_REGISTRO}\n</system-reminder>\n\n`;
