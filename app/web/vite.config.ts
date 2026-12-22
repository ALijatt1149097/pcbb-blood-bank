/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Tells the browser to start fetching the two typefaces straight away,
 * together with the script, instead of discovering them only once the page
 * has been drawn. Without this the text is drawn in a stand-in font first
 * and visibly jumps when the real one arrives.
 *
 * The font files get a fingerprint in their name when the app is built, so
 * the names cannot be written into index.html by hand. This adds them.
 */
function preloadFonts(): Plugin {
  return {
    name: 'pcbb-preload-fonts',
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        // Only the Latin files: they hold the letters this English page uses.
        const fonts = Object.keys(context.bundle ?? {}).filter((file) => /-latin-wght-normal-[\w-]+\.woff2$/.test(file));
        return fonts.map((file) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${file}`, crossorigin: '' },
          injectTo: 'head' as const,
        }));
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadFonts()],
  server: {
    port: 5173,
    // While developing, anything starting with /api is passed on to the API
    // server, so the browser sees one website and cookies just work.
    proxy: {
      '/api': 'http://localhost:4000',
      // The simulated payment page, as in nginx.conf.
      '^/fake-pay/pay/': { target: 'http://localhost:4200', rewrite: (path) => path.replace(/^\/fake-pay/, '') },
      // Short share links, as in nginx.conf.
      '^/s/[a-z0-9]+$': { target: 'http://localhost:4000', rewrite: (path) => path.replace(/^\/s\//, '/api/share/appeals/') },
    },
  },
  // "npm test" runs the files ending in .test.ts or .test.tsx. They run in
  // jsdom, a stand-in for a browser, so screens can be drawn and clicked
  // without opening a real one.
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    css: false,
  },
});
