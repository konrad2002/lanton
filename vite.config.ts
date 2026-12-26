import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const target = 'http://localhost:3001';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    port: 3000,
    host: true,
    proxy: {
      '/api': target,
      '/photos': target,
      '/steam': target,
      '/ext': target,
      '/live': { target, ws: true },
    },
  },
});
