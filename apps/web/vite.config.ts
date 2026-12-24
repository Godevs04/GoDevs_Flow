import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import { PAGES, writePage } from './src/home/head.ts';

/**
 * Gives every public page an HTML file with its own head (about.html, contact.html, ...). Everything else shares
 * app.html, and shop.html for the online stores of customers. The host answers an unknown address with 404.html, which
 * still starts the app, so a route that is missing in vercel.json works for people all the same.
 */
function pageFiles(): Plugin {
  return {
    name: 'page-files',
    transformIndexHtml: { order: 'post', handler: (html, ctx) => (ctx.server ? writePage(html, new URL(ctx.originalUrl ?? '/', 'http://local').pathname) : html) },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const index = bundle['index.html'];
        if (index?.type !== 'asset') throw new Error('page-files: index.html is missing in the build');
        const html = String(index.source);
        for (const path of [...Object.keys(PAGES).filter((p) => p !== '/'), '/app', '/shop/', '/404']) {
          this.emitFile({ type: 'asset', fileName: `${path.split('/')[1]}.html`, source: writePage(html, path) });
        }
        index.source = writePage(html, '/');
      },
    },
  };
}

// Without the API's address the published site looks fine, but every request is answered by its own home page.
if (process.env.VERCEL_ENV === 'production' && !process.env.VITE_API_ORIGIN?.startsWith('https://')) {
  throw new Error('Set VITE_API_ORIGIN for Production in Vercel to the https address of the API, for example https://api.godevsflow.com');
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pageFiles()],
  server: {
    // IPv4 explicitly: "localhost" resolves to ::1 on some hosts (GitHub's Ubuntu runners), where the API
    // proxy, Playwright and CI's readiness check all use 127.0.0.1.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Same-origin API in dev so the SameSite=Strict refresh cookie works. GDF_API_TARGET points it at another API, for
    // example a hosted one that has no domain yet; hosts find the service by its own name, hence changeOrigin.
    proxy: { '/api': { target: process.env.GDF_API_TARGET ?? 'http://127.0.0.1:4000', changeOrigin: Boolean(process.env.GDF_API_TARGET), ws: true } },
  },
  // No source maps: they would publish the source code with its comments.
  build: { target: 'es2022' },
});
