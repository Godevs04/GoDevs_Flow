import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// Without the API's address the published site looks fine, but every request is answered by its own home page.
if (process.env.VERCEL_ENV === 'production' && !process.env.VITE_API_ORIGIN?.startsWith('https://')) {
  throw new Error('Set VITE_API_ORIGIN for Production in Vercel to the https address of the API, for example https://api.godevsflow.com');
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // IPv4 explicitly: "localhost" resolves to ::1 on some hosts (GitHub's Ubuntu runners), where the API
    // proxy, Playwright and CI's readiness check all use 127.0.0.1.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Same-origin API in dev so the SameSite=Strict refresh cookie works.
    proxy: { '/api': { target: process.env.GDF_API_TARGET ?? 'http://127.0.0.1:4000', changeOrigin: false, ws: true } },
  },
  build: { sourcemap: true, target: 'es2022' },
});
