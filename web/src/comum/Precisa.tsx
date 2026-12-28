// "Precisa de você: <motivo>", um motivo por linha: no cartão, na lista por estado, em Espera você e no compositor. O
// texto sai do servidor (`Assunto.precisa`, `compartilhado/precisa.ts`).
//
// No cartão do Mapa, o rótulo de cima já diz "Precisa de você: 1 aprovação"; embaixo vai a linha curta (`curto`):
// "Aprovar 1 comando: Bash · npm test", "Pergunta: Sigo com a A?", "Decisão: Onde mostrar o aviso" (a pergunta que a
// sessão registrou, com as opções).

import type { MotivoDoDono } from '../../../compartilhado/precisa.ts';
import { ehPerguntaRegistrada, linhaDoMotivo } from '../../../compartilhado/precisa.ts';

const maiuscula = (t: string) => (t ? `${t[0]!.toLocaleUpperCase('pt-BR')}${t.slice(1)}` : t);

/** A linha curta de um motivo, sem o "Precisa de você", para quando o rótulo já o diz. */
export function linhaCurtaDoMotivo(m: MotivoDoDono): string {
  // A pergunta que a sessão registrou (com as opções) é uma decisão, e o texto é o título dela.
  if (ehPerguntaRegistrada(m)) return `Decisão: ${m.texto}`;
  if (m.tipo === 'pergunta') return `Pergunta: ${m.texto}`;
  return maiuscula(m.texto);
}

export function LinhasDoPrecisa({ precisa, classe = 'precisa', curto = false }: { precisa: MotivoDoDono[] | undefined; classe?: string; curto?: boolean }) {
  if (!precisa?.length) return null;
  return (
    <span className={classe}>
      {precisa.map((m, i) => (
        <span key={`${m.tipo}-${i}`} className={`pm ${m.tipo}`} title={linhaDoMotivo(m)}>
          {curto ? linhaCurtaDoMotivo(m) : linhaDoMotivo(m)}
        </span>
      ))}
    </span>
  );
}
