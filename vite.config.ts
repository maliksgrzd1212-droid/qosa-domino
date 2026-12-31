import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const root = resolve(import.meta.dirname, 'src/client');
export default defineConfig({
  root, base: './', plugins: [react()], publicDir: resolve(root, 'public'),
  build: { outDir: resolve(import.meta.dirname, 'dist/web'), emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 900,
    rollupOptions: { input: { index: resolve(root, 'index.html'), admin: resolve(root, 'admin.html'), sayt: resolve(root, 'sayt.html'), mexfilik: resolve(root, 'mexfilik.html') } } },
  server: { proxy: { '/ws': { target: 'ws://localhost:3000', ws: true, changeOrigin: false }, '/admin/api': 'http://localhost:3000' } },
  test: { root: import.meta.dirname, include: ['tests/**/*.test.ts'] },
});
