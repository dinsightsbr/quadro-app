// Rodapé do painel de uma sessão aberta pelo Quadro: o campo de mensagem, o estado exato da sessão
// e o botão de interromper o turno. E o formulário de "Nova filha", que serve a qualquer assunto.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ehEsforco, ESFORCOS_DO_QUADRO, ROTULO_ESFORCO } from '../../../compartilhado/esforcos.ts';
import type { ContaComUso, EstadoCartao, ModoPermissao, ResultadoAcao, ResultadoCriacao, SessaoQuadro } from '../../../compartilhado/tipos.ts';
import type { PedidoDeConfianca } from '../../../compartilhado/confianca.ts';
import { api, maquinaDoAssunto } from '../api.ts';
import { CaixaDeConfianca } from '../comum/CaixaDeConfianca.tsx';
import { guardarParada, useParada } from '../comum/confianca.ts';
import { plural, ROTULO_ESTADO, ROTULO_INTERROMPIDA, soRetomar } from '../comum/formatos.ts';
import { LinhasDoPrecisa } from '../comum/Precisa.tsx';
import type { MotivoDoDono } from '../../../compartilhado/precisa.ts';
import type { SegundoPlano } from '../../../compartilhado/segundoPlano.ts';
import { rotuloDoSegundoPlano } from '../comum/Espera.tsx';
import { Ic } from '../comum/icones.tsx';
import { BotaoFalar, DicaDaFala, useFala } from '../leitura/Falar.tsx';
import { arquivosDaColagem, BotaoAnexar, FichasDoCompositor, useAnexos, useSoltarNoPainel } from './Anexos.tsx';
import { perguntaDoBtw } from './aoLado.ts';
import { useRascunho } from './rascunho.ts';
import { DICA_MODO, DICA_MODO_NA_LEITURA, DICA_SEM_ESFORCO, dicaDoSeletorDeModelo, nomeDoPadrao, OpcoesDeEsforco, OpcoesDeModelo, OpcoesDeModo, ROTULO_MODO } from './Sessao.tsx';

type Avisos = { avisar: (texto: string, erro?: boolean) => void; avisarAcao: (r: ResultadoAcao) => void };

type PropsCompositor = {
  id: string;
  sessao: SessaoQuadro;
  estado: EstadoCartao;
  /** Por que precisa da pessoa (`Assunto.precisa`): um motivo por linha, acima do campo. */
  precisa?: MotivoDoDono[];
  /** A sessão espera tarefa em segundo plano (`Assunto.segundoPlano`): o estado diz isso, não "Trabalhando". */
  segundoPlano?: SegundoPlano;
  recarregar: () => void;
  /** O terminal conduz a conversa: o campo fica desligado, com este motivo na dica. */
  bloqueio?: string | null;
  /** "Voltar ao fio": encerra o terminal para o fio voltar a mandar mensagem. */
  aoVoltarAoFio?: () => void;
  /** A conta da sessão: o que a sonda diz dela desliga, com o motivo, o modelo que ela não tem (o Fable). */
  conta?: ContaComUso | null;
  /** "Perguntar ao lado": abre o painel da pergunta ao lado; com `pergunta` (o `/btw`), já pergunta. */
  aoPerguntarAoLado?: (pergunta?: string) => void;
  /** A mensagem saiu para a sessão (não o `/btw`): o painel recolhe os Detalhes, e o fio fica com a altura. */
  aoEnviar?: () => void;
  /**
   * Um texto que o painel põe no campo, como rascunho ("Continue de onde parou.", depois que o limite da conta volta).
   * Entra uma vez a cada `n` novo, e só com o campo vazio: o que já foi escrito nunca é trocado. Quem envia é a pessoa.
   */
  semente?: { texto: string; n: number } | null;
} & Avisos;

/** O nome curto do modelo em uso (`claude-opus-5-5` → `opus 5.5`), para a opção padrão do seletor ao lado do campo. */
export function modeloCurto(m: string | null): string | null {
  if (!m) return null;
  const x = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(m);
  return x ? `${x[1]} ${x[2]}.${x[3]}` : m.replace(/^claude-/, '');
}

/** Até onde o campo de mensagem cresce com o texto (px); daí em diante, rola. */
export const ALTURA_MAXIMA_DO_CAMPO = 240;

/**
 * O campo começa com uma linha e cresce com o texto até o teto; vazio (a mensagem saiu), volta ao tamanho. A altura vai
 * pelo CSSOM (`style.height`), que a CSP não barra. Sem layout (a altura do conteúdo vem 0), fica a do CSS.
 */
export function useCampoQueCresce(texto: string, maximo = ALTURA_MAXIMA_DO_CAMPO) {
  const campo = useRef<HTMLTextAreaElement>(null);
  const ajustar = useCallback(() => {
    const el = campo.current;
    if (!el) return;
    el.style.height = 'auto';
    // A caixa é `border-box`, e o `scrollHeight` não conta a borda.
    const borda = el.offsetHeight - el.clientHeight;
    el.style.height = el.scrollHeight > 0 ? `${Math.min(el.scrollHeight + borda, maximo)}px` : '';
  }, [maximo]);
  useLayoutEffect(ajustar, [texto, ajustar]);
  // A largura do campo muda a quebra das linhas: a alça do painel, o painel largo, o microfone ouvindo.
  useEffect(() => {
    const el = campo.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let largura: number | null = null;
    const vigia = new ResizeObserver((entradas) => {
      const agora = entradas[0]?.contentRect.width ?? null;
      if (agora === largura) return;
      largura = agora;
      ajustar();
    });
    vigia.observe(el);
    return () => vigia.disconnect();
  }, [ajustar]);
  return campo;
}

/** O nome do esforço que a sessão informou ("alto"); um nível que o Quadro não conhece aparece como veio. */
export const nomeDoEsforco = (e: string | null | undefined): string | null => (e ? (ehEsforco(e) ? ROTULO_ESFORCO[e] : e) : null);

/** Quando a escolha do esforço passa a valer, para a dica do seletor: é o que o Claude Agent SDK permite. */
export const DICA_ESFORCO =
  'O esforço de raciocínio da sessão. Vale a partir do próximo turno; a sessão parada retoma com ele. No padrão da conta, a sessão viva volta ao padrão do modelo, e o da configuração da conta vale a partir da próxima retomada.';

/**
 * Modelo, esforço e modo do próximo turno, lado a lado, ao lado do campo. Os três vão pela mesma rota
 * (`configurarSessao`), ficam gravados no assunto e valem a partir do próximo turno. `bloqueio`: o terminal conduz a
 * conversa, e os três ficam desligados com o motivo.
 */
function ModeloEsforcoModo({ id, sessao, conta, avisar, recarregar, bloqueio }: { id: string; sessao: SessaoQuadro; conta?: ContaComUso | null; avisar: Avisos['avisar']; recarregar: () => void; bloqueio?: string | null }) {
  const configurar = (c: Parameters<typeof api.configurarSessao>[1]) => void api.configurarSessao(id, c).catch((x: Error) => avisar(x.message, true)).finally(recarregar);
  const desligado = Boolean(bloqueio);
  const modelo = sessao.modelo ?? '';
  const emUso = modeloCurto(sessao.modeloEmUso);
  const padrao = nomeDoPadrao(sessao.modelos);
  // O esforço: `esforco` ausente é o Quadro de versão anterior (o de outra máquina), que só informa o que a sessão disse.
  const semEscolha = sessao.esforco === undefined;
  const esforco = sessao.esforco ?? '';
  const informado = nomeDoEsforco(sessao.esforcoEmUso);
  // O Claude Code rebaixa o nível que o modelo ou o limite da organização não têm: a dica diz o que valeu no último turno.
  const outroNivel = esforco && sessao.esforcoEmUso && sessao.esforcoEmUso !== esforco ? ` No último turno a sessão informou esforço ${informado}.` : '';
  return (
    <span className="modesf">
      <span className="sel">
        {/* A lista é a da conta do assunto, como o Claude Code dela respondeu (`sessao.modelos`); a dica diz de quando é. */}
        <select
          aria-label="Modelo da sessão"
          value={modelo}
          disabled={desligado}
          title={bloqueio ?? `O modelo do próximo turno. Vale a partir da próxima mensagem. ${dicaDoSeletorDeModelo(sessao.modelos)}`}
          onChange={(e) => configurar({ modelo: e.target.value || null })}
        >
          {/* Curto, para o seletor caber na linha: "Padrão · opus 5.5" (o que a sessão informou, ou o padrão que a lista da conta diz). */}
          <option value="">{emUso ? `Padrão · ${emUso}` : padrao ? `Padrão · ${padrao}` : 'Padrão da conta'}</option>
          <OpcoesDeModelo uso={conta?.uso} atual={modelo} modelos={sessao.modelos} vistos={sessao.modelosVistos} />
        </select>
      </span>
      <span className="sel">
        {semEscolha ? (
          <select aria-label="Esforço da sessão" value="" disabled title={bloqueio ?? DICA_SEM_ESFORCO} onChange={() => {}}>
            <option value="">{informado ? `Esforço ${informado}` : 'Esforço padrão'}</option>
          </select>
        ) : (
          <select aria-label="Esforço da sessão" value={esforco} disabled={desligado} title={bloqueio ?? `${DICA_ESFORCO}${outroNivel}`} onChange={(e) => configurar({ esforco: ehEsforco(e.target.value) ? e.target.value : null })}>
            {/* No padrão, o que a sessão informou ("Padrão · alto"); com um nível escolhido, o informado é o dele, não o da conta. */}
            <option value="">{!esforco && informado ? `Padrão · ${informado}` : 'Esforço padrão'}</option>
            <OpcoesDeEsforco lista={ESFORCOS_DO_QUADRO} comNome />
          </select>
        )}
      </span>
      <span className="sel">
        <select
          aria-label="Modo da sessão"
          value={sessao.modo}
          disabled={desligado}
          title={bloqueio ?? `${ROTULO_MODO[sessao.modo]}: ${DICA_MODO[sessao.modo]}${sessao.leitura ? ` ${DICA_MODO_NA_LEITURA}` : ''}`}
          onChange={(e) => configurar({ modo: e.target.value as ModoPermissao })}
        >
          <OpcoesDeModo leitura={sessao.leitura} />
        </select>
      </span>
    </span>
  );
}

export function Compositor({ id, sessao, estado, precisa, segundoPlano, avisar, avisarAcao, recarregar, bloqueio, aoVoltarAoFio, aoPerguntarAoLado, aoEnviar, conta, semente }: PropsCompositor) {
  // O rascunho do assunto (rascunho.ts): cada mudança, digitada ou ditada, fica guardada no navegador na hora, e volta
  // quando o campo é montado de novo (a página recarregou, o painel fechou e abriu, a pessoa foi a outro assunto e
  // voltou).
  const [texto, setTexto, limparTexto, guardado] = useRascunho(id);
  // A semente do painel entra como rascunho, uma vez por `n`, e só com o campo vazio.
  const sementeVista = useRef(semente?.n ?? 0);
  const textoAgora = useRef(texto);
  textoAgora.current = texto;
  useEffect(() => {
    if (!semente || semente.n === sementeVista.current) return;
    sementeVista.current = semente.n;
    if (!textoAgora.current.trim()) setTexto(semente.texto);
  }, [semente, setTexto]);
  const [ocupado, setOcupado] = useState(false);
  const campo = useCampoQueCresce(texto);
  const fala = useFala({ texto, aoMudar: setTexto, avisar, desligado: Boolean(bloqueio) || ocupado });
  // Os anexos da próxima mensagem: o clipe, arrastar para o painel e colar; as fichas ficam acima do campo.
  const anexos = useAnexos({ id, bloqueio });
  useSoltarNoPainel(campo, anexos);
  // Trocar de assunto para de ouvir: o que se fala num assunto não cai no campo do outro. O campo passa a mostrar o
  // rascunho do assunto novo (o `useRascunho` troca na mesma renderização), e o do anterior fica guardado.
  const cancelarFala = fala.cancelar;
  useEffect(() => {
    cancelarFala();
  }, [id, cancelarFala]);
  const falha = (e: Error) => avisar(e.message, true);
  // Dá para enviar só anexos, sem texto; com um arquivo ainda subindo, a mensagem espera.
  const temOQueEnviar = Boolean(texto.trim()) || anexos.prontos.length > 0;
  const enviar = () => {
    const t = texto.trim();
    if ((!t && anexos.prontos.length === 0) || ocupado || anexos.enviando) return;
    // Enviar para de ouvir: o que chegasse depois cairia no campo já vazio.
    fala.cancelar();
    // `/btw <pergunta>` (como no Claude Code) vai como pergunta ao lado: não entra no fio nem interrompe a sessão.
    const aoLado = aoPerguntarAoLado ? perguntaDoBtw(t) : null;
    if (aoLado !== null) {
      aoPerguntarAoLado!(aoLado || undefined);
      limparTexto();
      return;
    }
    if (bloqueio) return;
    aoEnviar?.();
    setOcupado(true);
    api
      .enviarMensagem(id, t, anexos.prontos)
      .then((r) => {
        // Mensagem que não foi (simulação ou recusa) fica no campo, com os anexos, e o aviso diz por quê.
        // Só a mensagem que saiu de verdade apaga o rascunho guardado.
        if (r.ok && !r.simulado) {
          limparTexto();
          anexos.limpar();
        } else if (!r.confianca) avisarAcao(r);
      })
      .catch(falha)
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };
  // A mensagem que parou em "Você confia nesta pasta?", do campo ou de um botão da conversa: a resposta a manda de novo.
  const parada = useParada(id);
  const mandarParada = (semProjeto: boolean) => {
    if (!parada) return;
    setOcupado(true);
    api
      .enviarMensagem(id, parada.texto, parada.anexos, semProjeto)
      .then((r) => {
        if (r.confianca) return;
        guardarParada(null);
        if (!r.ok || r.simulado) return avisarAcao(r);
        if (parada.texto === textoAgora.current.trim()) {
          limparTexto();
          anexos.limpar();
        }
      })
      .catch(falha)
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };
  // A interrompida: a faixa acima diz o motivo e tem o "Retomar"; aqui fica só o estado. O limite da conta também: a
  // faixa dele, acima, diz a frase e tem os botões. O aviso de que o Quadro não acordou a sessão também tem a faixa
  // dele.
  const linhas = precisa?.filter((m) => m.tipo !== 'retomar' && m.tipo !== 'limite' && m.tipo !== 'acordar');
  // A pergunta registrada com tarefa em segundo plano viva: "Precisa de você" vale por cima da espera.
  const rotulo = segundoPlano && estado !== 'esperando' ? rotuloDoSegundoPlano(segundoPlano) : estado === 'esperando' && soRetomar(precisa, sessao.aprovacoes) ? ROTULO_INTERROMPIDA : ROTULO_ESTADO[estado];
  const textoDoEstado = `${rotulo.texto}${sessao.aprovacoes > 0 ? ` · ${plural(sessao.aprovacoes, 'aprovação pendente', 'aprovações pendentes')}` : ''}`;
  return (
    <>
      {/* Fora do bloco do campo: os botões dele ficam presos no canto de cima. */}
      {parada && (
        <CaixaDeConfianca
          faixa
          pedido={parada.pedido}
          maquina={maquinaDoAssunto(id)}
          ocupado={ocupado}
          aoConfiar={() => mandarParada(false)}
          aoAbrirSem={() => mandarParada(true)}
          aoCancelar={() => guardarParada(null)}
          aoMudar={(pedido) => guardarParada({ ...parada, pedido })}
          avisar={avisar}
        />
      )}
      <div className="comp">
        {/* As fichas dos anexos, acima do campo: a miniatura ou o ícone, o nome, o tamanho e o X; o erro fica na ficha. */}
        <FichasDoCompositor id={id} anexos={anexos} />
        <textarea
          ref={campo}
          rows={1}
          value={texto}
          aria-label="Mensagem para a sessão"
          disabled={Boolean(bloqueio)}
          title={bloqueio ?? 'Enter envia; Shift + Enter quebra a linha.'}
          placeholder={bloqueio ? 'O terminal está conduzindo esta conversa: escreva por ele.' : sessao.viva ? 'Escreva para a sessão. Enter envia.' : 'A sessão está parada: a próxima mensagem a retoma.'}
          onChange={(e) => {
            setTexto(e.target.value);
            fala.reancorar(e.target.value);
          }}
          onPaste={(e) => {
            // Colar (⌘V) uma imagem ou um arquivo anexa; colar texto continua sendo texto.
            const arquivos = arquivosDaColagem(e.clipboardData);
            if (arquivos.length === 0) return;
            e.preventDefault();
            anexos.adicionar(arquivos);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              enviar();
            }
          }}
        />
        {/* O rascunho está guardado neste navegador: uma marca mínima na borda de baixo do campo, sem tomar altura. */}
        {texto !== '' && guardado && (
          <span className="rasc" role="status" title="Rascunho guardado neste navegador: fica aqui até você enviar ou apagar, mesmo que troque de conversa, feche o painel ou recarregue a página.">
            <span>
              <Ic n="check" t={10} />
              Rascunho guardado
            </span>
          </span>
        )}
        {/* No canto do campo, o clipe, o microfone e, à direita deles, a pergunta ao lado: fora do fluxo, não tomam altura do fio. */}
        <BotaoAnexar anexos={anexos} desligado={ocupado} />
        <BotaoFalar fala={fala} />
        {aoPerguntarAoLado && (
          <button
            type="button"
            className="ib sm ao-lado-btn"
            aria-label="Perguntar ao lado"
            title="Perguntar ao lado: pergunte sobre a conversa sem interromper a sessão; a resposta fica ao lado do fio, fora dele (tecla B, ou /btw no campo)"
            onClick={() => aoPerguntarAoLado()}
          >
            <Ic n="aoLado" t={15} />
          </button>
        )}
        <DicaDaFala fala={fala} />
        {estado === 'esperando' && <LinhasDoPrecisa precisa={linhas} classe="precisa comp-precisa" />}
        <div className="cr">
          {/* O estado da sessão: a bolinha colorida e o texto. Com os três seletores, o texto só fica à vista onde cabe (o
              painel largo e a tela cheia; `leitura.css`); na dica e no nome lido ele está sempre. */}
          <span className={`st ${rotulo.classe}`} role="img" aria-label={`Estado da sessão: ${textoDoEstado}`} title={textoDoEstado}>
            <i />
            <span className="st-t">{textoDoEstado}</span>
          </span>
          <ModeloEsforcoModo id={id} sessao={sessao} conta={conta} avisar={avisar} recarregar={recarregar} bloqueio={bloqueio} />
          <span className="sp" />
          {sessao.emTurno && (
            // No painel lateral fica só o ícone (`leitura.css`), para os três seletores caberem; o nome continua lido e na dica.
            <button className="btn sm interromper" aria-label="Interromper" title="Interromper o turno em andamento" onClick={() => void api.interromper(id).catch(falha).finally(recarregar)}>
              <Ic n="parar" t={14} />
              <span className="bt-t">Interromper</span>
            </button>
          )}
          {bloqueio && aoVoltarAoFio && (
            <button className="btn sm" title="Encerra o claude do terminal; a próxima mensagem do fio retoma a conversa" onClick={aoVoltarAoFio}>
              Voltar ao fio
            </button>
          )}
          <button className="btn sm pri" disabled={!temOQueEnviar || ocupado || anexos.enviando || Boolean(bloqueio)} title={bloqueio ?? (anexos.enviando ? 'Espere os anexos terminarem de subir.' : undefined)} onClick={enviar}>
            Enviar
          </button>
        </div>
      </div>
    </>
  );
}

/** "Nova filha": bifurca a sessão deste assunto. Marcando "vai escrever", ela ganha worktree e branch próprios. */
export function NovaFilha({ id, aoSair, aoCriar, avisar }: { id: string; aoSair: () => void; aoCriar: (r: ResultadoCriacao) => void; avisar: Avisos['avisar'] }) {
  // O foco da filha também é rascunho: fica guardado por assunto até a filha ser criada.
  const [mensagem, setMensagem, limparMensagem] = useRascunho(`filha:${id}`);
  const [escreve, setEscreve] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  /** A filha que escreve ganha worktree, e isso pede a confiança no repositório. */
  const [pergunta, setPergunta] = useState<PedidoDeConfianca | null>(null);
  useEffect(() => setPergunta(null), [id, escreve]);
  const criar = () => {
    if (!mensagem.trim() || ocupado) return;
    setOcupado(true);
    api
      .criarFilha(id, { mensagem: mensagem.trim(), escreve })
      .then((r) => {
        setPergunta(r.confianca ?? null);
        if (r.confianca) return;
        if (r.ok && !r.simulado) limparMensagem();
        aoCriar(r);
      })
      .catch((e: Error) => avisar(e.message, true))
      .finally(() => setOcupado(false));
  };
  return (
    <div className="comp filha">
      {pergunta && <CaixaDeConfianca pedido={pergunta} maquina={maquinaDoAssunto(id)} ocupado={ocupado} aoConfiar={criar} aoAbrirSem={() => {}} aoCancelar={() => setPergunta(null)} aoMudar={setPergunta} avisar={avisar} />}
      <textarea
        rows={2}
        autoFocus
        value={mensagem}
        aria-label="Foco da filha"
        placeholder="Qual é o foco desta filha? Ela herda o objetivo e a conversa até aqui."
        onChange={(e) => setMensagem(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            aoSair();
          }
        }}
      />
      <div className="cr">
        <label className="chk" title="Sem marcar, a filha roda na pasta do pai só para leitura: sem as ferramentas de escrita">
          <input type="checkbox" checked={escreve} onChange={(e) => setEscreve(e.target.checked)} />
          vai escrever (worktree e branch próprios)
        </label>
        <span className="sp" />
        <button className="btn sm" onClick={aoSair}>
          Cancelar
        </button>
        <button className="btn sm pri" disabled={!mensagem.trim() || ocupado} onClick={criar}>
          Criar filha
        </button>
      </div>
    </div>
  );
}
