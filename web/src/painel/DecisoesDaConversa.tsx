// A aba Decisões da conversa, em três grupos: o que espera a pessoa, o que o Claude decidiu sozinho (só o que a sessão
// registrou, no formato fixo de `compartilhado/abasDaConversa.ts`) e o que a pessoa decidiu (respostas a perguntas com
// opções e pedidos de permissão já decididos).
//
// Mudar uma decisão nunca manda nada sozinho: clicar em outra opção só prepara a mudança ("Mudança pronta: … → …"), e
// "Mandar para o chat" envia uma mensagem da pessoa pela rota de mensagem de sempre. Pedido de permissão decidido é só
// histórico; o pendente é aprovado na conversa, onde o pedido aparece inteiro.

import { useEffect, useState, type ReactNode } from 'react';
import type { AbasDaConversa, DecisaoDaConversa } from '../../../compartilhado/abasDaConversa.ts';
import { dataCurta } from '../comum/formatos.ts';
import { PerguntaPendente } from '../leitura/PerguntaPendente.tsx';
import { mensagemDeMudanca, type Pendente } from './abas.ts';

type Props = {
  /** O id do assunto: as mudanças preparadas não passam de um assunto para outro. */
  id: string;
  /** null: ainda lendo. */
  abas: AbasDaConversa | null;
  erro: string | null;
  pendentes: Pendente[];
  agora: number;
  /** Responder à pergunta pendente (a mesma resposta da faixa de cima). */
  aoResponder?: (texto: string) => Promise<boolean>;
  /**
   * Manda uma mensagem da pessoa à sessão. Sem isto (conversa aberta por fora, terminal vivo), os botões de mandar
   * ficam desligados, com `motivo`.
   */
  aoMandar?: (texto: string) => Promise<boolean>;
  motivo: string | null;
  /** Leva o foco ao campo de mensagem. */
  aoIrAoCampo?: () => void;
  /** Volta à aba Conversa (onde o pedido de permissão aparece inteiro). */
  aoVerNaConversa: () => void;
};

function Grupo({ titulo, n, children }: { titulo: string; n: number; children: ReactNode }) {
  return (
    <section className="cdec-g" aria-label={titulo}>
      <h5>
        {titulo} <span>{n}</span>
      </h5>
      {children}
    </section>
  );
}

function Cartao({ d, agora, automatica, mudanca, ocupado, aoEscolher, aoDesfazer, aoMandar, motivo }: { d: DecisaoDaConversa; agora: number; automatica: boolean; mudanca: number | undefined; ocupado: boolean; aoEscolher: (opcao: number) => void; aoDesfazer: () => void; aoMandar?: () => void; motivo: string | null }) {
  const marcada = mudanca ?? d.escolhida;
  return (
    <article className="cdec" data-decisao={d.origem} aria-label={d.titulo}>
      <div className="cdec-t">
        <b>{d.titulo}</b>
        {automatica && <em className="cdec-auto">automático</em>}
        {d.mudancas ? <em className="cdec-mud">mudou {d.mudancas === 1 ? '1 vez' : `${d.mudancas} vezes`}</em> : null}
        {d.em && <small>{dataCurta(d.em, agora)}</small>}
      </div>
      {d.porque && <p>{d.porque}</p>}
      {d.resposta && (
        <p className="cdec-resp">
          <span>Você respondeu:</span> {d.resposta}
        </p>
      )}
      {d.opcoes.length > 0 && (
        <div className="cdec-o" role="group" aria-label={`Opções de: ${d.titulo}`}>
          {d.opcoes.map((o, i) =>
            d.mutavel ? (
              <button
                key={i}
                type="button"
                className={i === marcada ? 'btn sm pri' : 'btn sm'}
                aria-pressed={i === marcada}
                disabled={ocupado}
                title={i === d.escolhida ? (mudanca === undefined ? 'A opção que vale hoje' : 'Voltar à opção que vale hoje') : 'Preparar a mudança para esta opção (nada é mandado ainda)'}
                onClick={() => (i === d.escolhida ? aoDesfazer() : aoEscolher(i))}
              >
                {o}
              </button>
            ) : (
              // Pedido de permissão já decidido: só histórico, sem botão.
              <span key={i} className={i === d.escolhida ? 'cdec-fixa on' : 'cdec-fixa'}>
                {o}
                {i === d.escolhida && <span className="sr"> (a sua resposta)</span>}
              </span>
            ),
          )}
        </div>
      )}
      {mudanca !== undefined && (
        <div className="cdec-mudou" role="status">
          <span>
            Mudança pronta: {d.titulo} → <b>{d.opcoes[mudanca]}</b>
          </span>
          <span className="cdec-mb">
            <button type="button" className="btn sm pri" disabled={!aoMandar || ocupado} title={aoMandar ? 'Manda à sessão uma mensagem sua pedindo esta mudança' : (motivo ?? undefined)} onClick={aoMandar}>
              Mandar para o chat
            </button>
            <button type="button" className="btn sm" disabled={ocupado} onClick={aoDesfazer}>
              Desfazer
            </button>
          </span>
        </div>
      )}
    </article>
  );
}

export function DecisoesDaConversa({ id, abas, erro, pendentes, agora, aoResponder, aoMandar, motivo, aoIrAoCampo, aoVerNaConversa }: Props) {
  /** As mudanças preparadas e ainda não mandadas: a decisão e a opção nova. Somem ao trocar de assunto. */
  const [mudancas, setMudancas] = useState<Map<string, number>>(new Map());
  const [ocupado, setOcupado] = useState<string | null>(null);
  useEffect(() => {
    setMudancas(new Map());
    setOcupado(null);
  }, [id]);
  const preparar = (d: DecisaoDaConversa, opcao: number | null) =>
    setMudancas((m) => {
      const novo = new Map(m);
      if (opcao === null) novo.delete(d.id);
      else novo.set(d.id, opcao);
      return novo;
    });
  const mandar = (d: DecisaoDaConversa) => {
    const opcao = mudancas.get(d.id);
    if (opcao === undefined || !aoMandar) return;
    setOcupado(d.id);
    void aoMandar(mensagemDeMudanca(d, opcao))
      .then((foi) => foi && preparar(d, null))
      .finally(() => setOcupado(null));
  };
  const cartao = (d: DecisaoDaConversa, automatica: boolean) => {
    // A decisão mudou no servidor para a opção que estava preparada: a mudança já aconteceu.
    const preparada = mudancas.get(d.id);
    const mudanca = preparada !== undefined && preparada !== d.escolhida && preparada < d.opcoes.length ? preparada : undefined;
    return <Cartao key={d.id} d={d} agora={agora} automatica={automatica} mudanca={mudanca} ocupado={ocupado === d.id} aoEscolher={(o) => preparar(d, o)} aoDesfazer={() => preparar(d, null)} aoMandar={aoMandar ? () => mandar(d) : undefined} motivo={motivo} />;
  };

  return (
    <div className="aba-pane decisoes">
      <Grupo titulo="Esperando você" n={pendentes.length}>
        {pendentes.length === 0 && <p className="aba-vazio">Nada espera você nesta conversa.</p>}
        {pendentes.map((p) =>
          p.tipo === 'pergunta' ? (
            <div key={p.id} className="cdec espera" data-decisao="pendente">
              <PerguntaPendente pendente={p.pendente} aoResponder={aoResponder} motivo={motivo} aoOutra={aoIrAoCampo} rotulo="Pergunta que espera você, na aba Decisões" />
            </div>
          ) : p.tipo === 'texto' ? (
            <article key={p.id} className="cdec espera" data-decisao="pendente" aria-label={p.texto}>
              <div className="cdec-t">
                <b>{p.texto}</b>
              </div>
              <p>A sessão perguntou em texto, sem opções: a resposta vai pelo campo de mensagem.</p>
              <div className="cdec-o">
                <button type="button" className="btn sm pri" disabled={!aoIrAoCampo} title={aoIrAoCampo ? undefined : (motivo ?? undefined)} onClick={aoIrAoCampo}>
                  Responder no campo
                </button>
              </div>
            </article>
          ) : (
            <article key={p.id} className="cdec espera" data-decisao="pendente" aria-label={p.titulo}>
              <div className="cdec-t">
                <b>{p.titulo}</b>
                {p.em && <small>{dataCurta(p.em, agora)}</small>}
              </div>
              <p>Pedido de permissão. Você aprova o que lê: o pedido inteiro está na conversa.</p>
              <div className="cdec-o">
                <button type="button" className="btn sm pri" onClick={aoVerNaConversa}>
                  Ver o pedido na conversa
                </button>
              </div>
            </article>
          ),
        )}
      </Grupo>
      {erro && <p className="err">Não consegui ler as decisões desta conversa: {erro}</p>}
      {!abas && !erro && (
        <p className="aba-vazio" role="status">
          Lendo as decisões da conversa…
        </p>
      )}
      {abas && (
        <>
          <Grupo titulo="O Claude decidiu sozinho" n={abas.decisoes.doClaude.length}>
            {abas.decisoes.doClaude.length === 0 && (
              <p className="aba-vazio">
                Esta conversa não tem decisão registrada. Só aparece aqui o que a sessão registra ao decidir sozinha; conversas antigas, ou abertas por fora do Quadro, ficam sem registro.
              </p>
            )}
            {abas.decisoes.doClaude.map((d) => cartao(d, true))}
          </Grupo>
          <Grupo titulo="Você decidiu" n={abas.decisoes.doDono.length}>
            {abas.decisoes.doDono.length === 0 && <p className="aba-vazio">Ainda não há resposta sua a pergunta com opções, nem pedido de permissão decidido.</p>}
            {abas.decisoes.doDono.map((d) => cartao(d, false))}
          </Grupo>
        </>
      )}
    </div>
  );
}
