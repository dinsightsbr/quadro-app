// Clonar um repositório para a passagem de um assunto: o contrato entre o servidor e a tela.

export type EstadoDoRepositorio = 'clonado' | 'falta' | 'outro' | 'erro';
export type RepositorioDoCadastro = { caminho: string; repo: string; estado: EstadoDoRepositorio; texto: string };

/**
 * "Clonar lá" (na passagem para uma máquina sem o clone): o que a máquina diz de um repositório pela chave `dono/nome`.
 * `item`: o caminho e o estado do clone (só leitura); null: o nome não serve, e o botão não aparece.
 */
export type ConsultaDoClone = { maquina: string; repo: string; item: RepositorioDoCadastro | null; simular: boolean };
/** O resultado de clonar: o estado do item depois (clonado, outro, erro). */
export type ResultadoDoCloneUm = { ok: boolean; simulado: boolean; mensagem: string; passos: string[]; item: RepositorioDoCadastro | null };
