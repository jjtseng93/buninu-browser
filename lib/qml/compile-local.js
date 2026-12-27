import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadQmlGraphSync } from './loader.js';
import { generateQmlProgram } from './compiler.js';

// Synchronous calls and background jobs use the same resolver and generator.
// Only the application renderer installs and evaluates the returned factory.
export function compileLocal(href, {externalSingletons,importRoots,shellRoot,log}, track) {
  const timingStart = performance.now();
  let filesRead = 0;
  if (new URL(href).protocol !== 'file:')
    throw Error('Application components must be local files');
  track(fileURLToPath(href));
  const source = readFileSync(fileURLToPath(href), 'utf8');
  const fetchResource = (url) => {
    filesRead++;
    if (new URL(url).protocol !== 'file:')
      throw Error('Local component imports must be local files');
    track(fileURLToPath(url));
    try {
      return { status: 200, body: readFileSync(fileURLToPath(url)) };
    } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'ENOTDIR')
        return { status: 404 };
      throw e;
    }
  };
  const graph = loadQmlGraphSync(source, href, fetchResource, {
    importRoots,
    shellRoot,
  });
  const graphDone = performance.now();
  const program = generateQmlProgram(source, href, {
    graph,
    component: true,
    externalSingletons,
  });
  if (log) console.error(`qml compile: ${href}: graph ${Math.round(graphDone-timingStart)}ms, compile ${Math.round(performance.now()-graphDone)}ms, ${filesRead} reads`);
  return program;
}
