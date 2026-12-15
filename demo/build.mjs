// Run from the repository root. Only the demo and the four named media files go into the site.
import { build } from 'vite';
import { copyFile, mkdir, access, readFile } from 'node:fs/promises';
let attacks = '';
try {
  const { onsets } = JSON.parse(await readFile('local/eastender-brass/features.json', 'utf8'));
  attacks = onsets.map((v) => Math.round(v * 15).toString(16)).join('');
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
  console.warn('No local brass analysis. Beat accents disabled.');
}
const out = 'local/loopfolio-demo/site';
await mkdir(out + '/media', { recursive: true });
await build({
  configFile: false,
  publicDir: false,
  define: { 'process.env.NODE_ENV': '"production"', __ATTACKS__: JSON.stringify(attacks) },
  build: {
    lib: { entry: 'demo/main.tsx', formats: ['iife'], name: 'Loopfolio', fileName: () => 'demo.js' },
    emptyOutDir: false,
    outDir: out,
  },
});
for (const file of ['index.html', 'style.css']) await copyFile('demo/' + file, out + '/' + file);
for (const font of ['Panchang-Bold', 'Switzer-Regular', 'Switzer-Medium']) {
  const file = font + '.woff2';
  await copyFile('web/public/fonts/' + file, out + '/media/' + file);
}
const excerpt = 'local/loopfolio-demo/media/eastender.mp3';
try {
  await access(excerpt);
  await copyFile(excerpt, out + '/media/eastender.mp3');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  console.warn('Missing local Eastender excerpt. Playback can run silently.');
}
