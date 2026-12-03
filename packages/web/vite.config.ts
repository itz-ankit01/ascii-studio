import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { PAGES, seo } from './seo.ts';

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode }) => {
  const siteUrl = loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL.replace(/\/$/, '');
  return {
    plugins: [react(), tailwindcss(), seo(siteUrl)],
    worker: { format: 'es' },
    // One static HTML page per entry in seo.ts.
    build: {
      rolldownOptions: {
        input: Object.fromEntries(PAGES.map((p) => [p.path.replaceAll('/', '') || 'main', page(`./${p.file}`)])),
      },
    },
    // Both GIF libraries are loaded from the worker; listing them avoids a mid-session re-optimise.
    optimizeDeps: { include: ['gifenc', 'gifuct-js'] },
    server: { port: 5173 },
    preview: { port: 4173 },
  };
});
