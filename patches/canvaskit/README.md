# CanvasKit loader patches

`usr/lib/canvaskit/canvaskit.js` differs from `canvaskit-wasm@0.41.1`'s
`package/bin/canvaskit.js`; the change dates from Buninu Linux (`initramfs/lib/canvaskit/`).
`wasm-binary.patch` records it: honor an explicitly supplied `wasmBinary`
before fetch and bypass streaming instantiation when those bytes are supplied.
This lets Bun load the separately distributed WASM without relying on browser
fetch behavior. `wasm-memory.patch` exposes the existing memory to the
browser's internal raster readback code so it can check alpha with SIMD
without copying the pixels. Patch paths are relative to `usr/lib/canvaskit`.
The distributed loader includes both patches.

SHA-256:

- Official JS: `1336e9130e2b7644cb1b36562e720efdf61fbca4dc048e040aaf2de0872fb999`
- Distributed JS: `7b67596021d41a62816dc05a9c1aa1504de48074807823cc8348ed051a26f3cc`
- Official and distributed WASM: `bd669c88bd033eaf62d673103a42231a737c6d12e4cc99f8548b2784b5772430`

To verify the distributed loader, apply the patches to the official JS and compare the files.

```sh
curl -sL https://registry.npmjs.org/canvaskit-wasm/-/canvaskit-wasm-0.41.1.tgz | tar xz package/bin/canvaskit.js
patch -s package/bin/canvaskit.js < patches/canvaskit/wasm-binary.patch
patch -s package/bin/canvaskit.js < patches/canvaskit/wasm-memory.patch
cmp package/bin/canvaskit.js usr/lib/canvaskit/canvaskit.js
```
