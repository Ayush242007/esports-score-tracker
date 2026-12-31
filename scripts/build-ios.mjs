import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const outDir = path.join(repoRoot, process.env.IOS_OUT_DIR || 'dist/ios');

await build({
  configFile: false,
  root: repoRoot,
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Score Tracker',
        short_name: 'ScoreTracker',
        description: 'Premium iOS Esports Score Tracker — by ayushtarani',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: 'index.html',
      },
    }),
  ],
  build: {
    outDir,
    emptyOutDir: true,
    rollupOptions: {
      input: path.join(repoRoot, 'ios.html'),
      output: {
        manualChunks: {
          charts: ['recharts'],
          pdf: ['jspdf', 'jspdf-autotable'],
        },
      },
    },
  },
});

const iosHtmlOut = path.join(outDir, 'ios.html');
const indexHtmlOut = path.join(outDir, 'index.html');
if (fs.existsSync(iosHtmlOut)) {
  fs.renameSync(iosHtmlOut, indexHtmlOut);
}

// Fix Workbox precache entry so it caches index.html instead of the renamed ios.html (which 404s)
const swOut = path.join(outDir, 'sw.js');
if (fs.existsSync(swOut)) {
  const swContent = fs.readFileSync(swOut, 'utf8');
  const patched = swContent.replace(/url:"ios\.html"/g, 'url:"index.html"');
  fs.writeFileSync(swOut, patched, 'utf8');
}

console.log('Built iOS Liquid Glass site to:', outDir);
