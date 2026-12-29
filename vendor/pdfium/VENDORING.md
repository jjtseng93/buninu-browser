# PDFium for Buninu

The pinned distribution is [@embedpdf/pdfium 2.15.1](https://registry.npmjs.org/@embedpdf/pdfium/-/pdfium-2.15.1.tgz).
The browser loads the local ESM wrapper and supplies the local wasmBinary.
No install script, CDN request, native library or PDF-supplied script is needed.

## Files and verification

The following files are byte-for-byte copies from the npm tarball.

| Path under package/ | Destination |
| --- | --- |
| dist/index.js | vendor/pdfium/dist/index.js |
| dist/pdfium.wasm | vendor/pdfium/dist/pdfium.wasm |
| LICENSE | LICENSES/embedpdf.txt |
| LICENSE.pdfium | LICENSES/pdfium.txt |

`tools/check-pdfium.js` pins their individual SHA-256 hashes and the registry
SHA-512 integrity value of the whole archive. Run from the project root.

```sh
bun tools/check-pdfium.js                          # offline
bun tools/check-pdfium.js /path/to/pdfium-2.15.1.tgz
bun tools/check-pdfium.js --upstream               # compare against npm
```

For an update, inspect the new release, verify its archive against the
registry integrity value, then copy only those four files, revise the pins
and notices, and rerun the comparison and PDF tests. Keep all adaptations
in lib/pdf. Do not edit the generated glue.

## Source

The [v2 branch release commit](https://github.com/embedpdf/embed-pdf-viewer/tree/dfb2df818065c704a0241beb0791e2fd0d55a10e/packages/pdfium)
contains the same wasm at `src/vendor/pdfium.wasm` and both licenses.
The similarly named repository tag points at a different package layout.
The v2 build pins [PDFium fork 73a041a](https://github.com/embedpdf/runtime/tree/73a041a5c1aaffa09ebb64f1981ff501cb91a41c)
in the pdfium-src submodule. See the package's Dockerfile (Emscripten 3.1.70),
scripts/build.sh (CPU, V8 and XFA disabled), build/compile.esm.sh and
rollup.config.js for the upstream build. The npm archive is the reference
for the bundled JS. We do not assume that rebuilding produces identical bytes.

See [third-party notices](../../THIRD_PARTY_NOTICES.md) for the JS, PDFium,
its dependencies and the Emscripten runtime.
