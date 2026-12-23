# CanvasKit loader patches

`usr/lib/canvaskit/canvaskit.js` differs from `canvaskit-wasm@0.41.1`'s
`package/bin/canvaskit.js`; the change dates from Buninu Linux (`initramfs/lib/canvaskit/`).
`wasm-binary.patch` records it: honor an explicitly supplied `wasmBinary`
before fetch and bypass streaming instantiation when those bytes are supplied.
This lets Bun load the separately distributed WASM without relying on browser
fetch behavior. `wasm-memory.patch` exposes the existing memory to the
browser's internal raster readback code so it can check alpha with SIMD
without copying the pixels. `wasm-module.patch` retains the compiled module
and lets dedicated workers instantiate it synchronously on first canvas use.
Each worker owns its instance and memory. Patch paths are relative to
`usr/lib/canvaskit`. The distributed loader includes all three patches.

SHA-256:

- Official JS: `1336e9130e2b7644cb1b36562e720efdf61fbca4dc048e040aaf2de0872fb999`
- Distributed JS: `9db58c7b984f7db2ede73def3388dc8be42ad4560e20520eb6ce74f749b5d297`
- Official and distributed WASM: `bd669c88bd033eaf62d673103a42231a737c6d12e4cc99f8548b2784b5772430`

To verify the distributed loader, apply the patches to the official JS and compare the files.

```sh
curl -sL https://registry.npmjs.org/canvaskit-wasm/-/canvaskit-wasm-0.41.1.tgz | tar xz package/bin/canvaskit.js
patch -s package/bin/canvaskit.js < patches/canvaskit/wasm-binary.patch
patch -s package/bin/canvaskit.js < patches/canvaskit/wasm-memory.patch
patch -s package/bin/canvaskit.js < patches/canvaskit/wasm-module.patch
cmp package/bin/canvaskit.js usr/lib/canvaskit/canvaskit.js
```
