# wasmparser validator

This directory contains the compressed, import-free Wasm verifier used by
`lib/renderer/wasm-control.js`. The browser runs it in the renderer's private
realm. Page scripts cannot access the module, its memory or its exports.
The verifier supplements JavaScriptCore on builds that skip stack typing
after an unconditional branch. See [third-party notices](../../THIRD_PARTY_NOTICES.md)
for the licenses.

## Rebuilding

The reference build used Rust 1.96.0 on aarch64 Linux and Bun
`1.5.0-canary.1+086e1593d`. Only the maintainer rebuilding the binary
needs the Rust tools. The browser loads a fixed asset.

In an empty build directory, fetch the unmodified inputs and verify them
before extraction.

```sh
set -eu
curl -fLsS -o wasmparser.crate https://static.crates.io/crates/wasmparser/wasmparser-0.264.0.crate
curl -fLsS -o bitflags.crate https://static.crates.io/crates/bitflags/bitflags-2.13.2.crate
curl -fLsS -o std.tar.xz https://static.rust-lang.org/dist/2026-05-28/rust-std-1.96.0-wasm32-unknown-unknown.tar.xz
sha256sum -c - <<'SUMS'
fef67d509e777f18cd3854c71b8ed194dec928860e306f620077d9b7c9b32224  wasmparser.crate
3ded4057c258ba199e2d26386d3af3780957ecaee6c4ef4041c6b4b8b97c0b06  bitflags.crate
5a360604f50aaf62320bd2201f6e97113bbdb2a93881c66889dd90cdbaab51a0  std.tar.xz
SUMS
tar -xf wasmparser.crate
tar -xf bitflags.crate
tar -xf std.tar.xz --strip-components=2 --wildcards 'rust-std-*/rust-std-wasm32-unknown-unknown/lib/rustlib/*'
```

Save this adapter as `validator.rs`. The caller must fill exactly the
reserved byte range, then pass the same pointer and length to `check`
once. The validator releases the allocation and returns zero on success
or the one-based offset of a validation error.

```rust
extern crate wasmparser;
#[no_mangle]
pub extern "C" fn reserve(size:usize)->*mut u8 {
    let mut buffer=Vec::<u8>::with_capacity(size);
    let raw=buffer.as_mut_ptr();
    core::mem::forget(buffer);
    raw
}
#[no_mangle]
pub unsafe extern "C" fn check(ptr:*mut u8, len:usize)->u32 {
    let bytes=Vec::from_raw_parts(ptr,len,len);
    let mut validator=wasmparser::Validator::new_with_features(wasmparser::WasmFeatures::all());
    match validator.validate_all(&bytes) {Ok(_)=>0,Err(e)=>e.offset() as u32+1}
}
```

Compile without Cargo and compress the resulting module.

```sh
set -eu
export LC_ALL=C
build_validator_component() {
  rustc --target wasm32-unknown-unknown --sysroot "$PWD" \
    -C panic=abort -C opt-level=3 -C debuginfo=0 -C strip=symbols -C codegen-units=1 \
    -C linker="$(rustc --print sysroot)/lib/rustlib/aarch64-unknown-linux-gnu/bin/rust-lld" \
    --remap-path-prefix "$PWD"=/build "$@"
}
build_validator_component --crate-type rlib --crate-name bitflags --edition 2021 \
  bitflags-2.13.2/src/lib.rs -o libbitflags.rlib
build_validator_component --crate-type rlib --crate-name wasmparser --edition 2024 \
  --extern bitflags=libbitflags.rlib --cfg 'feature="validate"' --cfg 'feature="features"' \
  --cfg 'feature="simd"' --cfg 'feature="prefer-btree-collections"' \
  wasmparser-0.264.0/src/lib.rs -o libwasmparser.rlib
build_validator_component --crate-type cdylib --edition 2021 -C lto=fat -L dependency=. \
  --extern wasmparser=libwasmparser.rlib validator.rs -o validator.wasm
bun -e 'const bytes=await Bun.file("validator.wasm").bytes()
if(WebAssembly.Module.imports(new WebAssembly.Module(bytes)).length)throw Error("unexpected imports")
await Bun.write("validator.wasm.zst",Bun.zstdCompressSync(bytes,{level:19}))'
sha256sum -c - <<'SUMS'
1d1cb04b4042c937619ae9eb98bfb2f2ff0d6c26ad52f6f789f34ef33dd43d5c  validator.wasm
a1407dff574212a9b2b3e46bcd3019e544fdc2cf48854450fc6ea0bad9a48e40  validator.wasm.zst
SUMS
```

A different zstd implementation may encode the stream differently. Verify
the uncompressed hash and run `bun test test/wasm-core-realms.test.js`
after updating the asset.
