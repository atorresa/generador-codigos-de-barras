import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // bwip-js incluye el motor BWIPP completo (~1 MB), es esperado
  build: { chunkSizeWarningLimit: 1500 },
});
