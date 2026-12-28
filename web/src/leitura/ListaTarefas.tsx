// A lista de tarefas que a sessão mantém (TodoWrite, update_plan, TaskCreate e TaskUpdate; `listaDeTarefas`, em
// leitura.ts, junta as duas famílias). No painel lateral ela fica na aba Tarefas da conversa; no painel largo e na tela
// cheia, um bloco na coluna ao lado do fio.

import type { ItemTarefa } from '../../../compartilhado/tipos.ts';
import { Ic } from '../comum/icones.tsx';

function Itens({ itens }: { itens: ItemTarefa[] }) {
  return (
    <ul className="tf">
      {itens.map((t, i) => (
        <li key={i} className={t.estado === 'feita' ? 'f' : t.estado === 'andamento' ? 'a' : undefined}>
          <i aria-hidden="true">{t.estado === 'feita' && <Ic n="check" t={11} />}</i>
          <span>
            {t.texto}
            <span className="sr"> ({t.estado === 'feita' ? 'feita' : t.estado === 'andamento' ? 'em andamento' : 'por fazer'})</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ListaTarefas({ itens }: { itens: ItemTarefa[] }) {
  const feitas = itens.filter((t) => t.estado === 'feita').length;
  return (
    <div className="bloco lt" role="group" aria-label="Lista de tarefas">
      <div className="bh">
        <b>
          <Ic n="lista" t={13} />
          Tarefas
        </b>
        <span>
          {feitas} de {itens.length}
        </span>
      </div>
      <Itens itens={itens} />
    </div>
  );
}
