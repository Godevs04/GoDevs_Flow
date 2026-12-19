import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // Same-origin API in dev so the SameSite=Strict refresh cookie works.
    proxy: { '/api': { target: process.env.GDF_API_TARGET ?? 'http://127.0.0.1:4000', changeOrigin: false, ws: true } },
  },
  build: { sourcemap: true, target: 'es2022' },
});
