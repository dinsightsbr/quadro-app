// O texto da issue de que o assunto nasce, à vista antes de "Criar assunto": quem escreveu e o que escreveu, como texto
// puro. É o mesmo texto que vai para a sessão, marcado lá como de outra pessoa; se ele mudar depois de lido, o servidor
// recusa e pede para ler de novo.

import { useCallback, useEffect, useState } from 'react';
import type { IssueLida } from '../../../compartilhado/tipos.ts';
import { api } from '../api.ts';
import '../estilo/issues.css';

export type LeituraDaIssue = { lida: IssueLida | null; erro: string | null; reler: () => void };

/** Lê a issue escolhida (uma vez por escolha). Sem issue, nada. */
export function useIssue(maquina: string, repo: string, numero: number | null): LeituraDaIssue {
  const [estado, setEstado] = useState<{ lida: IssueLida | null; erro: string | null }>({ lida: null, erro: null });
  const [vez, setVez] = useState(0);
  useEffect(() => {
    setEstado({ lida: null, erro: null });
    if (numero === null || !repo) return;
    let vivo = true;
    api
      .lerIssue(maquina, repo, numero)
      .then((lida) => vivo && setEstado({ lida, erro: null }))
      .catch((e: Error) => vivo && setEstado({ lida: null, erro: e.message }));
    return () => {
      vivo = false;
    };
  }, [maquina, repo, numero, vez]);
  return { ...estado, reler: useCallback(() => setVez((v) => v + 1), []) };
}

export function TextoDaIssue({ numero, leitura }: { numero: number; leitura: LeituraDaIssue }) {
  const { lida, erro, reler } = leitura;
  if (erro) {
    return (
      <p className="note warn" role="alert" data-issue-erro>
        {erro}{' '}
        <button type="button" className="lnk" onClick={reler}>
          Ler de novo
        </button>
      </p>
    );
  }
  if (!lida) return <p className="note">Lendo a issue #{numero}…</p>;
  return (
    <figure className="issue-texto" data-issue-texto>
      <figcaption>
        <b>Texto de {lida.autor ? `@${lida.autor}` : 'outra pessoa'}, não seu.</b> Vai para a sessão junto com o objetivo, marcado como texto de outra pessoa que não vale como pedido. Leia antes de criar.
      </figcaption>
      <blockquote tabIndex={0} aria-label={`Texto da issue ${numero}`}>
        <strong>{lida.titulo}</strong>
        {'\n\n'}
        {lida.corpo || '(sem descrição)'}
        {lida.cortado && '\n\n(o texto continua no GitHub; o resto não vai para a sessão)'}
      </blockquote>
    </figure>
  );
}
