import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  // Two static pages: the tool, and the explainer at /how-it-works/.
  build: { rolldownOptions: { input: { main: page('./index.html'), explainer: page('./how-it-works/index.html') } } },
  // Both GIF libraries are loaded from the worker; listing them avoids a mid-session re-optimise.
  optimizeDeps: { include: ['gifenc', 'gifuct-js'] },
  server: { port: 5173 },
  preview: { port: 4173 },
});
