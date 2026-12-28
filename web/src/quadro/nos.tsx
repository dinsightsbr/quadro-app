// Os três desenhos do quadro: o cartão (assunto ou filha), a área do repositório e a linha pai e filha.

import { getBezierPath, Handle, Position, useViewportStore, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { corValida } from '../../../compartilhado/cores.ts';
import { Cores } from '../comum/Cores.tsx';
import { varsDaCor } from '../comum/formatos.ts';
import type { Assunto } from '../../../compartilhado/tipos.ts';
import { plural, soEsperaATarefa } from '../comum/formatos.ts';
import { LinhasDoPrecisa } from '../comum/Precisa.tsx';
import { TarefaEmSegundoPlano } from '../comum/Espera.tsx';
import '../estilo/estados.css';
import { textoDaEspera } from '../../../compartilhado/segundoPlano.ts';
import { Ic } from '../comum/icones.tsx';
import { LinkDeFora } from '../comum/LinkDeFora.tsx';
import { aoSoltarPonteiro } from './arraste.ts';
import { dividirZona, esperasNoCartao, estadoCurto, linhasDaZona, MAX_PRINCIPAL_DE_LONGE, textoDoCartao, type AvisoDoLimite } from './cartao.ts';
import { ciQueFalhou } from '../../../compartilhado/ci.ts';
import { soEsperaDeFora } from '../../../compartilhado/esperas.ts';
import { LinhaDasEsperas } from '../comum/Espera.tsx';
import { acordaveis, DICA_DE_ARMAR, pedidoDeArmar, ROTULO_ARMAR, textoDaArmada } from '../../../compartilhado/acordar.ts';
import '../estilo/acordar.css';
import { EloNoCartao, temEloOuMedida } from './EloNoCartao.tsx';
import type { Regiao } from './layout.ts';
import '../estilo/cartao.css';
import { ZOOM_DE_LONGE, ZOOM_DE_MUITO_LONGE } from './vista.ts';

export type DadosCartao = {
  assunto: Assunto;
  cor: string;
  sigla: string;
  conta: string;
  filha: boolean;
  selecionado: boolean;
  apagado: boolean;
  alvo: boolean;
  aoPedirFilha?: (id: string) => void;
  /** A pessoa escolheu uma cor (ou "sem cor") no cartão. */
  aoColorir?: (id: string, cor: Assunto['cor']) => void;
  /** "Promover a escrever" no cartão de uma filha de leitura: abre a confirmação no painel. */
  aoPromover?: (id: string) => void;
  /** O limite da conta (`avisoDoLimite`, em cartao.ts): o turno cortado, a janela que zerou ou a conta perto do fim dela. */
  limite?: AvisoDoLimite | null;
  /**
   * Acordar quando a espera termina: o botão da linha da espera arma a acordada daquela espera ou cancela a que está
   * armada. Quem manda é o clique da pessoa; o servidor confere tudo de novo.
   */
  aoAcordar?: (id: string, p: { tipo: 'ci' | 'revisao'; repo: string; numero: number } | { tipo: 'janela' } | { tipo: 'horario'; hora: string } | { cancelar: string }) => void;
};
export type NoCartao = Node<DadosCartao, 'assunto'>;
export type DadosRegiao = {
  regiao: Regiao;
  /** Cor que a pessoa deu ao fundo do grupo; null ou ausente: sem cor. */
  cor?: Assunto['cor'];
  /** A pessoa escolheu uma cor (ou "sem cor") no cabeçalho do grupo. Sem isto, o grupo não mostra o controle. */
  aoColorir?: (chave: string, cor: Assunto['cor']) => void;
};
export type NoDaRegiao = Node<DadosRegiao, 'regiao'>;
export type NoQuadro = NoCartao | NoDaRegiao;
export type ArestaFilha = Edge<{ cor: string; destaque: boolean; fluxo: boolean }, 'filha'>;

export const cssVar = (vars: Record<string, string | number>) => vars as CSSProperties;

/** O quadro está longe (zoom abaixo de 45%)? Só muda quando o zoom cruza o limite, não a cada passo dele. */
export const useDeLonge = () => useViewportStore((v) => v.transform[2] < ZOOM_DE_LONGE);
/**
 * O quadro está muito longe (zoom abaixo de 20%)? Também só muda ao cruzar o limite. Quem usa é o palco (`ModoDeLonge`,
 * em Quadro.tsx), que marca a classe: o bloco sem texto é só CSS, e nenhum cartão é refeito por isso.
 */
export const useDeMuitoLonge = () => useViewportStore((v) => v.transform[2] < ZOOM_DE_MUITO_LONGE);

/**
 * A paleta de cor de um cartão ou de um grupo: aberta ou fechada, o controle que a abre e a caixa dela.
 * Fecha com Esc (sem fechar o painel), com um clique fora dela e quando o quadro vai para longe.
 */
function usePaleta() {
  const [paleta, setPaleta] = useState(false);
  const controle = useRef<HTMLButtonElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  // De longe o CSS esconde o controle e a paleta, e o zoom muda sem clique nenhum (pinça, Ctrl + roda). A paleta
  // fecha junto: aberta sem ser vista, ela seguraria o Esc de fechar o painel e reapareceria ao aproximar.
  const longe = useDeLonge();
  useEffect(() => {
    if (longe) setPaleta(false);
  }, [longe]);
  useEffect(() => {
    if (!paleta) return;
    const fora = (e: Event) => {
      const alvo = e.target as globalThis.Node | null;
      if (!caixa.current?.contains(alvo) && !controle.current?.contains(alvo)) setPaleta(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setPaleta(false);
    };
    window.addEventListener('pointerdown', fora, true);
    window.addEventListener('keydown', tecla, true);
    return () => {
      window.removeEventListener('pointerdown', fora, true);
      window.removeEventListener('keydown', tecla, true);
    };
  }, [paleta]);
  return { paleta, setPaleta, controle, caixa };
}

export function CartaoAssunto({ data }: NodeProps<NoCartao>) {
  const { assunto: a, filha } = data;
  // A primeira linha é curta e sempre igual por estado ("Precisa de você", "Trabalhando", "Parada"): a frase inteira (o
  // motivo, "turno vivo", "a próxima mensagem retoma") fica na dica, e o motivo, na zona de baixo.
  const estado = estadoCurto(a);
  // A interrompida: o rótulo já diz "Interrompida", e embaixo continua a frase do "agora". Só a espera da tarefa em
  // segundo plano: os motivos não entram. Com a pergunta registrada e a tarefa viva, o motivo vem primeiro e a tarefa
  // continua na linha do agora.
  const soTarefa = soEsperaATarefa(a);
  const precisaNoCartao = soTarefa ? [] : (a.precisa?.filter((m) => m.tipo !== 'retomar') ?? []);
  const cor = corValida(a.cor);
  const { paleta, setPaleta, controle, caixa } = usePaleta();
  const longe = useDeLonge();
  // A filha mostra embaixo a branch dela; a de leitura, que está na pasta e na branch do pai, mostra que só lê.
  const rodapeDaFilha = filha && (a.leitura || Boolean(a.branch));
  const comElo = !filha && temEloOuMedida(a);
  // Uma coisa só quando o título repete o objetivo (cartao.ts): só o objetivo, só o título, ou os dois quando diferem.
  const texto = textoDoCartao(a, filha);
  // `pede`: o assunto só anda com a pessoa. O destaque âmbar se vê de perto, de longe e de muito longe (estados.css).
  const classes = ['node', filha ? 'child' : 'topic', !filha && `m-${texto.modo}`, rodapeDaFilha && 'comrodape', comElo && 'comelo', cor && 'cor', estado.pede && 'pede', data.selecionado && 'sel', data.apagado && 'dim', data.alvo && 'alvo']
    .filter(Boolean)
    .join(' ');
  const marca = (
    <span className={`st ${estado.classe}`} title={estado.dica}>
      <i />
      {estado.texto}
    </span>
  );
  const aprovacoes = a.aprovacoes > 0 && (
    <span className="apv" title={`${plural(a.aprovacoes, 'pedido de permissão espera', 'pedidos de permissão esperam')} você`}>
      <Ic n="alerta" t={11} />
      {a.aprovacoes}
    </span>
  );
  const mais = data.aoPedirFilha && (
    <button
      className="plus nodrag nopan"
      aria-label="Nova filha deste assunto"
      title="Puxe ou clique para criar uma filha"
      onPointerDown={(e) => {
        // Só o botão principal puxa: o direito abre o menu de contexto, que consome o `pointerup`.
        if (e.button !== 0) return;
        // Puxar o "+" e soltar, ou só clicar: nos dois casos nasce uma filha deste cartão.
        e.stopPropagation();
        aoSoltarPonteiro(() => data.aoPedirFilha?.(a.id));
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.detail === 0) data.aoPedirFilha?.(a.id); // teclado
      }}
    >
      <Ic n="mais" t={13} />
    </button>
  );
  // De longe o CSS (.longe) só mostra o estado e o texto principal: o cartão leve monta só isso, e não os ~30 elementos
  // escondidos. Com o Headless ligado são centenas de cartões à vista, e é aí que a montagem pesa.
  // O texto vai também na dica do cartão inteiro: de muito longe (.muito-longe) ele não é pintado.
  if (longe) {
    const principal = texto.principal.length > MAX_PRINCIPAL_DE_LONGE ? `${texto.principal.slice(0, MAX_PRINCIPAL_DE_LONGE - 1)}…` : texto.principal;
    return (
      <div className={classes} title={principal} style={cssVar({ '--c': data.cor, ...varsDaCor(cor) })}>
        <Handle type="target" position={Position.Left} isConnectable={false} />
        <div className="nh">
          {marca}
          {aprovacoes}
        </div>
        <div className="ntitle" title={principal}>
          {principal}
        </div>
        {mais}
        <Handle type="source" position={Position.Right} isConnectable={false} />
      </div>
    );
  }
  // A zona do "agora" tem um número fixo de linhas: primeiro o que a pessoa tem de responder (um motivo por linha, em
  // âmbar), e no que sobra a última frase da sessão. O que chega com a conversa troca o texto, nunca a altura. O que o
  // assunto espera de fora (o CI, a revisão, a janela) ganha uma linha da zona, em azul.
  const esperas = esperasNoCartao(a);
  const acordavel = acordaveis({ esperas, ...(a.acordar ? { acordar: a.acordar } : {}) })[0];
  const zona = dividirZona(linhasDaZona({ modo: texto.modo, filha, comElo, comRodape: Boolean(rodapeDaFilha) }), precisaNoCartao, { tem: esperas.length > 0, soEspera: soEsperaDeFora(a) });
  const linhasDaZonaToda = zona.motivos.length + zona.esperas + zona.agora;
  // O CI que falhou num PR do assunto: aparece na cabeça, em vermelho, e não vira "Precisa de você" sozinho.
  const ciRuim = ciQueFalhou(a.ci);
  return (
    <div className={classes} style={cssVar({ '--c': data.cor, ...varsDaCor(cor) })}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="nh">
        {marca}
        {/* Os avisos da cabeça, do mais para o menos importante: o que não cabe inteiro na linha some inteiro (app.css,
            .nchips), em vez de ficar cortado no meio ou de empurrar o estado e a conta. */}
        <span className="nchips">
          {aprovacoes}
          {ciRuim && (
            <LinkDeFora className="nci nodrag nopan" data-ci-falhou href={ciRuim.prs[0]!.url} title={`${ciRuim.texto}: os checks do commit da ponta falharam. Clique para abrir o PR.`} onClick={(e) => e.stopPropagation()}>
              {ciRuim.curto}
            </LinkDeFora>
          )}
          {data.limite && (
            <span className="nteto" title={data.limite.texto}>
              {data.limite.rotulo}
            </span>
          )}
          {a.arquivada && (
            // À vista pelo filtro "Arquivadas" ou porque ainda está rodando: a pessoa a arquivou no app do Claude.
            <span className="narq" title="Conversa arquivada no app do Claude">
              Arquivada
            </span>
          )}
        </span>
        {!filha && data.aoColorir && (
          // Pequeno e fora do arrasto (nodrag): o clique abre a paleta e não chega ao cartão.
          <button
            ref={controle}
            className="corbtn nodrag nopan"
            aria-label="Cor do assunto"
            aria-expanded={paleta}
            title="Cor do assunto"
            onClick={(e) => {
              e.stopPropagation();
              setPaleta((aberta) => !aberta);
            }}
          >
            <i />
          </button>
        )}
        <span className="av" title={`Conta ${data.conta}`}>
          {data.sigla}
        </span>
      </div>
      {filha ? (
        <div className="ntitle" title={texto.dica}>
          {texto.principal}
        </div>
      ) : texto.modo === 'objetivo' ? (
        // O título era só o começo do objetivo: fica o objetivo, sozinho, como o texto principal do cartão.
        <div className="nprinc ngoal">
          <span className="gl">
            <Ic n="alvo" t={11} />
            Objetivo
          </span>
          <div className="ntitle" title={texto.dica}>
            {texto.principal}
          </div>
        </div>
      ) : (
        // Título de verdade: sozinho quando não há objetivo fixado (sem a caixa vazia), ou em cima do objetivo.
        <div className="nprinc">
          <div className="ntitle" title={texto.dica}>
            {texto.titulo}
          </div>
          {texto.objetivo && (
            <div className="ngoal">
              <span className="gl">
                <Ic n="alvo" t={11} />
                Objetivo
              </span>
              <p title={texto.objetivo}>{texto.objetivo}</p>
            </div>
          )}
        </div>
      )}
      <div className={`nagora l${linhasDaZonaToda}`}>
        {zona.motivos.length > 0 && (
          // Precisa de você: o que a pessoa tem de responder, um motivo por linha, com o texto inteiro na dica.
          <p className="nnow nprecisa" title={zona.mais > 0 ? `E mais ${zona.mais}: abra o assunto para ver tudo o que espera você` : undefined}>
            <LinhasDoPrecisa precisa={zona.motivos} classe="" curto />
          </p>
        )}
        {zona.esperas > 0 && (
          <p className={acordavel && data.aoAcordar ? 'nnow nespera com-acorda' : 'nnow nespera'}>
            <LinhaDasEsperas esperas={esperas} curta={estado.classe === 'espera'} />
            {acordavel && data.aoAcordar && (
              // Arma (ou cancela) a acordada da primeira espera que se arma. Cabe na linha: a altura não muda.
              <button
                type="button"
                className="nacorda nodrag nopan"
                data-acordar-no-cartao={acordavel.armada ? 'armada' : 'livre'}
                aria-pressed={Boolean(acordavel.armada)}
                aria-label={acordavel.armada ? `Cancelar a acordada: ${acordavel.armada.alvo}` : `${ROTULO_ARMAR}: ${acordavel.espera.alvo}`}
                title={acordavel.armada ? `${textoDaArmada(acordavel.armada, a.acordar?.correcoesMax ?? 2)}. Clique para cancelar.` : `${ROTULO_ARMAR}: ${acordavel.espera.alvo}. ${DICA_DE_ARMAR}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  const p = acordavel.armada ? { cancelar: acordavel.chave } : pedidoDeArmar(acordavel.espera);
                  if (p) data.aoAcordar?.(a.id, p);
                }}
              >
                <Ic n="relogio" t={12} />
              </button>
            )}
          </p>
        )}
        {zona.agora > 0 && (
          <p className={`nnow c${zona.agora}`} title={a.segundoPlano ? `${textoDaEspera(a.segundoPlano)}. A sessão volta quando a tarefa terminar.` : a.agora || undefined}>
            {a.segundoPlano && !soTarefa && 'Em segundo plano: '}
            {a.segundoPlano ? <TarefaEmSegundoPlano sp={a.segundoPlano} /> : a.agora}
          </p>
        )}
      </div>
      {comElo && <EloNoCartao a={a} />}
      {rodapeDaFilha && (
        <div className="nfoot">
          {a.leitura ? (
            <>
              <span className="nle" title="Filha de leitura: roda na pasta do pai, sem as ferramentas de escrita">
                <Ic n="documento" t={12} />
                Só lê
              </span>
              {data.aoPromover && (
                // Fora do arrasto (nodrag): o clique pede a promoção e não chega ao cartão.
                <button
                  className="nprom nodrag nopan"
                  title="Ganha worktree e branch próprios e continua a mesma conversa lá. Abre a confirmação no painel."
                  onClick={(e) => {
                    e.stopPropagation();
                    data.aoPromover?.(a.id);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  <Ic n="ramo" t={11} />
                  Promover a escrever
                </button>
              )}
            </>
          ) : (
            <span className="nbr" title={a.branch ?? ''}>
              <Ic n="ramo" t={12} />
              <b>{a.branch}</b>
            </span>
          )}
        </div>
      )}
      {!filha && (
        // O rodapé, do mais para o menos importante: a branch (encolhe com reticências), a máquina, as filhas e os PRs.
        <div className="nfoot">
          {a.branch && (
            <span className="nbr" title={`Branch ${a.branch}`}>
              <Ic n="ramo" t={12} />
              <b>{a.branch}</b>
            </span>
          )}
          <span title={`Máquina ${a.maquina}`}>
            <Ic n="maquina" t={12} />
            {a.maquina}
          </span>
          {a.filhas.length > 0 && (
            <span title={plural(a.filhas.length, 'filha', 'filhas')}>
              <Ic n="camadas" t={12} />
              {plural(a.filhas.length, 'filha', 'filhas')}
            </span>
          )}
          {a.prs.total > 0 && (
            <span className="nprs" title={`${plural(a.prs.total, 'PR', 'PRs')}, ${a.prs.mergeados} já mergeados`}>
              <Ic n="pr" t={12} />
              {a.prs.mergeados}/{a.prs.total}
            </span>
          )}
        </div>
      )}
      {paleta && (
        <div ref={caixa} className="npal nodrag nopan" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <Cores
            valor={cor}
            aoEscolher={(nova) => {
              setPaleta(false);
              if (nova !== cor) data.aoColorir?.(a.id, nova);
            }}
          />
        </div>
      )}
      {mais}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

/** Largura da paleta com as nove amostras numa linha só (app.css: .amostra, .cores e .npal), sem escala. */
const LARGURA_DA_PALETA = 236;
/** Até quanto a paleta do grupo cresce com o rótulo: mais que isto e ela sai da faixa do cabeçalho, para baixo dos cartões. */
const ESCALA_MAX_DA_PALETA = 1.4;

export function NoRegiao({ data }: NodeProps<NoDaRegiao>) {
  const r = data.regiao;
  // O rótulo cresce quando o quadro está longe, para o nome do repositório continuar legível. Ele só depende do
  // zoom, e em passos de 5%: andar pelo quadro não refaz as áreas (com headless à vista elas são centenas).
  const k = useViewportStore((v) => Math.round(Math.min(3, Math.max(1, 0.8 / v.transform[2])) * 20) / 20);
  const longe = useViewportStore((v) => v.transform[2] < 0.4);
  const cor = corValida(data.cor);
  const { paleta, setPaleta, controle, caixa } = usePaleta();
  // A paleta fica na linha do rótulo, logo depois do controle (`fim` é onde ele acaba dentro do rótulo). Ela cresce
  // com o rótulo até onde cabe na faixa do cabeçalho e, num grupo estreito, recua para não sair da caixa dele.
  const [fim, setFim] = useState(0);
  const kp = Math.max(0.6, Math.min(k, ESCALA_MAX_DA_PALETA, (r.w - 24) / LARGURA_DA_PALETA));
  const esquerda = Math.max(12, Math.min(18 + (fim + 8) * k, r.w - 12 - LARGURA_DA_PALETA * kp));
  return (
    <div className={cor ? 'region cor' : 'region'} style={cssVar(varsDaCor(cor))}>
      <div className={longe ? 'rl longe' : 'rl'} style={cssVar({ '--k': k })}>
        <Ic n="ramo" t={13} />
        <b>{r.nome}</b>
        <small>
          {plural(r.assuntos, 'assunto', 'assuntos')}
          {r.filhas > 0 && ` · ${plural(r.filhas, 'filha', 'filhas')}`}
        </small>
        {data.aoColorir && (
          // O grupo não recebe ponteiro (o fundo arrasta o quadro): só este controle e a paleta recebem (app.css).
          <button
            ref={controle}
            className="corbtn nodrag nopan"
            aria-label="Cor do grupo"
            aria-expanded={paleta}
            title="Cor do grupo"
            onClick={(e) => {
              e.stopPropagation();
              setFim(e.currentTarget.offsetLeft + e.currentTarget.offsetWidth);
              setPaleta((aberta) => !aberta);
            }}
          >
            <i />
          </button>
        )}
      </div>
      {paleta && (
        <div ref={caixa} className="npal gpal nodrag nopan" style={cssVar({ '--k': kp, '--kl': k, left: esquerda })} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <Cores
            rotulo="Cor do grupo"
            valor={cor}
            aoEscolher={(nova) => {
              setPaleta(false);
              if (nova !== cor) data.aoColorir?.(r.chave, nova);
            }}
          />
        </div>
      )}
    </div>
  );
}

export function LinhaFilha({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, data }: EdgeProps<ArestaFilha>) {
  const [caminho] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  const classes = ['linha', data?.destaque && 'hl', data?.fluxo && 'flow'].filter(Boolean).join(' ');
  return (
    <g className={classes} style={cssVar({ '--c': data?.cor ?? 'var(--edge)' })}>
      <path d={caminho} />
      <circle cx={targetX} cy={targetY} r={3} />
    </g>
  );
}
