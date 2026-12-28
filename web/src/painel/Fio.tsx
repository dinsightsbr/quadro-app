// Fio da conversa, só para leitura: capítulos que abrem e fecham, mensagens antigas recolhidas e
// ações seguidas agrupadas. A cor do fio é a da conta e muda onde a conta trocou.

import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react';
import type { AncoraDoFio, AvisoFio, Capitulo, ContaComUso, EventoFio, SituacaoPedido } from '../../../compartilhado/tipos.ts';
import { api, ouvirEventos } from '../api.ts';
import { corDaConta, dataCurta, plural } from '../comum/formatos.ts';
import { Ic } from '../comum/icones.tsx';
import { cssVar } from '../quadro/nos.tsx';
import { AcoesDoCodigoContexto, Markdown, PerguntaNoFioContexto, type AcoesDoCodigo, type PerguntaNoFio } from '../leitura/Markdown.tsx';
import { AnexosNoFio } from './Anexos.tsx';
import { agruparAcoes, ancoraDaPagina, aplicarAoVivo, cortarPedido, ehAtalhoDaUltimaMensagem, ehDoDono, juntarRelida, ladoDe, mensagensDepoisDe, portadoresDasPerguntas, topoParaAncora, type GrupoAcoes, type ItemFio } from './fio.ts';
import { EsqLinha, EsqPonto, Esqueleto } from '../comum/Esqueleto.tsx';
import '../estilo/leitura.css';

type Responder = (pedidoId: string, aprovar: boolean) => void;
const ROTULO_PEDIDO: Record<SituacaoPedido, string> = { pendente: 'Pede sua permissão', aprovado: 'Você aprovou', negado: 'Você negou', cancelado: 'Pedido cancelado' };

type Pagina = { eventos: EventoFio[]; haAnteriores: boolean; proximoAntes: number | null; expandida: boolean };

const CORTE = <span className="corte"> … (mensagem longa, cortada aqui)</span>;
const MENSAGEM_CORTADA = 'A mensagem está cortada no Quadro, e o comando pode estar incompleto: nada dela vai para o terminal. Copie e confira.';

function Texto({ e }: { e: Extract<EventoFio, { k: 'u' | 'a' }> }) {
  return (
    <p className={e.k === 'u' ? 'bub' : undefined}>
      {e.txt}
      {e.cortado && CORTE}
    </p>
  );
}

/** A mensagem do Claude em Markdown. */
function TextoDoClaude({ e }: { e: Extract<EventoFio, { k: 'a' }> }) {
  const acoes = useContext(AcoesDoCodigoContexto);
  // Mensagem cortada: o bloco de código pode ter ficado pela metade, e meio comando não vai para o terminal.
  const semRodar = useMemo(() => (acoes ? { ...acoes, semRodar: MENSAGEM_CORTADA } : null), [acoes]);
  if (!e.cortado) return <Markdown texto={e.txt} />;
  return (
    <AcoesDoCodigoContexto.Provider value={semRodar}>
      <Markdown texto={e.txt}>
        <p className="corte">… (mensagem longa, cortada aqui)</p>
      </Markdown>
    </AcoesDoCodigoContexto.Provider>
  );
}

function Grupo({ g }: { g: GrupoAcoes }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button className="grupo" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
        <Ic n="ferramenta" t={12} />
        {g.resumo}
        <Ic n="chev" t={12} className="chev" />
      </button>
      {aberto && (
        <div className="acoesg">
          {g.acoes.map((a) => (
            <p key={a.id} className={a.resultado === 'erro' ? 'tool falhou' : 'tool'}>
              {a.txt}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Cartão de permissão. A pessoa aprova o que lê: o pedido aparece inteiro, com as quebras de linha, numa caixa com
 * rolagem. Pedido longo nasce cortado, diz isso, e "Aprovar" só libera depois de "Mostrar o pedido inteiro". O que o
 * servidor não mandou inteiro (`faltam`) não pode ser aprovado aqui. Só o pedido já decidido (aprovado, negado ou
 * cancelado) compacta numa linha: não há mais o que aprovar, e o comando continua inteiro na dica e a um clique.
 */
function Pedido({ item, hora, aoResponder }: { item: Extract<EventoFio, { k: 'p' }>; hora: string; aoResponder?: Responder }) {
  const [inteiro, setInteiro] = useState(false);
  const corte = cortarPedido(item.txt);
  const cortado = corte.cortado && !inteiro;
  const faltam = item.faltam ?? 0;
  const pendente = item.situacao === 'pendente';
  const n = (v: number) => v.toLocaleString('pt-BR');
  /** O pedido já decidido fica numa linha; a pessoa abre para ver inteiro. O pendente nunca é recolhido. */
  const [aberto, setAberto] = useState(false);
  const classe = pendente ? '' : item.situacao === 'aprovado' ? 'ok' : 'no';
  const rotulo = `${ROTULO_PEDIDO[item.situacao]} · ${item.ferramenta} · ${hora}`;
  if (!pendente && !aberto) {
    return (
      <div className={`perm ${classe} uma-linha`}>
        <span className="pl">
          <Ic n="alerta" t={12} />
          {rotulo}
        </span>
        {/* O comando numa linha, cortado com reticências pelo CSS: inteiro na dica, para o leitor de tela e ao abrir. */}
        <button type="button" className="pver" aria-expanded={false} title={`${item.txt}\n\n(clique para ver o pedido inteiro)`} onClick={() => setAberto(true)}>
          <code>{item.txt}</code>
        </button>
      </div>
    );
  }
  return (
    <div className={`perm ${classe}`}>
      <span className="pl">
        <Ic n="alerta" t={13} />
        {rotulo}
        {!pendente && (
          <button type="button" className="lnk" aria-expanded onClick={() => setAberto(false)}>
            Recolher
          </button>
        )}
      </span>
      <pre className={inteiro ? 'pcmd inteiro' : 'pcmd'}>
        <code>{cortado ? corte.visivel : item.txt}</code>
      </pre>
      {cortado && (
        <span className="pcorte">
          Cortado aqui: {n(corte.visivel.length)} de {n(item.txt.length)} caracteres à vista.
          <button className="btn sm" onClick={() => setInteiro(true)}>
            Mostrar o pedido inteiro
          </button>
        </span>
      )}
      {faltam > 0 && (
        <span className="pcorte ruim">
          O pedido tem mais {n(faltam)} caracteres que o Quadro não mostra. O que não aparece inteiro não pode ser aprovado aqui: negue e peça em partes menores.
        </span>
      )}
      {pendente && aoResponder && (
        <span className="pa">
          <button
            className="btn sm pri"
            disabled={cortado || faltam > 0}
            title={faltam > 0 ? 'O pedido não cabe inteiro no Quadro: não dá para aprovar aqui' : cortado ? 'Mostre o pedido inteiro antes de aprovar' : undefined}
            onClick={() => aoResponder(item.pedidoId, true)}
          >
            Aprovar
          </button>
          <button className="btn sm" onClick={() => aoResponder(item.pedidoId, false)}>
            Negar
          </button>
        </span>
      )}
    </div>
  );
}

/** As larguras das linhas de cada mensagem do esqueleto: uma curta (quem fala), depois o texto. */
const LINHAS_DO_FIO = [
  ['18%', '72%'],
  ['24%', '86%', '64%', '48%'],
  ['18%', '58%'],
];

/**
 * O esqueleto do fio (comum/Esqueleto.tsx): mensagens com o trilho e o ponto de cada uma, enquanto a conversa não chega.
 * Também é o corpo do painel do assunto na primeira leitura (`antes`: o que vem acima).
 */
export function EsqueletoDoFio({ rotulo, n = 3, antes, className }: { rotulo: string; n?: number; antes?: ReactNode; className?: string }) {
  return (
    <Esqueleto rotulo={rotulo} className={className ? `fio-esq ${className}` : 'fio-esq'}>
      {antes}
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="ev" aria-hidden="true">
          <div className="rail">
            <EsqPonto />
          </div>
          <div className="body">
            {LINHAS_DO_FIO[i % LINHAS_DO_FIO.length]!.map((largura, j) => (
              <EsqLinha key={j} largura={largura} />
            ))}
          </div>
        </div>
      ))}
    </Esqueleto>
  );
}

function Evento({ item, agora, cores, aoResponder, assuntoId, ancora, pergunta }: { /** Esta mensagem carrega uma pergunta registrada que ainda espera a pessoa: a linha dela ganha os botões. */ pergunta?: PerguntaNoFio; item: ItemFio; agora: number; cores: (contaId: string) => string; aoResponder?: Responder; /** O id do assunto no quadro: os anexos vêm pela rota dele. */ assuntoId: string; /** É a última mensagem da pessoa: o fio abre nela e o botão "Sua última mensagem" volta a ela. */ ancora?: boolean }) {
  const hora = item.k === 'grupo' ? '' : dataCurta(item.em, agora);
  let corpo: React.ReactNode;
  let estilo: React.CSSProperties | undefined;
  switch (item.k) {
    case 'u':
      corpo = (
        <>
          {/* A acordada é do Quadro, não da pessoa: o nome diz quem falou. */}
          <span className="lab">{item.origem === 'quadro' ? 'Quadro' : item.origem === 'sdk' ? 'Pedido automático (SDK)' : 'Você'} · {hora}</span>
          {/* A mensagem só com anexos não tem balão de texto: ficam as fichas. */}
          {(item.txt || !item.anexos?.length) && <Texto e={item} />}
          {item.anexos && item.anexos.length > 0 && <AnexosNoFio assuntoId={assuntoId} anexos={item.anexos} />}
        </>
      );
      break;
    case 'a':
      corpo = (
        <>
          <span className="lab">Claude · {hora}</span>
          {pergunta ? (
            <PerguntaNoFioContexto.Provider value={pergunta}>
              <TextoDoClaude e={item} />
            </PerguntaNoFioContexto.Provider>
          ) : (
            <TextoDoClaude e={item} />
          )}
        </>
      );
      break;
    case 't':
      corpo = (
        <>
          <p className={item.resultado === 'erro' ? 'tool falhou' : 'tool'} title={item.resultado === 'erro' ? 'A ação terminou com erro' : undefined}>
            <Ic n="ferramenta" t={12} />
            {item.txt}
          </p>
          {/* A pergunta com opções fica registrada no fio; os botões para responder ficam no topo do assunto. */}
          {item.pergunta && (
            <ul className="perg-fio">
              {item.pergunta.perguntas.map((p, i) => (
                <li key={i}>
                  <b>{p.texto}</b>
                  <span>{p.opcoes.map((o) => o.rotulo).join(' · ')}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      );
      break;
    case 'grupo':
      corpo = <Grupo g={item} />;
      break;
    case 'c':
      corpo = <div className="compact">{item.txt}</div>;
      break;
    case 'x':
      estilo = cssVar({ '--from': cores(item.de), '--c': cores(item.para) });
      corpo = (
        <div className="swap">
          <Ic n="troca" />
          <span>
            {item.txt} · {hora}
          </span>
        </div>
      );
      break;
    case 'p':
      corpo = <Pedido item={item} hora={hora} aoResponder={aoResponder} />;
      break;
    case 'r':
      corpo = <p className={item.ok ? 'nota fim' : 'nota fim ruim'}>{item.txt}</p>;
      break;
    default:
      corpo = <p className="nota">{item.txt}</p>;
  }
  // A mensagem da pessoa vai à direita; o pedido automático do SDK não é ela falando, e fica à esquerda. A acordada que
  // o Quadro mandou também não é a pessoa falando: à esquerda, em azul neutro.
  const classe = item.k === 'u' && item.origem === 'quadro' ? 'ev k-u k-auto k-quadro' : item.k === 'u' && item.origem === 'sdk' ? 'ev k-u k-auto' : `ev k-${item.k}`;
  return (
    <div className={classe} style={estilo} data-ancora={ancora ? '' : undefined}>
      <div className="rail">
        <i />
      </div>
      <div className="body">{corpo}</div>
    </div>
  );
}

type PropsFio = {
  id: string;
  capitulos: Capitulo[];
  versao: number;
  contas: ContaComUso[];
  contaId: string;
  /** Só nas sessões do Quadro: a resposta da pessoa a um pedido de permissão. */
  aoResponder?: Responder;
  aoTitular?: (indice: number, titulo: string) => void;
  /** Os eventos do último capítulo, sempre que mudam: a lista de tarefas e a pergunta pendente saem deles. */
  aoEventos?: (eventos: EventoFio[]) => void;
  /** A pessoa rolou o fio para cima (a roda, o toque ou a barra): o painel recolhe os Detalhes. */
  aoRolarParaCima?: () => void;
  /**
   * "Rodar no terminal": escreve o comando de um bloco de shell no terminal de comandos do assunto, sem Enter. Sem
   * isto, os blocos de código das mensagens do Claude ficam só com "Copiar".
   */
  aoRodar?: AcoesDoCodigo['rodar'];
  /** Por que não dá para rodar neste assunto: o botão fica desligado, com o motivo. */
  semRodar?: string | null;
  /**
   * As perguntas registradas que ainda esperam a pessoa (a mesma `pendente` do painel): a linha de cada uma, no último
   * capítulo, ganha os botões das opções, ligados ao mesmo `aoResponder` da faixa de cima. Sem `aoResponder` (a
   * conversa não recebe mensagem por aqui), os botões ficam desligados, com o `motivo`.
   */
  pergunta?: { titulos: readonly string[]; aoResponder?: (texto: string) => Promise<boolean>; motivo?: string | null } | null;
};

/** Quanto o fio tem de subir, de uma vez, para contar como "a pessoa rolou para cima" (e não um ajuste do navegador). */
const SUBIDA_MINIMA = 24;
/** A quantos px do fim a pessoa ainda está "lendo o fim": se a caixa do fio muda de altura, o fim continua à vista. */
const FOLGA_DO_FIM = 24;
/** Quanto fica acima da última mensagem da pessoa quando o fio vai até ela. */
const MARGEM_DA_ANCORA = 8;

const reduzMovimento = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Fio({ id, capitulos, versao, contas, contaId, aoResponder, aoTitular, aoEventos, aoRolarParaCima, aoRodar, semRodar, pergunta }: PropsFio) {
  const ultimo = capitulos.length - 1;
  // As ações dos blocos de código das mensagens do Claude. O objeto só muda quando muda o que elas oferecem: os blocos
  // não são refeitos a cada leitura do painel.
  const rodarAtual = useRef(aoRodar);
  rodarAtual.current = aoRodar;
  const podeRodar = Boolean(aoRodar);
  const acoesDoCodigo = useMemo<AcoesDoCodigo>(
    () => ({ ...(podeRodar ? { rodar: (comando: string, teclado: boolean) => rodarAtual.current?.(comando, teclado) ?? Promise.resolve(false) } : {}), semRodar: semRodar ?? null }),
    [podeRodar, semRodar],
  );
  // A posição, a altura da caixa e a do conteúdo na última rolagem: a subida só conta com a caixa e o conteúdo do mesmo
  // tamanho. Quando os Detalhes abrem ou fecham, o fio muda de altura e o navegador ajusta a posição sozinho; quando a
  // janela muda de largura, o texto quebra de outro jeito e o conteúdo muda de altura. Nada disso é a pessoa subindo.
  const ultimaRolagem = useRef<{ topo: number; altura: number; conteudo: number } | null>(null);
  const aoRolar = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const agora = { topo: el.scrollTop, altura: el.clientHeight, conteudo: el.scrollHeight };
    const antes = ultimaRolagem.current;
    ultimaRolagem.current = agora;
    noFim.current = agora.conteudo - agora.topo - agora.altura < FOLGA_DO_FIM;
    // A rolagem que o próprio fio fez (abrir na mensagem da pessoa, os botões "Ir para o fim" e "Sua última mensagem")
    // não é a pessoa subindo: não recolhe os Detalhes nem tira o fio de onde ele foi posto.
    const p = programada.current;
    const nossa = p !== null && performance.now() < p.ate && (!p.exata || Math.abs(agora.topo - p.alvo) < 2);
    if (p && (!nossa || Math.abs(agora.topo - p.alvo) < 2)) programada.current = null;
    if (!nossa) naAncora.current = false;
    if (!nossa && aoRolarParaCima && antes && antes.altura === agora.altura && antes.conteudo === agora.conteudo && agora.topo < antes.topo - SUBIDA_MINIMA) aoRolarParaCima();
    medir();
  };
  /**
   * Quem está lendo o fim da conversa continua vendo o fim quando a caixa do fio muda de altura: o campo de mensagem
   * que cresce com o texto, a dica de quem ouve, os Detalhes ou a pergunta ao lado que abrem. Sem isso, o campo
   * crescendo escondia as últimas mensagens. Quem subiu para ler o começo fica onde está.
   */
  const noFim = useRef(true);
  /** A rolagem que o fio mesmo pediu: para onde, até quando vale e se o evento tem de cair exatamente lá (a que não é animada). */
  const programada = useRef<{ alvo: number; ate: number; exata: boolean } | null>(null);
  /** O fio foi posto na última mensagem da pessoa, e ela ainda não rolou: a mensagem nova não o puxa para o fim. */
  const naAncora = useRef(false);
  /** O fio tem de ir à última mensagem da pessoa assim que ela estiver na tela (a abertura, ou o botão). */
  const destino = useRef<{ animar: boolean } | null>(null);
  /** A última mensagem da pessoa, quando ela ficou num capítulo anterior ao último (o servidor diz qual). */
  const [ancoraDeAntes, setAncoraDeAntes] = useState<AncoraDoFio | null>(null);
  /** O que os botões do canto mostram: se a pessoa está fora do fim, de que lado ficou a mensagem dela e o que chegou. */
  const [longeDoFim, setLongeDoFim] = useState(false);
  const [ladoDaAncora, setLadoDaAncora] = useState<'acima' | 'abaixo' | null>(null);
  const [novas, setNovas] = useState(0);
  const [abertos, setAbertos] = useState<Set<number>>(() => new Set([ultimo]));
  const [paginas, setPaginas] = useState<Map<number, Pagina>>(new Map());
  const [erro, setErro] = useState<string | null>(null);
  const rolagem = useRef<HTMLDivElement>(null);
  const rolou = useRef(false);
  const ultimoAtual = useRef(ultimo);
  ultimoAtual.current = ultimo;
  const paginasAtuais = useRef(paginas);
  paginasAtuais.current = paginas;
  /** Eventos ao vivo que chegaram antes de a página do último capítulo carregar. */
  const pendentes = useRef<EventoFio[]>([]);
  const agora = Date.now();
  const cores = useMemo(() => {
    const mapa = new Map(contas.map((c) => [c.id, corDaConta(c)]));
    return (conta: string) => mapa.get(conta) ?? 'var(--ink-3)';
  }, [contas]);

  // Carrega os capítulos abertos; o último é relido quando a conversa anda. Na primeira leitura o último vem até a
  // última mensagem da pessoa (`ancora`), e um anterior também, quando é nele que ela está. Relido, o fim novo entra no
  // lugar do fim que a tela tem: o que ela tem de mais antigo (as anteriores, o trecho até a mensagem da pessoa) fica.
  useEffect(() => {
    let vivo = true;
    const falhou = (e: Error) => vivo && setErro(e.message);
    for (const c of abertos) {
      const p = paginas.get(c);
      if (p && c !== ultimo) continue;
      const comAncora = !p && (c === ultimo || ancoraDeAntes?.capitulo === c);
      const chegou = (f: Awaited<ReturnType<typeof api.fio>>, relida: boolean): void => {
        if (!vivo) return;
        const guardados = c === ultimoAtual.current ? pendentes.current.splice(0) : [];
        const eventos = guardados.length ? aplicarAoVivo(f.eventos, guardados) : f.eventos;
        const atual = relida ? paginasAtuais.current.get(c) : undefined;
        const juntos = atual ? juntarRelida(atual.eventos, eventos) : eventos;
        if (juntos === null) {
          // Chegou mais do que uma página desde a última leitura: o capítulo é relido até a mensagem da pessoa.
          void api.fio(id, c, undefined, true).then((g) => chegou(g, false)).catch(falhou);
          return;
        }
        if (c === ultimoAtual.current && !rolou.current) abrirEm(f.ancora, eventos, c);
        // O que a tela tinha de mais antigo ficou na frente: os "anteriores" continuam de onde ela começa.
        const comOAntigo = atual !== undefined && juntos.length > eventos.length;
        setPaginas((m) => new Map(m).set(c, comOAntigo ? { ...atual, eventos: juntos } : { eventos: juntos, haAnteriores: f.haAnteriores, proximoAntes: f.proximoAntes, expandida: false }));
      };
      api.fio(id, c, undefined, comAncora).then((f) => chegou(f, Boolean(p))).catch(falhou);
    }
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, versao, abertos, ultimo]);

  /**
   * A primeira leitura do último capítulo decide onde o fio abre: na última mensagem da pessoa, se o Claude fez algo
   * depois dela; senão (ou com um pedido de permissão pendente) no fim, como sempre. A mensagem pode estar nesta página
   * (o servidor a estende até ela) ou num capítulo anterior, que então abre.
   */
  function abrirEm(doServidor: AncoraDoFio | null | undefined, eventos: EventoFio[], capitulo: number): void {
    const a = ancoraDaPagina(eventos, capitulo) ?? (doServidor && doServidor.capitulo < capitulo ? doServidor : null);
    if (a && a.capitulo < capitulo) {
      setAncoraDeAntes(a);
      if (a.depois > 0) setAbertos((s) => new Set(s).add(a.capitulo));
    }
    if (!a || a.depois === 0) return;
    // Um pedido de permissão esperando a pessoa fica no fim do fio, e é a primeira coisa que ela precisa ver: aí o fio
    // abre no fim, como sempre, e o botão "Sua última mensagem" (ou a tecla U) leva ao que veio antes.
    if (eventos.some((e) => e.k === 'p' && e.situacao === 'pendente')) return;
    destino.current = { animar: false };
    setNovas(a.mensagens);
  }

  /**
   * A última mensagem da pessoa: a mais nova da página do último capítulo ou, sem nenhuma lá, a do capítulo anterior.
   */
  const eventosDoFim = paginas.get(ultimo)?.eventos;
  const ancora = useMemo(() => {
    const naPagina = eventosDoFim?.findLast(ehDoDono);
    if (naPagina) return { capitulo: ultimo, id: naPagina.id };
    return ancoraDeAntes && ancoraDeAntes.capitulo < ultimo ? { capitulo: ancoraDeAntes.capitulo, id: ancoraDeAntes.id } : null;
  }, [eventosDoFim, ancoraDeAntes, ultimo]);
  const ancoraAtual = useRef(ancora);
  ancoraAtual.current = ancora;

  // A pergunta registrada que ainda espera a pessoa: a mensagem que a carrega, no último capítulo, recebe o contexto
  // que põe os botões na linha dela. O `aoResponder` é sempre o do painel naquele instante.
  const responderAtual = useRef(pergunta?.aoResponder);
  responderAtual.current = pergunta?.aoResponder;
  const titulosDaPergunta = (pergunta?.titulos ?? []).join('\n');
  const podeResponder = Boolean(pergunta?.aoResponder);
  const motivoDaPergunta = pergunta?.motivo ?? null;
  const perguntasNoFio = useMemo(() => {
    const titulos = titulosDaPergunta ? titulosDaPergunta.split('\n') : [];
    const out = new Map<string, PerguntaNoFio>();
    for (const [evento, chaves] of portadoresDasPerguntas(eventosDoFim ?? [], titulos))
      out.set(evento, { titulos: chaves, varias: titulos.length > 1, motivo: motivoDaPergunta, ...(podeResponder ? { aoResponder: (texto: string) => responderAtual.current?.(texto) ?? Promise.resolve(false) } : {}) });
    return out;
  }, [eventosDoFim, titulosDaPergunta, podeResponder, motivoDaPergunta]);

  /** O que os botões do canto mostram, medido na tela: fora do fim, e de que lado ficou a última mensagem da pessoa. */
  function medir(): void {
    const el = rolagem.current;
    if (!el) return;
    const fim = el.scrollHeight - el.scrollTop - el.clientHeight < FOLGA_DO_FIM;
    setLongeDoFim(!fim);
    // No fim, não há o que contar (a não ser enquanto o capítulo da mensagem da pessoa ainda está chegando).
    if (fim && !destino.current) setNovas(0);
    const alvo = el.querySelector('[data-ancora]');
    // Sem a mensagem na tela (o capítulo dela está recolhido, ou é um anterior): ela ficou para cima.
    setLadoDaAncora(alvo ? ladoDe(alvo.getBoundingClientRect(), el.getBoundingClientRect()) : ancoraAtual.current ? 'acima' : null);
  }

  /** Põe o fio numa posição, a pedido do próprio fio (não é a pessoa rolando). Animada só a pedido e com movimento permitido. */
  function mover(el: HTMLDivElement, topo: number, animar: boolean): void {
    const alvo = Math.max(0, Math.min(topo, el.scrollHeight - el.clientHeight));
    const suave = animar && !reduzMovimento() && typeof el.scrollTo === 'function';
    programada.current = { alvo, ate: performance.now() + (suave ? 1500 : 250), exata: !suave };
    if (suave) el.scrollTo({ top: alvo, behavior: 'smooth' });
    else el.scrollTop = alvo;
    noFim.current = el.scrollHeight - alvo - el.clientHeight < FOLGA_DO_FIM;
  }

  /**
   * Leva o fio à última mensagem da pessoa, se ela já está na tela. false: ainda não está (o capítulo dela vai chegar).
   */
  function irAoDestino(): boolean {
    const el = rolagem.current;
    const d = destino.current;
    if (!el || !d) return false;
    const alvo = el.querySelector('[data-ancora]');
    if (!alvo) return false;
    destino.current = null;
    const r = alvo.getBoundingClientRect();
    // A mensagem comprida da pessoa fica só com o fim à vista: o que importa é o que o Claude fez depois dela.
    mover(el, topoParaAncora({ rolado: el.scrollTop, topoDaMensagem: r.top, alturaDaMensagem: r.height, topoDaCaixa: el.getBoundingClientRect().top, alturaDaCaixa: el.clientHeight, margem: MARGEM_DA_ANCORA }), d.animar);
    naAncora.current = !noFim.current;
    return true;
  }

  const irParaOFim = () => {
    const el = rolagem.current;
    if (!el) return;
    destino.current = null;
    naAncora.current = false;
    mover(el, el.scrollHeight, true);
    setNovas(0);
  };

  /** "Sua última mensagem": abre o capítulo dela, se estiver recolhido, e vai até ela (relê o capítulo, se ele veio sem ela). */
  const irParaAncora = () => {
    const a = ancora;
    if (!a) return;
    destino.current = { animar: true };
    const p = paginas.get(a.capitulo);
    if (p && !p.eventos.some((e) => e.id === a.id)) {
      void api
        .fio(id, a.capitulo, undefined, true)
        .then((f) => setPaginas((m) => new Map(m).set(a.capitulo, { eventos: f.eventos, haAnteriores: f.haAnteriores, proximoAntes: f.proximoAntes, expandida: true })))
        .catch((e: Error) => setErro(e.message));
    }
    if (!abertos.has(a.capitulo)) setAbertos((s) => new Set(s).add(a.capitulo));
    else if (irAoDestino()) medir();
  };

  // O atalho `U`: o mesmo que o botão "Sua última mensagem", de qualquer ponto do fio.
  const irParaAncoraAtual = useRef(irParaAncora);
  irParaAncoraAtual.current = irParaAncora;
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (!ancoraAtual.current || !ehAtalhoDaUltimaMensagem(e)) return;
      e.preventDefault();
      irParaAncoraAtual.current();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, []);

  // Capítulo novo (a pessoa abriu um, ou a sessão compactou): é nele que a conversa continua. Ele abre sozinho, e o
  // anterior é relido, porque os eventos ao vivo deixaram de ser dele.
  const ultimoVisto = useRef(ultimo);
  useEffect(() => {
    const anterior = ultimoVisto.current;
    ultimoVisto.current = ultimo;
    if (ultimo <= anterior) return;
    setAbertos((s) => new Set(s).add(ultimo));
    setPaginas((m) => {
      if (!m.has(anterior)) return m;
      const novo = new Map(m);
      novo.delete(anterior);
      return novo;
    });
  }, [ultimo]);

  const avisarEventos = useRef(aoEventos);
  avisarEventos.current = aoEventos;
  const eventosDoUltimo = paginas.get(ultimo)?.eventos;
  useEffect(() => {
    if (eventosDoUltimo) avisarEventos.current?.(eventosDoUltimo);
  }, [eventosDoUltimo]);

  // Na primeira carga, a última mensagem da pessoa no topo (se o Claude fez algo depois dela) ou o fim da conversa.
  // Enquanto o capítulo da mensagem não chega, o fio fica no fim. Antes da pintura, para a conversa não piscar no
  // começo.
  useLayoutEffect(() => {
    const el = rolagem.current;
    if (!el || !paginas.has(ultimo)) return;
    if (!rolou.current) {
      rolou.current = true;
      if (!irAoDestino()) {
        el.scrollTop = el.scrollHeight;
        noFim.current = true;
      }
    } else irAoDestino();
    medir();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paginas, ultimo, abertos, ancora]);

  // As mensagens do Claude que chegam com a pessoa fora do fim contam no botão "Ir para o fim".
  const ultimoEventoVisto = useRef<string | null>(null);
  useEffect(() => {
    if (!eventosDoFim?.length) return;
    const antes = ultimoEventoVisto.current;
    ultimoEventoVisto.current = eventosDoFim[eventosDoFim.length - 1]!.id;
    if (antes === null || noFim.current) return;
    const chegaram = mensagensDepoisDe(eventosDoFim, antes);
    if (chegaram) setNovas((n) => n + chegaram);
  }, [eventosDoFim]);

  useEffect(() => {
    const el = rolagem.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let altura = el.clientHeight;
    const vigia = new ResizeObserver(() => {
      if (el.clientHeight === altura) return;
      const antes = altura;
      altura = el.clientHeight;
      // "Estava no fim" vale pela altura de antes da mudança, e não só pelo que a última rolagem anotou: um evento de
      // rolagem atrasado (o da própria ida ao fim, na abertura) que chega depois de a caixa encolher e antes deste
      // aviso mede com a altura nova, conclui "longe do fim" e deixava o fio parado antes do fim, com o pedido de
      // permissão fora da vista.
      const estavaNoFim = el.scrollHeight - el.scrollTop - antes < FOLGA_DO_FIM;
      if (noFim.current || estavaNoFim) el.scrollTop = el.scrollHeight;
    });
    vigia.observe(el);
    return () => vigia.disconnect();
  }, []);

  // Sessão do Quadro: o servidor empurra os eventos do fio ao vivo, e eles entram no último capítulo.
  useEffect(
    () =>
      ouvirEventos((evento, dados) => {
        const aviso = dados as AvisoFio | null;
        if (evento !== 'fio' || !aviso || aviso.id !== id || !Array.isArray(aviso.eventos)) return;
        if (!paginasAtuais.current.has(ultimoAtual.current)) {
          // A página do último capítulo ainda não chegou: os eventos esperam por ela, em vez de se perderem.
          pendentes.current = aplicarAoVivo(pendentes.current, aviso.eventos);
          return;
        }
        setPaginas((m) => {
          const p = m.get(ultimoAtual.current);
          return p ? new Map(m).set(ultimoAtual.current, { ...p, eventos: aplicarAoVivo(p.eventos, aviso.eventos) }) : m;
        });
        const el = rolagem.current;
        // Quem está lendo o fim acompanha a conversa; quem subiu para ler o começo fica onde está, e quem foi posto na
        // própria última mensagem (ao abrir, ou pelo botão) também, até rolar por conta própria.
        if (el && (noFim.current || !naAncora.current) && el.scrollHeight - el.scrollTop - el.clientHeight < 200) requestAnimationFrame(() => (el.scrollTop = el.scrollHeight));
      }),
    [id],
  );

  const [editando, setEditando] = useState<{ indice: number; titulo: string } | null>(null);
  const salvarTitulo = () => {
    if (editando) aoTitular?.(editando.indice, editando.titulo);
    setEditando(null);
  };

  const alternar = (c: number) =>
    setAbertos((s) => {
      const novo = new Set(s);
      if (!novo.delete(c)) novo.add(c);
      return novo;
    });

  const anteriores = (c: number) => {
    const p = paginas.get(c);
    if (!p?.proximoAntes) return;
    api
      .fio(id, c, p.proximoAntes)
      .then((f) =>
        setPaginas((m) => {
          const atual = m.get(c);
          if (!atual) return m;
          return new Map(m).set(c, { eventos: [...f.eventos, ...atual.eventos], haAnteriores: f.haAnteriores, proximoAntes: f.proximoAntes, expandida: true });
        }),
      )
      .catch((e: Error) => setErro(e.message));
  };

  return (
    <div className="thread" ref={rolagem} style={cssVar({ '--c': cores(contaId) })} onScroll={aoRolar} onWheel={aoRolarParaCima ? (e) => e.deltaY < 0 && aoRolarParaCima() : undefined}>
      {capitulos.length === 0 && <p className="empty">A sessão ainda não começou. Quando a conversa andar no Terminal, ela aparece aqui.</p>}
      {erro && <p className="err">Não consegui ler a conversa: {erro}</p>}
      <AcoesDoCodigoContexto.Provider value={acoesDoCodigo}>
      {capitulos.map((cap) => {
        const aberto = abertos.has(cap.indice);
        const p = paginas.get(cap.indice);
        return (
          <section className="chap" key={cap.indice}>
            <div className="chl">
            <button className="chh" aria-expanded={aberto} onClick={() => alternar(cap.indice)}>
              <span className="cn">{cap.indice + 1}</span>
              <span className="ct">
                <b>{cap.titulo}</b>
                <span>
                  {[dataCurta(cap.inicioEm, agora), cap.mensagens === null ? '' : plural(cap.mensagens, 'mensagem', 'mensagens'), cap.compactado ? 'depois de uma compactação' : cap.manual ? 'aberto por você' : ''].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="cc">
                <Ic n="chev" t={13} />
              </span>
            </button>
            {aoTitular && (
              <button className="ib sm" aria-label="Editar o título do capítulo" title="Editar o título do capítulo" onClick={() => setEditando({ indice: cap.indice, titulo: cap.titulo })}>
                <Ic n="lapis" t={12} />
              </button>
            )}
            </div>
            {editando?.indice === cap.indice && (
              <input
                className="tin"
                autoFocus
                value={editando.titulo}
                aria-label="Título do capítulo (vazio volta ao original)"
                placeholder="Vazio volta ao título original"
                onChange={(e) => setEditando({ indice: cap.indice, titulo: e.target.value })}
                onBlur={salvarTitulo}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') salvarTitulo();
                  else if (e.key === 'Escape') {
                    e.stopPropagation();
                    setEditando(null);
                  }
                }}
              />
            )}
            {aberto && !p && !erro && <EsqueletoDoFio rotulo="Lendo a conversa…" />}
            {aberto && p && (
              <>
                {p.haAnteriores && (
                  <div className="ev k-o">
                    <div className="rail" />
                    <div className="body older">
                      Mensagens anteriores recolhidas
                      <button className="btn sm" onClick={() => anteriores(cap.indice)}>
                        Mostrar anteriores
                      </button>
                    </div>
                  </div>
                )}
                {p.eventos.length === 0 && <p className="empty">Nenhuma mensagem neste capítulo.</p>}
                {agruparAcoes(p.eventos).map((item) => (
                  <Evento key={item.id} item={item} agora={agora} cores={cores} aoResponder={aoResponder} assuntoId={id} ancora={ancora?.id === item.id} pergunta={cap.indice === ultimo ? perguntasNoFio.get(item.id) : undefined} />
                ))}
              </>
            )}
          </section>
        );
      })}
      </AcoesDoCodigoContexto.Provider>
      {/* Os dois atalhos do canto de baixo: ficam por cima do fio (a faixa não ocupa altura) e só aparecem quando servem. */}
      {(ladoDaAncora || longeDoFim) && (
        <div className="fio-ir" role="group" aria-label="Ir no fio">
          {ladoDaAncora && (
            <button type="button" className="fio-ir-b" data-ir="ancora" title="Volta à última mensagem que você mandou nesta conversa (tecla U)" aria-keyshortcuts="U" onClick={irParaAncora}>
              {ladoDaAncora === 'acima' ? '↑' : '↓'} Sua última mensagem
            </button>
          )}
          {longeDoFim && (
            <button type="button" className="fio-ir-b" data-ir="fim" aria-label={novas > 0 ? `Ir para o fim: ${plural(novas, 'mensagem nova', 'mensagens novas')} do Claude` : 'Ir para o fim'} title="Vai ao fim da conversa" onClick={irParaOFim}>
              Ir para o fim ↓{novas > 0 && <b>{novas > 99 ? '99+' : novas}</b>}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
