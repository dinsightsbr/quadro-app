import { chaveDoTitulo, registrosDoTexto } from '../../../compartilhado/abasDaConversa.ts';
import type { AncoraDoFio, EventoFio } from '../../../compartilhado/tipos.ts';

export type AcaoFio = Extract<EventoFio, { k: 't' }>;
export type GrupoAcoes = { k: 'grupo'; id: string; acoes: AcaoFio[]; resumo: string };
export type ItemFio = EventoFio | GrupoAcoes;

/** '6 ações: Bash ×3, Read ×2, Edit', na ordem em que cada ferramenta apareceu. */
function resumoDasAcoes(acoes: AcaoFio[]): string {
  const contagem = new Map<string, number>();
  for (const a of acoes) {
    const nome = a.ferramenta || 'Ação';
    contagem.set(nome, (contagem.get(nome) ?? 0) + 1);
  }
  const partes = [...contagem].map(([nome, n]) => (n > 1 ? `${nome} ×${n}` : nome));
  return `${acoes.length} ações: ${partes.join(', ')}`;
}

/** Junta ações seguidas num item só; uma ação sozinha fica como está. */
export function agruparAcoes(eventos: EventoFio[]): ItemFio[] {
  const itens: ItemFio[] = [];
  let seguidas: AcaoFio[] = [];
  const fechar = () => {
    if (seguidas.length === 1) itens.push(seguidas[0]!);
    else if (seguidas.length > 1) itens.push({ k: 'grupo', id: `g:${seguidas[0]!.id}`, acoes: seguidas, resumo: resumoDasAcoes(seguidas) });
    seguidas = [];
  };
  for (const e of eventos) {
    // A pergunta com opções não some dentro de um grupo: ela fica à vista no fio.
    if (e.k === 't' && !e.pergunta) seguidas.push(e);
    else {
      fechar();
      itens.push(e);
    }
  }
  fechar();
  return itens;
}

/** Aplica ao fio os eventos que o servidor empurrou: troca o que mudou (pelo id) e acrescenta o novo no fim. */
export function aplicarAoVivo(eventos: EventoFio[], novos: EventoFio[]): EventoFio[] {
  const saida = [...eventos];
  for (const n of novos) {
    const onde = saida.findIndex((e) => e.id === n.id);
    if (onde >= 0) saida[onde] = n;
    else saida.push(n);
  }
  return saida;
}

/**
 * O pedido de permissão como ele nasce no cartão: até `maxLinhas` linhas e `maxCaracteres` caracteres. `cortado` diz
 * que há mais: o cartão avisa e só libera "Aprovar" depois de a pessoa mostrar o pedido inteiro.
 */
export function cortarPedido(txt: string, maxLinhas = 12, maxCaracteres = 800): { visivel: string; cortado: boolean } {
  const visivel = txt.split('\n').slice(0, maxLinhas).join('\n').slice(0, maxCaracteres);
  return { visivel, cortado: visivel.length < txt.length };
}

// ---------- o fio abre na última mensagem da pessoa ----------

/**
 * A mensagem é da pessoa: o pedido automático do SDK (o aviso de uma tarefa que terminou, por exemplo) não é ela
 * falando.
 */
export const ehDoDono = (e: EventoFio): boolean => e.k === 'u' && e.origem !== 'sdk' && e.origem !== 'quadro';
/** O que o Claude fez: texto, ação ou pedido de permissão. É o que conta como novidade depois da mensagem da pessoa. */
export const ehDoClaude = (e: EventoFio): boolean => e.k === 'a' || e.k === 't' || e.k === 'p';

/**
 * A última mensagem da pessoa numa página do fio, com o que o Claude fez depois dela (`depois`: textos, ações e pedidos
 * de permissão; `mensagens`: só os textos). null: a página não tem mensagem da pessoa.
 */
export function ancoraDaPagina(eventos: EventoFio[], capitulo: number): AncoraDoFio | null {
  const onde = eventos.findLastIndex(ehDoDono);
  if (onde < 0) return null;
  const depois = eventos.slice(onde + 1);
  return { capitulo, id: eventos[onde]!.id, depois: depois.filter(ehDoClaude).length, mensagens: depois.filter((e) => e.k === 'a').length };
}

/**
 * A página relida (o fim do capítulo) entra no lugar do fim da que está na tela: o que a tela tem de mais antigo (as
 * anteriores que a pessoa abriu, ou o trecho até a última mensagem dela) fica. null: as duas não se encontram (chegou
 * mais do que uma página desde a última leitura), e quem chamou relê o capítulo.
 */
export function juntarRelida(atual: EventoFio[], relida: EventoFio[]): EventoFio[] | null {
  if (relida.length === 0) return relida;
  const onde = atual.findIndex((e) => e.id === relida[0]!.id);
  return onde < 0 ? null : [...atual.slice(0, onde), ...relida];
}

/** Quantas mensagens do Claude chegaram depois do evento `ultimoVisto` (0 quando ele não está mais na página). */
export function mensagensDepoisDe(eventos: EventoFio[], ultimoVisto: string): number {
  const onde = eventos.findIndex((e) => e.id === ultimoVisto);
  return onde < 0 ? 0 : eventos.slice(onde + 1).filter((e) => e.k === 'a').length;
}

/** Onde a mensagem está em relação à área visível do fio: acima, abaixo ou à vista (null). */
export function ladoDe(alvo: { top: number; bottom: number }, caixa: { top: number; bottom: number }, folga = 4): 'acima' | 'abaixo' | null {
  if (alvo.bottom <= caixa.top + folga) return 'acima';
  if (alvo.top >= caixa.bottom - folga) return 'abaixo';
  return null;
}

/**
 * Para onde o fio rola para mostrar a última mensagem da pessoa: o topo dela no topo da área visível, com `margem`. A
 * mensagem alta (um texto colado: mais de 40% da área visível, e de 96 px) fica só com o fim à vista, e logo abaixo vem
 * o que o Claude fez depois dela, que é o que a pessoa abriu a conversa para ver.
 */
export function topoParaAncora(o: { rolado: number; topoDaMensagem: number; alturaDaMensagem: number; topoDaCaixa: number; alturaDaCaixa: number; margem: number }): number {
  const resto = Math.max(96, Math.round(o.alturaDaCaixa * 0.4));
  return o.rolado + o.topoDaMensagem - o.topoDaCaixa - o.margem + Math.max(0, o.alturaDaMensagem - resto);
}

/**
 * O atalho `U`: volta à última mensagem da pessoa, como o botão "Sua última mensagem". Como as outras letras, não vale
 * com o foco num campo de texto, no terminal (`.xterm`), num diálogo modal, com Cmd, Ctrl ou Alt, nem na repetição da
 * tecla segurada. O `G U` (Custos) é tomado antes, pelo ouvinte global, e não chega aqui.
 */
export function ehAtalhoDaUltimaMensagem(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; repeat?: boolean; target: EventTarget | null }): boolean {
  if (e.key !== 'u' && e.key !== 'U') return false;
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return false;
  const alvo = e.target as (HTMLElement & { isContentEditable?: boolean }) | null;
  if (!alvo || typeof alvo.closest !== 'function') return true;
  if (alvo.isContentEditable) return false;
  return !alvo.closest('input, textarea, select, [contenteditable="true"], .xterm, [aria-modal="true"]');
}

/**
 * Em que mensagem do Claude está a linha de cada pergunta registrada que ainda espera a pessoa: a última, depois da
 * última mensagem da pessoa, que registrou a pergunta com aquele título. É só nela que a linha do fio ganha os botões;
 * a mesma pergunta refeita antes, ou a já respondida, continua só texto. Devolve, por id de evento, as chaves dos
 * títulos (`chaveDoTitulo`) que ele carrega. Sem pergunta esperando, o mapa é vazio e nada é lido.
 */
export function portadoresDasPerguntas(eventos: readonly EventoFio[], titulos: readonly string[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const faltam = new Set(titulos.map(chaveDoTitulo));
  for (let i = eventos.length - 1; i >= 0 && faltam.size > 0; i -= 1) {
    const e = eventos[i]!;
    // A mensagem da pessoa fecha todas as perguntas: o que veio antes dela já não espera.
    if (ehDoDono(e)) break;
    if (e.k !== 'a') continue;
    // A mensagem cortada pode ter o bloco pela metade: aí só valem os registros que o servidor leu do texto inteiro.
    const perguntas = (e.registros ?? (e.cortado ? null : registrosDoTexto(e.txt)))?.perguntas ?? [];
    for (const p of perguntas) {
      const chave = chaveDoTitulo(p.titulo);
      if (!faltam.delete(chave)) continue;
      out.set(e.id, (out.get(e.id) ?? new Set<string>()).add(chave));
    }
  }
  return out;
}
