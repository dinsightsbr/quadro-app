// No painel do assunto: o campo "Issue" (com o link e de onde veio o elo) e o
// que as sessões do Quadro mediram (tempo trabalhando, esperando você, custo e tokens).

import { useState } from 'react';
import type { Assunto } from '../../../compartilhado/tipos.ts';
import { dicaDaMedida, dinheiro, duracao, milhares, ROTULO_FONTE } from '../comum/medida.ts';
import { Ic } from '../comum/icones.tsx';
import { LinkDeFora } from '../comum/LinkDeFora.tsx';
import '../estilo/elo.css';

type Props = {
  a: Assunto;
  /** O texto do campo, null para "sem issue" ou 'automatico' para voltar ao elo pela origem, branch e PR. */
  aoSalvar: (issue: string | null | 'automatico') => Promise<unknown>;
};

export function EloEMedida({ a, aoSalvar }: Props) {
  const [editando, setEditando] = useState<string | null>(null);
  const i = a.issue ?? null;
  const m = a.medida ?? null;
  const salvar = (v: string | null | 'automatico') => void aoSalvar(v).then(() => setEditando(null), () => {});
  return (
    <div className="bloco elo" role="group" aria-label="Issue e medida">
      <div className="bh">
        <b>Issue</b>
        {i && <span className="fonte">{ROTULO_FONTE[i.fonte]}</span>}
      </div>
      {editando === null ? (
        <div className="linha">
          {i ? (
            <LinkDeFora href={i.url} title={i.url}>
              {i.repo}#{i.numero}
            </LinkDeFora>
          ) : (
            <span className="fonte">Sem issue</span>
          )}
          <span className="sp" />
          <button className="btn sm" title="Ligar este assunto a uma issue" onClick={() => setEditando(i ? `${i.repo}#${i.numero}` : '')}>
            <Ic n="lapis" t={12} />
            {i ? 'Trocar' : 'Ligar a uma issue'}
          </button>
          {i && (
            <button className="btn sm" title="O assunto fica sem issue, mesmo que a branch ou o PR apontem uma" onClick={() => salvar(null)}>
              Tirar
            </button>
          )}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            salvar(editando.trim() ? editando.trim() : null);
          }}
        >
          <input autoFocus aria-label="Issue do assunto" placeholder="#12, dono/repositório#12 ou o link da issue" value={editando} onChange={(e) => setEditando(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setEditando(null))} />
          <button className="btn sm pri" type="submit">
            Salvar
          </button>
          <button className="btn sm" type="button" title="Volta ao elo automático: a origem, a branch tipo/<n>-nome e o Closes/Refs dos PRs" onClick={() => salvar('automatico')}>
            Automático
          </button>
          <button className="btn sm" type="button" onClick={() => setEditando(null)}>
            Cancelar
          </button>
        </form>
      )}
      {m ? (
        <div className="med" title={dicaDaMedida(m)}>
          <div>
            <span>Trabalhando</span>
            <b>{duracao(m.ativoMs)}</b>
          </div>
          <div>
            <span>Esperando você</span>
            <b>{duracao(m.esperandoMs)}</b>
          </div>
          <div>
            <span>Custo</span>
            <b>{m.custoUsd === null ? '—' : dinheiro(m.custoUsd)}</b>
          </div>
          <div>
            <span>Tokens</span>
            <b>{milhares(m.tokens.entrada + m.tokens.saida + m.tokens.cacheCriada)}</b>
          </div>
        </div>
      ) : (
        a.quadro && <p className="vazio">Nenhum turno medido ainda: a medida começa no próximo turno da sessão.</p>
      )}
    </div>
  );
}
