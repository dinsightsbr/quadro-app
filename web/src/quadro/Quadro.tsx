// O quadro: áreas por repositório, cartões, linhas pai e filha, minimapa, busca e zoom. A busca e o menu "⋯"
// (Reorganizar e Arquivo) são do quadro, mas moram na faixa do topo de Assuntos: entram nela por um portal (Faixa.tsx).

import { MiniMap, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow, useViewport, type NodeMouseHandler, type OnNodeDrag } from '@xyflow/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { avisoDoLimite } from './cartao.ts';
import type { Assunto, Quadro as DadosQuadro, ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { corDaConta, tomDoAssunto } from '../comum/formatos.ts';
import { Ic } from '../comum/icones.tsx';
import { vigiarArraste } from './arraste.ts';
import { casa } from './busca.ts';
import { esmaecido, familiaDe } from './destaque.ts';
import { BuscaDoQuadro, MaisDoQuadro } from './Faixa.tsx';
import { ALTURA, calcularLayout, descendentes, LARGURA, tamanhoDe } from './layout.ts';
import { CartaoAssunto, LinhaFilha, NoRegiao, useDeLonge, useDeMuitoLonge, type ArestaFilha, type NoQuadro } from './nos.tsx';
import { NovoAssunto, type IssueDoAssunto } from './NovoAssunto.tsx';
import { pedidoDe, tomar, usePedidos } from '../paleta/pedidos.ts';
import { vigiarPalco } from './palco.ts';
import { voltarPeloTab } from './teclado.ts';
import { reaproveitarNos } from './reaproveitar.ts';
import { envolver, RECENTES_AO_ABRIR, vistaDeTudo, vistaDoCartao, vistaInicial, ZOOM_DE_LONGE } from './vista.ts';
import { prenderFoco } from '../comum/dialogo.ts';
import { EsqueletoDoMapa } from '../comum/Esqueleto.tsx';
import { ehPrimeiraVez, PrimeiraVez } from '../espera/PrimeiraVez.tsx';

const TIPOS_NO = { assunto: CartaoAssunto, regiao: NoRegiao };
const TIPOS_LINHA = { filha: LinhaFilha };

type Props = {
  quadro: DadosQuadro;
  selecionado: string | null;
  aoSelecionar: (id: string | null) => void;
  /**
   * Os lugares da faixa do topo de Assuntos em que o quadro desenha as ferramentas dele: a busca e o menu "⋯". Sem
   * eles (o quadro montado sozinho), as duas não aparecem.
   */
  faixa?: LugaresNaFaixa;
  /** Pedido para enquadrar um repositório (vem da aba Issues e PRs). */
  foco: { chave: string; n: number } | null;
  avisar: (texto: string, erro?: boolean) => void;
  avisarAcao?: (r: ResultadoAcao) => void;
  /** O "+" de um cartão: abrir o assunto com o formulário de filha. */
  aoPedirFilha?: (id: string) => void;
  /** "Promover a escrever" no cartão de uma filha de leitura: abrir o assunto com a confirmação. */
  aoPromover?: (id: string) => void;
  recarregar: () => void;
};

export type LugaresNaFaixa = { busca: HTMLElement | null; mais: HTMLElement | null };

export function Quadro(props: Props) {
  return (
    <ReactFlowProvider>
      <Interno {...props} />
    </ReactFlowProvider>
  );
}

/**
 * O fundo pontilhado. Andar pelo quadro só desloca a camada dele (transform, sem repintar), dentro de um passo
 * dos pontos: a camada é um passo maior que o palco de cada lado e os pontos se repetem a cada passo. O tamanho
 * dos pontos só muda com o zoom.
 */
function Fundo() {
  const { x, y, zoom } = useViewport();
  const passo = 24 * zoom;
  const resto = (v: number) => ((v % passo) + passo) % passo;
  return (
    <div className="fundo-palco">
      <div className="fundo" style={{ inset: -passo, backgroundSize: `${passo}px ${passo}px`, transform: `translate(${resto(x)}px, ${resto(y)}px)` }} />
    </div>
  );
}

function Zoom({ aoVerTudo }: { aoVerTudo: () => void }) {
  const rf = useReactFlow();
  const { zoom } = useViewport();
  return (
    <div className="ov zm">
      <button className="ib" aria-label="Diminuir o zoom" title="Diminuir" onClick={() => void rf.zoomOut({ duration: 150 })}>
        <Ic n="menos" />
      </button>
      <span className="zl">{Math.round(zoom * 100)}%</span>
      <button className="ib" aria-label="Aumentar o zoom" title="Aumentar" onClick={() => void rf.zoomIn({ duration: 150 })}>
        <Ic n="mais" />
      </button>
      <button className="ib" aria-label="Ver tudo" title="Ver tudo" onClick={aoVerTudo}>
        <Ic n="encaixar" />
      </button>
    </div>
  );
}

/**
 * Marca o palco quando o quadro está longe: aí os cartões mostram só o estado e o título, em letra grande (app.css).
 * Antes da pintura, no mesmo commit em que os cartões trocam para o desenho leve: sem isso, o cartão leve aparecia
 * por um quadro com as letras de perto. De muito longe (abaixo de 20%) marca também `muito-longe`, e o cartão vira um
 * bloco sem texto. Essa segunda troca é só de CSS: quem assina o limite é este componente, e nenhum cartão é refeito.
 */
export function ModoDeLonge({ palco }: { palco: RefObject<HTMLDivElement | null> }) {
  const longe = useDeLonge();
  const muitoLonge = useDeMuitoLonge();
  const eraLonge = useRef(longe);
  useLayoutEffect(() => {
    const p = palco.current;
    if (!p) return;
    p.classList.toggle('longe', longe);
    p.classList.toggle('muito-longe', muitoLonge);
    const voltou = eraLonge.current && !longe;
    eraLonge.current = longe;
    if (!voltou) return;
    // De longe o esmaecido é uma mistura de cores; de perto, opacidade com transição. Ao voltar para perto, a troca
    // vale de uma vez: o palco fica sem transição até a pintura seguinte (app.css, .sem-transicao). Sem isso, cruzar
    // os 45% com um assunto aberto começava o fade de opacidade de todos os esmaecidos à vista ao mesmo tempo.
    p.classList.add('sem-transicao');
    let quadro = requestAnimationFrame(() => {
      quadro = requestAnimationFrame(() => p.classList.remove('sem-transicao'));
    });
    return () => {
      cancelAnimationFrame(quadro);
      p.classList.remove('sem-transicao');
    };
  }, [longe, muitoLonge, palco]);
  return null;
}

const ponto = (e: MouseEvent | TouchEvent | React.MouseEvent | React.TouchEvent) => {
  const t = 'changedTouches' in e ? e.changedTouches[0]! : e;
  return { x: t.clientX, y: t.clientY };
};

function Interno({ quadro, selecionado, aoSelecionar, faixa, foco, avisar, avisarAcao, aoPedirFilha, aoPromover, recarregar }: Props) {
  /** O formulário aberto; com a issue, quando veio de "Abrir assunto". */
  const [novo, setNovo] = useState<{ issue: IssueDoAssunto | null } | null>(null);
  // "Novo assunto" pedido pelo botão da faixa do topo ou pela paleta (Cmd+K): o mesmo formulário.
  const pedidos = usePedidos();
  useEffect(() => {
    const p = pedidoDe(pedidos, 'novo-assunto');
    if (!p) return;
    tomar(p.n);
    setNovo({ issue: p.issue ?? null });
  }, [pedidos]);
  const rf = useReactFlow<NoQuadro, ArestaFilha>();
  const palco = useRef<HTMLDivElement>(null);
  const fluxo = useRef<HTMLDivElement>(null);
  const [termo, setTermo] = useState('');
  /** Cada "/" soma um: a busca da faixa abre o campo e leva o foco até ele. */
  const [pedidoDeBusca, setPedidoDeBusca] = useState(0);
  const [nos, setNos, aoMudarNos] = useNodesState<NoQuadro>([]);
  const [alvo, setAlvo] = useState<{ id: string; x: number; y: number } | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [arquivo, setArquivo] = useState<Assunto[] | null>(null);
  const arrasto = useRef<{ id: string; inicio: Map<string, { x: number; y: number }> } | null>(null);
  const alvoAtual = useRef<string | null>(null);
  const nosAtuais = useRef<NoQuadro[]>([]);
  nosAtuais.current = nos;

  const porId = useMemo(() => new Map(quadro.assuntos.map((a) => [a.id, a])), [quadro]);
  const contas = useMemo(() => new Map(quadro.contas.map((c) => [c.id, c])), [quadro]);
  const layout = useMemo(() => calcularLayout(quadro.assuntos), [quadro]);
  const casam = useMemo(() => quadro.assuntos.filter((a) => casa(a, termo)), [quadro, termo]);

  // Com um assunto aberto, a família dele fica em destaque e o resto esmaece.
  const familia = useMemo(() => familiaDe(porId, selecionado), [selecionado, porId]);

  // A cor escolhida no cartão vai para o servidor, que avisa os outros navegadores pelo evento `quadro`.
  const colorir = useCallback(
    (id: string, cor: Assunto['cor']) => {
      api
        .definirCor(id, cor)
        .catch((erro: Error) => avisar(erro.message, true))
        .finally(recarregar);
    },
    [avisar, recarregar],
  );

  // Acordar quando a espera termina: o botão da linha da espera do cartão arma a acordada daquela espera, ou cancela a
  // que está armada. O servidor confere tudo de novo; aqui só vai o clique da pessoa.
  const acordar = useCallback(
    (id: string, p: Parameters<typeof api.armarAcordada>[1] | { cancelar: string }) => {
      const pedido = 'cancelar' in p ? api.desarmarAcordada(id, p.cancelar) : api.armarAcordada(id, p);
      pedido
        // Deu certo: o próprio botão do cartão muda. Só a recusa e a simulação (que só descreve) viram aviso.
        .then((r) => {
          if (!r.ok || r.simulado) avisarAcao?.(r);
        })
        .catch((erro: Error) => avisar(erro.message, true))
        .finally(recarregar);
    },
    [avisar, avisarAcao, recarregar],
  );

  // A cor do grupo fica no servidor desta máquina, pela chave do repositório, e chega aos outros navegadores do mesmo jeito.
  const colorirGrupo = useCallback(
    (chave: string, cor: Assunto['cor']) => {
      api
        .definirCorDoGrupo(chave, cor)
        .catch((erro: Error) => avisar(erro.message, true))
        .finally(recarregar);
    },
    [avisar, recarregar],
  );

  const montados = useMemo<NoQuadro[]>(() => {
    const visiveis = new Set(casam.map((a) => a.id));
    const regioes: NoQuadro[] = layout.regioes.map((r) => ({
      id: `regiao:${r.chave}`,
      type: 'regiao',
      position: { x: r.x, y: r.y },
      width: r.w,
      height: r.h,
      data: { regiao: r, cor: quadro.coresDosGrupos?.[r.chave] ?? null, aoColorir: colorirGrupo },
      draggable: false,
      selectable: false,
      focusable: false,
      zIndex: 0,
      style: { pointerEvents: 'none' },
    }));
    const cartoes: NoQuadro[] = quadro.assuntos.map((a) => {
      const filha = Boolean(a.pai && porId.has(a.pai));
      const conta = contas.get(a.contaId);
      return {
        id: a.id,
        type: 'assunto',
        position: layout.posicoes.get(a.id) ?? { x: 0, y: 0 },
        width: filha ? LARGURA.filha : LARGURA.assunto,
        height: filha ? ALTURA.filha : ALTURA.assunto,
        zIndex: 1,
        data: { assunto: a, cor: corDaConta(conta), sigla: conta?.sigla ?? '?', conta: conta?.nome ?? a.contaId, filha, selecionado: a.id === selecionado, apagado: esmaecido(a.id, visiveis, familia), alvo: false, aoPedirFilha, aoColorir: colorir, aoPromover, limite: avisoDoLimite(a), aoAcordar: acordar },
      };
    });
    return [...regioes, ...cartoes];
  }, [layout, quadro, porId, contas, casam, selecionado, familia, aoPedirFilha, colorir, colorirGrupo, aoPromover, acordar]);

  // O nó que não mudou continua o mesmo objeto, e o React Flow não refaz o cartão dele (reaproveitar.ts).
  // `reposicao` pede a mesma conferência sem o quadro ter mudado: é o que devolve ao lugar o cartão cujo arraste
  // o servidor não gravou. A releitura volta igual, `montados` não muda, e sem isto ele ficava onde foi solto.
  const [reposicao, setReposicao] = useState(0);
  useEffect(() => {
    if (!arrasto.current) setNos((atuais) => reaproveitarNos(atuais, montados));
  }, [montados, reposicao]);
  const naoMoveu = useCallback(
    (erro: Error) => {
      avisar(erro.message, true);
      setReposicao((n) => n + 1);
    },
    [avisar],
  );

  const linhas = useMemo<ArestaFilha[]>(
    () =>
      quadro.assuntos
        .filter((a) => a.pai && porId.has(a.pai))
        .map((a) => ({
          id: `${a.pai}>${a.id}`,
          source: a.pai!,
          target: a.id,
          type: 'filha',
          focusable: false,
          selectable: false,
          data: { cor: corDaConta(contas.get(a.contaId)), destaque: familia.has(a.id), fluxo: a.estado === 'trabalhando' },
        })),
    [quadro, porId, contas, familia],
  );

  /** O tamanho do palco na tela; null enquanto ele não tem tamanho (aba escondida, por exemplo). */
  const medirPalco = () => {
    const c = palco.current?.getBoundingClientRect();
    return c && c.width > 0 && c.height > 0 ? { w: c.width, h: c.height } : null;
  };
  const caixaDe = (a: Assunto) => {
    const p = layout.posicoes.get(a.id);
    return p ? { ...p, ...tamanhoDe(a, Boolean(a.pai && porId.has(a.pai))) } : null;
  };

  // Movimento animado só com o palco à vista há pelo menos um quadro de animação (palco.ts). Logo depois de
  // voltar da aba Issues e PRs o quadro pula direto para o lugar: animado, a vista virava NaN e a tela caía.
  const vigiaDoPalco = useRef<ReturnType<typeof vigiarPalco> | null>(null);
  useEffect(() => {
    if (!palco.current) return;
    const vigia = vigiarPalco(palco.current);
    vigiaDoPalco.current = vigia;
    return () => {
      vigia.parar();
      vigiaDoPalco.current = null;
    };
  }, []);
  const duracao = (ms: number) => ((vigiaDoPalco.current?.podeAnimar() ?? true) ? ms : 0);
  // O Shift+Tab que chega a um cartão para no último controle dele, que só aparece com o foco no cartão (teclado.ts).
  useEffect(() => (palco.current ? voltarPeloTab(palco.current) : undefined), []);

  // Ao abrir: os assuntos mais recentes, a um zoom que dá para ler (ou tudo, se couber). Enquanto a primeira leitura
  // das sessões não termina, o enquadramento acompanha os cartões que vão chegando, até a pessoa mexer no quadro.
  // Depois disso o quadro não se move mais sozinho.
  const [pronto, setPronto] = useState(false);
  const enquadrou = useRef(false);
  const mexeu = useRef(false);
  const zoomDoGesto = useRef<number | null>(null);
  useEffect(() => {
    if (!pronto || enquadrou.current || mexeu.current || quadro.assuntos.length === 0) return;
    const medida = medirPalco();
    const tudo = envolver(layout.regioes);
    if (!medida || !tudo) return;
    enquadrou.current = quadro.varredura.concluida;
    if (selecionado) return; // um assunto já aberto leva o quadro até ele
    const recentes = [...quadro.assuntos]
      .sort((a, b) => (b.ultimaData ?? '').localeCompare(a.ultimaData ?? ''))
      .slice(0, RECENTES_AO_ABRIR)
      .flatMap((a) => caixaDe(a) ?? []);
    void rf.setViewport(vistaInicial(tudo, recentes, medida));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, quadro, layout]);

  /** "Ver tudo": o quadro inteiro na parte da tela que o painel deixa livre. */
  const verTudo = () => {
    const medida = medirPalco();
    const tudo = envolver(layout.regioes);
    if (medida && tudo) void rf.setViewport(vistaDeTudo(tudo, medida, Boolean(selecionado)), { duration: duracao(300) });
    else void rf.fitView({ padding: 0.1, duration: duracao(300) });
  };

  // Abrir um cartão leva o quadro até ele: perto (85%), no meio da parte que o painel não cobre.
  const focado = useRef<string | null>(null);
  useEffect(() => {
    if (!selecionado) {
      focado.current = null;
      return;
    }
    if (!pronto || focado.current === selecionado) return;
    const a = porId.get(selecionado);
    const caixa = a ? caixaDe(a) : null;
    const medida = medirPalco();
    if (!caixa || !medida) return;
    focado.current = selecionado;
    void rf.setViewport(vistaDoCartao(caixa, medida, rf.getZoom()), { duration: duracao(400) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selecionado, pronto, layout]);

  useEffect(() => {
    if (!foco) return;
    const r = layout.regioes.find((x) => x.chave.toLowerCase() === foco.chave.toLowerCase());
    if (r) void rf.fitBounds({ x: r.x, y: r.y, width: r.w, height: r.h }, { padding: 0.12, duration: duracao(400) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco]);

  // "/" abre a busca (a lupa da faixa do topo), de qualquer lugar que não seja um campo de texto.
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const alvoTecla = e.target as HTMLElement | null;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || alvoTecla?.closest('input, textarea, select, [contenteditable]')) return;
      if (!palco.current || palco.current.offsetParent === null) return;
      e.preventDefault();
      setPedidoDeBusca((n) => n + 1);
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, []);

  // O gesto que perde o `mouseup`, leva um Esc ou fica sem a janela termina assim mesmo (arraste.ts).
  // Cancelado no meio do arraste de um cartão, o `aoSoltar` desfaz em vez de salvar. O vigia olha só a área
  // do React Flow: os formulários e as confirmações, que também ficam no palco, não começam gesto nenhum.
  const cancelado = useRef(false);
  useEffect(() => {
    if (!fluxo.current) return;
    return vigiarArraste(fluxo.current, (como) => {
      cancelado.current = como === 'cancelar' && arrasto.current !== null;
    });
  }, []);

  // A mesma função a cada renderização: o React Flow a entrega a todos os cartões, e uma função nova refazia
  // todos eles a cada passo de um arraste e a cada letra da busca.
  const aoClicarNo = useCallback<NodeMouseHandler<NoQuadro>>((_e, no) => void (no.type === 'assunto' && aoSelecionar(no.id)), [aoSelecionar]);

  const aoComecar: OnNodeDrag<NoQuadro> = (_e, no) => {
    if (no.type !== 'assunto') return;
    // Todo arraste de cartão começa sem cancelamento pendente.
    cancelado.current = false;
    const ids = [no.id, ...descendentes(porId, no.id)];
    const posicoes = new Map(nosAtuais.current.map((n) => [n.id, n.position]));
    arrasto.current = { id: no.id, inicio: new Map(ids.map((id) => [id, posicoes.get(id) ?? { x: 0, y: 0 }])) };
  };

  const aoArrastar: OnNodeDrag<NoQuadro> = (e, no) => {
    const a = arrasto.current;
    if (!a || a.id !== no.id) return;
    const ini = a.inicio.get(no.id)!;
    const dx = no.position.x - ini.x;
    const dy = no.position.y - ini.y;
    // Cartão sob o ponteiro (que não seja o próprio nem uma descendente): soltar ali faz dele o pai.
    const tela = ponto(e);
    const p = rf.screenToFlowPosition(tela);
    const sob = nosAtuais.current.find(
      (n) => n.type === 'assunto' && !a.inicio.has(n.id) && p.x >= n.position.x && p.x <= n.position.x + (n.width ?? 0) && p.y >= n.position.y && p.y <= n.position.y + (n.height ?? 0),
    );
    const novoAlvo = sob?.id ?? null;
    alvoAtual.current = novoAlvo;
    const caixa = palco.current?.getBoundingClientRect();
    setAlvo(novoAlvo && caixa ? { id: novoAlvo, x: tela.x - caixa.left, y: tela.y - caixa.top - 34 } : null);
    setNos((atuais) =>
      atuais.map((n) => {
        if (n.type !== 'assunto') return n;
        const ehAlvo = n.id === novoAlvo;
        const inicio = n.id === no.id ? undefined : a.inicio.get(n.id);
        if (!inicio && n.data.alvo === ehAlvo) return n;
        return { ...n, data: n.data.alvo === ehAlvo ? n.data : { ...n.data, alvo: ehAlvo }, position: inicio ? { x: inicio.x + dx, y: inicio.y + dy } : n.position };
      }),
    );
  };

  const aoSoltar: OnNodeDrag<NoQuadro> = (_e, no) => {
    const a = arrasto.current;
    const destino = alvoAtual.current;
    arrasto.current = null;
    alvoAtual.current = null;
    setAlvo(null);
    const desfazer = cancelado.current;
    cancelado.current = false;
    if (!a || a.id !== no.id) return;
    if (desfazer) {
      // Esc, janela sem foco, página escondida ou menu de contexto: nada é salvo, e o cartão e as filhas voltam
      // para onde o layout os põe. É o lugar de antes do arraste, a não ser que o quadro tenha mudado no meio
      // dele (o efeito acima não aplica nada durante o arraste): aí vale o layout novo, não a posição guardada.
      setNos(montados);
      return;
    }
    const ini = a.inicio.get(no.id)!;
    const dx = no.position.x - ini.x;
    const dy = no.position.y - ini.y;
    if (destino) {
      setNos(montados);
      api
        .definirPai(no.id, destino)
        .then(() => avisar(`"${porId.get(no.id)?.titulo ?? 'O assunto'}" agora é filha de "${porId.get(destino)?.titulo ?? 'outro assunto'}".`))
        .catch((erro: Error) => avisar(erro.message, true))
        .finally(recarregar);
      return;
    }
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
    // Salva o cartão arrastado e as descendentes que já tinham posição própria (as outras acompanham o pai).
    const itens = [{ id: no.id, x: no.position.x, y: no.position.y }];
    for (const [id, inicio] of a.inicio) if (id !== no.id && porId.get(id)?.pos) itens.push({ id, x: inicio.x + dx, y: inicio.y + dy });
    api
      .mover(itens)
      .catch(naoMoveu)
      .finally(recarregar);
  };

  const abrirArquivo = () => {
    if (arquivo) return setArquivo(null);
    api.arquivo().then(setArquivo).catch((erro: Error) => avisar(erro.message, true));
  };
  const reabrir = (a: Assunto) => {
    api
      .reabrir(a.id)
      .then(() => {
        avisar(`"${a.titulo}" voltou para o quadro.`);
        setArquivo(null);
      })
      .catch((erro: Error) => avisar(erro.message, true))
      .finally(recarregar);
  };

  const semNada = quadro.assuntos.length === 0;
  return (
    <div
      className="stage"
      ref={palco}
      onDoubleClick={(e) => {
        // Clique duplo no vazio do quadro cria um assunto, que começa pedindo o objetivo.
        if ((e.target as HTMLElement).classList.contains('react-flow__pane')) setNovo({ issue: null });
      }}
    >
      <ReactFlow<NoQuadro, ArestaFilha>
        ref={fluxo}
        nodes={nos}
        edges={linhas}
        nodeTypes={TIPOS_NO}
        edgeTypes={TIPOS_LINHA}
        onNodesChange={aoMudarNos}
        onNodeClick={aoClicarNo}
        onNodeDragStart={aoComecar}
        onNodeDrag={aoArrastar}
        onNodeDragStop={aoSoltar}
        onInit={() => setPronto(true)}
        onMoveStart={(evento, vista) => {
          // Movimento do próprio Quadro (enquadrar, ir até o cartão) vem sem evento; com evento, foi a pessoa.
          if (evento) mexeu.current = true;
          // Andar (arrastar o fundo ou rolar) sem mudar o zoom: os cartões vão numa camada própria, que só se
          // desloca, sem repintar a cada quadro (app.css, .movendo). Zoom não entra: a camada pintada numa escala
          // ficaria borrada na outra. A camada sai no fim do gesto. E só vale de perto: de longe ela é a camada do
          // quadro inteiro, enorme, e no WebKit andar com ela ficou mais lento que sem.
          const zoom = evento instanceof WheelEvent ? evento.ctrlKey : !(evento instanceof MouseEvent);
          zoomDoGesto.current = vista.zoom;
          palco.current?.classList.toggle('movendo', !zoom && vista.zoom >= ZOOM_DE_LONGE);
        }}
        onMove={(_evento, vista) => {
          if (zoomDoGesto.current !== null && vista.zoom !== zoomDoGesto.current) palco.current?.classList.remove('movendo');
        }}
        onMoveEnd={() => {
          zoomDoGesto.current = null;
          palco.current?.classList.remove('movendo');
        }}
        minZoom={0.05}
        maxZoom={2}
        nodesConnectable={false}
        elementsSelectable={false}
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
        panOnScroll
        zoomOnPinch
        onlyRenderVisibleElements
      >
        <Fundo />
        <ModoDeLonge palco={palco} />
        <MiniMap<NoQuadro>
          pannable
          zoomable
          ariaLabel="Minimapa do quadro"
          nodeBorderRadius={8}
          nodeClassName={(n) => (n.type === 'regiao' ? (tomDoAssunto(n.data.cor) ? 'mr cor' : 'mr') : n.id === selecionado ? 'mn on' : 'mn')}
          nodeColor={(n) => (n.type === 'assunto' ? (tomDoAssunto(n.data.assunto.cor) ?? n.data.cor) : (tomDoAssunto(n.data.cor) ?? 'transparent'))}
        />
      </ReactFlow>

      {/* As ferramentas do quadro na faixa do topo de Assuntos. */}
      {faixa?.busca &&
        createPortal(
          <BuscaDoQuadro
            termo={termo}
            aoMudar={setTermo}
            achados={casam.length}
            total={quadro.assuntos.length}
            pedido={pedidoDeBusca}
            aoEnter={() => {
              // Abrir o assunto já leva o quadro até o cartão.
              if (casam[0]) aoSelecionar(casam[0].id);
            }}
          />,
          faixa.busca,
        )}
      {faixa?.mais && createPortal(<MaisDoQuadro fechados={quadro.fechados} arquivoAberto={arquivo !== null} aoReorganizar={() => setConfirmar(true)} aoArquivo={abrirArquivo} />, faixa.mais)}

      {confirmar && (
        <div className="ov conf" role="alertdialog" aria-modal="true" aria-label="Reorganizar o quadro" ref={prenderFoco}>
          Limpar as posições que você arrastou e voltar ao arranjo automático?
          <button
            className="btn sm pri"
            onClick={() => {
              setConfirmar(false);
              api
                .limparPosicoes()
                .catch((erro: Error) => avisar(erro.message, true))
                .finally(recarregar);
            }}
          >
            Reorganizar
          </button>
          <button className="btn sm" onClick={() => setConfirmar(false)}>
            Cancelar
          </button>
        </div>
      )}
      {arquivo && !confirmar && (
        <div className="ov conf arq" role="region" aria-label="Assuntos fechados">
          <button className="ib sm arq-x" aria-label="Fechar a lista dos assuntos fechados" title="Fechar" onClick={() => setArquivo(null)}>
            <Ic n="x" />
          </button>
          {arquivo.length === 0 && 'Nenhum assunto fechado.'}
          {arquivo.slice(0, 12).map((a) => (
            <span key={a.id} className="older">
              <b>{a.titulo}</b>
              <button className="btn sm" onClick={() => reabrir(a)}>
                Reabrir
              </button>
            </span>
          ))}
        </div>
      )}

      {novo && (
        <NovoAssunto
          key={novo.issue ? `${novo.issue.repo}#${novo.issue.numero}` : 'novo'}
          daIssue={novo.issue}
          aoFechar={() => setNovo(null)}
          avisar={avisar}
          avisarAcao={avisarAcao ?? ((r) => avisar(r.mensagem, !r.ok))}
          aoCriar={(id) => {
            recarregar();
            aoSelecionar(id);
          }}
        />
      )}
      {alvo && (
        <div className="soltar" style={{ left: alvo.x, top: alvo.y }}>
          Soltar para virar filha
        </div>
      )}
      {semNada &&
        (ehPrimeiraVez(quadro) ? (
          <div className="vazio">
            <PrimeiraVez aoCriar={() => setNovo({ issue: null })} />
          </div>
        ) : quadro.varredura.concluida ? (
          <div className="vazio">Nenhum assunto neste período. Aumente o período ou ligue o filtro "Headless" para ver mais sessões.</div>
        ) : (
          // A primeira varredura ainda não achou cartão: o esqueleto no lugar deles (o topo diz "Lendo as sessões: X de Y").
          <EsqueletoDoMapa rotulo="Lendo as sessões do Claude Code pela primeira vez. Os cartões aparecem aqui aos poucos." />
        ))}
      <Zoom aoVerTudo={verTudo} />
      <div className="ov hint">
        <span>
          <b>Arraste o fundo</b> para andar
        </span>
        <i />
        <span>
          <b>Pinça ou Ctrl + roda</b> para zoom
        </span>
        <i />
        <span>
          <b>Solte um cartão sobre outro</b> para virar filha
        </span>
        <i />
        <span>
          <b>Dois cliques no vazio</b> criam um assunto
        </span>
      </div>
    </div>
  );
}
