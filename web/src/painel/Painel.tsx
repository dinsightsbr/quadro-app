// Painel do assunto aberto, com o quadro ainda à vista: um cabeçalho compacto numa linha
// (título, objetivo encurtado, estado e ações), os detalhes recolhidos (objetivo inteiro, conta e uso, sessão,
// passagem, família), a pergunta que espera resposta no topo, o fio em Markdown com a lista de tarefas, e três
// tamanhos: lateral, largo e tela cheia (os dois últimos com tarefas, PRs e artefatos numa coluna ao lado do fio).

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as TeclaReact, type PointerEvent as PonteiroReact } from 'react';
import { corValida, ROTULO_COR, type CorAssunto } from '../../../compartilhado/cores.ts';
import type { AssuntoDetalhe, ContaComUso, EventoFio, PlanoFechamento, ResultadoAcao, ResultadoFechamento } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { Passar } from './Passar.tsx';
import { Promover } from './Promover.tsx';
import { EloEMedida } from './EloEMedida.tsx';
import { caminhoCurto, corDaConta, dataCurta, haQuanto, plural, ROTULO_ESTADO, rotuloDoAssunto, varsDaCor } from '../comum/formatos.ts';
import { ciQueFalhou } from '../../../compartilhado/ci.ts';
import { LinhaDasEsperas } from '../comum/Espera.tsx';
import { esperasNoCartao } from '../quadro/cartao.ts';
import { useAgora } from '../comum/relogio.ts';
import { Cores } from '../comum/Cores.tsx';
import { Ic } from '../comum/icones.tsx';
import { LinkDeFora } from '../comum/LinkDeFora.tsx';
import { estadoDaMaquina, PontoDaMaquina } from '../comum/maquina.tsx';
import { partirId } from '../quadro/juntar.ts';
import { cssVar } from '../quadro/nos.tsx';
import { Compositor, NovaFilha } from './Compositor.tsx';
import { FaixaRetomar } from './Retomar.tsx';
import { ContinuarAqui } from './ContinuarAqui.tsx';
import { FaixaDoLimite } from './Limite.tsx';
import { FaixaDeAcordar } from './Acordar.tsx';
import { AVISO_PAGA_POR_USO, etiquetaDoGasto, textoDoGasto, type GastoDaContaApi } from '../../../compartilhado/contaApi.ts';
import { EsqueletoDoFio, Fio } from './Fio.tsx';
import { EsqLinha, Esqueleto } from '../comum/Esqueleto.tsx';
import { ehAtalhoPerguntaAoLado } from './aoLado.ts';
import { PerguntaAoLado } from './PerguntaAoLado.tsx';
import { Sessao } from './Sessao.tsx';
import { TerminalDoCartao } from './Terminal.tsx';
import type { PedidoDeComando } from './TerminalDeComandos.tsx';
import { TerminaisDeComandos } from './TerminaisDeComandos.tsx';
import { EmSegundoPlano } from './SegundoPlano.tsx';
import { guardarLargura, lerLargura, motivoDoTerminal, vistaInicial } from './terminal.ts';
import { resumirPrs } from './prs.ts';
import { listaDeTarefas, perguntaPendente, perguntaRegistradaPendente } from '../leitura/leitura.ts';
import { ListaTarefas } from '../leitura/ListaTarefas.tsx';
import { PerguntaPendente } from '../leitura/PerguntaPendente.tsx';
import { ehAtalhoTelaCheia, guardarDetalhes, guardarLarguraDoPainel, guardarTamanho, LARGURA_PADRAO, lerDetalhes, lerLarguraDoPainel, lerTamanho, limitarLargura, type Tamanho } from '../leitura/tamanho.ts';
import { pedidoDe, tomar, usePedidos } from '../paleta/pedidos.ts';
import type { AbasDaConversa } from '../../../compartilhado/abasDaConversa.ts';
import { FileiraDeAbas, idDaAba, idDoPainelDaAba } from './Abas.tsx';
import { abasDoPainel, marcaDasAbas, pendentesDaConversa, preencherCampo, type Aba } from './abas.ts';
import { ArtefatosDaConversa } from './ArtefatosDaConversa.tsx';
import { DecisoesDaConversa } from './DecisoesDaConversa.tsx';
import '../estilo/leitura.css';
import '../estilo/abas.css';

type Props = {
  id: string;
  /** Muda quando o quadro ou o assunto mudou no servidor: o painel relê. */
  versao: number;
  simular: boolean;
  /** Esta máquina não tem Terminal para o Quadro abrir (Linux): as ações de terminal mostram o comando para copiar. */
  semTerminal?: boolean;
  aoSelecionar: (id: string | null) => void;
  avisar: (texto: string, erro?: boolean) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
  /** O "+" do cartão pediu uma filha deste assunto: o painel abre o formulário. */
  filhaPedida?: boolean;
  aoFecharFilha?: () => void;
  /** "Promover a escrever" do cartão de uma filha de leitura: o painel abre a confirmação. */
  promocaoPedida?: boolean;
  aoFecharPromocao?: () => void;
  /** A paleta pediu "Continuar em outra conta": o painel abre a lista de contas. */
  contaPedida?: boolean;
  aoFecharConta?: () => void;
};

/**
 * A conta API: no lugar dos medidores de 5 h e da semana, o gasto do mês contra o teto, com o aviso "paga por uso
 * (API)" e a situação (acima de 80%, no teto, sem chave, gasto não lido).
 */
export function GastoDaConta({ g }: { g: GastoDaContaApi }) {
  const etiqueta = etiquetaDoGasto(g);
  const ruim = g.estado === 'teto' || g.estado === 'sem-chave' || g.estado === 'nao-sei';
  return (
    <span className="meters gasto" data-gasto={g.estado} title={g.motivo ?? `${AVISO_PAGA_POR_USO}: ${textoDoGasto(g)}`}>
      <span className="mtg pago">{AVISO_PAGA_POR_USO}</span>
      <span className="mtg">
        <span className="mt">
          <i style={{ width: `${Math.min(100, g.pct ?? 0)}%`, background: g.estado === 'ok' ? 'var(--c)' : ruim ? 'var(--bad)' : 'var(--warn)' }} />
        </span>
        <small>{textoDoGasto(g)}</small>
      </span>
      {etiqueta && <span className={ruim ? 'pill ruim' : 'pill aviso'}>{etiqueta}</span>}
    </span>
  );
}

export function Medidores({ c }: { c: ContaComUso }) {
  if (c.gasto) return <GastoDaConta g={c.gasto} />;
  if (!c.uso || c.uso.h5 === null || c.uso.semana === null) {
    return <span className="meters"><small>{c.uso?.semDados ? 'sem dados de limite nesta máquina' : 'sem leitura de uso'}</small></span>;
  }
  const barra = (v: number, limite: number) => (
    <span className="mt">
      <i style={{ width: `${Math.min(100, v)}%`, background: v > limite ? 'var(--warn)' : 'var(--c)' }} />
    </span>
  );
  return (
    // Uma medida por grupo: numa coluna estreita a janela e a semana vão para linhas diferentes, inteiras ("5 h" não
    // quebra no meio nem passa por baixo da etiqueta ao lado).
    <span className="meters">
      <span className="mtg">
        5 h {barra(c.uso.h5, 70)}
        <small>{c.uso.h5}%</small>
      </span>
      <span className="mtg">
        semana {barra(c.uso.semana, 90)}
        <small>{c.uso.semana}%</small>
      </span>
    </span>
  );
}

/**
 * A cor do assunto no quadro, numa bolinha: a paleta abre por ela, em vez da fileira das nove amostras. Fecha ao
 * escolher, com Esc (sem fechar o painel) e com um clique fora. A cor é do assunto raiz.
 */
function CorNoQuadro({ valor, daRaiz, aoEscolher }: { valor: unknown; daRaiz: boolean; aoEscolher: (cor: CorAssunto | null) => void }) {
  const [aberta, setAberta] = useState(false);
  const controle = useRef<HTMLButtonElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const cor = corValida(valor);
  useEffect(() => {
    if (!aberta) return;
    const fora = (e: Event) => {
      const alvo = e.target as globalThis.Node | null;
      if (!caixa.current?.contains(alvo) && !controle.current?.contains(alvo)) setAberta(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setAberta(false);
      controle.current?.focus();
    };
    window.addEventListener('pointerdown', fora, true);
    window.addEventListener('keydown', tecla, true);
    return () => {
      window.removeEventListener('pointerdown', fora, true);
      window.removeEventListener('keydown', tecla, true);
    };
  }, [aberta]);
  return (
    <span className="dcor">
      <button
        ref={controle}
        type="button"
        className={cor ? 'dcorbtn com' : 'dcorbtn'}
        style={cssVar(varsDaCor(cor))}
        aria-label="Cor no quadro"
        aria-expanded={aberta}
        title={`Cor no quadro: ${cor ? ROTULO_COR[cor] : 'sem cor'}${daRaiz ? ' (do assunto raiz)' : ''}`}
        onClick={() => setAberta(!aberta)}
      >
        <i />
      </button>
      {aberta && (
        <div ref={caixa} className="npal dpal">
          <Cores
            valor={cor}
            aoEscolher={(nova) => {
              setAberta(false);
              if (nova !== cor) aoEscolher(nova);
            }}
          />
        </div>
      )}
    </span>
  );
}

/**
 * O topo dos Detalhes, compacto: o objetivo no tamanho do texto (até 3 linhas, com "ver tudo"), uma linha com a branch,
 * a pasta e as mensagens (cortada, inteira na dica), o "Editar o título" e a cor numa bolinha.
 */
/**
 * A conta no cabeçalho, como chip pequeno com a cor dela: "Pessoal · 5 h 4% · sem. 98%". Numa janela estreita fica só a sigla e
 * a janela de 5 h (leitura.css); o texto inteiro vai na dica. O clique abre os Detalhes, com a troca de conta.
 */
function ChipDaConta({ c, aoAbrir }: { c: ContaComUso; aoAbrir: () => void }) {
  const h5 = c.uso?.h5 ?? null;
  const semana = c.uso?.semana ?? null;
  const dica = `Conta ${c.nome}${h5 !== null ? `, janela de 5 h em ${h5}%` : ''}${semana !== null ? `, semana em ${semana}%` : ''}: abre os detalhes, com a troca de conta`;
  return (
    <button className="cab-m cab-conta" data-cab-conta title={dica} onClick={aoAbrir}>
      <span className="av xs">{c.sigla}</span>
      {h5 !== null && (
        <em className={h5 > 85 ? 'teto' : undefined}>
          <span className="cab-sep" aria-hidden="true">
            {' · '}
          </span>
          <span className="cab-rot">5 h </span>
          {h5}%
        </em>
      )}
      {semana !== null && (
        <em className={semana > 90 ? 'cab-sem teto' : 'cab-sem'}>
          <span className="cab-sep" aria-hidden="true">
            {' · '}
          </span>
          <span className="cab-rot">sem. </span>
          {semana}%
        </em>
      )}
    </button>
  );
}

function Objetivo({ d, aoSalvar, aoColorir, aoEditarTitulo }: { d: AssuntoDetalhe; aoSalvar: (texto: string) => Promise<void>; aoColorir: (cor: AssuntoDetalhe['raiz']['cor']) => void; aoEditarTitulo?: () => void }) {
  const dono = d.raiz; // o objetivo é do assunto raiz e continua no topo quando se entra numa filha
  const a = d.assunto;
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(dono.objetivo ?? '');
  const [inteiro, setInteiro] = useState(false);
  const [transborda, setTransborda] = useState(false);
  const paragrafo = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    setEditando(false);
    setInteiro(false);
    setTexto(dono.objetivo ?? '');
  }, [dono.id, dono.objetivo]);
  // O "ver tudo" só aparece quando o objetivo não cabe nas 3 linhas (medido com ele cortado).
  useLayoutEffect(() => {
    const p = paragrafo.current;
    if (p && !inteiro) setTransborda(p.scrollHeight > p.clientHeight + 1);
  }, [dono.objetivo, editando, inteiro]);
  const salvar = () => void aoSalvar(texto).then(() => setEditando(false));
  const agora = useAgora();
  const quando = a.ultimaData ? haQuanto(a.ultimaData, agora) : null;
  const mensagens = plural(a.mensagens, 'mensagem', 'mensagens');
  // A linha de baixo, inteira na dica: branch, pasta, mensagens e há quanto.
  const dica = [a.branch, a.cwd, quando ? `${mensagens}, ${quando}` : mensagens].filter(Boolean).join(' · ');
  return (
    <div className="goalbox">
      <div className="gl">
        <Ic n="alvo" t={12} />
        Objetivo
        {dono.objetivoEm && <span>fixado em {dataCurta(dono.objetivoEm, agora)}</span>}
        {dono.id !== a.id && <span>· do assunto raiz</span>}
        {dono.objetivo && !editando && (
          <button className="ib sm" aria-label="Editar o objetivo" title="Editar o objetivo" onClick={() => setEditando(true)}>
            <Ic n="lapis" t={13} />
          </button>
        )}
      </div>
      {editando ? (
        <>
          <textarea
            rows={3}
            autoFocus
            value={texto}
            placeholder="Qual é o objetivo deste assunto?"
            aria-label="Objetivo do assunto"
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) salvar();
              else if (e.key === 'Escape') {
                e.stopPropagation(); // o Esc fecha só o campo, não o painel
                setEditando(false);
              }
            }}
          />
          <div className="row">
            <button className="btn sm pri" disabled={!texto.trim() && !dono.objetivo} onClick={salvar}>
              {texto.trim() || !dono.objetivo ? 'Fixar objetivo' : 'Tirar o objetivo'}
            </button>
            <button className="btn sm" onClick={() => setEditando(false)}>
              Cancelar
            </button>
          </div>
        </>
      ) : dono.objetivo ? (
        <>
          <p ref={paragrafo} className={inteiro ? 'gtxt inteiro' : 'gtxt'}>
            {dono.objetivo}
          </p>
          {(transborda || inteiro) && (
            <button className="lnk gver" aria-expanded={inteiro} onClick={() => setInteiro(!inteiro)}>
              {inteiro ? 'ver menos' : 'ver tudo'}
            </button>
          )}
        </>
      ) : (
        // Sem objetivo, uma linha só: o campo de texto abre ao pedir, e a altura fica para o fio da conversa.
        <button className="gvazio" onClick={() => setEditando(true)}>
          <span>Sem objetivo fixado</span>
          <b>Fixar um objetivo</b>
        </button>
      )}
      <div className="dlinha">
        <span className="dtexto" title={dica}>
          {a.branch && (
            <span>
              <Ic n="ramo" t={12} />
              <b>{a.branch}</b>
            </span>
          )}
          {a.cwd && (
            <span>
              <Ic n="maquina" t={12} />
              <b>{caminhoCurto(a.cwd)}</b>
            </span>
          )}
          <span>
            <Ic n="relogio" t={12} />
            {mensagens}
            {quando && `, ${quando}`}
          </span>
        </span>
        {aoEditarTitulo && (
          <button className="ib sm" aria-label="Editar o título" title="Editar o título do assunto" onClick={aoEditarTitulo}>
            <Ic n="lapis" t={13} />
          </button>
        )}
        {/* A cor, como o objetivo, é do assunto raiz: as filhas ganham só um detalhe nela. */}
        <CorNoQuadro valor={dono.cor} daRaiz={dono.id !== a.id} aoEscolher={(cor) => aoColorir(cor)} />
      </div>
    </div>
  );
}

/**
 * O que "Continuar em outra conta" faz depois de copiar a conversa. Num assunto de outra máquina (`maquina`), a cópia
 * é entre as contas de lá e a janela abre nesta, por ssh. Sem Terminal para o Quadro abrir, o comando aparece para copiar.
 */
function depoisDeCopiar(maquina: string | null, semTerminal: boolean): string {
  if (maquina) return semTerminal ? `, na máquina ${maquina}, e mostrar o comando de ssh para entrar nela` : `, na máquina ${maquina}, e abrir o Terminal daqui nela, por ssh`;
  return semTerminal ? ' e mostrar o comando para retomar lá' : ' e abrir o Terminal lá';
}

type PropsConta = {
  d: AssuntoDetalhe;
  simular: boolean;
  /** A máquina do assunto, quando não é esta. */
  maquina: string | null;
  semTerminal: boolean;
  aoContinuar: (contaId: string) => Promise<void>;
  /**
   * "Continuar aqui" na conta escolhida, só na conversa aberta por fora: a conversa é copiada para ela e o Quadro passa
   * a conduzir a cópia. Ausente: a outra conta só abre no Terminal.
   */
  aoContinuarAqui?: (contaId: string) => Promise<void>;
  /** O terminal do cartão conduz a conversa: trocar de conta fica desligado, com este motivo na dica. */
  bloqueio?: string | null;
  /** A paleta (ou a faixa "Continuar aqui") pediu a lista de contas aberta. */
  pedida?: boolean;
  aoFecharPedido?: () => void;
};

/** A conta do assunto, com o uso dela, e a troca: a lista das outras contas, na ordem do servidor, para a pessoa escolher. */
export function ContaUso({ d, simular, maquina, semTerminal, aoContinuar, aoContinuarAqui, bloqueio, pedida, aoFecharPedido }: PropsConta) {
  const [aberta, setAberta] = useState(false);
  const [escolhida, setEscolhida] = useState<ContaComUso | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const confirmacao = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setAberta(false);
    setEscolhida(null);
  }, [d.assunto.id]);
  useEffect(() => {
    if (!pedida) return;
    setAberta(true);
    aoFecharPedido?.();
  }, [pedida, aoFecharPedido]);
  // Os detalhes do painel rolam por dentro (até 30% da altura, ou 55% com esta lista aberta): a lista abria abaixo da
  // parte à vista, e o clique na conta caía no fio. Ao abrir, ela vem para a vista.
  const lista = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (aberta) lista.current?.scrollIntoView?.({ block: 'nearest' });
  }, [aberta]);
  // O topo do painel rola em telas baixas: a confirmação tem de ficar à vista, com os botões.
  useEffect(() => {
    if (escolhida) confirmacao.current?.scrollIntoView?.({ block: 'nearest' });
  }, [escolhida]);
  const c = d.conta;
  // As contas API vão à parte, e só na troca no lugar de um assunto desta máquina.
  const apis = d.sessao !== null && !maquina ? (d.contasApi ?? []) : [];
  const outras = d.outrasContas;
  // Sessão do Quadro: a troca é no lugar (encerra, copia e retoma). Sessão de fora: copia e abre o Terminal.
  const doQuadro = d.sessao !== null;
  const semSessao = d.assunto.origem === 'pendente' && !doQuadro;
  // A conversa de fora, com o servidor que sabe trazê-la para uma conta escolhida: a confirmação oferece os dois caminhos.
  const aqui = !doQuadro && !escolhida?.api ? aoContinuarAqui : undefined;
  const concluir = (p: Promise<void>) => {
    setOcupado(true);
    void p.finally(() => {
      setOcupado(false);
      setEscolhida(null);
      setAberta(false);
    });
  };
  return (
    <>
      <div className="accrow" style={cssVar({ '--c': corDaConta(c) })}>
        <span className="av lg">{c?.sigla ?? '?'}</span>
        <div className="accx">
          <b>{c?.nome ?? 'Conta fora da lista'}</b>
          {c && <Medidores c={c} />}
          {c?.uso && c.uso.outras.length > 0 && (
            <span className="accwarn">
              {c.uso.outras.map((o) => (
                <span key={o.rotulo} className={o.uso > 90 ? 'pill aviso' : 'pill neutro'}>
                  {o.rotulo} {o.uso}%
                </span>
              ))}
            </span>
          )}
        </div>
        <button className="btn sm" aria-expanded={aberta} disabled={outras.length + apis.length === 0 || semSessao || Boolean(bloqueio)} title={bloqueio ?? undefined} onClick={() => setAberta(!aberta)}>
          <Ic n="troca" t={13} />
          {doQuadro ? 'Trocar de conta' : 'Continuar em outra conta'}
        </button>
      </div>
      {aberta && (
        <div className="acclist" ref={lista}>
          {d.acoes.emUso && !doQuadro && <p className="note warn">A sessão parece em uso ({d.acoes.motivoEmUso}). Encerre-a antes de trocar de conta.</p>}
          {!d.acoes.podeRetomar && !doQuadro && <p className="note warn">Não dá para retomar: {d.acoes.motivoRetomar}.</p>}
          {outras.map((o) => (
            <button key={o.id} className="accopt" style={cssVar({ '--c': corDaConta(o) })} onClick={() => setEscolhida(o)}>
              <span className="av">{o.sigla}</span>
              <b>{o.nome}</b>
              <Medidores c={o} />
            </button>
          ))}
          {apis.length > 0 && (
            <div className="accapi" role="group" aria-label="Contas API, pagas por uso">
              <p className="note">
                <b>Contas API · {AVISO_PAGA_POR_USO}.</b> O gasto sai da chave da API, até o teto do mês.
              </p>
              {apis.map((o) => (
                <button key={o.id} className="accopt api" style={cssVar({ '--c': corDaConta(o) })} disabled={Boolean(o.gasto?.motivo)} title={o.gasto?.motivo ?? undefined} data-conta-api={o.id} onClick={() => setEscolhida(o)}>
                  <span className="av">{o.sigla}</span>
                  <b>{o.nome}</b>
                  <Medidores c={o} />
                </button>
              ))}
            </div>
          )}
          {escolhida && (
            <div className="accconf" ref={confirmacao}>
              <span>
                {doQuadro ? 'Encerrar a sessão, copiar a conversa para ' : 'Copiar a conversa para '}
                <b>{escolhida.nome}</b>
                {doQuadro
                  ? ' e retomar lá, com o mesmo modelo'
                  : aqui
                    ? ` e seguir de lá${maquina ? `, na máquina ${maquina}` : ''}: aqui no Quadro (você escreve no campo de mensagem; nada é enviado agora) ou num terminal`
                    : depoisDeCopiar(maquina, semTerminal)}
                {escolhida.api ? ` (${AVISO_PAGA_POR_USO}: daí em diante o gasto sai da chave da API, até o teto do mês)` : ''}
                {simular ? ' (simulação: nada é feito)' : ''}?
              </span>
              {aqui && (
                <button className="btn sm pri" data-conta-aqui disabled={ocupado} title="Copia a conversa para esta conta e passa a receber mensagem por aqui. Nada é enviado agora." onClick={() => concluir(aqui(escolhida.id))}>
                  Continuar aqui
                </button>
              )}
              <button className={aqui ? 'btn sm' : 'btn sm pri'} disabled={ocupado} onClick={() => concluir(aoContinuar(escolhida.id))}>
                {aqui ? (semTerminal ? 'Mostrar o comando' : 'Abrir no Terminal') : doQuadro ? 'Trocar' : 'Continuar'}
              </button>
              <button className="btn sm" onClick={() => setEscolhida(null)}>
                Cancelar
              </button>
            </div>
          )}
          <p className="note">A troca é sempre manual. Nenhuma credencial é lida nem copiada: só a transcrição da conversa.</p>
        </div>
      )}
    </>
  );
}

/**
 * PRs e progresso. À vista ficam a barra, o que falta e os PRs que pedem atenção; as etapas, as
 * pastas e a explicação abrem pelo cabeçalho. Assim o bloco ocupa pouco e a altura que sobra é do fio.
 */
function PrsProgresso({ d }: { d: AssuntoDetalhe }) {
  const [aberto, setAberto] = useState(false);
  const [todos, setTodos] = useState(false);
  useEffect(() => setTodos(false), [d.assunto.id]);
  const p = d.progresso;
  const r = resumirPrs(d.prs, d.prsCarregando);
  const mergeados = d.prs.filter((x) => x.situacao === 'mergeado').length;
  const resumo = d.prs.length === 0 ? 'nenhum PR' : `${plural(d.prs.length, 'PR', 'PRs')} · ${plural(mergeados, 'mergeado', 'mergeados')}`;
  const lista = r.resumido && !todos ? r.pendentes : d.prs;
  return (
    <div className="bloco">
      <button className="bh" aria-expanded={aberto} title="Mostrar ou esconder as etapas e as pastas" onClick={() => setAberto(!aberto)}>
        <b>PRs e progresso</b>
        <span>
          {resumo}
          {d.prsCarregando && ' · consultando o GitHub…'}
        </span>
        <Ic n="chev" t={13} />
      </button>
      <div className={p.feitas === p.total ? 'prog cheio' : 'prog'}>
        <div className="pbar" role="progressbar" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.feitas} aria-label="Progresso até o objetivo">
          <i style={{ width: `${(100 * p.feitas) / Math.max(1, p.total)}%` }} />
        </div>
        <small>
          {p.feitas} de {p.total}
        </small>
      </div>
      {p.prontoParaFechar && !d.prsCarregando && (
        <span className="pronto">
          <Ic n="check" t={13} />
          Pronto para fechar
        </span>
      )}
      {!p.prontoParaFechar && p.pendencias.length > 0 && (
        <ul className="faltas">
          {p.pendencias.map((f) => (
            <li key={f}>
              <Ic n="alerta" t={12} />
              {f}
            </li>
          ))}
        </ul>
      )}
      {d.prs.length > 0 && (
        <>
          {r.resumido && (
            <div className="prsum" role="group" aria-label="PRs por status">
              {r.grupos.map((g) => (
                <span key={g.situacao} className={`pill ${g.tom}`}>
                  {g.texto}
                </span>
              ))}
              <button className="lnk vertodos" aria-expanded={todos} onClick={() => setTodos(!todos)}>
                {todos ? 'Ver só os abertos ou pendentes' : `Ver todos os ${d.prs.length} PRs`}
              </button>
            </div>
          )}
          {lista.length > 0 && (
            <ul className="prs">
              {lista.map((pr) => (
                <li key={pr.url} className="pr">
                  <Ic n="pr" t={13} />
                  <LinkDeFora href={pr.url} title={pr.titulo ?? pr.url}>
                    <span className="mono">#{pr.numero}</span>
                    {pr.titulo ?? 'PR'}
                    <small>{pr.repo}</small>
                  </LinkDeFora>
                  <span className={`pill ${pr.tom}`}>{pr.rotulo}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {aberto && (
        <>
          <ul className="etapas">
            {p.etapas.map((e) => (
              <li key={e.id} className={e.feito ? 'etapa feita' : 'etapa'}>
                <Ic n={e.feito ? 'check' : 'relogio'} t={13} />
                <span>{e.rotulo}</span>
                <small>{e.detalhe}</small>
              </li>
            ))}
          </ul>
          {d.worktrees.length > 0 && (
            <ul className="wts">
              {d.worktrees.map((w) => (
                <li key={w.caminho} title={w.caminho}>
                  <Ic n="ramo" t={12} />
                  <span className="mono">{caminhoCurto(w.caminho)}</span>
                  <span>
                    {w.principal ? 'checkout principal' : 'worktree'}
                    {w.alteracoes === null ? ', não consegui conferir' : w.alteracoes > 0 ? `, ${plural(w.alteracoes, 'alteração não commitada', 'alterações não commitadas')}` : ', limpo'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="sub">O progresso é calculado. Quem decide que o objetivo foi cumprido é você: o quadro nunca fecha sozinho.</p>
        </>
      )}
    </div>
  );
}

const TIPO_ITEM = { worktree: 'worktree', 'branch-local': 'branch local', 'branch-remota': 'branch remota' } as const;
const RESULTADO = { feito: 'removido', falhou: 'falhou', mantido: 'ficou', simulado: 'sairia (simulação)' } as const;

function FecharAssunto({ id, aoSair, aoFechar }: { id: string; aoSair: () => void; aoFechar: () => void }) {
  const [plano, setPlano] = useState<PlanoFechamento | null>(null);
  const [resultado, setResultado] = useState<ResultadoFechamento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const simular = () => {
    let vivo = true;
    setPlano(null);
    api
      .simularFechar(id)
      .then((p) => vivo && setPlano(p))
      .catch((e: Error) => vivo && setErro(e.message));
    return () => {
      vivo = false;
    };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(simular, [id]);

  // Sessões do Quadro vivas na família: o processo delas segura o worktree. A pessoa pode encerrá-las antes.
  const vivas = (!resultado && plano?.sessoesVivas) || [];
  const encerrarVivas = () => {
    setOcupado(true);
    setErro(null);
    // O terminal de comandos do assunto ("Rodar no terminal") é um shell dentro do worktree: sai junto.
    Promise.all(vivas.map((v) => api.encerrarSessao(v.id).then((r) => (r.ok && v.comandos ? api.encerrarComandos(v.id) : r))))
      .then((rs) => {
        const falhou = rs.find((r) => !r.ok);
        if (falhou) setErro(falhou.mensagem);
      })
      .catch((e: Error) => setErro(e.message))
      .finally(() => {
        setOcupado(false);
        simular();
      });
  };

  const confirmar = () => {
    if (!plano) return;
    setOcupado(true);
    setErro(null);
    api
      .confirmarFechar(id, plano.assinatura)
      .then((r) => {
        if (!r.executado && r.plano) {
          setPlano(r.plano);
          setErro('A situação mudou depois da simulação e nada foi feito. Confira a lista nova e confirme de novo.');
        } else {
          setResultado(r);
          if (r.arquivado) aoFechar();
        }
      })
      .catch((e: Error) => setErro(e.message))
      .finally(() => setOcupado(false));
  };

  const itens = resultado?.itens ?? plano?.itens ?? [];
  const saem = itens.filter((i) => i.acao === 'remover').length;
  return (
    <div className="fechar">
      <h3>
        Fechar assunto <small>{resultado ? 'resultado' : 'simulação: nada foi feito ainda'}</small>
      </h3>
      {!plano && !erro && <Esqueleto rotulo="Conferindo worktrees, branches e PRs…" forma="lista" n={2} className="empty" />}
      {erro && (
        <div className="caixa ruim">
          <Ic n="alerta" />
          <div>{erro}</div>
        </div>
      )}
      {plano?.simular && (
        <div className="caixa neutra">
          <Ic n="alerta" />
          <div>Modo simular: confirmar só registra o que seria feito. Nada é removido e o assunto continua no quadro.</div>
        </div>
      )}
      {vivas.length > 0 && (
        <div className="caixa">
          <Ic n="alerta" />
          <div>
            {vivas.length === 1 ? 'Há 1 sessão viva do Quadro nesta família' : `Há ${vivas.length} sessões vivas do Quadro nesta família`} ({vivas.map((v) => (v.comandos ? `${v.titulo}, com o terminal de comandos aberto` : v.titulo)).join('; ')}). Enquanto o processo roda, o worktree fica. Ao
            confirmar, {vivas.length === 1 ? 'ela é encerrada' : 'elas são encerradas'}
            {vivas.some((v) => v.emTurno) ? ', mesmo no meio de um turno' : ''}.{' '}
            <button className="btn sm" disabled={ocupado} onClick={encerrarVivas}>
              Encerrar agora e conferir de novo
            </button>
          </div>
        </div>
      )}
      {plano?.avisos.map((a) => (
        <div className="caixa" key={a}>
          <Ic n="alerta" />
          <div>{a}</div>
        </div>
      ))}
      {plano && itens.length === 0 && <p className="empty">Não há worktree nem branch para limpar. Fechar só tira o assunto do quadro e o leva para o arquivo.</p>}
      <ul className="plano">
        {itens.map((i) => {
          const r = 'resultado' in i ? (i as ResultadoFechamento['itens'][number]) : null;
          return (
            <li key={`${i.tipo}:${i.repo}:${i.alvo}`} className={i.acao === 'remover' ? 'pitem sai' : 'pitem'}>
              <div className="pl">
                <span className={i.acao === 'remover' ? 'pill ruim' : 'pill neutro'}>{r ? RESULTADO[r.resultado] : i.acao === 'remover' ? 'sai' : 'fica'}</span>
                <b>{TIPO_ITEM[i.tipo]}</b>
                <span className="mono">{i.alvo}</span>
              </div>
              <p>
                {i.repo}: {i.motivo}
                {r?.erro && ` (${r.erro})`}
              </p>
              {i.comando && <code>{i.comando}</code>}
            </li>
          );
        })}
      </ul>
      {resultado ? (
        <div className="row">
          <span className="sub">{resultado.arquivado ? 'O assunto foi para o arquivo.' : 'O assunto continua no quadro.'}</span>
          <button className="btn sm" onClick={aoSair}>
            Voltar
          </button>
        </div>
      ) : (
        <div className="row">
          <button className="btn pri" disabled={!plano || ocupado} onClick={confirmar}>
            {saem > 0 ? `Confirmar: remover ${plural(saem, 'item', 'itens')} e fechar` : 'Confirmar e fechar o assunto'}
          </button>
          <button className="btn" onClick={aoSair}>
            Cancelar
          </button>
        </div>
      )}
      <p className="sub">Só sai worktree limpo, sem --force. Branch local sai com git branch -d; a remota, só com PR mergeado. O checkout principal nunca é tocado.</p>
    </div>
  );
}

export function Painel({ id, versao, simular, semTerminal = false, aoSelecionar, avisar, avisarAcao, recarregar, filhaPedida, aoFecharFilha, promocaoPedida, aoFecharPromocao, contaPedida, aoFecharConta }: Props) {
  const [filha, setFilha] = useState(false);
  /** Numa janela estreita (até 760 px), o grupo "A partir deste assunto" fica atrás do "Mais" do rodapé. */
  const [maisAcoes, setMaisAcoes] = useState(false);
  const idDoMais = useId();
  const botaoMais = useRef<HTMLButtonElement>(null);
  useEffect(() => setMaisAcoes(false), [id]);
  const [d, setD] = useState<AssuntoDetalhe | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [fechando, setFechando] = useState(false);
  const [titulo, setTitulo] = useState<string | null>(null);
  /** O que o painel mostra da conversa: o fio ou o terminal (o `claude` interativo). */
  const [vista, setVista] = useState<'fio' | 'terminal'>('fio');
  const vistaDecidida = useRef<string | null>(null);
  /**
   * "Rodar no terminal": o último clique num bloco de comando de uma mensagem do Claude. A gaveta do terminal de
   * comandos o escreve no shell, sem Enter. `semGaveta`: a pessoa acabou de encerrar o terminal (a leitura do assunto
   * que ainda diz "aberto" é velha).
   */
  const [comando, setComando] = useState<PedidoDeComando | null>(null);
  const [semGaveta, setSemGaveta] = useState(false);
  /**
   * O botão "Terminal". `terminaisAVista`: a pessoa pediu para ver a área dos terminais (vale até ela esconder ou o
   * último fechar). `abrirTerminal`: o pedido de abrir um shell, que vale uma vez (a área o zera ao atender).
   */
  const [terminaisAVista, setTerminaisAVista] = useState(false);
  const [abrirTerminal, setAbrirTerminal] = useState(0);
  const tomarAbrirTerminal = useCallback(() => setAbrirTerminal(0), []);
  const rodarNoTerminal = useCallback(
    (texto: string, teclado: boolean) =>
      new Promise<boolean>((resolver) => {
        let respondido = false;
        const responder = (ok: boolean) => {
          if (respondido) return;
          respondido = true;
          resolver(ok);
        };
        setSemGaveta(false);
        setComando((c) => {
          // O clique anterior que a gaveta ainda não escreveu fica sem efeito: vale o último.
          c?.responder(false);
          return { n: (c?.n ?? 0) + 1, comando: texto, teclado, responder };
        });
      }),
    [],
  );
  /** Com o terminal à vista o painel alarga (a pessoa pode estreitar; a escolha fica guardada no navegador). */
  const [largo, setLargo] = useState(lerLargura);
  /** Painel lateral, largo ou tela cheia; a escolha fica guardada no navegador. */
  const [tamanho, setTamanhoBruto] = useState<Tamanho>(lerTamanho);
  const tamanhoAntesDaTelaCheia = useRef<Tamanho>('painel');
  const setTamanho = (t: Tamanho) => {
    setTamanhoBruto(t);
    guardarTamanho(t);
  };
  /** Os detalhes (objetivo inteiro, conta, sessão, passagem, família) ficam recolhidos: a altura é do fio. */
  const [detalhes, setDetalhesBruto] = useState(lerDetalhes);
  const setDetalhes = (v: boolean) => {
    setDetalhesBruto(v);
    guardarDetalhes(v);
  };
  /**
   * Rolar o fio para cima ou mandar uma mensagem recolhe os Detalhes: quem lê ou conversa quer a altura para o fio. Não
   * muda a escolha guardada (quem os deixa abertos continua a vê-los abertos no próximo assunto).
   */
  const recolherDetalhes = useCallback(() => setDetalhesBruto(false), []);
  /** A largura escolhida pela alça da borda esquerda, uma por tamanho (lateral e largo), guardada no navegador. */
  const [larguras, setLarguras] = useState(() => ({ painel: lerLarguraDoPainel('painel'), largo: lerLarguraDoPainel('largo') }));
  const larguraEscolhida = tamanho === 'cheio' ? null : larguras[tamanho];
  const mudarLargura = (px: number | null, guardar: boolean) => {
    if (tamanho === 'cheio') return;
    const valor = px === null ? null : limitarLargura(px, window.innerWidth);
    setLarguras((l) => ({ ...l, [tamanho]: valor }));
    if (guardar) guardarLarguraDoPainel(tamanho, valor);
  };
  const larguraAgora = () => {
    if (tamanho === 'cheio') return 0;
    return larguraEscolhida ?? (Math.round(raizDoPainel.current?.getBoundingClientRect().width ?? 0) || LARGURA_PADRAO[tamanho]);
  };
  const arrastarAlca = (e: PonteiroReact<HTMLDivElement>) => {
    if (e.button !== 0 || !raizDoPainel.current) return;
    e.preventDefault();
    // O painel fica preso à direita: a largura é a distância da borda direita até o ponteiro.
    const direita = raizDoPainel.current.getBoundingClientRect().right;
    let ultima: number | null = null;
    const mover = (m: PointerEvent) => {
      ultima = direita - m.clientX;
      mudarLargura(ultima, false);
    };
    const soltar = () => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('pointercancel', soltar);
      document.body.classList.remove('arrastando-alca');
      if (ultima !== null) mudarLargura(ultima, true);
    };
    document.body.classList.add('arrastando-alca');
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', soltar);
  };
  const teclarAlca = (e: TeclaReact<HTMLDivElement>) => {
    // A alça fica na borda esquerda: a seta para a esquerda alarga, a para a direita estreita.
    const passo = e.shiftKey ? 96 : 24;
    if (e.key === 'ArrowLeft') mudarLargura(larguraAgora() + passo, true);
    else if (e.key === 'ArrowRight') mudarLargura(larguraAgora() - passo, true);
    else return;
    e.preventDefault();
  };
  /** Os eventos do último capítulo do fio: a lista de tarefas e a pergunta pendente saem deles. */
  const [eventos, setEventos] = useState<EventoFio[]>([]);
  /** A pergunta que a pessoa acabou de responder some na hora, sem esperar a mensagem dela voltar no fio. */
  const [respondida, setRespondida] = useState<string | null>(null);
  const raizDoPainel = useRef<HTMLElement>(null);
  /**
   * As abas da conversa: Conversa, Artefatos, Decisões e Tarefas. A aba de cada assunto fica lembrada só enquanto o
   * painel está aberto (o mapa morre com ele).
   */
  const [aba, setAbaBruta] = useState<Aba>('conversa');
  const abaPorAssunto = useRef(new Map<string, Aba>());
  const baseDasAbas = useId();
  /** O que o servidor leu da conversa inteira para as abas Decisões e Artefatos, e de que assunto é. */
  const [abasLidas, setAbasLidas] = useState<{ id: string; abas: AbasDaConversa } | null>(null);
  const [erroDasAbas, setErroDasAbas] = useState<string | null>(null);
  /**
   * "Começar chat novo com eles": o texto que o "Nova filha" recebe ao abrir (nada é criado sem o clique da pessoa).
   */
  const [textoDaFilha, setTextoDaFilha] = useState<string | null>(null);
  /** Onde o fio estava quando a pessoa saiu da aba Conversa: ao voltar, ele continua lá. */
  const posDoFio = useRef<{ topo: number; noFim: boolean } | null>(null);
  const agoraDoPainel = useAgora();

  // "Promover a escrever" pedido pelo cartão: o botão e a confirmação ficam nos detalhes, que abrem.
  useEffect(() => {
    if (promocaoPedida) setDetalhesBruto(true);
  }, [promocaoPedida]);
  // "Continuar em outra conta" (a paleta) e "Passar" (a paleta): a lista e o formulário ficam nos
  // detalhes, que abrem.
  useEffect(() => {
    if (contaPedida) setDetalhesBruto(true);
  }, [contaPedida]);
  const pedidos = usePedidos();
  const [passarPedido, setPassarPedido] = useState(false);
  useEffect(() => {
    const p = pedidoDe(pedidos, 'passar');
    if (!p || p.id !== id) return;
    tomar(p.n);
    setDetalhesBruto(true);
    setPassarPedido(true);
  }, [pedidos, id]);
  const fecharPedidoDePassar = useCallback(() => setPassarPedido(false), []);

  /**
   * A pergunta ao lado: aberta pelo botão do compositor, pela tecla B ou pelo `/btw`. `pedido` leva a pergunta que já
   * chega feita. Trocar de assunto fecha (as respostas de um assunto não aparecem no outro).
   */
  const [aoLado, setAoLado] = useState<{ pedido: { texto: string; n: number } | null } | null>(null);
  // O limite da conta que já voltou: "Continue de onde parou." vai para o campo deste assunto como rascunho (só com o
  // campo vazio). Quem envia é a pessoa.
  const [semente, setSemente] = useState<{ id: string; texto: string; n: number } | null>(null);
  const pedidosAoLado = useRef(0);
  useEffect(() => setAoLado(null), [id]);
  const abrirAoLado = useCallback((pergunta?: string) => {
    setAoLado((atual) => ({ pedido: pergunta ? { texto: pergunta, n: ++pedidosAoLado.current } : (atual?.pedido ?? null) }));
  }, []);
  const temSessao = Boolean(d?.sessao);
  useEffect(() => {
    if (!temSessao) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (!ehAtalhoPerguntaAoLado(e)) return;
      e.preventDefault();
      abrirAoLado();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [temSessao, abrirAoLado]);

  // F alterna a tela cheia (fora de campo de texto e do terminal).
  const tamanhoAtual = useRef(tamanho);
  tamanhoAtual.current = tamanho;
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (!ehAtalhoTelaCheia(e)) return;
      e.preventDefault();
      alternarTelaCheia();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function alternarTelaCheia() {
    if (tamanhoAtual.current === 'cheio') setTamanho(tamanhoAntesDaTelaCheia.current);
    else {
      tamanhoAntesDaTelaCheia.current = tamanhoAtual.current;
      setTamanho('cheio');
    }
  }

  useEffect(() => {
    let vivo = true;
    api
      .detalhe(id)
      .then((x) => vivo && (setD(x), setErro(null)))
      .catch((e: Error) => vivo && setErro(e.message));
    return () => {
      vivo = false;
    };
  }, [id, versao]);
  useEffect(() => {
    setFechando(false);
    setTitulo(null);
    setFilha(false);
    setVista('fio');
    setEventos([]);
    setRespondida(null);
    setAbaBruta(abaPorAssunto.current.get(id) ?? 'conversa');
    setErroDasAbas(null);
    setTextoDaFilha(null);
    posDoFio.current = null;
    vistaDecidida.current = null;
    setComando((c) => (c?.responder(false), null));
    setSemGaveta(false);
    setAbrirTerminal(0);
    setTerminaisAVista(false);
  }, [id]);
  // O servidor confirmou que o terminal de comandos saiu: a próxima vez que houver um, a gaveta volta.
  const temComandos = d?.assunto.id === id && (Boolean(d.terminalDeComandos) || (d.terminaisDeComandos?.length ?? 0) > 0);
  useEffect(() => {
    if (!temComandos) setSemGaveta(false);
  }, [temComandos]);
  // Ao abrir o painel de um assunto com terminal, a vista é a dele: fechar o painel não o encerra, e reabrir reconecta.
  useEffect(() => {
    if (d?.assunto.id !== id || vistaDecidida.current === id) return;
    vistaDecidida.current = id;
    setVista(vistaInicial(d.sessao));
  }, [id, d]);

  // As abas Decisões e Artefatos saem da conversa inteira, lida no servidor: ao abrir, quando o assunto muda e quando o
  // fio ganha algo que mexe nelas (um registro, uma gravação, uma resposta da pessoa). Um pedido por rajada de eventos.
  const marca = useMemo(() => marcaDasAbas(eventos), [eventos]);
  useEffect(() => {
    let vivo = true;
    const prazo = setTimeout(() => {
      api
        .abas(id)
        .then((x) => vivo && (setAbasLidas({ id, abas: x }), setErroDasAbas(null)))
        .catch((e: Error) => vivo && setErroDasAbas(e.message));
    }, 120);
    return () => {
      vivo = false;
      clearTimeout(prazo);
    };
  }, [id, versao, marca]);
  // De volta à aba Conversa, o fio continua onde estava (ou no fim, se estava no fim e a conversa andou).
  useLayoutEffect(() => {
    const pos = posDoFio.current;
    if (aba !== 'conversa' || !pos) return;
    posDoFio.current = null;
    const fio = raizDoPainel.current?.querySelector<HTMLElement>('.col-fio > .thread');
    if (fio) fio.scrollTop = pos.noFim ? fio.scrollHeight : pos.topo;
  }, [aba]);
  // O "Nova filha" que abriu por "Começar chat novo com eles" recebe o texto dos comentários, como se a pessoa o
  // tivesse digitado. Criar a filha continua sendo o clique dela.
  useEffect(() => {
    if (textoDaFilha === null || !(filha || filhaPedida)) return;
    const campo = raizDoPainel.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Foco da filha"]');
    if (!campo) return;
    preencherCampo(campo, textoDaFilha);
    setTextoDaFilha(null);
  }, [textoDaFilha, filha, filhaPedida, d]);

  const pronto = d?.assunto.id === id ? d : null;
  const falha = (e: Error) => avisar(e.message, true);
  const acao = (p: Promise<ResultadoAcao>) => p.then((r) => avisarAcao(r)).catch(falha).finally(recarregar);
  // "Continuar aqui": a conversa aberta por fora passa a aceitar mensagem por aqui. O servidor é quem decide (ninguém mais
  // nela, transcrição parada). Com `contaId`, a conversa é copiada para a conta escolhida e segue de lá.
  const [trazendo, setTrazendo] = useState(false);
  /** O assunto que acabou de vir para o Quadro: quando o campo de mensagem aparecer, o foco vai para ele. */
  const focarAoChegar = useRef<string | null>(null);
  const continuarAqui = (contaId?: string): Promise<void> => {
    setTrazendo(true);
    return (contaId ? api.continuarAqui(id, contaId) : api.assumir(id))
      .then((r) => {
        avisarAcao(r);
        if (r.ok && !r.simulado) {
          focarAoChegar.current = id;
          // O aviso do servidor (SSE) pode ter trazido o detalhe novo antes desta resposta: aí o campo já está na tela.
          focarOCampoQueChegou();
        }
        recarregar();
      })
      .catch(falha)
      .finally(() => setTrazendo(false));
  };
  // Depois de "Continuar aqui": o detalhe volta com a sessão, o campo de mensagem aparece e ganha o foco. O detalhe
  // novo pode chegar antes ou depois da resposta do clique: quem chegar por último acha o campo e leva o foco.
  const focarOCampoQueChegou = () => {
    if (focarAoChegar.current !== id) return;
    const campo = raizDoPainel.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem para a sessão"]');
    if (!campo) return;
    focarAoChegar.current = null;
    campo.focus();
  };
  const sessaoChegou = Boolean(pronto?.sessao);
  useEffect(() => {
    if (sessaoChegou) focarOCampoQueChegou();
  });
  const salvarTitulo = () => {
    if (titulo === null) return;
    api.editarTitulo(id, titulo).catch(falha).finally(recarregar);
    setTitulo(null);
  };

  // Ao abrir (ou trocar de assunto), o foco entra no painel, se ainda não estiver nele: quem abriu pelo teclado (a
  // Lista, a paleta, o cartão) segue no assunto, e o Esc o devolve ao cartão (App.tsx).
  const focadoEm = useRef<string | null>(null);
  useEffect(() => {
    if (!pronto || focadoEm.current === id) return;
    focadoEm.current = id;
    const raiz = raizDoPainel.current;
    if (raiz && !raiz.contains(document.activeElement)) raiz.focus({ preventScroll: true });
  }, [pronto, id]);

  if (!pronto) {
    return (
      <aside className="panel" aria-label="Assunto aberto">
        <div className="ph">
          <div className="crumb">{erro ? 'Não consegui abrir o assunto' : 'Abrindo o assunto…'}</div>
          <span className="sp" />
          <button className="ib" aria-label="Fechar o painel" onClick={() => aoSelecionar(null)}>
            <Ic n="x" />
          </button>
        </div>
        {erro ? (
          <p className="err" style={{ padding: 18 }}>{erro}</p>
        ) : (
          <EsqueletoDoFio
            rotulo="Lendo o assunto…"
            className="painel-esq"
            antes={
              <div className="bloco" aria-hidden="true">
                <EsqLinha largura="42%" alta />
                <EsqLinha largura="78%" />
                <EsqLinha largura="56%" />
              </div>
            }
          />
        )}
      </aside>
    );
  }

  const a = pronto.assunto;
  const deOutraMaquina = partirId(id).maquina !== null;
  // "Abrir no terminal": num assunto de outra máquina a janela é a desta, por ssh; sem Terminal, o comando aparece para copiar.
  const dicaDoTerminal = deOutraMaquina
    ? semTerminal
      ? `Mostra o comando para entrar na conversa a partir de um terminal desta máquina, por ssh na máquina ${a.maquina}, na mesma conta`
      : `Abre o terminal desta máquina na conversa, por ssh na máquina ${a.maquina}, na mesma conta`
    : semTerminal
      ? 'Mostra o comando para retomar a conversa num terminal desta máquina, na mesma conta (aqui o Quadro não abre janela)'
      : 'Retomar a conversa no terminal, na mesma conta';
  const cor = corDaConta(pronto.conta);
  // O pedido desta conversa já está no fio; o aviso leva aos pedidos das outras conversas da família.
  const comPedido = pronto.familia.filter((f) => f.aprovacoes > 0 && f.id !== id);
  const fecharFilha = () => {
    setFilha(false);
    aoFecharFilha?.();
  };
  // Um condutor de cada vez: com o terminal vivo, o que manda mensagem ou mexe na sessão fica desligado, com o motivo.
  const noTerminal = motivoDoTerminal(pronto.sessao);
  const verTerminal = vista === 'terminal' && pronto.sessao !== null && !fechando;
  const voltarAoFio = () => void api.encerrarTerminal(id).then(avisarAcao).catch(falha).finally(recarregar);
  // O estado do assunto, o mesmo do cartão: a espera por tarefa em segundo plano e o motivo do "Precisa de você".
  const estado = rotuloDoAssunto(a);
  const esperasDoPainel = a.foraDoAr ? [] : esperasNoCartao(a);
  const ciRuimDoPainel = ciQueFalhou(a.ci);
  const maquinaVisivel =estadoDaMaquina({ foraDoAr: a.foraDoAr });
  const comLateral = tamanho !== 'painel';
  const tarefasDaSessao = listaDeTarefas(eventos);
  // A pergunta que a sessão registrou (com as opções) vem dos motivos do assunto, a mesma fonte do cartão; sem ela, a
  // pergunta com opções da última ação, lida do fio.
  const pendente = perguntaRegistradaPendente(a.precisa) ?? perguntaPendente(eventos);
  const pergunta = pendente && pendente.id !== respondida ? pendente : null;
  // Responder pela pergunta pendente é mandar a mensagem, como pelo campo: mesma rota, mesmo aviso quando não vai.
  const responder =
    pronto.sessao && !noTerminal
      ? (texto: string) =>
          (recolherDetalhes(), api.enviarMensagem(id, texto))
            .then((r) => {
              if (r.ok && !r.simulado) setRespondida(pendente?.id ?? null);
              else avisarAcao(r);
              return r.ok;
            })
            .catch((e: Error) => (falha(e), false))
            .finally(recarregar)
      : undefined;
  const irAoCampo = () => {
    const campo = raizDoPainel.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem para a sessão"]');
    campo?.focus();
  };

  // As abas da conversa: o que espera a pessoa sai do fio que a tela já tem; o histórico, do servidor.
  const pendentes = pendentesDaConversa(eventos, pergunta, a.precisa);
  const abasDoAssunto = abasLidas?.id === id ? abasLidas.abas : null;
  const defsDasAbas = abasDoPainel({
    artefatos: abasDoAssunto?.artefatos.length ?? null,
    decididas: abasDoAssunto ? abasDoAssunto.decisoes.doClaude.length + abasDoAssunto.decisoes.doDono.length : null,
    esperando: pendentes.length,
    tarefas: tarefasDaSessao,
    // No painel largo e na tela cheia as tarefas já têm a coluna ao lado do fio: a aba Tarefas é só do painel lateral.
    comTarefas: !comLateral,
  });
  const abaVista: Aba = defsDasAbas.some((x) => x.id === aba) ? aba : 'conversa';
  const trocarAba = (nova: Aba) => {
    if (abaVista === 'conversa' && nova !== 'conversa') {
      const fio = raizDoPainel.current?.querySelector<HTMLElement>('.col-fio > .thread');
      if (fio) posDoFio.current = { topo: fio.scrollTop, noFim: fio.scrollHeight - fio.scrollTop - fio.clientHeight < 24 };
    }
    abaPorAssunto.current.set(id, nova);
    setAbaBruta(nova);
  };
  /** Por que não dá para mandar mensagem daqui (vai na dica dos botões "Mandar para o chat"). */
  const semMensagem = pronto.sessao
    ? noTerminal
    : pronto.acoes.assumir?.pode
      ? 'Esta conversa foi aberta por fora do Quadro: clique em "Continuar aqui", embaixo do fio, para escrever nela por aqui.'
      : pronto.acoes.assumir
        ? `Esta conversa foi aberta por fora do Quadro e ainda não recebe mensagem por aqui: ${pronto.acoes.assumir.motivo ?? 'veja a faixa embaixo do fio.'}`
        : 'Esta conversa foi aberta por fora do Quadro e não recebe mensagem por aqui: continue no terminal.';
  // "Mandar para o chat" (uma mudança de decisão, os comentários de um artefato): uma mensagem da pessoa, pela rota de
  // sempre.
  const mandarAoChat =
    pronto.sessao && !noTerminal
      ? (texto: string) =>
          (recolherDetalhes(), api.enviarMensagem(id, texto))
            .then((r) => {
              const foi = r.ok && !r.simulado;
              if (foi) avisar('Mandado para o chat.');
              else avisarAcao(r);
              return foi;
            })
            .catch((e: Error) => (falha(e), false))
            .finally(recarregar)
      : undefined;
  const podeFilha = pronto.podeBifurcar && !noTerminal;
  const classes = ['panel', `t-${tamanho}`, verTerminal && largo ? 'com-terminal' : null, larguraEscolhida !== null ? 'com-largura' : null].filter(Boolean).join(' ');
  // Os terminais de comandos do assunto: mais de um, em abas; ao lado do fio no painel largo e na tela cheia.
  const terminaisNoServidor = pronto.terminaisDeComandos ?? (pronto.terminalDeComandos ? [{ n: 1, ...pronto.terminalDeComandos }] : []);
  const terminaisVivos = terminaisNoServidor.filter((t) => t.vivo).length;
  const mostrarTerminais = !semGaveta && (comando !== null || terminaisNoServidor.length > 0 || terminaisAVista);
  const esconderTerminais = () => {
    setSemGaveta(true);
    setAbrirTerminal(0);
    setTerminaisAVista(false);
    setComando((c) => (c?.responder(false), null));
  };
  const alternarTerminais = () => {
    if (mostrarTerminais) return esconderTerminais();
    setSemGaveta(false);
    setTerminaisAVista(true);
    if (terminaisNoServidor.length === 0) setAbrirTerminal((n) => n + 1);
  };
  const semTerminais = pronto.acoes.podeRetomar ? null : `Não dá para abrir o terminal de comandos: ${pronto.acoes.motivoRetomar ?? 'a pasta do assunto não existe mais'}.`;
  const dicaDosTerminais =
    semTerminais && terminaisNoServidor.length === 0
      ? semTerminais
      : mostrarTerminais
        ? 'Esconder os terminais (os que estão abertos continuam abertos; cada aba tem o × para fechar)'
        : terminaisNoServidor.length > 0
          ? 'Mostrar os terminais de comandos deste assunto'
          : 'Terminal: abre um shell seu na pasta do assunto, ao lado da conversa. Não conduz a conversa: o campo de mensagem continua valendo.';
  const terminaisDoAssunto = (
    <TerminaisDeComandos key={`comandos:${id}`} id={id} noServidor={terminaisNoServidor} pedido={comando} abrir={abrirTerminal} aoTomarAbrir={tomarAbrirTerminal} aoLado={comLateral} avisarAcao={avisarAcao} recarregar={recarregar} aoFechar={esconderTerminais} />
  );
  const prsEArtefatos = (
    <>
      <PrsProgresso d={pronto} />
      <EloEMedida a={a} aoSalvar={(v) => api.definirIssue(id, v).then(recarregar, (e: Error) => (falha(e), Promise.reject(e)))} />
      {pronto.artefatos.length > 0 && (
        <div className="bloco">
          <div className="bh">
            <b>Artefatos</b>
            <span>{pronto.artefatos.length}</span>
          </div>
          <div className="arts">
            {pronto.artefatos.map((x) => (
              <LinkDeFora key={x.url} className="art" href={x.url}>
                <Ic n="documento" t={13} />
                <span>{x.titulo}</span>
              </LinkDeFora>
            ))}
          </div>
        </div>
      )}
    </>
  );
  return (
    <aside ref={raizDoPainel} tabIndex={-1} className={classes} aria-label={`Assunto: ${a.titulo}`} style={cssVar(larguraEscolhida !== null ? { '--c': cor, '--larg': `${larguraEscolhida}px` } : { '--c': cor })}>
      {/* A alça da borda esquerda muda a largura (o lateral e o largo, cada um com a sua). Numa janela estreita o painel
          ocupa a tela, e a alça some (leitura.css). */}
      {tamanho !== 'cheio' && (
        <div
          className="alca"
          role="separator"
          aria-orientation="vertical"
          aria-label="Largura do painel"
          aria-valuenow={larguraEscolhida ?? LARGURA_PADRAO[tamanho]}
          tabIndex={0}
          title="Arraste para mudar a largura do painel (as setas também); duplo clique volta à largura de sempre"
          onPointerDown={arrastarAlca}
          onKeyDown={teclarAlca}
          onDoubleClick={() => mudarLargura(null, true)}
        />
      )}
      <div className="ph cab">
        <div className="cab-t">
        {titulo === null ? (
          <div className="crumb">
            <span>{a.repo.nome}</span>
            <Ic n="chev" t={11} />
            {pronto.raiz.id !== a.id && (
              <>
                <button className="lnk" onClick={() => aoSelecionar(pronto.raiz.id)}>
                  {pronto.raiz.titulo}
                </button>
                <Ic n="chev" t={11} />
              </>
            )}
            <b title={a.titulo}>{a.titulo}</b>
          </div>
        ) : (
          <input
            className="tin"
            autoFocus
            value={titulo}
            aria-label="Título do assunto (vazio volta ao original)"
            placeholder="Vazio volta ao título original"
            onChange={(e) => setTitulo(e.target.value)}
            onBlur={salvarTitulo}
            onKeyDown={(e) => {
              if (e.key === 'Enter') salvarTitulo();
              else if (e.key === 'Escape') setTitulo(null);
            }}
          />
        )}
          {/* Na mesma linha do título : estado, máquina e a conta em chip com a cor dela. O objetivo,
              a branch e a pasta ficam nos Detalhes. */}
          <div className="cab-meta" data-cab-meta>
            <span className={`st cab-st ${estado.classe}`} title={`Estado: ${estado.texto}`}>
              <i />
              <span>{estado.classe === 'espera' ? 'Esperando' : estado.texto}</span>
            </span>
            {/* O que o assunto espera de fora ("CI do PR #12, há 8 min"), em azul, e o CI que falhou. */}
            {esperasDoPainel.length > 0 && <LinhaDasEsperas esperas={esperasDoPainel} classe="cab-m cab-esp" curta={estado.classe === 'espera'} />}
            {ciRuimDoPainel && (
              <LinkDeFora className="cab-m cab-ci" data-ci-falhou href={ciRuimDoPainel.prs[0]!.url} title={`${ciRuimDoPainel.texto}: os checks do commit da ponta falharam. Abrir o PR.`}>
                {ciRuimDoPainel.texto}
              </LinkDeFora>
            )}
            <span className={`cab-m cab-maq ${maquinaVisivel.chave}`} data-cab-maquina title={`Máquina ${a.maquina}: ${maquinaVisivel.texto}`}>
              <PontoDaMaquina e={maquinaVisivel} />
              {a.maquina}
            </span>
            {pronto.conta && <ChipDaConta c={pronto.conta} aoAbrir={() => setDetalhes(true)} />}
            <button className="lnk cab-det" aria-expanded={detalhes} aria-label="Detalhes" title="Objetivo, branch e pasta, cor, conta, permissões, passagem e família" onClick={() => setDetalhes(!detalhes)}>
              <span className="cab-det-t">Detalhes</span>
              <Ic n="chev" t={11} className="chev" />
            </button>
          </div>
        </div>
        {/* A troca fica no cabeçalho, que já existe: não tira altura do fio nem dos formulários do painel. */}
        {pronto.sessao && !fechando && (
          <div className="vistas" role="tablist" aria-label="Fio ou terminal">
            <button role="tab" aria-selected={vista === 'fio'} className={vista === 'fio' ? 'on' : undefined} title="A conversa como um fio" onClick={() => setVista('fio')}>
              <Ic n="documento" t={13} />
              <span>Fio</span>
            </button>
            <button role="tab" aria-selected={vista === 'terminal'} className={vista === 'terminal' ? 'on' : undefined} title="O claude interativo desta conversa, no lugar do fio" onClick={() => setVista('terminal')}>
              <Ic n="terminal" t={13} />
              <span>Terminal</span>
              {pronto.sessao.terminal?.vivo && <i className="vivo" title="O terminal está aberto" />}
            </button>
          </div>
        )}
        {/* A conversa aberta por fora (sem sessão do Quadro) não tem a aba Terminal: continuar fora daqui é por
            estes botões. O app do Claude é o desta máquina: não abre a conversa de outra. Continuar por aqui é a
            faixa "Continuar aqui", no lugar do campo de mensagem. */}
        {!fechando && (!pronto.sessao || (pronto.acoes.abrirNoApp && !deOutraMaquina)) && (
          <div className="vistas" role="group" aria-label="Continuar a conversa">
            {!pronto.sessao && (
              <button disabled={!pronto.acoes.podeRetomar} title={pronto.acoes.motivoRetomar ?? dicaDoTerminal} onClick={() => void acao(api.abrirNoTerminal(id))}>
                <Ic n="terminal" t={13} />
                <span>Abrir no terminal</span>
              </button>
            )}
            {pronto.acoes.abrirNoApp && !deOutraMaquina && (
              <button disabled={!pronto.acoes.podeRetomar} title={pronto.acoes.motivoRetomar ?? 'Abrir a conversa no app do Claude desta máquina'} onClick={() => void acao(api.abrirNoApp(id))}>
                <Ic n="app" t={13} />
                <span>Abrir no app do Claude</span>
              </button>
            )}
          </div>
        )}
        {tamanho !== 'cheio' && (
          <button className="ib cab-largo" aria-pressed={tamanho === 'largo'} aria-label={tamanho === 'largo' ? 'Painel estreito' : 'Painel largo'} title={tamanho === 'largo' ? 'Voltar ao painel estreito' : 'Painel largo, com as tarefas e os PRs ao lado do fio'} onClick={() => setTamanho(tamanho === 'largo' ? 'painel' : 'largo')}>
            <Ic n="largo" t={15} />
          </button>
        )}
        <button className="ib cab-cheio" aria-pressed={tamanho === 'cheio'} aria-label={tamanho === 'cheio' ? 'Sair da tela cheia' : 'Tela cheia'} title={tamanho === 'cheio' ? 'Sair da tela cheia (F)' : 'Tela cheia (F)'} onClick={alternarTelaCheia}>
          <Ic n={tamanho === 'cheio' ? 'recolher' : 'expandir'} t={15} />
        </button>
        <button className="ib" aria-label="Fechar o painel" title="Fechar o painel (Esc)" onClick={() => aoSelecionar(null)}>
          <Ic n="x" />
        </button>
      </div>

      {/* No painel estreito as pílulas da espera e do CI não cabem na linha do título. Ali elas viram esta tira,
          embaixo do cabeçalho (o CSS mostra uma ou a outra: `estilo/leitura.css`). */}
      {(esperasDoPainel.length > 0 || ciRuimDoPainel) && (
        <div className="cab-esperas" data-cab-esperas>
          {esperasDoPainel.length > 0 && <LinhaDasEsperas esperas={esperasDoPainel} />}
          {ciRuimDoPainel && (
            <LinkDeFora className="cab-ci-l" data-ci-falhou href={ciRuimDoPainel.prs[0]!.url} title={`${ciRuimDoPainel.texto}: os checks do commit da ponta falharam. Abrir o PR.`}>
              {ciRuimDoPainel.texto}
            </LinkDeFora>
          )}
        </div>
      )}

      {detalhes && (
        <div className="det" role="group" aria-label="Detalhes do assunto">
          <Objetivo
            d={pronto}
            aoSalvar={(texto) => api.fixarObjetivo(pronto.raiz.id, texto).then(recarregar).catch(falha)}
            aoColorir={(cor) => void api.definirCor(pronto.raiz.id, cor).catch(falha).finally(recarregar)}
            aoEditarTitulo={titulo === null ? () => setTitulo(a.tituloEditado ? a.titulo : '') : undefined}
          />
          {!fechando && !verTerminal && (
            <div className="pinfo">
              <ContaUso d={pronto} simular={simular} maquina={deOutraMaquina ? a.maquina : null} semTerminal={semTerminal} bloqueio={noTerminal} pedida={contaPedida} aoFecharPedido={() => aoFecharConta?.()} aoContinuar={(contaId) => acao(pronto.sessao ? api.trocarConta(id, contaId) : api.continuar(id, contaId))} {...(!pronto.sessao && pronto.acoes.assumir ? { aoContinuarAqui: (contaId: string) => continuarAqui(contaId) } : {})} />
              {pronto.sessao && <Sessao id={id} sessao={pronto.sessao} avisar={avisar} avisarAcao={avisarAcao} recarregar={recarregar} {...(a.acordar ? { acordar: a.acordar } : {})} />}
              {pronto.sessao?.leitura && <Promover id={id} simular={simular} pedido={promocaoPedida} aoFechar={aoFecharPromocao} avisar={avisar} avisarAcao={avisarAcao} recarregar={recarregar} />}
              {pronto.sessao && <Passar id={id} assunto={pronto.assunto} bloqueio={noTerminal} avisar={avisar} avisarAcao={avisarAcao} recarregar={recarregar} pedido={passarPedido} aoFecharPedido={fecharPedidoDePassar} />}
              {pronto.familia.length > 1 && (
                <div className="fam" role="group" aria-label="Conversa principal e filhas">
                  {pronto.familia.map((f) => (
                    <button key={f.id} className={f.id === id ? 'fc on' : 'fc'} onClick={() => aoSelecionar(f.id)} title={`${f.titulo}: ${ROTULO_ESTADO[f.estado].texto}`}>
                      <i className={`sd ${ROTULO_ESTADO[f.estado].classe}`} />
                      <span>{f.id === pronto.raiz.id ? 'Principal' : f.titulo}</span>
                    </button>
                  ))}
                </div>
              )}
              {!comLateral && prsEArtefatos}
            </div>
          )}
        </div>
      )}

      {fechando ? (
        <FecharAssunto
          id={id}
          aoSair={() => setFechando(false)}
          aoFechar={() => {
            avisar(`"${a.titulo}" foi fechado e está no arquivo.`);
            recarregar();
            aoSelecionar(null);
          }}
        />
      ) : verTerminal && pronto.sessao ? (
        <TerminalDoCartao
          key={id}
          id={id}
          sessao={pronto.sessao}
          simular={simular}
          avisar={avisar}
          avisarAcao={avisarAcao}
          recarregar={recarregar}
          aoVoltar={() => setVista('fio')}
          largo={largo}
          aoAlargar={(v) => (setLargo(v), guardarLargura(v))}
          fora={{
            semTerminal,
            desligado: !pronto.acoes.podeRetomar || pronto.sessao.viva,
            dica: pronto.sessao.viva ? 'A sessão está viva no Quadro: encerre-a antes de abrir no terminal' : (pronto.acoes.motivoRetomar ?? dicaDoTerminal),
            abrir: () => void acao(api.abrirNoTerminal(id)),
          }}
        />
      ) : (
        <>
          {(comPedido.length > 0 || pergunta) && (
            <div className="topo">
              {comPedido.map((f) => (
                <button key={f.id} className="pend" onClick={() => aoSelecionar(f.id)}>
                  <Ic n="alerta" t={13} />
                  {f.titulo} espera a sua permissão ({plural(f.aprovacoes, 'pedido', 'pedidos')})
                </button>
              ))}
              {pergunta && <PerguntaPendente pendente={pergunta} aoResponder={responder} motivo={noTerminal} aoOutra={pronto.sessao && !noTerminal ? irAoCampo : undefined} />}
            </div>
          )}
          {/* As abas da conversa. O campo de mensagem vale em todas. */}
          <FileiraDeAbas base={baseDasAbas} abas={defsDasAbas} atual={abaVista} aoEscolher={trocarAba} />
          <div className="corpo">
          <div className={abaVista === 'conversa' ? 'col-fio' : 'col-fio aba-fora'}>
          {/* O fio continua montado por baixo das outras abas (leitura.css o esconde): a conversa segue chegando. */}
          <Fio
            key={id}
            id={id}
            capitulos={pronto.capitulos}
            versao={versao}
            contas={pronto.conta ? [pronto.conta, ...pronto.outrasContas] : pronto.outrasContas}
            contaId={a.contaId}
            aoResponder={pronto.sessao ? (pedidoId, aprovar) => void api.responderPermissao(id, pedidoId, aprovar).catch(falha).finally(recarregar) : undefined}
            aoTitular={(indice, texto) => void api.tituloCapitulo(id, indice, texto).catch(falha).finally(recarregar)}
            aoEventos={setEventos}
            aoRolarParaCima={detalhes ? recolherDetalhes : undefined}
            aoRodar={rodarNoTerminal}
            semRodar={semTerminais}
            // A pergunta registrada que ainda espera (a mesma da faixa de cima): a linha dela no fio ganha os botões.
            pergunta={pergunta?.tipo === 'registro' ? { titulos: pergunta.perguntas.map((p) => p.titulo), aoResponder: responder, motivo: noTerminal } : null}
          />
          {abaVista !== 'conversa' && (
            <div className="aba-painel" role="tabpanel" id={idDoPainelDaAba(baseDasAbas, abaVista)} aria-labelledby={idDaAba(baseDasAbas, abaVista)} tabIndex={0}>
              {abaVista === 'decisoes' && (
                <DecisoesDaConversa
                  id={id}
                  abas={abasDoAssunto}
                  erro={erroDasAbas}
                  pendentes={pendentes}
                  agora={agoraDoPainel}
                  aoResponder={responder}
                  aoMandar={mandarAoChat}
                  motivo={semMensagem}
                  aoIrAoCampo={pronto.sessao && !noTerminal ? irAoCampo : undefined}
                  aoVerNaConversa={() => trocarAba('conversa')}
                />
              )}
              {abaVista === 'artefatos' && (
                <ArtefatosDaConversa
                  id={id}
                  itens={abasDoAssunto?.artefatos ?? null}
                  erro={erroDasAbas}
                  agora={agoraDoPainel}
                  maquina={deOutraMaquina ? a.maquina : null}
                  aoMandar={mandarAoChat}
                  motivoMandar={semMensagem}
                  aoComecarChat={
                    podeFilha
                      ? (texto) => {
                          setTextoDaFilha(texto);
                          setFilha(true);
                        }
                      : undefined
                  }
                  motivoChat={noTerminal ?? 'A conversa ainda não foi gravada: não há o que bifurcar numa filha.'}
                />
              )}
              {abaVista === 'tarefas' &&
                (tarefasDaSessao && tarefasDaSessao.length > 0 ? (
                  <div className="aba-pane tarefas">
                    <ListaTarefas key={`tarefas:${id}`} itens={tarefasDaSessao} />
                  </div>
                ) : (
                  <div className="aba-pane tarefas">
                    <p className="aba-vazio">A sessão ainda não montou uma lista de tarefas nesta parte da conversa.</p>
                  </div>
                ))}
            </div>
          )}
          {/* Os terminais de comandos, no painel lateral: a gaveta embaixo do fio. O campo de mensagem continua valendo. */}
          {mostrarTerminais && !comLateral && terminaisDoAssunto}
          {aoLado && pronto.sessao && <PerguntaAoLado key={id} id={id} pedido={aoLado.pedido} aoFechar={() => setAoLado(null)} avisar={avisar} avisarAcao={avisarAcao} />}
          {(filha || filhaPedida) && !noTerminal ? (
            <NovaFilha
              id={id}
              avisar={avisar}
              aoSair={fecharFilha}
              aoCriar={(r) => {
                avisarAcao(r);
                recarregar();
                if (r.ok) fecharFilha();
                if (r.assuntoId) aoSelecionar(r.assuntoId);
              }}
            />
          ) : !pronto.sessao ? (
            // A conversa aberta por fora: no lugar do campo, a faixa com o "Continuar aqui".
            !fechando && <ContinuarAqui assumir={pronto.acoes.assumir} ocupado={trazendo} aoContinuar={() => void continuarAqui()} />
          ) : (
            pronto.sessao && (
              <>
                {/* A sessão interrompida: o aviso pendente, à vista, com "Retomar" (a mensagem fixa pela rota de
                   sempre). */}
                {a.interrompida && <FaixaRetomar id={id} interrompida={a.interrompida} bloqueio={noTerminal} recarregar={recarregar} />}
                {/* O limite da conta: o turno cortado ("Sem limite na <conta> até HH:MM", com o "Esperar até") ou a conta
                    perto do fim da janela entre dois turnos, com quando zera. Nada é enviado sozinho. */}
                {a.limite && (
                  <FaixaDoLimite
                    id={id}
                    limite={a.limite}
                    bloqueio={noTerminal}
                    avisarAcao={avisarAcao}
                    recarregar={recarregar}
                    aoContinuar={(texto) => {
                      setSemente((s) => ({ id, texto, n: (s?.n ?? 0) + 1 }));
                      irAoCampo();
                    }}
                  />
                )}
                {/* Acordar quando a espera termina: cada espera que se arma, as armadas e o aviso de que o Quadro não acordou.
                    Quem arma é o clique da pessoa; a mensagem que vai é de texto fixo. */}
                <FaixaDeAcordar id={id} assunto={a} bloqueio={noTerminal} avisarAcao={avisarAcao} recarregar={recarregar} />
                {/* O que roda em segundo plano: a faixa abre a lista, e cada tarefa tem o "Não precisa mais". */}
                <EmSegundoPlano id={id} tarefas={pronto.sessao.tarefas} resumo={a.segundoPlano} bloqueio={noTerminal} avisar={avisar} avisarAcao={avisarAcao} recarregar={recarregar} />
                <Compositor id={id} sessao={pronto.sessao} conta={pronto.conta} estado={a.estado} precisa={a.precisa} {...(a.segundoPlano ? { segundoPlano: a.segundoPlano } : {})} bloqueio={noTerminal} aoVoltarAoFio={voltarAoFio} aoPerguntarAoLado={abrirAoLado} aoEnviar={recolherDetalhes} avisar={avisar} avisarAcao={avisarAcao} recarregar={recarregar} semente={semente?.id === id ? semente : null} />
              </>
            )
          )}
          </div>
          {/* No painel largo e na tela cheia os terminais ficam numa coluna ao lado do fio. */}
          {mostrarTerminais && comLateral && terminaisDoAssunto}
          {comLateral && (
            <aside className="lateral" aria-label="Tarefas, PRs e artefatos">
              {tarefasDaSessao && tarefasDaSessao.length > 0 ? (
                <ListaTarefas itens={tarefasDaSessao} />
              ) : (
                <div className="bloco lt">
                  <div className="bh">
                    <b>
                      <Ic n="lista" t={13} />
                      Tarefas
                    </b>
                  </div>
                  <p className="sub">A sessão ainda não montou uma lista de tarefas nesta parte da conversa.</p>
                </div>
              )}
              {prsEArtefatos}
            </aside>
          )}
          </div>
          <div
            className={maisAcoes ? 'acoes mais-aberto' : 'acoes'}
            onKeyDown={(e) => {
              // Esc fecha o "Mais" (e não o painel) e devolve o foco ao botão.
              if (e.key !== 'Escape' || !maisAcoes) return;
              e.stopPropagation();
              setMaisAcoes(false);
              botaoMais.current?.focus();
            }}
          >
            {/* Uma linha só: criar algo a partir do assunto e, à direita, fechar. O terminal fica no cabeçalho: a
                aba, na sessão do Quadro, ou o botão, na conversa aberta por fora. */}
            <div className="cr">
              {/* Só aparece numa janela estreita (leitura.css): lá as ações não cabem numa linha, e o grupo abre por aqui. */}
              <button ref={botaoMais} className="btn sm ac-mais" aria-expanded={maisAcoes} aria-controls={idDoMais} title="As ações a partir deste assunto" onClick={() => setMaisAcoes(!maisAcoes)}>
                Mais
                <Ic n="chev" t={13} />
              </button>
              {/* Escolher uma ação fecha o "Mais" (na janela larga ele já está fechado: nada muda). */}
              <div className="ac-g ac-partir" id={idDoMais} role="group" aria-label="A partir deste assunto" onClick={() => setMaisAcoes(false)}>
              <button className="btn sm" disabled={!pronto.podeBifurcar || Boolean(noTerminal)} title={noTerminal ?? (pronto.podeBifurcar ? 'Bifurca esta conversa numa filha, sem mexer nela' : 'A conversa ainda não foi gravada: não há o que bifurcar')} onClick={() => setFilha(true)}>
                <Ic n="mais" t={13} />
                Nova filha
              </button>
              {/* Os terminais de comandos: abre um shell na pasta do assunto, ou mostra e esconde os que estão
                 abertos. */}
              <button
                className="btn sm ac-term"
                aria-pressed={mostrarTerminais}
                disabled={Boolean(semTerminais) && terminaisNoServidor.length === 0}
                aria-label={terminaisVivos > 0 ? `Terminal (${terminaisVivos} ${terminaisVivos === 1 ? 'aberto' : 'abertos'})` : 'Terminal'}
                title={dicaDosTerminais}
                onClick={alternarTerminais}
              >
                <Ic n="terminal" t={13} />
                <span>Terminal</span>
                {terminaisVivos > 0 && <b className="ac-n">{terminaisVivos}</b>}
              </button>
              {a.pai && (
                <button className="btn sm ac-desligar" title="Desligar do pai: o assunto deixa de ser filha no quadro" onClick={() => api.definirPai(id, null).catch(falha).finally(recarregar)}>
                  <Ic n="desligar" t={13} />
                  <span>Desligar do pai</span>
                </button>
              )}
              </div>
              <div className="ac-g ac-fim" role="group" aria-label="Fechar">
                <button className={pronto.progresso.prontoParaFechar ? 'btn sm ok' : 'btn sm'} aria-label="Fechar assunto" title="Fechar assunto: mostra o que sai (worktrees e branches) e só fecha depois de você confirmar" onClick={() => setFechando(true)}>
                  <Ic n="arquivo" t={13} />
                  Fechar
                </button>
              </div>
            </div>
            {(simular || !pronto.sessao) && (
            <small>
              {simular
                ? 'Modo simular: as ações só descrevem o que fariam. Nada é aberto, copiado nem removido.'
                : pronto.sessao
                  ? 'Sessão aberta pelo Quadro: os pedidos de permissão aparecem no fio, e só você responde.'
                  : deOutraMaquina
                    ? `Conversa aberta por fora do Quadro. ${pronto.acoes.assumir ? 'Para escrever nela por aqui, "Continuar aqui"; fora daqui' : 'Aqui ela é só para leitura: para continuar'}, abra no terminal (o botão no cabeçalho do painel): ${semTerminal ? 'o Quadro mostra o comando de ssh para copiar' : 'a janela abre nesta máquina'}, por ssh na máquina ${a.maquina}.`
                    : semTerminal
                      ? `Conversa aberta por fora do Quadro. ${pronto.acoes.assumir ? 'Para escrever nela por aqui, "Continuar aqui"; fora daqui' : 'Aqui ela é só para leitura: para continuar'}, use "Abrir no terminal", no cabeçalho do painel: o Quadro mostra o comando para copiar.`
                      : `Conversa aberta por fora do Quadro. ${pronto.acoes.assumir ? 'Para escrever nela por aqui, "Continuar aqui"; fora daqui' : 'Aqui ela é só para leitura: para continuar'}, abra no terminal ou no app, pelos botões do cabeçalho do painel.`}
            </small>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
