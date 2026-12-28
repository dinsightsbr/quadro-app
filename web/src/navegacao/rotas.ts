// A navegação, sem React nem DOM: as 3 seções da barra lateral, as telas de cada uma, o endereço de cada tela
// (`#/agora/espera`, `#/codigo/issues`…) e o caminho "onde você está".

export type IdTela = 'espera' | 'assuntos' | 'issues' | 'maquinas' | 'contas';
export type IdSecao = 'agora' | 'codigo' | 'maquinas';
/** As duas vistas de Agora › Assuntos: o quadro e a lista por estado. */
export type VistaAssuntos = 'mapa' | 'lista';
/** Uma parte de uma tela que junta duas: a tela abre rolada até ela. */
export type Parte = 'custos';

/** Onde a pessoa está: a tela e, quando há, a vista ou a parte. */
export type Lugar = { tela: IdTela; vista?: VistaAssuntos; parte?: Parte };

export type IconeNav = 'caixa' | 'assuntos' | 'pr' | 'maquina' | 'contas';

export type DefTela = {
  id: IdTela;
  secao: IdSecao;
  /** O endereço, sem o `#/`. */
  caminho: string;
  nome: string;
  icone: IconeNav;
  /** O que é a tela e como ler, numa frase. `**assim**` sai em negrito. */
  frase: string;
};

/** Uma seção da barra lateral. O nome não aparece nela (é o `aria-label` do grupo): fica no caminho do topo e na barra de baixo. */
export type DefSecao = { id: IdSecao; nome: string; icone: IconeNav; telas: readonly IdTela[] };

export const TELAS: Readonly<Record<IdTela, DefTela>> = {
  espera: {
    id: 'espera',
    secao: 'agora',
    caminho: 'agora/espera',
    nome: 'Espera você',
    icone: 'caixa',
    frase: 'O que as sessões pedem: permissão, pergunta, limite da conta, erro e turno que acabou. **Nada é aprovado por falta de resposta.**',
  },
  assuntos: {
    id: 'assuntos',
    secao: 'agora',
    caminho: 'agora/assuntos',
    nome: 'Assuntos',
    icone: 'assuntos',
    frase: 'Cada assunto é uma conversa com o Claude sobre uma tarefa. **A cor da faixa é a conta**, e a primeira linha do cartão diz o que está acontecendo de verdade agora.',
  },
  issues: {
    id: 'issues',
    secao: 'codigo',
    caminho: 'codigo/issues',
    nome: 'Issues e PRs',
    icone: 'pr',
    frase: 'Dos repositórios com checkout nesta máquina: **clique num contador para filtrar a lista**. Issue é a tarefa escrita no GitHub; PR é o código que resolve a tarefa.',
  },
  maquinas: {
    id: 'maquinas',
    secao: 'maquinas',
    caminho: 'maquinas/maquinas',
    nome: 'Máquinas',
    icone: 'maquina',
    frase: 'Esta máquina e as pareadas, com a versão do Quadro de cada uma. **Os assuntos das pareadas aparecem junto com os daqui.**',
  },
  contas: {
    id: 'contas',
    secao: 'maquinas',
    caminho: 'maquinas/contas',
    nome: 'Contas e custos',
    icone: 'contas',
    frase: 'As contas, a cor de cada uma (a mesma em todo o Quadro), o uso e quando zera, e embaixo o livro de custos. **A conta de cada assunto é sempre você quem escolhe.**',
  },
};

export const SECOES: readonly DefSecao[] = [
  { id: 'agora', nome: 'Agora', icone: 'caixa', telas: ['espera', 'assuntos'] },
  { id: 'codigo', nome: 'Código', icone: 'pr', telas: ['issues'] },
  { id: 'maquinas', nome: 'Máquinas e contas', icone: 'maquina', telas: ['maquinas', 'contas'] },
];

/** O nome curto da seção na barra de baixo da janela estreita. */
export const NOME_CURTO: Readonly<Record<IdSecao, string>> = { agora: 'Agora', codigo: 'Código', maquinas: 'Máquinas' };

export const VISTAS: readonly { id: VistaAssuntos; nome: string }[] = [
  { id: 'mapa', nome: 'Mapa' },
  { id: 'lista', nome: 'Por estado' },
];

/** A tela inicial (o endereço vazio). */
export const INICIO: Lugar = { tela: 'espera' };

/** A tela de cada parte (uma parte só existe na tela que a junta). */
export const PARTES: Readonly<Record<Parte, IdTela>> = { custos: 'contas' };

const POR_CAMINHO = new Map(Object.values(TELAS).map((t) => [t.caminho, t.id]));
const ehVista = (v: string | null): v is VistaAssuntos => v === 'mapa' || v === 'lista';

/** O lugar de um endereço; null quando o endereço não é de tela nenhuma (o vazio, ou um `#` de outra coisa). */
export function lerHash(hash: string): Lugar | null {
  const m = /^#\/([a-z]+\/[a-z]+)(?:\?(.*))?$/.exec(hash);
  if (!m) return null;
  const tela = POR_CAMINHO.get(m[1]!);
  if (!tela) return null;
  const lugar: Lugar = { tela };
  const q = new URLSearchParams(m[2] ?? '');
  const v = q.get('v');
  if (tela === 'assuntos' && ehVista(v)) lugar.vista = v;
  const parte = q.get('parte');
  if (parte && PARTES[parte as Parte] === tela) lugar.parte = parte as Parte;
  return lugar;
}

/** O endereço de um lugar. A parte não entra: ela só rola a tela uma vez. */
export function hashDe(l: Lugar): string {
  const base = `#/${TELAS[l.tela].caminho}`;
  return l.tela === 'assuntos' && l.vista ? `${base}?v=${l.vista}` : base;
}

export const secaoDe = (tela: IdTela): DefSecao => SECOES.find((s) => s.telas.includes(tela))!;

export type Passo = { rotulo: string; ir: Lugar | null };

/**
 * O caminho "onde você está": a seção (leva à primeira tela dela), a tela e, em Assuntos, a vista. O último passo não
 * leva a lugar nenhum (é onde a pessoa está).
 */
export function caminhoDe(l: Lugar): Passo[] {
  const secao = secaoDe(l.tela);
  const passos: Passo[] = [{ rotulo: secao.nome, ir: { tela: secao.telas[0]! } }];
  const nome = TELAS[l.tela].nome;
  if (l.tela === 'assuntos' && l.vista) return [...passos, { rotulo: nome, ir: { tela: 'assuntos', vista: 'mapa' } }, { rotulo: VISTAS.find((v) => v.id === l.vista)!.nome, ir: null }];
  return [...passos, { rotulo: nome, ir: null }];
}

/** O texto do caminho, numa linha ("Agora › Assuntos › Por estado"). */
export const textoDoCaminho = (l: Lugar): string =>
  caminhoDe(l)
    .map((p) => p.rotulo)
    .join(' › ');

/** A frase em pedaços: os de número ímpar vão em negrito (`**assim**`). */
export const pedacosDaFrase = (frase: string): string[] => frase.split('**');

/** Dois lugares são a mesma tela à vista (a parte não conta: ela só rola). */
export const mesmoLugar = (a: Lugar, b: Lugar): boolean => hashDe(a) === hashDe(b);
