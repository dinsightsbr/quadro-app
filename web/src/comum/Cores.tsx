// A paleta de cor: "Sem cor" e as oito cores. Usada no cartão e no painel (cor do assunto) e no cabeçalho do grupo.

import type { CSSProperties } from 'react';
import { CORES_ASSUNTO, corValida, ROTULO_COR, type CorAssunto } from '../../../compartilhado/cores.ts';
import { varsDaCor } from './formatos.ts';

export function Cores({ valor, aoEscolher, rotulo = 'Cor do assunto' }: { valor: unknown; aoEscolher: (cor: CorAssunto | null) => void; /** O que a paleta pinta, para o leitor de tela. */ rotulo?: string }) {
  const atual = corValida(valor);
  return (
    <div className="cores" role="radiogroup" aria-label={rotulo}>
      {[null, ...CORES_ASSUNTO].map((c) => (
        <button
          key={c ?? 'sem'}
          type="button"
          role="radio"
          aria-checked={atual === c}
          aria-label={c ? ROTULO_COR[c] : 'Sem cor'}
          title={c ? ROTULO_COR[c] : 'Sem cor'}
          className={c ? 'amostra' : 'amostra sem'}
          style={varsDaCor(c) as CSSProperties}
          onClick={() => aoEscolher(c)}
        />
      ))}
    </div>
  );
}
