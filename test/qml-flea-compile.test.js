// Coverage inventory against unchanged sources. Compilation is not a runtime claim.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadQmlGraphSync } from '../lib/qml/loader.js';
import { createQmlDocument } from '../lib/qml/document.js';
import { parseQml } from '../lib/qml/parser.js';
import { fleaSandbox } from './helpers/flea-sandbox.js';

const flea = process.env.BUNINU_FLEA_ROOT;
const omarchy = process.env.BUNINU_OMARCHY_ROOT;

describe('Flea source inventory', () => {
  if (!flea || !omarchy) {
    test.skip('requires BUNINU_FLEA_ROOT and BUNINU_OMARCHY_ROOT', () => {});
    return;
  }
  const dir = resolve(flea, 'ui');
  const components = readdirSync(dir).filter(name => name.endsWith('.qml')).sort();
  let sandbox;
  beforeAll(() => { sandbox = fleaSandbox(flea, omarchy); });
  afterAll(() => sandbox?.close());

  test('all QML files parse and both PDF surfaces are included', () => {
    let parsed = 0;
    function parseDirectory(path) {
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        const file = join(path, entry.name);
        if (entry.isDirectory()) parseDirectory(file);
        else if (entry.name.endsWith('.qml')) {
          parseQml(readFileSync(file, 'utf8'));
          parsed++;
        }
      }
    }
    parseDirectory(dir);
    expect(parsed).toBeGreaterThanOrEqual(239);
    expect(components.length).toBeGreaterThanOrEqual(233);
    expect(components).toContain('PdfViewer.qml');
    expect(components).toContain('PreviewPdf.qml');
    console.log(`Flea: ${parsed} QML parsed, ${components.length} top-level components to compile.`);
  }, 60000);

  // Each fresh graph has its own timeout and reports the failing entry point.
  for (const name of components) {
    test('compiles ' + name, () => {
      const file = join(dir, name);
      const url = Bun.pathToFileURL(file).href;
      const source = readFileSync(file, 'utf8');
      const graph = loadQmlGraphSync(
        source,
        url,
        href => ({ body: readFileSync(new URL(href)) }),
        { importRoots: [Bun.pathToFileURL(sandbox.values.QML_IMPORT_PATH + '/').href] },
      );
      const result = createQmlDocument(source, url, { graph, component: true });
      const error = result.document.querySelector('p')?.textContent;
      if (error) throw Error(error);
      expect(result.document).toBeDefined();
    }, 60000);
  }
});
