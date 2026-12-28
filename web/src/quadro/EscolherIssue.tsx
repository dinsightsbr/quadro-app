// "Novo assunto" com uma issue: a lista vem do servidor (as abertas do repositório escolhido). Escolher uma faz o assunto
// nascer ligado a ela, com o número na branch.

import type { IssueParaAssunto } from '../../../compartilhado/tipos.ts';

type Props = { lista: readonly Pick<IssueParaAssunto, 'numero' | 'titulo'>[]; valor: number | null; aoMudar: (n: number | null) => void };

export function EscolherIssue({ lista, valor, aoMudar }: Props) {
  return (
    <label>
      Issue (opcional: o assunto nasce ligado a ela)
      <select aria-label="Issue" value={valor === null ? '' : String(valor)} onChange={(e) => aoMudar(e.target.value ? Number(e.target.value) : null)}>
        <option value="">Sem issue</option>
        {lista.map((i) => (
          <option key={i.numero} value={i.numero}>
            #{i.numero} {i.titulo}
          </option>
        ))}
      </select>
    </label>
  );
}
