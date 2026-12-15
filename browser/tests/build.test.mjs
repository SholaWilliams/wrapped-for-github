import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url));

function runBuild(injectedSource) {
  const plugins = injectedSource ? [{
    name: 'loopfolio-test-import',
    enforce: 'pre',
    transform(source, id) {
      if (id.replaceAll('\\', '/').endsWith('/browser/src/main.tsx')) {
        return injectedSource + '\n' + source;
      }
    },
  }] : [];
  return build({ configFile, plugins, logLevel: 'silent', build: { write: false } });
}

test('browser build rejects Node built-ins in the client', async () => {
  await assert.rejects(runBuild('import "node:fs";'), /Loopfolio browser cannot import Node built-in "node:fs"/);
});

test('browser build rejects local files outside its client source', async () => {
  await assert.rejects(runBuild('import "../tests/build.test.mjs?raw";'), /Loopfolio browser cannot load file outside its client source/);
});

test('browser build emits only its HTML, script and stylesheet', async () => {
  const result = await runBuild();
  const names = result.output.map(file => file.fileName);
  assert.equal(names.length, 3);
  // One of each, whatever order the hashes happen to sort in.
  assert.equal(names.filter(name => /^assets\/index-[\w-]+\.css$/.test(name)).length, 1);
  assert.equal(names.filter(name => /^assets\/index-[\w-]+\.js$/.test(name)).length, 1);
  assert.equal(names.filter(name => name === 'index.html').length, 1);
});

test('browser build rejects a local file referenced by an asset URL', async () => {
  await assert.rejects(
    runBuild('console.log(new URL("../tests/build.test.mjs", import.meta.url));'),
    /Loopfolio browser cannot emit an unapproved file/,
  );
});

test('browser build rejects inline file assets', async () => {
  await assert.rejects(
    runBuild('console.log(new URL("../tests/build.test.mjs?inline", import.meta.url));'),
    /Loopfolio browser cannot emit an inline asset/,
  );
});
