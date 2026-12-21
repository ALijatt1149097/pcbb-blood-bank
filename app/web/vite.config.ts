import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // While developing, anything starting with /api is passed on to the API
    // server, so the browser sees one website and cookies just work.
    proxy: { '/api': 'http://localhost:4000' },
  },
});
