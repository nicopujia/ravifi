import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const sharedSrc = fileURLToPath(new URL('../shared/src/index.ts', import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  resolve: { alias: { '@ravifi/shared': sharedSrc } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
    // The CSP forbids inline scripts and styles; Vite must emit external assets only.
    cssCodeSplit: true,
    modulePreload: { polyfill: false },
    rollupOptions: { output: { inlineDynamicImports: false } },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8410',
      '/robots.txt': 'http://127.0.0.1:8410',
    },
  },
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: null,
      manifestFilename: 'manifest.webmanifest',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
      manifest: {
        name: 'Ravifi',
        short_name: 'Ravifi',
        description: 'An occasional, photo-led fitness progress journal.',
        display: 'standalone',
        scope: '/',
        start_url: '/timeline',
        background_color: '#f4f5f4',
        theme_color: '#f4f5f4',
        icons: [
          { src: '/icons/raven-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/raven-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/raven-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/raven-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
});
