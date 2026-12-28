// A fileira de abas da conversa: Conversa, Artefatos, Decisões e Tarefas. Um `tablist` como os outros do Quadro
// (`comum/abas.ts`): com o foco numa aba, ← e → levam o foco à vizinha (dando a volta), Home à primeira e End à última,
// e Enter ou espaço troca de aba.

import type { Aba, DefAba } from './abas.ts';

export const idDaAba = (base: string, aba: Aba) => `${base}-aba-${aba}`;
export const idDoPainelDaAba = (base: string, aba: Aba) => `${base}-painel-${aba}`;

export function FileiraDeAbas({ base, abas, atual, aoEscolher }: { base: string; abas: DefAba[]; atual: Aba; aoEscolher: (aba: Aba) => void }) {
  return (
    <div className="abas" role="tablist" aria-label="Partes da conversa">
      {abas.map((a) => (
        <button
          key={a.id}
          type="button"
          role="tab"
          id={idDaAba(base, a.id)}
          data-aba={a.id}
          aria-selected={a.id === atual}
          // A conversa não tem um painel à parte: é o fio, que continua montado por baixo das outras abas.
          aria-controls={a.id === atual && a.id !== 'conversa' ? idDoPainelDaAba(base, a.id) : undefined}
          aria-label={a.rotulo}
          onClick={() => aoEscolher(a.id)}
        >
          {a.nome}
          {a.n && <span className={a.pede ? 'aba-n pede' : 'aba-n'}>{a.n}</span>}
        </button>
      ))}
    </div>
  );
}
