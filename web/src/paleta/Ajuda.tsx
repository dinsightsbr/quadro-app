// A ajuda do "?": todos os atalhos, os globais (a paleta, o G e a letra, o ? e o Esc) e os da tela à vista. Esc ou ?
// de novo fecha. Não é modal: o ? que fecha passa pelo mesmo ouvinte que abriu.

import { useEffect, useRef } from 'react';
import { Ic } from '../comum/icones.tsx';
import { ABAS, ATALHOS_DA_ABA, ATALHOS_GLOBAIS, type Aba } from './atalhos.ts';

const NOME: Partial<Record<Aba, string>> = Object.fromEntries(ABAS.map((a) => [a.id, a.nome]));

export function AjudaDosAtalhos({ aba, aoFechar }: { aba: Aba; aoFechar: () => void }) {
  const fechar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    fechar.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      aoFechar();
    };
    window.addEventListener('keydown', tecla, true);
    return () => {
      window.removeEventListener('keydown', tecla, true);
      if (antes?.isConnected) antes.focus?.({ preventScroll: true });
    };
  }, [aoFechar]);
  const daAba = ATALHOS_DA_ABA[aba];
  const nome = NOME[aba] ?? aba;
  return (
    <div className="atl" role="dialog" aria-label="Atalhos do teclado" data-atalhos>
      <header>
        <b>
          <Ic n="teclado" t={15} /> Atalhos do teclado
        </b>
        <button ref={fechar} className="ib" aria-label="Fechar os atalhos" title="Fechar (Esc)" onClick={aoFechar}>
          <Ic n="x" />
        </button>
      </header>
      <div className="atl-col">
        <section aria-label="Em qualquer tela">
          <h3>Em qualquer tela</h3>
          <dl>
            {ATALHOS_GLOBAIS.map((a) => (
              <div key={a.teclas}>
                <dt>{a.teclas}</dt>
                <dd>{a.faz}</dd>
              </div>
            ))}
          </dl>
          <h3 className="atl-h">Nesta tela: {nome}</h3>
          {daAba ? (
            <dl data-atalhos-aba={aba}>
              {daAba.map((a) => (
                <div key={a.teclas}>
                  <dt>{a.teclas}</dt>
                  <dd>{a.faz}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="atl-x" data-atalhos-aba={aba}>
              Esta tela não tem atalhos próprios: valem os de cima.
            </p>
          )}
        </section>
        <section aria-label="Ir à tela">
          <h3>G e a letra: ir à tela</h3>
          <dl className="atl-abas">
            {ABAS.map((a) => (
              <div key={a.id}>
                <dt>
                  <kbd>G</kbd> <kbd>{a.letra.toUpperCase()}</kbd>
                </dt>
                <dd>{a.nome}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <p className="atl-x">Nenhuma letra vale com o foco num campo de texto ou no terminal do cartão.</p>
    </div>
  );
}
