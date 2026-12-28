// "Quadro atualizado: recarregar": o aviso discreto de que o servidor já serve um build mais novo do que o desta página
// (`versaoDaPagina.ts`). Nada recarrega sozinho; o rascunho do que a pessoa escreve sobrevive à recarga
// (`painel/rascunho.ts`), e o aviso diz isso. "Agora não" o esconde até aparecer outro build.

import { useEffect, useRef, useState } from 'react';
import { Ic } from './icones.tsx';
import { pedirPagina } from './pedirApi.ts';
import { CONFERIR_A_CADA_MS, haBuildNovo, marcaDoDocumento, marcaDoHtml } from './versaoDaPagina.ts';

/** A marca desta página, lida uma vez, quando o módulo nasce (antes de a página carregar pedaços sob demanda). */
const DA_PAGINA = typeof document === 'undefined' ? null : marcaDoDocumento(document);

type Opcoes = { daPagina?: string | null; intervaloMs?: number; recarregar?: () => void };

export function QuadroAtualizado({ daPagina = DA_PAGINA, intervaloMs = CONFERIR_A_CADA_MS, recarregar = () => window.location.reload() }: Opcoes) {
  /** A marca do build mais novo que o servidor mostrou; null enquanto a página é a que ele serve. */
  const [nova, setNova] = useState<string | null>(null);
  const [dispensada, setDispensada] = useState<string | null>(null);
  const conferindo = useRef(false);
  useEffect(() => {
    if (daPagina === null) return;
    let vivo = true;
    const conferir = async () => {
      if (conferindo.current || document.visibilityState === 'hidden') return;
      conferindo.current = true;
      try {
        const r = await pedirPagina();
        if (!r.ok) return;
        const doServidor = marcaDoHtml(await r.text());
        // Resposta sem marca (o servidor reiniciando, outra coisa no lugar da página): fica o que já se sabia.
        if (vivo && doServidor !== null) setNova(haBuildNovo(daPagina, doServidor) ? doServidor : null);
      } catch {
        // servidor fora do ar (está reiniciando): a próxima conferência diz
      } finally {
        conferindo.current = false;
      }
    };
    const t = setInterval(() => void conferir(), intervaloMs);
    const aoVoltar = () => void conferir();
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('focus', aoVoltar);
    return () => {
      vivo = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('focus', aoVoltar);
    };
  }, [daPagina, intervaloMs]);
  if (!nova || nova === dispensada) return null;
  return (
    <div className="qatual" role="status" aria-live="polite">
      <span>
        <b>Quadro atualizado.</b> Esta página ainda é a de antes.
      </span>
      <button type="button" className="btn sm" title="Recarrega a página para usar a versão nova. O que você escreveu e ainda não enviou fica guardado e volta no campo." onClick={recarregar}>
        Recarregar
      </button>
      <button type="button" className="ib sm" aria-label="Agora não" title="Agora não: o aviso volta quando houver outra versão" onClick={() => setDispensada(nova)}>
        <Ic n="x" t={12} />
      </button>
    </div>
  );
}
