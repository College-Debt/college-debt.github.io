import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig, type Plugin } from 'vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const entriesDir = resolve(rootDir, 'src/entries');

function discoverEntries(dir: string): Record<string, string> {
  if (!existsSync(dir)) return {};
  const entries: Record<string, string> = {};
  for (const file of readdirSync(dir)) {
    const ext = extname(file);
    if (ext === '.ts' || ext === '.js') {
      entries[basename(file, ext)] = resolve(dir, file);
    }
  }
  return entries;
}

/**
 * Emits gitignored static/js/dist/precache-shell.json listing precached entry
 * bundles (status.js, site-chrome.js) and their imported chunks so static/sw.js
 * can precache the full offline module graph.
 */
function shellPrecacheManifestPlugin(outDir: string): Plugin {
  return {
    name: 'cd-shell-precache-manifest',
    writeBundle(_options, bundle) {
      const files = new Set<string>();
      const queue = ['status.js', 'site-chrome.js'];
      while (queue.length > 0) {
        const fileName = queue.shift()!;
        const chunk = bundle[fileName];
        if (!chunk || chunk.type !== 'chunk' || files.has(fileName)) continue;
        files.add(fileName);
        for (const imp of chunk.imports) {
          if (!files.has(imp)) queue.push(imp);
        }
      }
      const urls = [...files].map((f) => {
        const baseUrl = `/js/dist/${f}`;
        if (f.startsWith('chunks/')) return baseUrl;
        const hash = createHash('sha256').update(readFileSync(resolve(outDir, f))).digest('hex').slice(0, 12);
        return `${baseUrl}?v=${hash}`;
      });
      writeFileSync(resolve(outDir, 'precache-shell.json'), JSON.stringify(urls, null, 2) + '\n');
    },
  };
}

export default defineConfig(({ mode }) => {
  const isDev = mode === 'development';
  const outDir = resolve(rootDir, 'static/js/dist');

  return {
    plugins: [vue(), shellPrecacheManifestPlugin(outDir)],
    // Hugo owns ./public as its build output; keep Vite from copying it into static/js/dist.
    publicDir: false,
    base: '/js/dist/',
    resolve: {
      alias: {
        '@': resolve(rootDir, 'src'),
      },
    },
    build: {
      outDir,
      emptyOutDir: true,
      sourcemap: isDev,
      minify: !isDev,
      rollupOptions: {
        input: discoverEntries(entriesDir),
        output: {
          format: 'es',
          entryFileNames: '[name].js',
          chunkFileNames: 'chunks/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
  };
});
