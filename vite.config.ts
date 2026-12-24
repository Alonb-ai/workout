import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

// Set base from env so the same config works for:
//   - local dev/preview (base = "/")
//   - GitHub Pages project site at https://<user>.github.io/workout/ (base = "/workout/")
// Override at build time with: BASE_PATH=/workout/ npm run build
const BASE = process.env.BASE_PATH ?? '/';

const KEY_PATTERN = /sk-ant-[A-Za-z0-9_-]{16,}/;

/**
 * Fails any build that contains a Claude API key (pasted into source, or
 * leaked in through an env var). The app never carries one: estimates without
 * the user's own key go through the proxy in ai-worker/, which holds the key.
 */
function refuseLeakedKey(): Plugin {
  return {
    name: 'irontrack-refuse-leaked-key',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const [file, out] of Object.entries(bundle)) {
        const text = out.type === 'chunk' ? out.code : typeof out.source === 'string' ? out.source : '';
        if (KEY_PATTERN.test(text)) this.error(`${file} contains a Claude API key; the app must never ship one.`);
      }
    },
  };
}

export default defineConfig({
  base: BASE,
  plugins: [
    react(),
    refuseLeakedKey(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Iron Track — מעקב כוח ותוספים',
        short_name: 'Iron Track',
        description: 'אפליקציית מעקב אימוני כוח ותוספים בעברית',
        lang: 'he',
        dir: 'rtl',
        theme_color: '#0b0d10',
        background_color: '#0b0d10',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '.',
        scope: '.',
        categories: ['health', 'fitness', 'lifestyle'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,webp,svg,woff2}'],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: true,
    port: 5173,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          dexie: ['dexie', 'dexie-react-hooks'],
          charts: ['recharts'],
          dnd: ['@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities'],
          motion: ['framer-motion'],
        },
      },
    },
  },
});
