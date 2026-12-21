import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { createHash } from 'crypto';

/**
 * Emits dist/sw.js from src/pwa/sw.template.js.
 * The precache list is the set of built JS/CSS files (content-hashed) plus the
 * small static PWA files, and the cache version is a hash of that list, so a
 * new build always gets a new cache and the old one is discarded.
 * Large media (PDF manuals, artwork) is left to the normal HTTP cache.
 */
function serviceWorkerPlugin(): Plugin {
  const staticFiles = [
    '/offline.html',
    '/manifest.webmanifest',
    '/favicon.png',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
  ];
  return {
    name: 'learnspace-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.values(bundle)
        .map((file) => file.fileName)
        .filter((name) => /\.(js|css)$/.test(name))
        .map((name) => '/' + name)
        .sort();
      const urls = [...staticFiles, ...built];
      const version = createHash('sha256').update(urls.join('|')).digest('hex').slice(0, 12);
      const template = fs.readFileSync(path.resolve(__dirname, 'src/pwa/sw.template.js'), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace('__SW_VERSION__', version)
          .replace('__PRECACHE_URLS__', JSON.stringify(urls, null, 2)),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    base: '/', // 🔥 VERY IMPORTANT FOR NGINX ROOT SERVING

    plugins: [react(), serviceWorkerPlugin()],

    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },

    server: {
      port: 8001,
      host: true,
      proxy: {
        '/api': {
          target: 'http://localhost:5001',
          changeOrigin: true,
          secure: false,
        },
        '/uploads': {
          target: 'http://localhost:5001',
          changeOrigin: true,
          secure: false,
        },
        '/static': {
          target: 'http://localhost:5001',
          changeOrigin: true,
          secure: false,
        },
      },
    },

    build: {
      outDir: 'dist',
      sourcemap: mode === 'development',
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom', 'axios'],
            ui: ['react-router-dom', 'react-hook-form', 'yup'],
            charts: ['recharts'],
            icons: ['lucide-react'],
          },
        },
      },
    },

    define: {
      'import.meta.env.VITE_API_URL': JSON.stringify(env.VITE_API_URL || ''),
    },
  };
});
