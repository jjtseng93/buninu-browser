import '../../vendor/ses/dist/ses.mjs';
import { strict as assert } from 'node:assert';
import { createPageRenderer } from '../../lib/renderer/page-renderer.js';
import { prepareClassicScript } from '../../lib/renderer/prepared-script-cache.js';
import { prepareModuleSource } from '../../lib/renderer/module-preparation.js';

const rootSource = "console.log('ROOT_EXECUTED'); document.title = 'Prepared root ran';";
const unusedSource = "console.log('UNUSED_EXECUTED'); export const unused = 1;";
const inlineSource = "/*" + "x".repeat(20_000) + "*/console.log('INLINE_EXECUTED');";
const changingSource = "/*" + "x".repeat(20_000) + "*/console.log('STALE_INLINE_EXECUTED');";
const styles = Promise.withResolvers();
const preparedRoot = Promise.withResolvers();
const fetches = [], dualFetches = [], preparations = [], messages = [], errors = [];
let stylesReleased = false;
const resource = (url, source, contentType = 'text/javascript') => ({
  ok: true, url, contentType, body: new TextEncoder().encode(source),
});

const renderer = await createPageRenderer({
  reportError: error => errors.push(String(error)),
  consoleMessage: (_level, text) => messages.push(String(text)),
  rewriteScript(source, options) {
    preparations.push({ source, options, stylesReleased });
    if (!options) return Promise.resolve(prepareClassicScript(source));
    const result = prepareModuleSource(source, options.mode);
    if (source === rootSource) preparedRoot.resolve();
    return Promise.resolve(result);
  },
  fetchResource(url, _kind, acceptsPrepared, moduleScript) {
    fetches.push(url);
    if (url.endsWith('/data.json')) {
      assert.equal(moduleScript, true, 'declared module preload requests prepared code');
      return Promise.resolve({...resource(url, '{"value":42}', 'application/json'),
        preparedModule:prepareModuleSource("throw Error('wrong module type')", 'ses')});
    }
    if (url.endsWith('/dual.js')) {
      dualFetches.push(acceptsPrepared);
      const source = "console.log('DUAL_EXECUTED')";
      return Promise.resolve(acceptsPrepared ? {
        ok:true, url, prepared:prepareClassicScript(source),
      } : resource(url, source));
    }
    if (url.endsWith('/classic.js')) return Promise.resolve({
      ok:true, url, prepared:{code:"console.log('CLASSIC_EXECUTED')", parsed:true, strict:false},
      get body() { throw new Error('Prepared classic script read its original body'); },
    });
    if (url.endsWith('/held.css')) return styles.promise;
    if (url.endsWith('/priority.svg')) return Promise.resolve(resource(url,
      '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>', 'image/svg+xml'));
    if (url.endsWith('/root.js')) return Promise.resolve(resource(url, rootSource));
    if (url.endsWith('/unused.js')) return Promise.resolve(resource(url, unusedSource));
    throw Error(`Unexpected resource: ${url}`);
  },
});
lockdown({
  errorTaming: 'safe', overrideTaming: 'severe', consoleTaming: 'unsafe',
  localeTaming: 'unsafe', stackFiltering: 'concise', reporting: 'none',
});

// A regression that postpones module preparation until after CSS must fail
// rather than deadlock this fixture.
async function bounded(promise, description) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(`${description} did not finish`)), 5000);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

try {
  renderer.resize(100, 100, 1);
  renderer.setScripting('ses');
  const loading = renderer.loadDocument({
    url: 'https://module.test/preload',
    source: `<!doctype html><title>Not executed yet</title>
      <link rel="stylesheet" href="/held.css">
      <link rel="modulepreload" href="/unused.js">
      <script type="module" src="/root.js"></script>
      <script src="/classic.js"></script>
      <script>${inlineSource}</script>
      <script>document.getElementById("changing").textContent = "console.log('REPLACEMENT_EXECUTED')";</script>
      <script id="changing">${changingSource}</script>
      <img src="/priority.svg" alt=""><p>Module preload</p>`,
  });
  await bounded(preparedRoot.promise, 'Root preparation while CSS is pending');
  // Let the cache's completion reaction run so this also exercises reuse of
  // an already prepared result, not only joining an outstanding worker call.
  await Promise.resolve();
  assert.deepEqual(preparations, [{
    source: rootSource, options: { type: 'module', mode: 'ses' }, stylesReleased: false,
  }], 'inline classic preparation must wait for CSS');
  const classicFetch = fetches.findIndex(url => url.endsWith('/classic.js'));
  const imageFetch = fetches.findIndex(url => url.endsWith('/priority.svg'));
  assert.ok(classicFetch >= 0 && classicFetch < imageFetch,
    'external classic scripts should fetch ahead of images while CSS is pending');
  assert.deepEqual(messages, [], 'preparing a source must not execute it before CSS');
  assert.equal(fetches.filter(url => url.endsWith('/unused.js')).length, 1,
    'modulepreload-only resources should still be fetched');

  stylesReleased = true;
  styles.resolve(resource('https://module.test/held.css', 'p { color: red; }', 'text/css'));
  await bounded(loading, 'First paint');
  await bounded(renderer.whenLoaded(), 'Module execution');
  assert.equal(preparations.filter(record => record.source === rootSource).length, 1,
    'the realm must consume the prepared root module without preparing it again');
  assert.deepEqual(preparations.filter(record => !record.options), [
    {source:inlineSource, options:undefined, stylesReleased:true},
    {source:changingSource, options:undefined, stylesReleased:true},
  ], 'large inline classic scripts should still use off-thread preparation');
  assert.equal(fetches.filter(url => url.endsWith('/root.js')).length, 1);
  assert.equal(fetches.filter(url => url.endsWith('/classic.js')).length, 1);
  assert.deepEqual(messages, ['CLASSIC_EXECUTED', 'INLINE_EXECUTED', 'REPLACEMENT_EXECUTED', 'ROOT_EXECUTED']);
  assert.equal(renderer.title(), 'Prepared root ran');
  assert.deepEqual(errors, []);
  await renderer.loadDocument({
    url:'https://module.test/dual',
    source:'<!doctype html><script src="/dual.js"></script><script type="module" src="/dual.js"></script>',
  });
  await bounded(renderer.whenLoaded(), 'Classic and module with the same URL');
  assert.deepEqual(dualFetches, [true, false]);
  assert.deepEqual(messages.slice(-2), ['DUAL_EXECUTED', 'DUAL_EXECUTED']);
  assert.deepEqual(errors, []);
  await renderer.loadDocument({
    url:'https://module.test/json-import',
    source:`<link rel="modulepreload" href="/data.json">
      <script type="module">import data from "/data.json" with {type:"json"}; console.log(data.value);</script>`,
  });
  await bounded(renderer.whenLoaded(), 'JSON import from a prepared module preload');
  assert.equal(messages.at(-1), '42');
  assert.deepEqual(errors, []);
  process.stdout.write('module preload preparation passed\n');
} finally {
  // Release a held fetch even after an assertion fails; disposal then prevents
  // any late completion from reviving the old document.
  styles.resolve(resource('https://module.test/held.css', '', 'text/css'));
  renderer.dispose();
}
