import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Paths are relative to the project root: run the npm scripts from there.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // changeOrigin rewrites Host to 127.0.0.1:4319, which the API's Host check accepts.
    proxy: { '/api': { target: 'http://127.0.0.1:4319', changeOrigin: true } }
  }
});
