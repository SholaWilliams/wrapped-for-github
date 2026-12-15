import { realpathSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const browser = realpathSync.native(fileURLToPath(new URL('.', import.meta.url)));
const source = resolve(browser, 'src');
const entry = resolve(browser, 'index.html');
const dependencies = resolve(browser, '../node_modules');
const output = resolve(browser, '../local/loopfolio-browser/site');
const cache = resolve(browser, '../local/loopfolio-browser/cache');
const sourceExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.css']);

function within(directory: string, path: string) {
  const name = relative(directory, path);
  return name !== '..' && !name.startsWith('..' + sep) && !isAbsolute(name);
}

function clientBoundary(serving: boolean): Plugin {
  return {
    name: 'loopfolio-client-boundary',
    enforce: 'pre',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const [filename, file] of Object.entries(bundle)) {
          const script = file.type === 'chunk' && /^assets\/[\w-]+\.js$/.test(filename);
          const stylesheet = file.type === 'asset' && /^assets\/index-[\w-]+\.css$/.test(filename);
          if (filename !== 'index.html' && !script && !stylesheet) {
            this.error(`Loopfolio browser cannot emit an unapproved file: "${filename}".`);
          }
          const content = file.type === 'chunk' ? file.code : Buffer.from(file.source).toString('utf8');
          if (/\bdata:(?:[\w.+-]+\/[\w.+-]+)?(?:;[^,;\s"'()]*)*,/i.test(content)) {
            this.error(`Loopfolio browser cannot emit an inline asset in "${filename}".`);
          }
        }
      },
    },
    async resolveId(id, importer, options) {
      if (id.startsWith('node:') || isBuiltin(id)) {
        this.error(`Loopfolio browser cannot import Node built-in "${id}".`);
      }
      if (/^(?:https?:|\/\/)/i.test(id)) {
        this.error(`Loopfolio browser cannot import a remote module: "${id}".`);
      }

      const result = await this.resolve(id, importer, { ...options, skipSelf: true });
      if (!result) return null;

      const filename = result.id.split(/[?#]/, 1)[0];
      if (!isAbsolute(filename)) return result;
      const path = realpathSync.native(filename);
      if (path === entry || (within(source, path) && sourceExtensions.has(extname(path)))) return result;
      if (within(dependencies, path) || (serving && within(cache, path))) return result;

      this.error(`Loopfolio browser cannot load file outside its client source: "${id}".`);
    },
  };
}

export default defineConfig(({ command }) => ({
  root: browser,
  cacheDir: cache,
  publicDir: false,
  appType: 'spa',
  plugins: [clientBoundary(command === 'serve'), react()],
  server: {
    host: '127.0.0.1',
    fs: { allow: [source, entry, dependencies, cache] },
  },
  preview: { host: '127.0.0.1' },
  build: {
    outDir: output,
    emptyOutDir: true,
    sourcemap: false,
    assetsInlineLimit: 0,
  },
}));
