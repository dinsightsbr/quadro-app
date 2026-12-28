// A lista de modelos de cada conta: a última leitura boa do Claude Code, por conta, com a hora.
//
// A leitura vem de carona na sessão que a pessoa abriu (o gerente pede ao adaptador a resposta de inicialização que o
// SDK já recebeu): o Quadro nunca abre sessão nem processo só para ler a lista. Aqui ela é conferida (dado de fora:
// `lerModelosDoSdk`) e guardada em memória e em `<dados>/cache/modelos.json` (`0600`, gravação atômica). Leitura ruim
// não apaga a boa de antes; arquivo ilegível vale como "sem leitura". Sem leitura da conta, vale a mais recente de outra
// conta desta máquina, marcada; sem nenhuma, null (a tela e a conferência usam a reserva fixa).

import { promises as fs } from 'node:fs';
import { lerModelosDaConta, lerModelosDoSdk, type ModelosDaConta } from '../../compartilhado/modelos.ts';
import { gravarAtomico } from '../arquivos.ts';

/** O que o adaptador devolve: a lista como veio (dado de fora) e a versão do Claude Code que respondeu, se ele disse. */
export type LeituraDeModelos = { modelos: unknown; versao: string | null };

/** No arquivo ficam no máximo estas contas (as de leitura mais recente). */
const MAX_CONTAS = 40;
const ID_DE_CONTA = /^[\w.:-]{1,120}$/;
const VERSAO_DO_CLAUDE = /^[\w.+-]{1,40}$/;
/** Arquivo maior do que isto não é o do Quadro: não é lido. */
const MAX_ARQUIVO = 512 * 1024;


export function criarGuardaDeModelos(d: { arquivo: string; agora: () => number; avisar?: () => void }) {
  const porConta = new Map<string, ModelosDaConta>();
  let gravando: Promise<void> = Promise.resolve();
  let carregado: Promise<void> | null = null;

  const gravar = (): void => {
    const contas = Object.fromEntries([...porConta].sort((a, b) => b[1].lidoEm.localeCompare(a[1].lidoEm)).slice(0, MAX_CONTAS));
    // Uma gravação de cada vez; a que falha (disco cheio) não derruba nada: a leitura continua em memória.
    gravando = gravando.then(() => gravarAtomico(d.arquivo, `${JSON.stringify({ versao: 1, contas }, null, 1)}\n`)).catch(() => {});
  };

  /** Lê o arquivo da pasta de dados uma vez. Ilegível, de outra forma ou grande demais: sem leitura (a sessão seguinte a refaz). */
  const carregar = (): Promise<void> => {
    carregado ??= (async () => {
      try {
        const st = await fs.lstat(d.arquivo);
        if (!st.isFile() || st.size > MAX_ARQUIVO) return;
        const bruto = JSON.parse(await fs.readFile(d.arquivo, 'utf8')) as { contas?: unknown };
        if (!bruto || typeof bruto !== 'object' || !bruto.contas || typeof bruto.contas !== 'object') return;
        for (const [id, v] of Object.entries(bruto.contas as Record<string, unknown>).slice(0, MAX_CONTAS)) {
          const lida = ID_DE_CONTA.test(id) ? lerModelosDaConta(v) : null;
          // O que a sessão desta partida já leu vale mais do que o arquivo.
          if (lida && !porConta.has(id)) porConta.set(id, { modelos: lida.modelos, padrao: lida.padrao, lidoEm: lida.lidoEm, versao: lida.versao });
        }
      } catch {
        // sem arquivo ou ilegível: sem leitura
      }
    })();
    return carregado;
  };

  return {
    carregar,
    /** A gravação em curso terminou (para os testes e para a parada do servidor). */
    gravado: (): Promise<void> => gravando,
    /**
     * A leitura que uma sessão desta conta trouxe. true: era boa e ficou guardada. A que não confere (lista vazia, forma
     * ruim) não mexe em nada: fica a leitura anterior.
     */
    anotar(contaId: string, l: LeituraDeModelos | null | undefined): boolean {
      if (!ID_DE_CONTA.test(contaId) || !l) return false;
      const lida = lerModelosDoSdk(l.modelos);
      if (!lida) return false;
      const versao = typeof l.versao === 'string' && VERSAO_DO_CLAUDE.test(l.versao) ? l.versao : (porConta.get(contaId)?.versao ?? null);
      porConta.set(contaId, { ...lida, lidoEm: new Date(d.agora()).toISOString(), versao });
      gravar();
      d.avisar?.();
      return true;
    },
    /** A versão do Claude Code que o `init` de um turno informou: completa a leitura que veio sem ela. */
    anotarVersao(contaId: string, versao: unknown): void {
      const atual = porConta.get(contaId);
      if (!atual || typeof versao !== 'string' || !VERSAO_DO_CLAUDE.test(versao) || atual.versao === versao) return;
      porConta.set(contaId, { ...atual, versao });
      gravar();
    },
    /** A leitura da própria conta, ou null. */
    propria: (contaId: string): ModelosDaConta | null => porConta.get(contaId) ?? null,
    /**
     * A lista para a conta: a dela; sem ela, a leitura mais recente de outra conta desta máquina (`deOutraConta`); sem
     * nenhuma, null (vale a reserva fixa).
     */
    daConta(contaId: string | null | undefined): ModelosDaConta | null {
      const propria = contaId ? porConta.get(contaId) : undefined;
      if (propria) return propria;
      let recente: ModelosDaConta | null = null;
      for (const m of porConta.values()) if (!recente || m.lidoEm > recente.lidoEm) recente = m;
      return recente ? { ...recente, deOutraConta: true } : null;
    },
    /** O id está em alguma leitura desta máquina (como modelo ou como o padrão de uma conta). */
    conhece(id: string): boolean {
      for (const m of porConta.values()) if (m.padrao?.id === id || m.modelos.some((x) => x.id === id)) return true;
      return false;
    },
  };
}
