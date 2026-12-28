// "Retomar" a sessão interrompida: o Quadro reiniciou (ou a espera passou do teto, ou a sessão foi encerrada) e as tarefas
// em segundo plano que ela esperava morreram. O Quadro nunca retoma sozinho; o clique manda a mensagem fixa "Retome de
// onde parou." pela rota de sempre da mensagem (`api.enviarMensagem`, a mesma do compositor), e o servidor põe o "Aviso
// do Quadro: …" na frente e limpa o aviso. Serve à faixa do painel, acima do compositor, e a Espera você.

import { useEffect, useState } from 'react';
import { fraseDaInterrupcao, MENSAGEM_RETOMAR, pedeRetomar, type Interrompida } from '../../../compartilhado/interrompida.ts';
import { api } from '../api.ts';
import { ROTULO_INTERROMPIDA } from '../comum/formatos.ts';
import { Ic } from '../comum/icones.tsx';
import '../estilo/retomar.css';

/**
 * O clique do "Retomar" para o assunto `id` (o id global, `<maquina>:<id>` nas pareadas: o pedido vai pelo repasse).
 * `feito`: a mensagem foi; quem mostra some até a leitura seguinte. `erro`: a recusa ou a falha, para mostrar ali.
 */
export function useRetomar(id: string, chave: string, depois?: () => void) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState(false);
  useEffect(() => {
    setErro(null);
    setFeito(false);
  }, [id, chave]);
  const retomar = () => {
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    api
      .enviarMensagem(id, MENSAGEM_RETOMAR)
      .then((r) => {
        // A mensagem que não foi (simulação ou recusa) deixa o aviso como estava, e o motivo aparece ali.
        if (r.ok && !r.simulado) setFeito(true);
        else setErro(r.mensagem || 'A mensagem não foi.');
      })
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        setOcupado(false);
        depois?.();
      });
  };
  return { retomar, ocupado, erro, feito };
}

const maiuscula = (t: string) => (t ? `${t[0]!.toLocaleUpperCase('pt-BR')}${t.slice(1)}` : t);

/**
 * A faixa acima do compositor, com o aviso pendente: o motivo, as tarefas e "Retomar". Com o reinício ou o teto, em
 * âmbar (depende da pessoa); com o encerramento da pessoa, neutra. Some depois do clique que deu certo.
 */
export function FaixaRetomar({ id, interrompida, bloqueio, recarregar }: { id: string; interrompida: Interrompida; bloqueio?: string | null; recarregar: () => void }) {
  const { retomar, ocupado, erro, feito } = useRetomar(id, interrompida.em, recarregar);
  if (feito) return null;
  const pede = pedeRetomar(interrompida);
  return (
    <section className={pede ? 'retomar pede' : 'retomar'} data-retomar aria-label="Sessão interrompida">
      <span className="rt-ic" aria-hidden="true">
        <Ic n="alerta" t={16} />
      </span>
      <div className="rt-txt">
        <b>{pede ? ROTULO_INTERROMPIDA.texto : 'Parada com tarefas interrompidas'}</b>
        <span>
          <span className="rt-frase">{maiuscula(fraseDaInterrupcao(interrompida))}.</span>{' '}
          <span className="rt-mais">
            Nada acorda a sessão sozinho: “Retomar” manda “{MENSAGEM_RETOMAR}” com o aviso do Quadro na frente, e ela confere o que as tarefas deixaram (logs, PRs) antes de seguir.
          </span>
        </span>
        {erro && (
          <span className="rt-erro" role="alert">
            {erro}
          </span>
        )}
      </div>
      <button type="button" className="btn sm pri" disabled={ocupado || Boolean(bloqueio)} title={bloqueio ?? `Manda “${MENSAGEM_RETOMAR}” à sessão`} onClick={retomar}>
        Retomar
      </button>
    </section>
  );
}
