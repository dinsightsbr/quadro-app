// A paleta de comandos (Cmd+K / Ctrl+K): um campo que acha, enquanto a pessoa digita, assuntos de todas as
// máquinas, telas, máquinas e ações (itens.ts), com a busca aproximada de busca.ts. Setas escolhem, Enter vai ou faz,
// Esc fecha. A linha que não vale agora fica apagada, com o motivo, e o Enter nela não faz nada.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { prenderFoco } from '../comum/dialogo.ts';
import { Ic } from '../comum/icones.tsx';
import { buscar } from './busca.ts';
import { iniciais, type ItemDaPaleta, type TipoDoItem } from './itens.ts';

const ROTULO: Record<TipoDoItem, string> = { assunto: 'Assunto', aba: 'Tela', maquina: 'Máquina', acao: 'Ação' };

export function Paleta({ itens, nota, aoEscolher, aoFechar }: { itens: readonly ItemDaPaleta[]; /** O que ainda está chegando. */ nota?: string | null; aoEscolher: (i: ItemDaPaleta) => void; aoFechar: () => void }) {
  const [consulta, setConsulta] = useState('');
  const [ativo, setAtivo] = useState(0);
  const campo = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  const achados = useMemo(() => (consulta.trim() ? buscar(itens, consulta) : iniciais(itens)), [itens, consulta]);
  const atual = Math.min(ativo, Math.max(0, achados.length - 1));

  useEffect(() => setAtivo(0), [consulta]);
  useEffect(() => campo.current?.focus(), []);
  useEffect(() => {
    lista.current?.querySelector(`[data-i="${atual}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [atual]);

  const escolher = (i: ItemDaPaleta | undefined) => {
    if (i && !i.indisponivel) aoEscolher(i);
  };
  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const passo = e.key === 'ArrowDown' ? 1 : -1;
      setAtivo(achados.length ? (atual + passo + achados.length) % achados.length : 0);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      escolher(achados[atual]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      aoFechar();
    }
  };

  return (
    <div className="pal-fundo" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
      <div className="pal" role="dialog" aria-modal="true" aria-label="Paleta de comandos" data-paleta ref={prenderFoco}>
        <div className="pal-campo">
          <Ic n="busca" t={15} />
          <input
            ref={campo}
            role="combobox"
            aria-expanded="true"
            aria-controls="pal-lista"
            aria-autocomplete="list"
            aria-activedescendant={achados.length ? `pal-${atual}` : undefined}
            aria-label="Buscar assunto, tela, máquina ou ação"
            placeholder="Assunto, tela, máquina ou ação…"
            spellCheck={false}
            autoComplete="off"
            value={consulta}
            onChange={(e) => setConsulta(e.target.value)}
            onKeyDown={tecla}
          />
          <kbd>Esc</kbd>
        </div>
        <ul id="pal-lista" className="pal-lista" role="listbox" aria-label="Resultados" ref={lista}>
          {achados.map((i, k) => (
            <li
              key={i.chave}
              id={`pal-${k}`}
              data-i={k}
              data-chave={i.chave}
              role="option"
              aria-selected={k === atual}
              aria-disabled={i.indisponivel ? true : undefined}
              className={['pal-it', k === atual ? 'ativo' : '', i.indisponivel ? 'off' : ''].filter(Boolean).join(' ')}
              onMouseMove={() => k !== atual && setAtivo(k)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => escolher(i)}
            >
              <span className={`pal-tipo ${i.tipo}`}>{ROTULO[i.tipo]}</span>
              <span className="pal-txt">
                <b>{i.titulo}</b>
                <small>{i.indisponivel ?? i.detalhe}</small>
              </span>
              {i.atalho && <kbd>{i.atalho}</kbd>}
            </li>
          ))}
          {!achados.length && (
            <li className="pal-nada" role="presentation">
              Nada com “{consulta}”.
            </li>
          )}
        </ul>
        <footer className="pal-pe">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> escolhe
          </span>
          <span>
            <kbd>Enter</kbd> vai ou faz
          </span>
          {nota && <span className="pal-nota">{nota}</span>}
          <span className="pal-sp" />
          <span>
            <kbd>?</kbd> fora daqui: todos os atalhos
          </span>
        </footer>
      </div>
    </div>
  );
}
