import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Aviso as AvisoDoServidor, Quadro as DadosQuadro, ResultadoAcao } from '../../compartilhado/tipos.ts';
import { api, observarMaquina, ouvirEventos, type FiltrosQuadro } from './api.ts';
import { sair } from './entrada/sessao.ts';
import { filtrarPorMaquina, idGlobal, LOCAL, maquinaDoCartao } from './quadro/juntar.ts';
import { apiDoNavegador, criarAvisador } from './saber/avisos.ts';
import { avisosLigados, BotaoAvisos } from './saber/BotaoAvisos.tsx';
import { ListaPorEstado } from './saber/Lista.tsx';
import { EsperaVoce } from './espera/EsperaVoce.tsx';
import { montarEspera } from './espera/logica.ts';
import { Contas } from './contas/Contas.tsx';
import { Custos } from './custos/Custos.tsx';
import { FiltroDeMaquina, Maquinas } from './quadro/Maquinas.tsx';
import { ligarSetasNasAbas } from './comum/abas.ts';
import { Anuncio, Aviso, type DadosDoAviso } from './comum/Aviso.tsx';
import { Ic } from './comum/icones.tsx';
import { useAgora } from './comum/relogio.ts';
import { Logo } from './comum/Logo.tsx';
import { Issues } from './issues/Issues.tsx';
import { Painel } from './painel/Painel.tsx';
import { Quadro } from './quadro/Quadro.tsx';
import { SoQuandoVisivel } from './comum/SoQuandoVisivel.tsx';
import { familiaMudou, reaproveitarQuadro } from './quadro/reaproveitar.ts';
import { AjudaDosAtalhos } from './paleta/Ajuda.tsx';
import { ABAS, CAMPO_DE_MENSAGEM, criarAtalhos, ehMac, type Aba } from './paleta/atalhos.ts';
import { lerRecentes, outroRecente, registrarRecente } from './paleta/recentes.ts';
import { lugarDe } from './navegacao/destinos.ts';
import { montarAndamento } from './navegacao/andamento.ts';
import { FaixaDeAndamento, usarVistos, type PropsDoAndamento } from './navegacao/Andamento.tsx';
import { BarraLateral, type Numero } from './navegacao/BarraLateral.tsx';
import { BarraDeBaixo, CabecalhoDaTela, Caminho, DicaDaTela } from './navegacao/Cabecalho.tsx';
import { IcNav } from './navegacao/icones.tsx';
import { barraEscondidaGuardada, barraFixaGuardada, guardarBarraEscondida, guardarBarraFixa, usarJanelaEstreita, usarLugar, vistaGuardada } from './navegacao/lugar.ts';
import { FiltrosDoQuadro } from './quadro/Filtros.tsx';
import { hashDe, INICIO, SECOES, secaoDe, VISTAS, type IdTela, type Lugar } from './navegacao/rotas.ts';
import './estilo/navegacao.css';
import { Esqueleto, EsqueletoDoMapa, type FormaDoEsqueleto } from './comum/Esqueleto.tsx';
import { aplicarDenso, gravarDenso, lerDenso } from './paleta/denso.ts';
import { montarItens, type AcaoDaPaleta, type ItemDaPaleta } from './paleta/itens.ts';
import { Paleta } from './paleta/Paleta.tsx';
import { pedir } from './paleta/pedidos.ts';
import { abertoComRascunho, anotarAberto } from './painel/rascunho.ts';
import './estilo/paleta.css';

const FILTROS_PADRAO: FiltrosQuadro = { headless: false, dias: 14, arquivadas: false };

function lerFiltros(): FiltrosQuadro {
  try {
    const f = JSON.parse(localStorage.getItem('quadro-filtros') ?? 'null') as Partial<FiltrosQuadro> | null;
    if (f && typeof f.headless === 'boolean' && (f.dias === 'todas' || (typeof f.dias === 'number' && f.dias > 0))) return { headless: f.headless, dias: f.dias, arquivadas: f.arquivadas === true };
  } catch {
    // filtro salvo inválido: usa o padrão
  }
  return FILTROS_PADRAO;
}

/** O destino da ajuda dos atalhos: a tela à vista. */
const destinoDaAjuda = (l: Lugar): Aba => (l.tela === 'assuntos' ? (l.vista === 'lista' ? 'lista' : 'quadro') : l.tela);

export function App() {
  // O lugar fica no endereço (`#/agora/espera`, `#/codigo/issues`…).
  const [lugar, ir] = usarLugar();
  const tela = lugar.tela;
  const vista = lugar.vista ?? vistaGuardada();
  const noMapa = tela === 'assuntos' && vista === 'mapa';
  /** O que a tela Máquinas sabe das máquinas (a versão nova vem da leitura dela), para o item da barra lateral. */
  const [resumoDasMaquinas, setResumoDasMaquinas] = useState({ fora: 0, novas: 0 });
  const [visitouIssues, setVisitouIssues] = useState(false);
  const [filtros, setFiltros] = useState<FiltrosQuadro>(lerFiltros);
  const [quadro, setQuadro] = useState<DadosQuadro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // Depois de uma recarga da página, o assunto que estava aberto volta a abrir se tem rascunho guardado (a pessoa
  // estava escrevendo, ou ditando, quando a página recarregou): o texto está no campo, à vista. Sem rascunho, nada
  // abre.
  const [selecionado, setSelecionado] = useState<string | null>(abertoComRascunho);
  useEffect(() => anotarAberto(selecionado), [selecionado]);
  const [versao, setVersao] = useState(0);
  const [aviso, setAviso] = useState<DadosDoAviso | null>(null);
  const [foco, setFoco] = useState<{ chave: string; n: number } | null>(null);
  const [filhaDe, setFilhaDe] = useState<string | null>(null);
  /** Filtro por máquina; null mostra os assuntos de todas. */
  const [maquina, setMaquina] = useState<string | null>(null);
  const pedirFilha = useCallback((id: string) => {
    setSelecionado(id);
    setFilhaDe(id);
  }, []);
  /** "Promover a escrever" no cartão: abre a filha com a confirmação, que mostra antes o que vai acontecer. */
  const [promocaoDe, setPromocaoDe] = useState<string | null>(null);
  const pedirPromocao = useCallback((id: string) => {
    setSelecionado(id);
    setPromocaoDe(id);
  }, []);
  /** "Continuar em outra conta", pela paleta: abre o assunto com a lista de contas. */
  const [contaDe, setContaDe] = useState<string | null>(null);
  const pedirConta = useCallback((id: string) => {
    setSelecionado(id);
    setContaDe(id);
  }, []);
  const fecharPedidoDeConta = useCallback(() => setContaDe(null), []);
  const [abertosNoGh, setAbertosNoGh] = useState<number | null>(null);
  // Os dois lugares da faixa do topo de Assuntos em que o quadro desenha a busca e o menu "⋯" (por portal: o estado
  // delas é dele). O mesmo objeto enquanto os lugares não mudam, para o quadro não redesenhar à toa.
  const [lugarDaBusca, setLugarDaBusca] = useState<HTMLElement | null>(null);
  const [lugarDoMais, setLugarDoMais] = useState<HTMLElement | null>(null);
  const lugaresNaFaixa = useMemo(() => ({ busca: lugarDaBusca, mais: lugarDoMais }), [lugarDaBusca, lugarDoMais]);

  // O que não mudou desde a última leitura continua o mesmo objeto (reaproveitar.ts): só o cartão que mudou é refeito.
  // `sempre` é a leitura pedida por uma ação da pessoa, que sempre faz o painel reler; a que vem do aviso do servidor
  // só faz o painel reler quando mudou algo na família do assunto aberto. A releitura manda a versão do quadro que a
  // tela já tem (o ETag, para os mesmos filtros): se nada mudou, o servidor responde 304 e a tela não baixa nem compara
  // nada (servidor/versao.ts). As leituras são numeradas, porque as respostas podem chegar fora de ordem (um quadro
  // grande demora): a de uma leitura mais velha que a última aplicada é descartada, para não passar por cima de um
  // quadro mais novo. E o 304 só diz "nada mudou desde a versão que esta leitura levou": se a tela mudou depois que ela
  // saiu (aplicou uma resposta mais velha que chegou antes), ela relê. Toda resposta que chega na ordem é aplicada: com
  // o servidor lento (a primeira varredura), a tela continua andando em vez de esperar uma leitura que nunca é a
  // última.
  const quadroLido = useRef<DadosQuadro | null>(null);
  const versaoLida = useRef<{ filtros: string; versao: string | null } | null>(null);
  const leituras = useRef({ enviadas: 0, aplicada: 0 });
  const selecionadoAtual = useRef(selecionado);
  selecionadoAtual.current = selecionado;
  const ler = useCallback(
    (sempre: boolean) => {
      const chave = JSON.stringify(filtros);
      const n = (leituras.current.enviadas += 1);
      const levou = versaoLida.current?.filtros === chave ? versaoLida.current.versao : null;
      api
        .quadroSeMudou(filtros, levou)
        .then((r) => {
          // A leitura pedida por uma ação da pessoa faz o painel reler, chegue a resposta na ordem ou não.
          if (sempre) setVersao((v) => v + 1);
          if (n < leituras.current.aplicada) return;
          setErro(null);
          if (!r) {
            if ((versaoLida.current?.versao ?? null) !== levou) return void carregarAtual.current(false);
            leituras.current.aplicada = n;
            return;
          }
          leituras.current.aplicada = n;
          versaoLida.current = { filtros: chave, versao: r.versao };
          const antes = quadroLido.current;
          const novo = reaproveitarQuadro(antes, r.quadro);
          quadroLido.current = novo;
          setQuadro(novo);
          if (!sempre && familiaMudou(antes, novo, selecionadoAtual.current)) setVersao((v) => v + 1);
        })
        .catch((e: Error) => {
          if (n >= leituras.current.aplicada) setErro(e.message);
        });
    },
    [filtros],
  );
  const carregar = useCallback(() => ler(true), [ler]);
  const carregarAtual = useRef(ler);
  carregarAtual.current = ler;

  useEffect(() => {
    localStorage.setItem('quadro-filtros', JSON.stringify(filtros));
    carregar();
  }, [filtros, carregar]);

  // O aviso do navegador: o evento `aviso` do servidor vira notificação quando a pessoa ligou "Avisos" e a aba não está
  // à vista. O que já tinha acontecido antes de a aba abrir não vira notificação.
  const abrirDoAviso = useRef<(a: AvisoDoServidor) => void>(() => {});
  const avisador = useMemo(
    () =>
      criarAvisador({
        api: apiDoNavegador(),
        ligado: avisosLigados,
        vista: () => ({ escondida: document.hidden, focada: document.hasFocus() }),
        aoAbrir: (a) => abrirDoAviso.current(a),
        focar: () => window.focus(),
      }),
    [],
  );
  useEffect(() => {
    api
      .avisos(0)
      .then((l) => avisador.marcar(l.seq))
      .catch(() => {});
  }, [avisador]);

  // O servidor avisa por SSE quando algo muda; vários avisos seguidos viram uma leitura só. Com a página escondida
  // (janela minimizada, outra aba), a leitura espera a página voltar: uma só, por todos os avisos que chegaram.
  useEffect(() => {
    let espera: ReturnType<typeof setTimeout> | undefined;
    let pendente = false;
    const reler = () => {
      if (document.hidden) pendente = true;
      else carregarAtual.current(false);
    };
    const aoVoltar = () => {
      if (document.hidden || !pendente) return;
      pendente = false;
      carregarAtual.current(false);
    };
    document.addEventListener('visibilitychange', aoVoltar);
    const parar = ouvirEventos((evento, dados) => {
      if (evento === 'aviso') return void avisador.receber(dados as AvisoDoServidor);
      if (evento === 'assunto') return setVersao((v) => v + 1);
      if (evento !== 'quadro') return;
      clearTimeout(espera);
      espera = setTimeout(reler, 250);
    });
    return () => {
      clearTimeout(espera);
      document.removeEventListener('visibilitychange', aoVoltar);
      parar();
    };
  }, [avisador]);

  // Assunto aberto de outra máquina: os eventos ao vivo dele vêm do servidor de lá.
  useEffect(() => {
    observarMaquina(maquinaDoCartao(selecionado));
  }, [selecionado]);
  useEffect(() => () => observarMaquina(null), []);
  const visivel = useMemo(() => (quadro && maquina ? filtrarPorMaquina(quadro, maquina) : quadro), [quadro, maquina]);
  // Esta máquina e cada pareada: os Custos leem uma por vez (as pareadas, pelo repasse).
  const nomesDasMaquinas = quadro ? JSON.stringify([quadro.maquinas?.find((m) => m.local)?.nome ?? quadro.maquina, ...(quadro.maquinas ?? []).filter((m) => !m.local).map((m) => [m.id, m.nome])]) : null;
  const maquinasDosCustos = useMemo<{ id: string; nome: string }[] | null>(() => {
    if (!nomesDasMaquinas) return null;
    const [esta, ...outras] = JSON.parse(nomesDasMaquinas) as [string, ...[string, string][]];
    return [{ id: LOCAL, nome: esta || 'esta máquina' }, ...outras.map(([id, nome]) => ({ id, nome }))];
  }, [nomesDasMaquinas]);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target as HTMLElement | null)?.closest('input, textarea, select')) setSelecionado(null);
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, []);
  // As setas andam entre as abas de qualquer lista de abas.
  useEffect(() => ligarSetasNasAbas(document), []);
  // Ao fechar o painel, o foco que ficou sem dono (o botão ou o painel saíram com ele) volta ao cartão do assunto: o
  // teclado continua de onde estava, em vez de recomeçar do topo da página.
  const abertoAntes = useRef<string | null>(null);
  useEffect(() => {
    const antes = abertoAntes.current;
    abertoAntes.current = selecionado;
    if (!antes || selecionado) return;
    const semDono = () => !document.activeElement || document.activeElement === document.body;
    if (!semDono()) return;
    requestAnimationFrame(() => {
      if (!semDono()) return;
      [...document.querySelectorAll<HTMLElement>('.react-flow__node')].find((n) => n.dataset.id === antes)?.focus({ preventScroll: true });
    });
  }, [selecionado]);

  useEffect(() => {
    if (!aviso || aviso.passos?.length || aviso.comando) return;
    const t = setTimeout(() => setAviso(null), aviso.erro ? 12_000 : 7000);
    return () => clearTimeout(t);
  }, [aviso]);

  const avisar = useCallback((texto: string, falhou = false) => setAviso({ texto, erro: falhou }), []);
  const avisarAcao = useCallback((r: ResultadoAcao) => setAviso({ texto: r.mensagem, erro: !r.ok, passos: r.passos, comando: r.comando, copiar: r.copiar }), []);
  /** Vai a um destino pelo nome (os atalhos e a paleta). */
  const irPara = (qual: Aba) => ir(lugarDe(qual));
  // A tela Issues e PRs só lê depois da primeira visita.
  useEffect(() => {
    if (tela === 'issues') setVisitouIssues(true);
  }, [tela]);
  const irAoMapa = useCallback(() => ir({ tela: 'assuntos', vista: 'mapa' }), [ir]);
  /** Da lista por estado ou de um aviso: o quadro precisa estar à vista (com tamanho) antes de a seleção levá-lo até o cartão. */
  const abrirNoQuadro = useCallback(
    (id: string) => {
      irAoMapa();
      setTimeout(() => setSelecionado(id), 60);
    },
    [irAoMapa],
  );
  abrirDoAviso.current = (a) => (a.assuntoId ? abrirNoQuadro(idGlobal(a.maquinaId, a.assuntoId)) : irPara('espera'));
  /** Abre o painel de um assunto pelo id (a paleta, o Tab). Com o filtro em outra máquina, o cartão não estaria no quadro: o filtro sai. */
  const abrirAssunto = (id: string) => {
    const doAssunto = quadro?.assuntos.find((a) => a.id === id);
    if (maquina && doAssunto && (doAssunto.maquinaId ?? LOCAL) !== maquina) setMaquina(null);
    // Já no Mapa, a seleção vale na hora; de outra tela, o quadro precisa estar à vista antes.
    if (noMapa) setSelecionado(id);
    else abrirNoQuadro(id);
  };

  // ---------- o Tab: ir para o outro assunto mais recente, como o Alt+Tab ----------
  // Cada assunto aberto vai para a frente da lista desta janela (paleta/recentes.ts).
  useEffect(() => {
    if (selecionado) registrarRecente(selecionado);
  }, [selecionado]);
  /** O Tab chegou a um assunto: o foco vai para o campo de mensagem dele, quando o painel terminar de abrir. */
  const [focoNoCampo, setFocoNoCampo] = useState<{ id: string; em: number } | null>(null);
  const outroAssunto = (): boolean => {
    if (!quadro) return false;
    const alvo = outroRecente(lerRecentes(), selecionado, quadro.assuntos);
    if (!alvo) return false;
    abrirAssunto(alvo);
    setFocoNoCampo({ id: alvo, em: Date.now() });
    return true;
  };
  useEffect(() => {
    // A seleção de quem veio de outra tela chega um instante depois (abrirNoQuadro): o pedido espera por ela, mas não
    // fica valendo para o assunto que a pessoa abrir bem depois.
    if (!focoNoCampo || selecionado !== focoNoCampo.id || Date.now() - focoNoCampo.em > 3000) return;
    const desistir = () => setFocoNoCampo(null);
    const tentar = () => {
      // O painel do assunto novo: enquanto ele abre ("Abrindo o assunto…"), ainda não tem o campo.
      const painel = document.querySelector<HTMLElement>('aside.panel[aria-label^="Assunto:"]');
      if (!painel) return;
      // Assunto sem sessão do Quadro (sem campo) ou com o terminal conduzindo (campo desligado): o foco fica no painel.
      const campo = painel.querySelector<HTMLTextAreaElement>(CAMPO_DE_MENSAGEM);
      if (campo && !campo.disabled) campo.focus({ preventScroll: true });
      desistir();
    };
    // O painel avisa que abriu mudando a página: quem espera é um vigia das mudanças, e não um relógio.
    const vigia = new MutationObserver(tentar);
    vigia.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label'] });
    const prazo = setTimeout(desistir, 8000);
    // A pessoa fez outra coisa enquanto o painel abria: o foco não é tirado de onde ela o pôs.
    window.addEventListener('pointerdown', desistir, true);
    window.addEventListener('keydown', desistir, true);
    return () => {
      vigia.disconnect();
      clearTimeout(prazo);
      window.removeEventListener('pointerdown', desistir, true);
      window.removeEventListener('keydown', desistir, true);
    };
  }, [focoNoCampo, selecionado]);
  // A parte pedida (os Custos embaixo das Contas) rola até ela.
  useEffect(() => {
    const quadro = requestAnimationFrame(() => {
      const parte = lugar.parte ? document.getElementById(`vista-${lugar.parte}`) : null;
      if (parte && typeof parte.scrollIntoView === 'function') parte.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(quadro);
  }, [lugar]);
  // A barra lateral fica recolhida no trilho de ícones e abre por cima do conteúdo com o ponteiro ou o foco do teclado.
  // O alfinete do rodapé a fixa aberta, ao lado do conteúdo (a barra larga), e a escolha fica guardada. Abaixo de 1280
  // px o alfinete guardado não vale (a janela é pequena para a barra larga): o botão a fixa só naquela janela, sem
  // gravar.
  const estreita = usarJanelaEstreita(1280);
  const menosDe1600 = usarJanelaEstreita(1600);
  /** O painel de um assunto aberto no Mapa: na janela estreita o painel ocupa a tela, e abaixo de 1600 px a barra fixada volta ao trilho. */
  const painelNoMapa = noMapa && selecionado !== null;
  const [barraFixa, setBarraFixa] = useState(barraFixaGuardada);
  const [fixaNaEstreita, setFixaNaEstreita] = useState(false);
  const alfinete = estreita ? fixaNaEstreita : barraFixa;
  const trilho = !(estreita ? fixaNaEstreita : barraFixa && !(painelNoMapa && menosDe1600));
  const alfinetar = () => {
    if (estreita) return setFixaNaEstreita((x) => !x);
    setBarraFixa(!barraFixa);
    guardarBarraFixa(!barraFixa);
  };
  /** A barra lateral escondida inteira (⌘\ no Mac, Ctrl+\ no resto, ou o botão que aparece no topo enquanto ela está escondida). */
  const [barraEscondida, setBarraEscondida] = useState(barraEscondidaGuardada);
  const alternarBarra = () => {
    setBarraEscondida(!barraEscondida);
    guardarBarraEscondida(!barraEscondida);
  };
  const trocarTema = () => {
    const raiz = document.documentElement;
    const escuro = raiz.dataset.theme ? raiz.dataset.theme === 'dark' : !window.matchMedia('(prefers-color-scheme: light)').matches;
    raiz.dataset.theme = escuro ? 'light' : 'dark';
    localStorage.setItem('quadro-tema', raiz.dataset.theme);
  };

  // ---------- a paleta (Cmd+K), os atalhos globais (G e a letra, ?) e o modo denso ----------
  const [paleta, setPaleta] = useState(false);
  const [ajuda, setAjuda] = useState(false);
  const [gPendente, setGPendente] = useState(false);
  const [denso, setDenso] = useState(lerDenso);
  useEffect(() => {
    aplicarDenso(denso);
    gravarDenso(denso);
  }, [denso]);
  // Os atalhos são ligados uma vez; o que eles chamam é sempre o desta renderização.
  const doAtalho = useRef({ irPara, outroAssunto, alternarBarra });
  doAtalho.current = { irPara, outroAssunto, alternarBarra };
  useEffect(() => {
    const t = criarAtalhos({
      mac: ehMac(),
      irPara: (a) => {
        setAjuda(false);
        doAtalho.current.irPara(a);
      },
      abrirPaleta: () => {
        setAjuda(false);
        setPaleta(true);
      },
      ajuda: () => setAjuda((x) => !x),
      aoMudarPendente: setGPendente,
      alternarBarra: () => doAtalho.current.alternarBarra(),
      outroAssunto: () => doAtalho.current.outroAssunto(),
    });
    // Na captura da janela: antes dos atalhos de cada aba, que ficam na bolha.
    window.addEventListener('keydown', t.tecla, true);
    // O clique diz que a pessoa não está andando pelos controles com o teclado (é quando o Tab troca de assunto).
    window.addEventListener('pointerdown', t.ponteiro, true);
    window.addEventListener('mousedown', t.ponteiro, true);
    return () => {
      window.removeEventListener('keydown', t.tecla, true);
      window.removeEventListener('pointerdown', t.ponteiro, true);
      window.removeEventListener('mousedown', t.ponteiro, true);
      t.parar();
    };
  }, []);

  const atual = useMemo(() => (selecionado && quadro ? (quadro.assuntos.find((a) => a.id === selecionado) ?? null) : null), [selecionado, quadro]);
  // ---------- as conversas em andamento: a faixa embaixo do topo e a seção da barra ----------
  // A lista sai do quadro inteiro (todas as máquinas, sem o filtro de máquina): o clique tira o filtro que esconderia o
  // assunto. O assunto com o painel à vista fica "visto" até a última atividade dele: é o que faz uma conversa deixar
  // de ser "nova". Em outra tela, o painel não está à vista (o assunto continua escolhido no Mapa, escondido): o turno
  // que terminar enquanto isso é novo, até a pessoa voltar a ele.
  const painelAVista = noMapa ? selecionado : null;
  const vistos = usarVistos(noMapa ? atual : null);
  const minuto = useAgora();
  const assuntosDoQuadro = quadro?.assuntos;
  const emAndamento = useMemo(() => (assuntosDoQuadro ? montarAndamento(assuntosDoQuadro, { vistos, agora: Date.now(), aberto: painelAVista }) : []), [assuntosDoQuadro, vistos, minuto, painelAVista]);
  /** O que espera a pessoa, de todas as máquinas (a tela Espera você, o número na barra e o sino); null: o quadro não chegou. */
  const esperando = useMemo(() => (assuntosDoQuadro ? montarEspera(assuntosDoQuadro, { vistos, agora: Date.now(), aberto: painelAVista }) : null), [assuntosDoQuadro, vistos, minuto, painelAVista]);
  const esperaVoce = esperando?.length ?? null;
  const itensDaPaleta = useMemo<ItemDaPaleta[]>(() => {
    if (!paleta || !quadro) return [];
    const maquinas = quadro.maquinas?.length ? quadro.maquinas.map((m) => ({ id: m.id, nome: m.nome, local: m.local, estado: m.estado })) : [{ id: LOCAL, nome: quadro.maquina || 'esta máquina', local: true, estado: 'ligada' }];
    return montarItens({ assuntos: quadro.assuntos, contas: quadro.contas, maquinas, atual });
  }, [paleta, quadro, atual]);

  /** O quadro precisa estar à vista (com tamanho) antes de o painel abrir o que foi pedido. */
  const noQuadro = (depois: () => void) => {
    irAoMapa();
    setTimeout(depois, 60);
  };
  /** O formulário é o do quadro: ele atende o pedido (paleta/pedidos.ts). Fora do Mapa, leva a ele com o formulário aberto. */
  const novoAssunto = (issue?: { repo: string; numero: number; titulo: string }) => {
    pedir({ tipo: 'novo-assunto', ...(issue ? { issue } : {}) });
    if (!noMapa) irAoMapa();
  };
  const executar = (acao: AcaoDaPaleta) => {
    switch (acao.tipo) {
      case 'aba':
        return irPara(acao.aba);
      case 'assunto':
        return abrirAssunto(acao.id);
      case 'maquina':
        setMaquina(acao.maquina);
        return irPara('quadro');
      case 'novo-assunto':
        return novoAssunto();
      case 'passar':
        pedir({ tipo: 'passar', id: acao.id });
        return noQuadro(() => setSelecionado(acao.id));
      case 'conta':
        return noQuadro(() => pedirConta(acao.id));
      case 'plano': {
        const titulo = quadro?.assuntos.find((a) => a.id === acao.id)?.titulo ?? 'o assunto';
        void api
          .configurarSessao(acao.id, { modo: 'plan' })
          .then(() => avisar(`Modo Planejar em "${titulo}": a próxima resposta vem como plano, sem editar nada. Para voltar, troque o modo no painel.`))
          .catch((e: Error) => avisar(`O modo não mudou: ${e.message}`, true))
          .finally(carregar);
        return;
      }
      case 'atualizar':
        // A tela Máquinas abre com a confirmação de "Atualizar" dessa máquina.
        pedir({ tipo: 'atualizar', maquina: acao.maquina });
        return irPara('maquinas');
      case 'sair':
        return void sair();
    }
  };
  const fecharPaleta = useCallback(() => setPaleta(false), []);
  const fecharAjuda = useCallback(() => setAjuda(false), []);

  const lendo = quadro && !quadro.varredura.concluida;
  const secao = secaoDe(tela);
  /** O número de cada item da barra lateral: o que pede a pessoa em âmbar, o resto em cinza. */
  const numeros: Partial<Record<IdTela, Numero>> = {
    espera: { n: esperaVoce, pede: true, dica: esperaVoce ? `${esperaVoce} esperando você` : undefined },
    assuntos: { n: visivel?.assuntos.length ?? null, pede: false, dica: visivel ? `${visivel.assuntos.length} assuntos à vista` : undefined },
    issues: { n: abertosNoGh, pede: false, dica: abertosNoGh ? `${abertosNoGh} abertos` : undefined },
  };
  // O item Máquinas: a versão nova e quem está fora do ar primeiro, senão as ligadas.
  const ligadas = quadro?.maquinas?.filter((m) => m.local || m.estado === 'ligada').length;
  const foraDoAr = quadro?.maquinas?.filter((m) => !m.local && m.estado !== 'ligada').length ?? 0;
  const subDasMaquinas = resumoDasMaquinas.novas ? 'versão nova' : foraDoAr ? `${foraDoAr} fora do ar` : ligadas ? (ligadas === 1 ? '1 ligada' : `${ligadas} ligadas`) : null;
  const subs: Partial<Record<IdTela, string>> = subDasMaquinas ? { maquinas: subDasMaquinas } : {};
  /** Uma tela: o cabeçalho (o título e a frase) e o conteúdo, que rola junto. `cheia`: o conteúdo ocupa o resto da altura. */
  const telaDe = (id: IdTela, conteudo: React.ReactNode, o: { acoes?: React.ReactNode; numero?: number | null; barra?: React.ReactNode; cheia?: boolean; enxuta?: boolean; compacta?: boolean } = {}) => (
    <section className={`view nv-tela${o.cheia ? ' cheia' : ''}${o.enxuta ? ' enxuta' : ''}${o.compacta ? ' compacta' : ''}`} id={`vista-${id}`} aria-labelledby={`titulo-${id}`} hidden={tela !== id} data-tela-vista={id}>
      <div className={o.cheia ? 'nv-tela-in' : 'nv-tela-in nv-rola'}>
        <CabecalhoDaTela tela={id} secao={secaoDe(id)} ir={ir} numero={o.numero} acoes={o.acoes} idTitulo={`titulo-${id}`} enxuto={o.enxuta}>
          {o.barra}
        </CabecalhoDaTela>
        {conteudo}
      </div>
    </section>
  );
  const vistaDoMapa = (
    <div className={selecionado ? 'view has-panel' : 'view'} id="vista-quadro" role="tabpanel" aria-labelledby="aba-quadro" hidden={!noMapa}>
      {/* Com outra tela à vista, o quadro e o painel ficam montados e não redesenham. */}
      <SoQuandoVisivel escondido={!noMapa}>
        {quadro && visivel ? (
          <Quadro quadro={visivel} selecionado={selecionado} aoSelecionar={setSelecionado} faixa={lugaresNaFaixa} foco={foco} avisar={avisar} avisarAcao={avisarAcao} aoPedirFilha={pedirFilha} aoPromover={pedirPromocao} recarregar={carregar} />
        ) : (
          erro ? (
            <div className="carga">
              <b>O servidor do Quadro não respondeu</b>
              <span>{erro}</span>
            </div>
          ) : (
            <EsqueletoDoMapa rotulo="Abrindo o quadro…" />
          )
        )}
        {selecionado && quadro && (
          <Painel id={selecionado} versao={versao} simular={quadro.simular} semTerminal={quadro.semTerminal === true} aoSelecionar={setSelecionado} avisar={avisar} avisarAcao={avisarAcao} recarregar={carregar} filhaPedida={filhaDe === selecionado} aoFecharFilha={() => setFilhaDe(null)} promocaoPedida={promocaoDe === selecionado} aoFecharPromocao={() => setPromocaoDe(null)} contaPedida={contaDe === selecionado} aoFecharConta={fecharPedidoDeConta} />
        )}
      </SoQuandoVisivel>
    </div>
  );
  /**
   * A faixa do topo de Assuntos, uma linha só: as vistas, o "i" com a frase da tela, o filtro de máquinas
   * (e o aviso de máquina fora do ar), a busca, os filtros e, à direita, "Novo assunto" e o menu "⋯". Os filtros valem
   * nas duas vistas (o Mapa e a Lista leem o mesmo quadro), e "Novo assunto" também (fora do Mapa, leva a ele com o
   * formulário aberto, como a paleta). A busca e o "⋯" (Reorganizar e Arquivo) são só do Mapa: o quadro os desenha nos
   * dois lugares abaixo, que somem na outra vista.
   */
  const barraDeAssuntos = (
    <div className="nv-barra nv-faixa">
      <div className="seg nv-vistas" role="tablist" aria-label="Vistas de Assuntos">
        {VISTAS.map((v) => {
          const aba = v.id === 'mapa' ? 'quadro' : v.id;
          return (
            <button key={v.id} role="tab" id={`aba-${aba}`} aria-controls={`vista-${aba}`} data-aba={aba} aria-selected={vista === v.id} onClick={() => ir({ tela: 'assuntos', vista: v.id })}>
              {v.nome}
              {v.id === 'mapa' && <span className="count">{visivel?.assuntos.length ?? ''}</span>}
            </button>
          );
        })}
      </div>
      <DicaDaTela tela="assuntos" />
      {quadro?.maquinas && (
        <div className="maqs">
          <FiltroDeMaquina maquinas={quadro.maquinas} filtro={maquina} aoFiltrar={setMaquina} />
          {foraDoAr > 0 && (
            <a
              className="fora"
              href={hashDe({ tela: 'maquinas' })}
              onClick={(e) => {
                e.preventDefault();
                ir({ tela: 'maquinas' });
              }}
            >
              {foraDoAr === 1 ? '1 máquina fora do ar' : `${foraDoAr} máquinas fora do ar`}
            </a>
          )}
        </div>
      )}
      {quadro && <span className="nv-sep" aria-hidden="true" />}
      <span className="nv-lugar" ref={setLugarDaBusca} hidden={!noMapa} />
      {quadro && <FiltrosDoQuadro ocultos={quadro.ocultos} filtros={filtros} aoFiltrar={setFiltros} />}
      {quadro && (
        <div className="tb tb-dir">
          <button
            className="btn sm pri"
            title={noMapa ? 'Criar um assunto (ou clique duas vezes no vazio do quadro)' : 'Criar um assunto: abre o formulário no Mapa'}
            onClick={() => novoAssunto()}
            data-novo-assunto
          >
            <Ic n="mais" t={13} />
            Novo assunto
          </button>
          <span className="nv-lugar" ref={setLugarDoMais} hidden={!noMapa} />
        </div>
      )}
    </div>
  );
  /** A primeira carga: sem o quadro ainda, cada tela mostra o esqueleto com a forma dela; se o
   *  servidor não respondeu, fica a mensagem de erro do topo, sem esqueleto que não acaba. */
  const esperandoQuadro = !quadro && !erro;
  const esqueletoDaTela = (id: IdTela, rotulo: string, forma: FormaDoEsqueleto, n = 4) =>
    esperandoQuadro && <Esqueleto rotulo={rotulo} forma={forma} n={n} className={`iw gut nv-conteudo${forma === 'cartoes' ? ' esq-grade' : ''}`} data-esq-tela={id} />;
  /**
   * O clique numa conversa em andamento (a faixa e a barra lateral): o caminho do Tab e da paleta. Com o mouse, o foco
   * vai para o campo de mensagem do assunto, como no Tab (dali a pessoa escreve, e o Tab seguinte vai para o outro
   * assunto); com o Enter, o foco fica na ficha, para quem está andando por elas com o teclado.
   */
  const abrirDoAndamento = (id: string, porPonteiro: boolean) => {
    const jaAberto = noMapa && selecionado === id;
    abrirAssunto(id);
    if (!porPonteiro) return;
    if (!jaAberto) return setFocoNoCampo({ id, em: Date.now() });
    const campo = document.querySelector<HTMLTextAreaElement>(`aside.panel[aria-label^="Assunto:"] ${CAMPO_DE_MENSAGEM}`);
    if (campo && !campo.disabled) campo.focus({ preventScroll: true });
  };
  const andamento: PropsDoAndamento = { itens: emAndamento, contas: quadro?.contas ?? [], aberto: painelAVista, aoAbrir: abrirDoAndamento };
  const sinoDica = esperaVoce ? `${esperaVoce} esperando você: abrir Espera você` : 'Nada esperando você: abrir Espera você';
  return (
    <>
      <header className="top gut">
        {/* Com a barra lateral escondida (⌘\), o caminho de volta fica à vista (na janela estreita a barra é a de baixo: sem botão). */}
        {barraEscondida && (
          <button className="ib nv-mostrar-barra" aria-label="Mostrar a barra lateral" title={`Mostrar a barra lateral (${ehMac() ? '⌘\\' : 'Ctrl+\\'})`} onClick={alternarBarra} data-mostrar-barra>
            <IcNav n="trilho" t={16} />
          </button>
        )}
        <a
          className="mark"
          href={hashDe(INICIO)}
          aria-label="Quadro de assuntos: início"
          onClick={(e) => {
            e.preventDefault();
            ir(INICIO);
          }}
        >
          <Logo t={20} />
          <span className="t">Quadro de assuntos</span>
        </a>
        {quadro?.simular && (
          <span className="selo" title="QUADRO_SIMULAR=1: nenhuma ação é executada de verdade">
            simulação
          </span>
        )}
        <Caminho lugar={lugar} ir={ir} />
        {lendo && (
          <span className="lendo" role="status">
            <i />
            Lendo as sessões: {quadro.varredura.lidos} de {quadro.varredura.total}
          </span>
        )}
        {erro && <span className="err" role="alert">Sem resposta do servidor: {erro}</span>}
        <div className="topdir">
          <button className="nv-busca" aria-label="Paleta de comandos" title={`Ir a qualquer lugar ou fazer uma ação (${ehMac() ? '⌘K' : 'Ctrl+K'})`} onClick={() => setPaleta(true)} data-abrir-paleta>
            <Ic n="busca" t={15} />
            <span className="t">Buscar ou ir para…</span>
            <kbd>{ehMac() ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
          <button className="ib nv-sino" aria-label={sinoDica} title={sinoDica} onClick={() => ir({ tela: 'espera' })} data-sino>
            <IcNav n="sino" t={18} />
            {esperaVoce ? <span className="nv-cnt pede">{esperaVoce}</span> : null}
          </button>
          <button className="ib" aria-label="Trocar entre tema claro e escuro" title="Tema claro ou escuro" onClick={trocarTema}>
            <Ic n="tema" t={16} />
          </button>
        </div>
      </header>

      {/* As conversas em andamento, numa linha (some sem nenhuma; na janela estreita não aparece: navegacao.css). */}
      <FaixaDeAndamento {...andamento} />

      <div className="nv-casca">
        {!barraEscondida && (
          <BarraLateral
            secoes={SECOES}
            atual={tela}
            ir={ir}
            hrefDe={(t) => hashDe(t === 'assuntos' ? { tela: t, vista: vistaGuardada() } : { tela: t })}
            numeros={numeros}
            subs={subs}
            andamento={andamento}
            trilho={trilho}
            fixa={alfinete}
            aoAlfinetar={alfinetar}
            rodape={
              <>
                <button className="ib" aria-label="Atalhos do teclado" aria-expanded={ajuda} title="Atalhos do teclado (?)" onClick={() => setAjuda((x) => !x)}>
                  <Ic n="teclado" t={16} />
                </button>
                <button className="ib" aria-label="Modo denso" aria-pressed={denso} title={denso ? 'Modo denso ligado: listas e cartões compactos (clique para o normal)' : 'Modo denso: listas e cartões mais compactos, em todas as telas'} onClick={() => setDenso((d) => !d)} data-denso-botao>
                  <Ic n="denso" t={16} />
                </button>
              </>
            }
          />
        )}
        <main>
          {telaDe(
            'espera',
            <div className="iw gut nv-conteudo">
              {quadro && esperando ? (
                <EsperaVoce quadro={quadro} itens={esperando} aoCriar={() => novoAssunto()} aoAbrir={abrirAssunto} avisar={avisar} avisarAcao={avisarAcao} recarregar={carregar} />
              ) : (
                esperandoQuadro && <Esqueleto rotulo="Lendo o que espera você…" forma="cartoes" n={3} data-esq-tela="espera" />
              )}
            </div>,
            { numero: esperaVoce, acoes: <BotaoAvisos avisar={avisar} /> },
          )}
          {telaDe(
            'assuntos',
            <div className="nv-palco">
              {vistaDoMapa}
              <div className="view" id="vista-lista" role="tabpanel" aria-labelledby="aba-lista" hidden={!(tela === 'assuntos' && vista === 'lista')}>
                {tela === 'assuntos' && vista === 'lista' && (visivel ? <ListaPorEstado quadro={visivel} aoAbrir={abrirNoQuadro} /> : esqueletoDaTela('assuntos', 'Lendo os assuntos…', 'lista', 6))}
              </div>
            </div>,
            { cheia: true, enxuta: true, compacta: painelNoMapa, barra: barraDeAssuntos },
          )}
          {telaDe(
            'issues',
            visitouIssues && (
              <Issues
                quadro={quadro}
                aoContar={setAbertosNoGh}
                semCabecalho
                aoVerRepo={(chave) => {
                  irAoMapa();
                  setFoco((f) => ({ chave, n: (f?.n ?? 0) + 1 }));
                }}
                aoAbrirAssunto={novoAssunto}
              />
            ),
          )}
          {telaDe(
            'maquinas',
            <div className="iw gut nv-conteudo">
              {quadro?.maquinas ? (
                <Maquinas maquinas={quadro.maquinas} filtro={maquina} aoFiltrar={setMaquina} avisar={avisar} avisarAcao={avisarAcao} recarregar={carregar} aoResumir={setResumoDasMaquinas} />
              ) : (
                esperandoQuadro && <Esqueleto rotulo="Lendo as máquinas…" forma="cartoes" n={2} className="esq-grade" data-esq-tela="maquinas" />
              )}
            </div>,
          )}
          {telaDe(
            'contas',
            !quadro || !maquinasDosCustos ? (
              esqueletoDaTela('contas', 'Lendo as contas e os custos…', 'tabela', 5)
            ) : (
              <div className="iw gut nv-conteudo">
                {/* Só leem com a tela aberta. */}
                <Contas contas={quadro.contas} visivel={tela === 'contas'} cabecalho="fora" />
                <Custos maquinas={maquinasDosCustos} visivel={tela === 'contas'} cabecalho="secao" />
              </div>
            ),
          )}

          {paleta && (
            <Paleta
              itens={itensDaPaleta}
              nota={quadro ? null : 'o quadro ainda não chegou'}
              aoFechar={fecharPaleta}
              aoEscolher={(i) => {
                setPaleta(false);
                executar(i.acao);
              }}
            />
          )}
          {ajuda && <AjudaDosAtalhos aba={destinoDaAjuda(lugar)} aoFechar={fecharAjuda} />}
          {gPendente && (
            <div className="g-dica" role="status">
              <kbd>G</kbd> e a letra da tela:{' '}
              {ABAS.map((a) => a.letra.toUpperCase()).join(', ')}{' '}
              (<kbd>?</kbd> mostra a lista)
            </div>
          )}

          {aviso && <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />}
          <Anuncio aviso={aviso} />
        </main>
      </div>
      <BarraDeBaixo secoes={SECOES} atual={secao.id} ir={ir} numeroDe={(s) => (s === 'agora' ? (esperaVoce ?? 0) : 0)} />
    </>
  );
}
