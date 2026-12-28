// A pergunta ao lado: perguntar algo sobre a conversa sem interromper a sessão. O servidor responde com uma bifurcação
// da sessão que só lê e não grava nada; aqui a pergunta e a resposta ficam num painel à parte, entre o fio e o
// compositor, em balões marcados "pergunta ao lado". Nada disso entra no fio, e fechar o painel joga as trocas fora.

import { useEffect, useRef, useState } from 'react';
import type { ResultadoAcao } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import { Ic } from '../comum/icones.tsx';
import { Falar } from '../leitura/Falar.tsx';
import { Markdown } from '../leitura/Markdown.tsx';
import { usd } from '../comum/numeros.ts';
import { trocaComErro, trocaRespondida, type TrocaAoLado } from './aoLado.ts';

type Props = {
  id: string;
  aoFechar: () => void;
  avisar: (texto: string, erro?: boolean) => void;
  avisarAcao: (r: ResultadoAcao) => void;
  /** Uma pergunta que já chega feita (o `/btw` do compositor): `n` muda a cada pedido. */
  pedido?: { texto: string; n: number } | null;
};

export function Balao({ t }: { t: TrocaAoLado }) {
  return (
    <div className={`bal-lado ${t.estado}`} data-troca={t.n}>
      <span className="bal-marca">Pergunta ao lado</span>
      <p className="bal-perg">{t.pergunta}</p>
      {t.estado === 'respondendo' && <p className="bal-esp">Respondendo… a sessão principal segue trabalhando.</p>}
      {t.resposta && (
        <div className="bal-resp">
          <Markdown texto={t.resposta} />
        </div>
      )}
      {t.nota && <p className="bal-nota">{t.nota}</p>}
      {t.estado === 'respondida' && <small className="bal-custo">{t.custoUsd === null ? 'custo desconhecido' : usd(t.custoUsd)} · no livro de custos como "pergunta ao lado"</small>}
    </div>
  );
}

export function PerguntaAoLado({ id, aoFechar, avisar, avisarAcao, pedido }: Props) {
  const [texto, setTexto] = useState('');
  const [trocas, setTrocas] = useState<TrocaAoLado[]>([]);
  const proximo = useRef(1);
  const campo = useRef<HTMLTextAreaElement | null>(null);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    campo.current?.focus();
    return () => {
      vivo.current = false;
    };
  }, []);

  const perguntar = (pergunta: string) => {
    const p = pergunta.trim();
    if (!p) return;
    const n = proximo.current++;
    setTrocas((ts) => [...ts, { n, pergunta: p, estado: 'respondendo', resposta: null, nota: null, custoUsd: null }]);
    const trocar = (fn: (t: TrocaAoLado) => TrocaAoLado) => vivo.current && setTrocas((ts) => ts.map((t) => (t.n === n ? fn(t) : t)));
    api
      .perguntarAoLado(id, p)
      .then((r) => {
        if (r.simulado) avisarAcao(r);
        trocar((t) => trocaRespondida(t, r));
      })
      .catch((e: Error) => {
        trocar((t) => trocaComErro(t, e.message));
        if (vivo.current) avisar(e.message, true);
      });
  };

  // O `/btw` do compositor chega como pedido: pergunta já, sem passar pelo campo.
  const ultimoPedido = useRef(0);
  useEffect(() => {
    if (!pedido || pedido.n === ultimoPedido.current) return;
    ultimoPedido.current = pedido.n;
    perguntar(pedido.texto);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido]);

  // Uma pergunta de cada vez por assunto (o servidor também recusa a segunda): a próxima vai depois da resposta.
  const esperando = trocas.some((t) => t.estado === 'respondendo');
  const enviar = () => {
    if (!texto.trim() || esperando) return;
    perguntar(texto);
    setTexto('');
  };

  return (
    <section className="ao-lado" data-ao-lado aria-label="Pergunta ao lado">
      <div className="ao-lado-cab">
        <b>Pergunta ao lado</b>
        <small>Com a memória da conversa. Não entra na conversa nem interrompe a sessão.</small>
        <span className="sp" />
        <button type="button" className="ib sm" aria-label="Fechar a pergunta ao lado" title="Fechar (as respostas daqui não ficam guardadas)" onClick={aoFechar}>
          <Ic n="x" />
        </button>
      </div>
      {trocas.length > 0 && (
        <div className="ao-lado-trocas" aria-live="polite">
          {trocas.map((t) => (
            <Balao key={t.n} t={t} />
          ))}
        </div>
      )}
      <textarea
        ref={campo}
        rows={1}
        value={texto}
        aria-label="Pergunta ao lado"
        placeholder="Pergunte sobre a conversa (Enter pergunta; Esc fecha)."
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            enviar();
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            aoFechar();
          }
        }}
      />
      <div className="cr">
        <small className="ao-lado-dica">{esperando ? 'Esperando a resposta; a próxima pergunta vai depois dela.' : 'Só lê: não muda arquivos e sai depois de responder.'}</small>
        <span className="sp" />
        <Falar texto={texto} aoMudar={setTexto} avisar={avisar} />
        <button type="button" className="btn sm pri" disabled={!texto.trim() || esperando} onClick={enviar}>
          Perguntar
        </button>
      </div>
    </section>
  );
}
