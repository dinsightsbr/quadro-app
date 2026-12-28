// "Você confia nesta pasta?": o que o repositório roda sem ninguém pedir, e as duas respostas. Tudo o que vem do
// repositório é desenhado como texto. A resposta "Confiar" é de quem está na máquina da pasta: num assunto de outra
// máquina, o botão dá lugar ao aviso.

import { useEffect, useRef, useState } from 'react';
import type { ItemQueRoda, PedidoDeConfianca } from '../../../compartilhado/confianca.ts';
import { api } from '../api.ts';
import { Ic } from './icones.tsx';
import '../estilo/confianca.css';

const TITULOS: Record<ItemQueRoda['tipo'], string> = {
  hook: 'Hooks do Claude Code',
  programa: 'Outros programas da configuração',
  mcp: 'Servidores MCP',
  plugin: 'Plugins',
  permissao: 'Permissões que o projeto pede',
  ambiente: 'Variáveis de ambiente',
  arquivos: 'Agentes, skills e comandos do projeto',
  git: 'Git: hooks e programas da configuração',
  ilegivel: 'Não consegui ler',
};

type Props = {
  pedido: PedidoDeConfianca;
  /** O nome da outra máquina, quando a pasta não é desta. */
  maquina?: string | null;
  ocupado?: boolean;
  /** Entre o fio e o campo da conversa: com a margem das faixas de lá. */
  faixa?: boolean;
  /** A confiança ficou gravada: repetir a ação. */
  aoConfiar: () => void;
  aoAbrirSem: () => void;
  aoCancelar: () => void;
  /** A pasta mudou com a caixa aberta: o que há nela agora. */
  aoMudar: (novo: PedidoDeConfianca) => void;
  avisar: (texto: string, erro?: boolean) => void;
};

export function CaixaDeConfianca({ pedido, maquina, ocupado, faixa, aoConfiar, aoAbrirSem, aoCancelar, aoMudar, avisar }: Props) {
  const [gravando, setGravando] = useState(false);
  // Ela nasce embaixo do formulário ou do painel: vem inteira para a vista, com os botões.
  const bloco = useRef<HTMLElement>(null);
  useEffect(() => {
    // Sem devolver o resultado: em navegadores novos é uma promessa, e o React a tomaria pela limpeza do efeito.
    void bloco.current?.scrollIntoView?.({ block: 'nearest' });
  }, [pedido]);
  const parado = Boolean(ocupado) || gravando;
  const confiar = () => {
    setGravando(true);
    api
      .confiar(pedido.pasta, pedido.versao)
      .then((r) => {
        if (r.confianca) {
          avisar(r.mensagem, true);
          aoMudar({ ...r.confianca, ...(pedido.soConfiando ? { soConfiando: true } : {}) });
        } else if (r.ok && !r.simulado) aoConfiar();
        else avisar(r.mensagem, !r.ok);
      })
      .catch((e: Error) => avisar(e.message, true))
      .finally(() => setGravando(false));
  };
  const grupos = (Object.keys(TITULOS) as ItemQueRoda['tipo'][]).map((tipo) => ({ tipo, itens: pedido.itens.filter((i) => i.tipo === tipo) })).filter((g) => g.itens.length > 0);
  return (
    <section ref={bloco} className={faixa ? 'confia faixa' : 'confia'} role="group" aria-label="Você confia nesta pasta?" data-confianca>
      <h4>
        <Ic n="alerta" t={14} /> Você confia nesta pasta?
      </h4>
      <p className="confia-pasta">
        <code>{pedido.repo}</code>
      </p>
      {grupos.length > 0 ? (
        <>
          <p className="note">Isto roda, ou muda o que roda, sem perguntar a você:</p>
          <div className="confia-lista" tabIndex={0} role="region" aria-label="O que a pasta roda sozinha">
            {grupos.map((g) => (
              <div key={g.tipo} data-tipo={g.tipo}>
                <b>{TITULOS[g.tipo]}</b>
                <ul>
                  {g.itens.map((i, n) => (
                    <li key={n}>
                      <span>{i.nome}</span> <code>{i.detalhe}</code> {i.origem !== 'git' && <small>{i.origem}</small>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {pedido.mais > 0 && <p className="note warn">E mais {pedido.mais}, que não coube aqui. Olhe os arquivos antes de confiar.</p>}
          </div>
        </>
      ) : (
        <p className="note">Não achei nada nela que rode sozinho agora. A resposta vale também para o que vier depois.</p>
      )}
      <p className="note">
        {pedido.soConfiando
          ? 'Esta ação cria um worktree ou envia a branch, e isso roda os hooks do git do projeto: só dá para fazer confiando.'
          : 'Sem a configuração do projeto, a sessão roda na própria pasta, sem worktree, e não lê os hooks, o CLAUDE.md, os agentes nem os servidores MCP.'}
      </p>
      {maquina && <p className="note warn">A pasta é da máquina {maquina}. Só dá para confiar nela pelo quadro de lá.</p>}
      <div className="row">
        {!maquina && (
          <button type="button" className="btn sm pri" disabled={parado} onClick={confiar}>
            Confiar
          </button>
        )}
        {!pedido.soConfiando && (
          <button type="button" className="btn sm" disabled={parado} onClick={aoAbrirSem}>
            Abrir sem a configuração do projeto
          </button>
        )}
        <button type="button" className="lnk" disabled={parado} onClick={aoCancelar}>
          Agora não
        </button>
      </div>
    </section>
  );
}
