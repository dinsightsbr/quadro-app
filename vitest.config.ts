import os from 'node:os';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * O prazo de cada teste e de cada gancho, proporcional à carga da máquina na partida. Com a máquina cheia, cada teste
 * recebe uma fração da CPU, e os que fazem um trabalho fixo de verdade (gravações em disco, processos, git) passariam do
 * teto sem ter nada de errado. O teto de 20 s vale para a máquina com até um processo pronto por núcleo; acima disso
 * cresce junto, até 4 vezes. No Windows a carga média é sempre 0, e o prazo fica o de sempre.
 */
const nucleos = Math.max(1, os.availableParallelism());
const cargaPorNucleo = (os.loadavg()[0] ?? 0) / nucleos;
const folga = Math.min(4, Math.max(1, cargaPorNucleo));
const PRAZO_MS = Math.round(20_000 * folga);

export default defineConfig({
  // O plugin do React só serve aos testes de tela, que rodam em jsdom.
  plugins: [react()],
  test: {
    include: ['servidor/**/*.test.ts', 'scripts/**/*.test.ts', 'compartilhado/**/*.test.ts', 'web/src/**/*.test.{ts,tsx}', 'testes/**/*.test.ts'],
    environment: 'node',
    testTimeout: PRAZO_MS,
    // O padrão do Vitest para os ganchos é 10 s, metade do prazo dos testes: o `afterEach` que para o servidor, espera
    // os processos saírem e apaga as pastas temporárias faz trabalho de verdade, e ganha o mesmo prazo do teste.
    hookTimeout: PRAZO_MS,
    // Nenhum teste lê a pasta das chaves de verdade (~/.config/quadro-app/chaves): quem precisa passa uma pasta falsa.
    // `QUADRO_FOLGA_DE_PRAZO`: o mesmo fator, para os prazos explícitos dos testes (`comFolga`, em testes/apoio.ts).
    // `TZ`: os testes que contam dias e horas marcadas valem num fuso só, seja qual for o da máquina.
    env: { QUADRO_CHAVES: '0', TZ: 'America/Sao_Paulo', QUADRO_FOLGA_DE_PRAZO: folga.toFixed(2) },
  },
});
