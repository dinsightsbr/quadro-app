import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// A interface fica em web/ e é servida pelo servidor a partir de dist/web.
// No desenvolvimento, o Vite escuta em 127.0.0.1:4328 e repassa /api para o servidor.
export default defineConfig({
  root: path.resolve(import.meta.dirname, 'web'),
  plugins: [react()],
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/web'),
    emptyOutDir: true,
  },
  server: {
    host: '127.0.0.1',
    port: 4328,
    // O proxy troca só o Host (o servidor exige o dele). O Origin de quem pediu segue como veio: é o
    // servidor que aceita o desta porta, e só em modo simular (servidor/http.ts).
    proxy: { '/api': { target: 'http://127.0.0.1:4327', changeOrigin: true } },
  },
});
