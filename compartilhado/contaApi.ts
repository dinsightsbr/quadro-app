// A conta API: sessões do Quadro pagas por uso, pela chave da API da Anthropic, ao lado das contas de assinatura. Aqui
// fica só o que o servidor e a tela dizem igual: o id, o teto do mês, a situação do gasto, a forma da chave e os textos.
// O valor da chave nunca passa pelo contrato da API: a tela só sabe se ela está configurada.

/** O teto de gasto de uma conta API nova, em dólares por mês-calendário. */
export const TETO_PADRAO_USD = 50;
export const TETO_MAXIMO_USD = 10_000;
/** A partir desta fração do teto, a tela avisa. */
export const AVISAR_EM = 0.8;
export const MAX_NOME_DA_CONTA_API = 40;
/** O aviso que acompanha a conta API em toda escolha. */
export const AVISO_PAGA_POR_USO = 'paga por uso (API)';

/**
 * O id de uma conta API: sempre com o prefixo, para nunca se confundir com o de uma conta de assinatura (que não pode
 * começar assim: `servidor/contas.ts`). O arquivo da chave é `<id>.chave`, nome que nenhum token de assinatura tem.
 */
export const PREFIXO_DA_CONTA_API = 'api-';
export const ID_DE_CONTA_API = /^api-[a-z0-9][a-z0-9-]{0,47}$/;

/**
 * `ok`: pode gastar. `aviso`: pode, e já passou de 80% do teto. `teto`: o gasto do mês chegou ao teto. `sem-chave`: o
 * arquivo da chave não existe ou foi recusado. `nao-sei`: o gasto não se leu, e "não sei" conta como não poder gastar.
 */
export type EstadoDoGasto = 'ok' | 'aviso' | 'teto' | 'sem-chave' | 'nao-sei';

/** O gasto do mês de uma conta API, como vai para a tela. Nunca traz a chave nem pedaço dela. */
export type GastoDaContaApi = {
  /** O mês-calendário, `AAAA-MM`, no fuso da máquina. */
  mes: string;
  /** O que as sessões do Quadro mediram nesta conta no mês; null: não se leu. */
  gastoUsd: number | null;
  tetoUsd: number;
  /** Porcentagem do teto, de 0 em diante; null sem o gasto. */
  pct: number | null;
  /** Turnos do mês nesta conta que terminaram sem custo medido (a sessão caiu no meio, por exemplo). */
  semCusto: number;
  /** O arquivo da chave existe e está bem guardado. */
  chave: boolean;
  estado: EstadoDoGasto;
  /** Por que a conta não pode abrir sessão nem receber mensagem agora; null: pode. */
  motivo: string | null;
};

/** Uma conta API na tela Contas. */
export type ContaApiDaTela = {
  id: string;
  nome: string;
  sigla: string;
  cor: string;
  criadaEm: string;
  gasto: GastoDaContaApi;
  /** Por que o arquivo da chave foi recusado (permissão, link, dono); null sem recusa. Nunca o conteúdo. */
  motivoDaChave: string | null;
  /** Onde fica o arquivo da chave (o caminho, para quem grava à mão); null sem pasta de chaves. */
  arquivoDaChave: string | null;
  /** Quantas conversas há na pasta da conta: com alguma, ela não é removida. */
  conversas: number;
};

/** `GET /api/contas-api` (só do quadro desta máquina). */
export type ContasApi = {
  /** false: não há onde guardar chave nesta máquina (a pasta de chaves está desligada). */
  disponivel: boolean;
  motivo: string | null;
  simular: boolean;
  tetoPadraoUsd: number;
  maximo: number;
  contas: ContaApiDaTela[];
};

/** O teto pedido, conferido: número de 1 a 10.000 dólares, com no máximo dois decimais. null: inválido. */
export function lerTeto(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const t = Math.round(v * 100) / 100;
  return t >= 1 && t <= TETO_MAXIMO_USD ? t : null;
}

/** O teto como a pessoa o digita ("50", "50,5", "US$ 1.000,00"): vira número, ou null. */
export function tetoDoTexto(texto: string): number | null {
  const t = texto.replace(/US\$/i, '').trim();
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(t)) return null;
  const n = /,/.test(t) ? Number(t.replace(/\./g, '').replace(',', '.')) : /^\d{1,3}(\.\d{3})+$/.test(t) ? Number(t.replace(/\./g, '')) : Number(t);
  return lerTeto(n);
}

/** O nome de uma conta API: uma linha, de 1 a 40 caracteres, sem caractere de controle. null: inválido. */
export function lerNomeDaConta(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const n = v.trim().replace(/\s+/g, ' ');
  // eslint-disable-next-line no-control-regex
  if (!n || n.length > MAX_NOME_DA_CONTA_API || /[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/.test(v.trim())) return null;
  return n;
}

/**
 * Por que este valor não serve de chave da API; null: serve. Só a forma: o Quadro não testa a chave na Anthropic. A
 * mensagem nunca repete o valor (nem pedaço dele).
 */
export function recusaDaChave(valor: unknown): string | null {
  if (typeof valor !== 'string' || !valor) return 'a chave está vazia';
  if (valor.length > 512) return 'o texto é grande demais para ser uma chave da API';
  if (!/^[\x21-\x7e]+$/.test(valor)) return 'a chave tem espaço, quebra de linha ou caractere de controle';
  if (/^sk-ant-oat/i.test(valor)) return 'isto é um token de assinatura (claude setup-token), não uma chave da API: ele vai no arquivo de token da conta de assinatura';
  if (!valor.startsWith('sk-ant-')) return 'a chave da API da Anthropic começa com sk-ant-';
  if (valor.length < 20) return 'a chave é curta demais';
  return null;
}

/** O nome com "API" na frente, sem repetir: "pessoal" → "API pessoal"; "API pessoal" fica como está. Para "a conta API pessoal". */
export const comApi = (nome: string): string => (/^api(?![\p{L}\p{N}])/iu.test(nome.trim()) ? nome.trim() : `API ${nome.trim()}`);

/** "US$ 12,34". */
export const emDolares = (v: number): string => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
/** "2026-12" → "dezembro". */
export const nomeDoMes = (mes: string): string => MESES[Number(mes.slice(5, 7)) - 1] ?? mes;

/**
 * A situação do gasto de uma conta API. Puro: quem chama diz o que leu. `falha`: por que o gasto não se leu (aí o
 * gasto é "não sei"). A ordem das recusas: sem chave, não sei, teto.
 */
export function situacaoDoGasto(e: { nome: string; mes: string; gastoUsd: number; semCusto: number; tetoUsd: number; chave: boolean; motivoDaChave?: string | null; falha: string | null }): GastoDaContaApi {
  const base = { mes: e.mes, tetoUsd: e.tetoUsd, semCusto: e.semCusto, chave: e.chave };
  const semChave = e.chave ? null : `A conta ${comApi(e.nome)} está sem chave${e.motivoDaChave ? ` (${e.motivoDaChave})` : ''}: conecte a chave na tela Contas.`;
  if (e.falha) {
    return {
      ...base,
      gastoUsd: null,
      pct: null,
      estado: e.chave ? 'nao-sei' : 'sem-chave',
      motivo: semChave ?? `Não consegui ler o gasto da conta ${comApi(e.nome)} (${e.falha}). Sem saber quanto ela já gastou neste mês, o Quadro não abre sessão nem manda mensagem nela.`,
    };
  }
  const pct = Math.round((e.gastoUsd / e.tetoUsd) * 1000) / 10;
  const noTeto = e.gastoUsd >= e.tetoUsd;
  const motivoDoTeto = noTeto
    ? `A conta ${comApi(e.nome)} chegou ao teto de ${nomeDoMes(e.mes)}: ${emDolares(e.gastoUsd)} de ${emDolares(e.tetoUsd)}. O Quadro não abre sessão nem manda mensagem nela até o mês virar; para seguir antes, aumente o teto na tela Contas ou troque de conta.`
    : null;
  const estado: EstadoDoGasto = !e.chave ? 'sem-chave' : noTeto ? 'teto' : e.gastoUsd >= e.tetoUsd * AVISAR_EM ? 'aviso' : 'ok';
  return { ...base, gastoUsd: e.gastoUsd, pct, estado, motivo: semChave ?? motivoDoTeto };
}

/** "US$ 12,34 de US$ 50,00 em dezembro" (ou "gasto não lido"), para os lugares em que os medidores de 5 h e semana ficariam. */
export function textoDoGasto(g: GastoDaContaApi): string {
  if (g.gastoUsd === null) return `gasto de ${nomeDoMes(g.mes)} não lido (teto ${emDolares(g.tetoUsd)})`;
  return `${emDolares(g.gastoUsd)} de ${emDolares(g.tetoUsd)} em ${nomeDoMes(g.mes)}`;
}

/** A etiqueta curta do estado, ao lado da conta; null quando não há o que dizer. */
export function etiquetaDoGasto(g: GastoDaContaApi): string | null {
  if (g.estado === 'sem-chave') return 'sem chave';
  if (g.estado === 'nao-sei') return 'gasto não lido';
  if (g.estado === 'teto') return 'no teto';
  if (g.estado === 'aviso') return `${Math.floor(g.pct ?? 0)}% do teto`;
  return null;
}
