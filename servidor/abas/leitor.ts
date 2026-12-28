// Os marcos das abas (decisões e artefatos) de uma transcrição inteira, lidos uma vez e depois só o que cresceu: a
// transcrição só ganha linhas no fim. O que fica em memória é pequeno (os marcos, não a conversa), e nada vai para arquivo.

import fs from 'node:fs/promises';
import type { EventoFio } from '../../compartilhado/tipos.ts';
import { leitorDoFio } from '../fio.ts';
import { varrerLinhas } from '../linhas.ts';
import { extrator, MAX_MARCOS, type Marco } from './montar.ts';

type Lido = {
  ate: number;
  doQuadro: boolean;
  marcos: Marco[];
  ler: ReturnType<typeof leitorDoFio>;
  tirar: ReturnType<typeof extrator>;
  /** Eventos lidos que ainda não viraram marcos: o primeiro espera o resultado da ação dele (se gravou, o que a pessoa respondeu). */
  espera: EventoFio[];
  fila: Promise<unknown>;
};

/** Ação cujo resultado nunca chegou (a sessão caiu no meio) não segura a fila para sempre. */
const MAX_ESPERA = 200;

/** Quantas transcrições ficam lembradas: a mais antiga sai. */
const MAX_TRANSCRICOES = 40;

export class LeitorDasAbas {
  private readonly lidos = new Map<string, Lido>();

  /**
   * Os marcos da transcrição até o fim dela agora. `doQuadro`: a sessão é do Quadro, e o pedido que chega "pelo SDK" é o
   * que a pessoa escreveu no painel. Transcrição que sumiu ou encolheu é lida de novo do começo; a que não dá para ler
   * devolve o que já se sabia (ou nada).
   */
  async marcos(arquivo: string, doQuadro: boolean): Promise<readonly Marco[]> {
    let lido = this.lidos.get(arquivo);
    const tamanho = await fs.stat(arquivo).then((s) => s.size, () => null);
    if (tamanho === null) return lido?.marcos ?? [];
    if (!lido || lido.doQuadro !== doQuadro || tamanho < lido.ate) {
      const doDono = (e: EventoFio) => e.k === 'u' && (doQuadro || e.origem !== 'sdk');
      lido = { ate: 0, doQuadro, marcos: [], ler: leitorDoFio(), tirar: extrator({ doDono }), espera: [], fila: Promise.resolve() };
      this.lidos.delete(arquivo);
      this.lidos.set(arquivo, lido);
      while (this.lidos.size > MAX_TRANSCRICOES) this.lidos.delete(this.lidos.keys().next().value!);
    }
    const este = lido;
    // Um pedido de cada vez por transcrição: dois ao mesmo tempo leriam o mesmo trecho duas vezes.
    const vez = este.fila.then(async () => {
      if (tamanho <= este.ate) return;
      este.ate = await varrerLinhas(arquivo, { inicio: este.ate, fim: tamanho }, (l) => {
        este.espera.push(...este.ler(l));
        // Em ordem, até o primeiro evento que ainda espera o resultado: o resultado tira o arquivo da gravação que falhou.
        while (este.espera.length && (este.espera.length > MAX_ESPERA || !este.ler.esperando(este.espera[0]!))) este.marcos.push(...este.tirar(este.espera.shift()!));
      });
      if (este.marcos.length > MAX_MARCOS) este.marcos.splice(0, este.marcos.length - MAX_MARCOS);
    });
    este.fila = vez.catch(() => {});
    await este.fila;
    return este.marcos;
  }
}
