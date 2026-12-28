// O que roda em segundo plano: a faixa acima do campo de mensagem diz quantas tarefas a sessão tem em segundo plano
// (também no meio de um turno) e, com um clique, abre a lista: o que cada uma é, há quanto tempo roda e o andamento que
// o Claude Agent SDK informou. "Não precisa mais" pede ao Claude Code da sessão para parar aquela tarefa (o `stopTask`
// do SDK, pela rota de sempre, com a confirmação à vista); se ele não parar, sobra pedir à sessão, por uma mensagem
// comum da pessoa.
//
// O Quadro não lê processo nem arquivo de saída: o que aparece é o que a sessão disse. A descrição, o pedido e o
// andamento são texto do modelo: aparecem como texto, nunca viram comando nem instrução.

import { useEffect, useId, useState } from 'react';
import { haQuantoTempo, mensagemNaoPrecisaMais, quantasEmSegundoPlano, ROTULO_DO_TIPO, type SegundoPlano, type TarefaEmAndamento } from '../../../compartilhado/segundoPlano.ts';
import type { ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { Ic } from '../comum/icones.tsx';
import { useAgora } from '../comum/relogio.ts';
import '../estilo/retomar.css';

type Props = {
  id: string;
  /** As tarefas que a sessão viva informou; ausente: o Quadro daquela máquina é de versão anterior e só diz o resumo. */
  tarefas?: TarefaEmAndamento[];
  /** O resumo do cartão (a espera entre turnos): serve à máquina de versão anterior. */
  resumo?: SegundoPlano;
  /** O terminal conduz a conversa: nada é pedido à sessão por aqui. */
  bloqueio?: string | null;
  avisar: (texto: string, erro?: boolean) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  recarregar: () => void;
};

/** A tarefa que só o resumo do cartão conhece (servidor de versão anterior): sem id, não dá para parar pelo SDK. */
type Item = TarefaEmAndamento | (Omit<TarefaEmAndamento, 'id'> & { id: null });

export function itensDoSegundoPlano(tarefas: TarefaEmAndamento[] | undefined, resumo: SegundoPlano | undefined): Item[] {
  if (tarefas) return tarefas;
  return resumo ? [{ id: null, descricao: resumo.descricao, desde: resumo.desde, tipo: 'outro' }] : [];
}

function Tarefa({ id, t, agora, bloqueio, avisar, avisarAcao, recarregar }: { t: Item; agora: number } & Pick<Props, 'id' | 'bloqueio' | 'avisar' | 'avisarAcao' | 'recarregar'>) {
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  /** O SDK não parou (ou não dá para parar por ele): fica o pedido à sessão, por mensagem. */
  const [erro, setErro] = useState<string | null>(null);
  const [pedida, setPedida] = useState(false);
  const ha = haQuantoTempo(t.desde, agora);
  const andamento = [t.ferramenta ? `última ferramenta: ${t.ferramenta}` : '', t.usos ? `${t.usos} ${t.usos === 1 ? 'uso de ferramenta' : 'usos de ferramenta'}` : ''].filter(Boolean).join(' · ');
  const parar = () => {
    if (!t.id) return;
    setOcupado(true);
    setErro(null);
    api
      .pararTarefa(id, t.id)
      .then((r) => {
        if (r.ok) {
          avisarAcao(r);
          setConfirmando(false);
        } else setErro(r.mensagem);
      })
      .catch((e: Error) => setErro(`Não consegui pedir para parar a tarefa: ${e.message}`))
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };
  /**
   * O caminho de reserva: uma mensagem comum da pessoa, pela rota de mensagem, pedindo à sessão que encerre a tarefa.
   */
  const pedirASessao = () => {
    setOcupado(true);
    api
      .enviarMensagem(id, mensagemNaoPrecisaMais(t))
      .then((r) => {
        if (r.ok && !r.simulado) {
          setPedida(true);
          setErro(null);
          setConfirmando(false);
          avisar('Pedido mandado para o chat: a sessão encerra a tarefa.');
        } else avisarAcao(r);
      })
      .catch((e: Error) => setErro(e.message))
      .finally(() => {
        setOcupado(false);
        recarregar();
      });
  };
  const semSdk = t.id === null;
  return (
    <li className="sp-item">
      <div className="sp-cab">
        <span className="sp-tipo">{ROTULO_DO_TIPO[t.tipo]}</span>
        <b>{t.descricao}</b>
      </div>
      <div className="sp-meta">
        <span className="st run">
          <i />
          Rodando{ha ? ` ${ha}` : ''}
        </span>
        {andamento && <span>{andamento}</span>}
      </div>
      {t.resumo && <p className="sp-resumo">{t.resumo}</p>}
      {t.pedido && (
        <details className="sp-pedido">
          <summary>O que foi pedido</summary>
          <pre>{t.pedido}</pre>
        </details>
      )}
      {erro && (
        <p className="sp-erro" role="alert">
          {erro}
        </p>
      )}
      <div className="sp-acoes">
        {pedida ? (
          <span className="sp-nota">Pedido mandado à sessão.</span>
        ) : confirmando ? (
          <>
            <span className="sp-nota">{semSdk ? 'Pedir à sessão, por mensagem, que encerre esta tarefa?' : 'Parar esta tarefa? O Claude Code a encerra, e a sessão recebe o aviso.'}</span>
            {!semSdk && !erro && (
              <button type="button" className="btn sm pri" disabled={ocupado} onClick={parar}>
                Parar a tarefa
              </button>
            )}
            {(semSdk || erro) && (
              <button type="button" className="btn sm pri" disabled={ocupado || Boolean(bloqueio)} title={bloqueio ?? `Manda ao chat: “${mensagemNaoPrecisaMais(t)}”`} onClick={pedirASessao}>
                Pedir à sessão que encerre
              </button>
            )}
            <button type="button" className="btn sm" disabled={ocupado} onClick={() => (setConfirmando(false), setErro(null))}>
              Cancelar
            </button>
          </>
        ) : (
          <button type="button" className="btn sm" title="Não precisa mais desta tarefa: pede para parar (com confirmação)" onClick={() => setConfirmando(true)}>
            Não precisa mais
          </button>
        )}
      </div>
    </li>
  );
}

/** A faixa "N tarefas em segundo plano" e a lista que ela abre. Sem tarefa, nada aparece. */
export function EmSegundoPlano({ id, tarefas, resumo, bloqueio, avisar, avisarAcao, recarregar }: Props) {
  const itens = itensDoSegundoPlano(tarefas, resumo);
  const [aberta, setAberta] = useState(false);
  const idDaLista = useId();
  const agora = useAgora();
  useEffect(() => setAberta(false), [id]);
  // Com a lista aberta, o painel relê o assunto de tempos em tempos: o andamento que o SDK manda não vira evento.
  useEffect(() => {
    if (!aberta) return;
    const t = setInterval(recarregar, 5000);
    return () => clearInterval(t);
  }, [aberta, recarregar]);
  if (itens.length === 0) return null;
  const n = tarefas ? itens.length : (resumo?.n ?? itens.length);
  const primeira = itens[0]!;
  const ha = haQuantoTempo(primeira.desde, agora);
  return (
    <section className={aberta ? 'spl aberta' : 'spl'} aria-label="Tarefas em segundo plano" data-segundo-plano>
      <button type="button" className="spl-faixa" aria-expanded={aberta} aria-controls={aberta ? idDaLista : undefined} title={aberta ? 'Recolher a lista' : 'Ver o que está rodando em segundo plano'} onClick={() => setAberta(!aberta)}>
        <span className="st fundo">
          <i />
        </span>
        <b>{quantasEmSegundoPlano(n)}</b>
        <span className="spl-qual">
          {primeira.descricao}
          {n > 1 ? ` e mais ${n - 1}` : ''}
          {ha ? ` · ${ha}` : ''}
        </span>
        <Ic n="chev" t={13} />
      </button>
      {aberta && (
        <ul className="spl-lista" id={idDaLista}>
          {itens.map((t, i) => (
            <Tarefa key={t.id ?? `resumo-${i}`} id={id} t={t} agora={agora} bloqueio={bloqueio} avisar={avisar} avisarAcao={avisarAcao} recarregar={recarregar} />
          ))}
          {!tarefas && <li className="sp-nota">O Quadro daquela máquina é de uma versão anterior: mostra só a tarefa mais antiga, e parar é pedir à sessão.</li>}
          <li className="sp-nota">O Quadro mostra o que a sessão informou de cada tarefa; a saída dela fica com a sessão (pergunte no chat).</li>
        </ul>
      )}
    </section>
  );
}
