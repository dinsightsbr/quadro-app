// Mantém aberta uma fonte de eventos (comum/fluxo.ts) que não reconecta sozinha: quando o servidor responde
// com erro (o repasse da outra máquina devolve 502 se ela está fora do ar), a fonte fecha de vez e `onerror`
// é a única pista. Aqui ela é recriada com espera crescente, e o primeiro `open` depois de uma queda avisa.

export type FonteReconectavel = {
  /** 2 = fechada de vez; 0 = a própria fonte está tentando de novo. */
  readyState: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onopen: ((...a: any[]) => void) | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onerror: ((...a: any[]) => void) | null;
  close(): void;
};

export type DepsReconexao = {
  criar: () => FonteReconectavel;
  /** Depois de uma queda, quando a fonte reabre: eventos podem ter sido perdidos nesse intervalo. */
  aoReabrir: () => void;
  esperar?: (fn: () => void, ms: number) => unknown;
  cancelar?: (id: unknown) => void;
  inicialMs?: number;
  maximoMs?: number;
};

export function manterFonte(d: DepsReconexao): { fechar(): void } {
  const esperar = d.esperar ?? ((fn, ms) => setTimeout(fn, ms));
  const cancelar = d.cancelar ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  const inicial = d.inicialMs ?? 2000;
  const maximo = d.maximoMs ?? 15_000;
  let atual: FonteReconectavel | null = null;
  let pendente: unknown = null;
  let espera = inicial;
  let caiu = false;
  let fechado = false;

  function abrir(): void {
    pendente = null;
    if (fechado) return;
    const fonte = d.criar();
    atual = fonte;
    fonte.onopen = () => {
      if (fonte !== atual) return;
      espera = inicial;
      if (caiu) {
        caiu = false;
        d.aoReabrir();
      }
    };
    fonte.onerror = () => {
      if (fonte !== atual) return;
      caiu = true;
      if (fonte.readyState !== 2 || pendente !== null) return; // a fonte reconecta sozinha
      fonte.close();
      pendente = esperar(abrir, espera);
      espera = Math.min(maximo, espera * 2);
    };
  }
  abrir();

  return {
    fechar() {
      fechado = true;
      if (pendente !== null) cancelar(pendente);
      pendente = null;
      atual?.close();
      atual = null;
    },
  };
}
