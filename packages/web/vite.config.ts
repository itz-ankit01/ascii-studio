import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  // Both GIF libraries are loaded from the worker; listing them avoids a mid-session re-optimise.
  optimizeDeps: { include: ['gifenc', 'gifuct-js'] },
  server: { port: 5173 },
  preview: { port: 4173 },
});
