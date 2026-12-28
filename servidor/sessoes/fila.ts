// Fila que o SDK consome como entrada contínua da sessão.

export type Fila<T> = {
  /** false: a fila já foi fechada e o item NÃO entrou. Quem chama precisa avisar, nunca descartar calado. */
  por(item: T): boolean;
  fechar(): void;
  itens: AsyncIterable<T>;
};

export function criarFila<T>(): Fila<T> {
  const pendentes: T[] = [];
  let acordar: (() => void) | null = null;
  let fechada = false;
  const avisar = () => {
    acordar?.();
    acordar = null;
  };
  return {
    por(item) {
      if (fechada) return false;
      pendentes.push(item);
      avisar();
      return true;
    },
    fechar() {
      fechada = true;
      avisar();
    },
    itens: {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          while (pendentes.length) yield pendentes.shift()!;
          if (fechada) return;
          await new Promise<void>((ok) => (acordar = ok));
        }
      },
    },
  };
}
