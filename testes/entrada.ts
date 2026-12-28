// A entrada para os testes que não são sobre ela: `entradaAberta` deixa passar todo pedido como se fosse um script com o
// token local. Só existe aqui: no servidor não há como subir sem o token. `entradaDe` é a de verdade, em memória.

import { criarEntrada, type Entrada } from '../servidor/entrada.ts';

export const entradaAberta: Entrada = { ...criarEntrada({ tokenLocal: 'entrada-aberta-dos-testes'.padEnd(43, 'x') }), acesso: () => ({ por: 'token' }) };

export const entradaDe = (tokenLocal: string): Entrada => criarEntrada({ tokenLocal });
