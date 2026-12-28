import { expect, test } from 'vitest';
import { manterFonte, type FonteReconectavel } from './reconectar.ts';

type Fonte = FonteReconectavel & { fechada: boolean };

function ensaio() {
  const fontes: Fonte[] = [];
  const timers: { fn: () => void; ms: number; vivo: boolean }[] = [];
  let reabertas = 0;
  const obs = manterFonte({
    criar: () => {
      const f: Fonte = {
        readyState: 0,
        onopen: null,
        onerror: null,
        fechada: false,
        close() {
          f.fechada = true;
          f.readyState = 2;
        },
      };
      fontes.push(f);
      return f;
    },
    aoReabrir: () => void (reabertas += 1),
    esperar: (fn, ms) => timers.push({ fn, ms, vivo: true }) - 1,
    cancelar: (id) => void (timers[id as number]!.vivo = false),
  });
  const cair = (f: FonteReconectavel) => {
    f.readyState = 2;
    f.onerror?.();
  };
  const disparar = () => {
    const t = timers.find((x) => x.vivo)!;
    t.vivo = false;
    t.fn();
  };
  return { obs, fontes, timers, cair, disparar, reabertas: () => reabertas };
}

test('fonte fechada de vez é recriada com espera que cresce até 15 s, e o open depois da queda avisa uma vez', () => {
  const e = ensaio();
  expect(e.fontes).toHaveLength(1);
  e.fontes[0]!.onopen?.();
  expect(e.reabertas()).toBe(0); // a primeira abertura não é "reabertura"
  e.cair(e.fontes[0]!);
  expect(e.timers.map((t) => t.ms)).toEqual([2000]);
  e.disparar();
  expect(e.fontes).toHaveLength(2);
  e.cair(e.fontes[1]!); // ainda fora do ar: 502 de novo
  e.disparar();
  e.cair(e.fontes[2]!);
  e.disparar();
  e.cair(e.fontes[3]!);
  e.disparar();
  e.cair(e.fontes[4]!);
  expect(e.timers.map((t) => t.ms)).toEqual([2000, 4000, 8000, 15_000, 15_000]);
  e.disparar();
  e.fontes[5]!.onopen?.();
  expect(e.reabertas()).toBe(1);
  e.fontes[5]!.onopen?.();
  expect(e.reabertas()).toBe(1);
  // Voltou: a espera recomeça em 2 s.
  e.cair(e.fontes[5]!);
  expect(e.timers.at(-1)!.ms).toBe(2000);
});

test('erro com o navegador ainda reconectando não recria nada; fechar cancela a espera e fecha a fonte', () => {
  const e = ensaio();
  e.fontes[0]!.readyState = 0;
  e.fontes[0]!.onerror?.();
  expect(e.timers).toHaveLength(0);
  e.cair(e.fontes[0]!);
  expect(e.timers).toHaveLength(1);
  e.obs.fechar();
  expect(e.timers[0]!.vivo).toBe(false);
  expect(e.fontes).toHaveLength(1);
});
