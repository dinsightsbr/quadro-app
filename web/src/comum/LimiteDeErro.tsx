// O limite de erro da página. Sem ele, um erro ao desenhar qualquer parte da tela desmontava a árvore inteira do React:
// a página ficava em branco, e o que a pessoa estava escrevendo sumia com ela. Com ele, a tela diz o que houve e
// oferece recarregar; o rascunho do campo de mensagem está guardado no navegador (painel/rascunho.ts) e volta depois da
// recarga.
//
// A mensagem do erro vai só para o console do navegador, como o React já faz: nada vai para o servidor.

import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode; aoRecarregar?: () => void };

export class LimiteDeErro extends Component<Props, { erro: Error | null }> {
  state: { erro: Error | null } = { erro: null };

  static getDerivedStateFromError(erro: unknown): { erro: Error } {
    return { erro: erro instanceof Error ? erro : new Error(String(erro)) };
  }

  componentDidCatch(_erro: Error, _info: ErrorInfo): void {
    // O React já escreveu o erro e a pilha dos componentes no console.
  }

  render(): ReactNode {
    if (!this.state.erro) return this.props.children;
    const recarregar = this.props.aoRecarregar ?? (() => location.reload());
    return (
      <div className="limite-de-erro" role="alert">
        <b>A tela do Quadro encontrou um erro e parou.</b>
        <p>O que você estava escrevendo no campo de mensagem está guardado neste navegador e volta quando a página recarregar.</p>
        <p className="limite-de-erro-m">{this.state.erro.message}</p>
        <button className="btn sm pri" onClick={recarregar}>
          Recarregar a página
        </button>
      </div>
    );
  }
}
