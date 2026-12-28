// "Você confia nesta pasta?": o que o servidor manda para a tela perguntar. Todo texto daqui que veio do repositório já
// chega com o tamanho limitado e os caracteres escondidos à mostra; a tela o desenha como texto.

/** Uma coisa do projeto que roda, ou muda o que roda, sem ninguém pedir. */
export type ItemQueRoda = {
  tipo: 'hook' | 'mcp' | 'plugin' | 'programa' | 'permissao' | 'ambiente' | 'git' | 'arquivos' | 'ilegivel';
  /** De onde veio: o arquivo, a partir da pasta (`.claude/settings.json`), ou `git`. */
  origem: string;
  /** O evento do hook, o nome do servidor MCP, a chave da configuração. */
  nome: string;
  /** O comando, o endereço ou o valor. */
  detalhe: string;
};

/** Vem no lugar do resultado de uma ação que precisa da resposta da pessoa. Nada foi feito ainda. */
export type PedidoDeConfianca = {
  /** A pasta olhada; volta no pedido de confiar. */
  pasta: string;
  /** Onde a resposta vale: o repositório inteiro, com os worktrees dele, ou a pasta sem git. */
  repo: string;
  itens: ItemQueRoda[];
  /** Itens que não couberam na lista. */
  mais: number;
  /** A marca do que foi mostrado: "Confiar" só vale se a pasta continua assim. */
  versao: string;
  /** A ação não existe sem confiança (worktree próprio, "Passar"): a tela não oferece abrir sem a configuração. */
  soConfiando?: true;
};

/** Um repositório em que a pessoa confia. `id`: a pasta comum do git, ou a pasta quando não há git. */
export type RepoDeConfianca = { id: string; pasta: string; em: string };

export type RespostaDeConfiar = { ok: boolean; simulado: boolean; mensagem: string; /** A pasta mudou desde que a caixa abriu. */ confianca?: PedidoDeConfianca };
