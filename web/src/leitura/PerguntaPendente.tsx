// A pergunta que espera resposta, no topo do assunto e em Espera você, com as opções em botões e o padrão em destaque.
// Responder manda a mensagem pela rota de sempre (`/mensagem`): nada é respondido sozinho.

import { useEffect, useState } from 'react';
import { respostaDaPergunta } from '../../../compartilhado/abasDaConversa.ts';
import { Ic } from '../comum/icones.tsx';
import { linhas, type PerguntaPendente as Pendente } from './leitura.ts';

type Props = {
  pendente: Pendente;
  /** Manda a resposta como mensagem. Sem isto (sessão aberta por fora, terminal vivo), os botões ficam desligados. */
  aoResponder?: (texto: string) => Promise<boolean>;
  /** Por que não dá para responder aqui (vai na dica dos botões desligados). */
  motivo?: string | null;
  /** "Responder outra coisa": leva o foco ao campo de mensagem. */
  aoOutra?: () => void;
  /** O nome lido da região, quando a mesma pergunta aparece em outro lugar da tela (a aba Decisões). */
  rotulo?: string;
};

const RECOMENDADA = /\((recomendad[oa]|recommended)\)/i;

/** A opção em destaque: a que se diz recomendada ou, sem nenhuma, a primeira (o Claude põe a dele primeiro). */
function opcaoPadrao(rotulos: string[]): number {
  const i = rotulos.findIndex((r) => RECOMENDADA.test(r));
  return i >= 0 ? i : 0;
}

/**
 * O que os botões de resposta têm em comum, na faixa de cima, na aba Decisões e na linha do fio: a resposta é uma
 * mensagem comum da pessoa, um pedido de cada vez, e sem `aoResponder` os botões ficam desligados, com o motivo na
 * dica.
 */
function useResposta(aoResponder: Props['aoResponder'], motivo: string | null | undefined) {
  const [ocupado, setOcupado] = useState(false);
  const desligado = !aoResponder || ocupado;
  const dica = aoResponder ? undefined : (motivo ?? 'Esta conversa não recebe mensagem pelo Quadro: responda no terminal.');
  const mandar = (texto: string) => {
    if (!aoResponder || !texto.trim()) return;
    setOcupado(true);
    void aoResponder(texto).finally(() => setOcupado(false));
  };
  return { desligado, dica, mandar };
}

/**
 * Os botões de uma pergunta registrada na linha do fio, para a pergunta que ainda espera a pessoa: o clique manda
 * "<título> → <opção>" pelo mesmo `aoResponder` da faixa de cima. O título e as opções são texto do modelo: aparecem
 * como texto. O nome do grupo é outro, para o leitor de tela não ler duas regiões iguais.
 */
export function OpcoesNoFio({ titulo, opcoes, padrao, aoResponder, motivo }: { titulo: string; opcoes: readonly string[]; padrao: number | null; aoResponder?: Props['aoResponder']; motivo?: string | null }) {
  const { desligado, dica, mandar } = useResposta(aoResponder, motivo);
  return (
    <span className="md-opcoes" role="group" aria-label={`Responder na conversa: ${titulo}`}>
      {opcoes.map((o, n) => (
        <button key={n} type="button" className={n === padrao ? 'btn sm pri' : 'btn sm'} disabled={desligado} title={dica ?? `Responde à sessão: ${respostaDaPergunta(titulo, o)}`} onClick={() => mandar(respostaDaPergunta(titulo, o))}>
          {o}
          {n === padrao && <small className="need-padrao">recomendada</small>}
        </button>
      ))}
    </span>
  );
}

export function PerguntaPendente({ pendente, aoResponder, motivo, aoOutra, rotulo }: Props) {
  const [escolhas, setEscolhas] = useState<Map<number, Set<number>>>(new Map());
  useEffect(() => {
    setEscolhas(new Map());
  }, [pendente.id]);
  const { desligado, dica, mandar } = useResposta(aoResponder, motivo);

  if (pendente.tipo === 'registro') {
    // A pergunta que a sessão registrou: com uma só, o clique já é a resposta ("<título> → <opção>"); com mais de uma,
    // a pessoa marca uma opção de cada e envia tudo numa mensagem (qualquer mensagem dela fecha todas).
    const registradas = pendente.perguntas;
    const umaSo = registradas.length === 1;
    const todas = registradas.every((_, q) => (escolhas.get(q)?.size ?? 0) > 0);
    const marcar = (q: number, o: number) => setEscolhas((m) => new Map(m).set(q, new Set([o])));
    const enviarTodas = () => mandar(registradas.map((p, q) => respostaDaPergunta(p.titulo, p.opcoes[[...(escolhas.get(q) ?? [])][0] ?? 0]!)).join('\n'));
    return (
      <div className="need" role="region" aria-label={rotulo ?? 'Decisão que espera você'}>
        {registradas.map((p, q) => (
          <div key={q} className="need-q">
            <p>
              <Ic n="alerta" t={13} />
              <span>
                <b>Precisa de você:</b> {p.titulo}
              </span>
            </p>
            {p.porque && <small className="need-porque">{p.porque}</small>}
            <div className="need-b" role="group" aria-label={`Opções de: ${p.titulo}`}>
              {p.opcoes.map((o, n) => {
                const marcada = escolhas.get(q)?.has(n) ?? false;
                return (
                  <button
                    key={n}
                    className={`btn sm${n === p.padrao ? ' pri' : ''}${marcada ? ' on' : ''}`}
                    aria-pressed={umaSo ? undefined : marcada}
                    disabled={desligado}
                    title={dica ?? (umaSo ? `Responde à sessão: ${respostaDaPergunta(p.titulo, o)}` : undefined)}
                    onClick={() => (umaSo ? mandar(respostaDaPergunta(p.titulo, o)) : marcar(q, n))}
                  >
                    {o}
                    {n === p.padrao && <small className="need-padrao">recomendada</small>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="need-b">
          {!umaSo && (
            <button className="btn sm pri" disabled={desligado || !todas} title={dica} onClick={enviarTodas}>
              Enviar respostas
            </button>
          )}
          {aoOutra && (
            <button className="btn sm" disabled={!aoResponder} title={dica} onClick={aoOutra}>
              Responder outra coisa
            </button>
          )}
        </div>
      </div>
    );
  }

  const perguntas = pendente.pergunta.perguntas;
  // Uma pergunta de escolha única: o clique já é a resposta. Com mais de uma, ou com várias escolhas, marca e envia.
  const direta = perguntas.length === 1 && !perguntas[0]!.varias;
  const alternar = (q: number, o: number, varias: boolean) =>
    setEscolhas((m) => {
      const novo = new Map(m);
      const atual = new Set(varias ? (m.get(q) ?? []) : []);
      if (atual.has(o)) atual.delete(o);
      else atual.add(o);
      novo.set(q, atual);
      return novo;
    });
  const completas = perguntas.every((_, q) => (escolhas.get(q)?.size ?? 0) > 0);
  const enviarEscolhas = () =>
    mandar(
      linhas(
        perguntas.map((p, q) => ({
          pergunta: p.titulo ?? p.texto,
          respostas: [...(escolhas.get(q) ?? [])].sort((a, b) => a - b).map((o) => p.opcoes[o]!.rotulo),
        })),
      ),
    );
  return (
    <div className="need" role="region" aria-label={rotulo ?? 'Pergunta que espera você'}>
      {perguntas.map((p, q) => {
        const padrao = opcaoPadrao(p.opcoes.map((o) => o.rotulo));
        return (
          <div key={q} className="need-q">
            <p>
              <Ic n="alerta" t={13} />
              <span>
                <b>{p.titulo ? `${p.titulo}:` : 'Precisa de você:'}</b> {p.texto}
              </span>
            </p>
            <div className="need-b" role={direta ? undefined : 'group'} aria-label={direta ? undefined : p.texto}>
              {p.opcoes.map((o, n) => {
                const marcada = escolhas.get(q)?.has(n) ?? false;
                return (
                  <button
                    key={n}
                    className={`btn sm${n === padrao ? ' pri' : ''}${marcada ? ' on' : ''}`}
                    aria-pressed={direta ? undefined : marcada}
                    disabled={desligado}
                    title={dica ?? o.descricao ?? undefined}
                    onClick={() => (direta ? mandar(o.rotulo) : alternar(q, n, p.varias))}
                  >
                    {o.rotulo}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      <div className="need-b">
        {!direta && (
          <button className="btn sm pri" disabled={desligado || !completas} title={dica} onClick={enviarEscolhas}>
            Enviar respostas
          </button>
        )}
        {aoOutra && (
          <button className="btn sm" disabled={!aoResponder} title={dica} onClick={aoOutra}>
            Responder outra coisa
          </button>
        )}
      </div>
    </div>
  );
}
