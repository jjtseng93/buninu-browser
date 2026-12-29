import {readFileSync} from "node:fs";

// PDFium ships its base fonts. Only handle requests for missing CJK fonts,
// leaving Latin and symbol substitution to PDFium. Load the browser's TTC
// on first use and expose the requested face and SFNT tables, not a path.
const faces = new Map([[128, "JP"], [129, "KR"], [134, "SC"], [136, "TC"]]);

export function installPdfFonts(lib, alloc) {
  const wasm = lib.pdfium;
  let file;
  const offsets = new Map(), names = new Map();
  function map(_self, _weight, _italic, charset) {
    if (!faces.has(charset)) return 0;
    if (!file) file = readFileSync(new URL("../../usr/share/fonts/NotoSansCJK-Regular.ttc", import.meta.url));
    if (!offsets.has(charset)) {
      const index = [...faces.keys()].indexOf(charset);
      offsets.set(charset, file.readUInt32BE(12 + 4 * index));
      names.set(charset, Buffer.from("Noto Sans CJK " + faces.get(charset) + "\0"));
    }
    return charset;
  }
  function copy(bytes, target, size) {
    if (!bytes) return 0;
    if (target && size >= bytes.length) wasm.HEAPU8.set(bytes, target);
    return bytes.length;
  }
  function table(_self, handle, tag, target, size) {
    const face = offsets.get(handle);
    if (!face) return 0;
    if (tag === 0x74746366) return copy(file, target, size); // 'ttcf'
    if (!tag) return copy(file.subarray(face), target, size);
    const count = file.readUInt16BE(face + 4);
    for (let i = 0; i < count; i++) {
      const entry = face + 12 + 16 * i;
      if (file.readUInt32BE(entry) !== tag) continue;
      const offset = file.readUInt32BE(entry + 8);
      return copy(file.subarray(offset, offset + file.readUInt32BE(entry + 12)), target, size);
    }
    return 0;
  }
  // wasm32 layout of FPDF_SYSFONTINFO (public/fpdf_sysfontinfo.h).
  // This table and its callbacks live for the lifetime of the Worker.
  const fields = [1, 0, wasm.addFunction(() => {}, "vii"),
    wasm.addFunction(map, "iiiiiiii"), 0, wasm.addFunction(table, "iiiiii"),
    wasm.addFunction((_, h, p, n) => copy(names.get(h), p, n), "iiiii"),
    wasm.addFunction((_, h) => h, "iii"), wasm.addFunction(() => {}, "vii")];
  const info = alloc(fields.length * 4);
  wasm.HEAPU32.set(fields, info / 4);
  lib.FPDF_SetSystemFontInfo(info);
}
