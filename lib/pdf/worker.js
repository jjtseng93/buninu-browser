import {init} from "../../vendor/pdfium/dist/index.js";
import {installPdfFonts} from "./fonts.js";
import {saveCopy} from "./write.js";

// No page code, URL resolution or network fetches here. Load the exact module
// verified by tools/check-pdfium.js. This build has neither V8 nor XFA.
let lib, wasm, scratch, ready;
async function initialize() {
  const wasmBinary = await Bun.file(new URL("../../vendor/pdfium/dist/pdfium.wasm", import.meta.url)).arrayBuffer();
  lib = await init({wasmBinary});
  lib.PDFiumExt_Init();
  wasm = lib.pdfium;
  installPdfFonts(lib, alloc);
  scratch = alloc(32);
}
function alloc(size) {
  const ptr = wasm._malloc(size);
  if (!ptr) throw Error("Not enough memory for PDF.");
  return ptr;
}
let source, length, doc, pages, canCopy, canEdit;

function open(password = "") {
  if (doc) throw Error("PDF is already open.");
  if (typeof password !== "string" || password.length > 1024) throw Error("Invalid password.");
  const handle = lib.FPDF_LoadMemDocument(source, length, password);
  if (!handle) {
    if (lib.FPDF_GetLastError() === 4) return {passwordRequired:true};
    throw Error("Invalid or unsupported PDF.");
  }
  try {
    const count = lib.FPDF_GetPageCount(handle);
    if (!count || count > 10000) throw Error("PDF must have between 1 and 10,000 pages.");
    pages = [];
    for (let index = 0; index < count; index++) {
      if (!lib.FPDF_GetPageSizeByIndexF(handle, index, scratch)) throw Error("Invalid PDF page.");
      const [width, height] = wasm.HEAPF32.subarray(scratch / 4, scratch / 4 + 2);
      if (!(width > 0 && height > 0 && width <= 1e6 && height <= 1e6))
        throw Error("Invalid PDF page size.");
      pages.push({width, height});
    }
    const permissions = lib.FPDF_GetDocPermissions(handle);
    canCopy = (permissions & 16) !== 0;
    // Avoid silently removing passwords or signing restrictions on export.
    canEdit = lib.FPDF_GetSecurityHandlerRevision(handle) === -1 && (permissions & 40) === 40 &&
      lib.FPDF_GetSignatureCount(handle) <= 0;
    doc = handle;
    return {pages, canEdit, canCopy};
  } finally {
    if (!doc) lib.FPDF_CloseDocument(handle);
  }
}

function render(page, {width, turns = 0}) {
  const w = lib.FPDF_GetPageWidth(page), h = lib.FPDF_GetPageHeight(page);
  const ratio = turns % 2 ? w / h : h / w;
  if (!(width > 0 && Number.isFinite(width) && ratio > 0 && Number.isFinite(ratio)))
    throw Error("Invalid render dimensions.");
  // Limit both dimensions as well as total resident pixels, including at zoom.
  width = Math.max(1, Math.floor(Math.min(width, 4096, 4096 / ratio, Math.sqrt(4194304 / ratio))));
  const height = Math.max(1, Math.min(4096, Math.round(width * ratio)));
  const bitmap = lib.FPDFBitmap_Create(width, height, 0);
  if (!bitmap) throw Error("Unable to allocate PDF page.");
  try {
    lib.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
    // FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER. BGRx -> RGBx on opaque paper.
    lib.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, turns, 0x11);
    const start = lib.FPDFBitmap_GetBuffer(bitmap);
    const pixels = wasm.HEAPU8.slice(start, start + width * height * 4);
    return {width, height, pixels};
  } finally {
    lib.FPDFBitmap_Destroy(bitmap);
  }
}

function extract(page, {turns = 0, geometry = false}) {
  if (!canCopy) throw Error("Copying is disabled for this PDF.");
  const textPage = lib.FPDFText_LoadPage(page);
  if (!textPage) throw Error("Unable to read PDF text.");
  let ptr;
  try {
    const count = Math.min(100000, lib.FPDFText_CountChars(textPage));
    if (count <= 0) return {text:""};
    ptr = alloc(2 * (count + 1));
    const n = lib.FPDFText_GetText(textPage, 0, count, ptr);
    if (n <= 1) return {text:""};
    const text = Buffer.from(wasm.HEAPU8.buffer, ptr, 2 * (n - 1)).toString("utf16le");
    if (!geometry) return {text};
    // PDFium's internal indices include characters omitted from the text
    // buffer. Keep selection offsets in the same UTF-16 space as JS strings.
    const boxes = new Float32Array(text.length * 4);
    const unit = 100000;
    const device = (x, y) => {
      lib.FPDF_PageToDevice(page, 0, 0, unit, unit, turns, x, y, scratch, scratch + 4);
      return [wasm.HEAP32[scratch / 4] / unit, wasm.HEAP32[scratch / 4 + 1] / unit];
    };
    for (let i = 0; i < text.length; i++) {
      const index = lib.FPDFText_GetCharIndexFromTextIndex(textPage, i);
      if (index < 0 || !lib.FPDFText_GetCharBox(textPage, index, scratch, scratch+8, scratch+16, scratch+24)) continue;
      const [left,right,bottom,top] = wasm.HEAPF64.subarray(scratch / 8, scratch / 8 + 4);
      const [x1,y1] = device(left,top), [x2,y2] = device(right,bottom);
      boxes.set([Math.min(x1,x2),Math.min(y1,y2),Math.max(x1,x2),Math.max(y1,y2)], i*4);
    }
    return {text, boxes};
  } finally {
    if (ptr) wasm._free(ptr);
    lib.FPDFText_ClosePage(textPage);
  }
}

function execute(command) {
  const {type, index, turns = 0} = command;
  if (type === "open") return open(command.password);
  if (!doc) throw Error("Open a PDF first.");
  if (type === "save") {
    if (!canEdit) throw Error("This PDF is read-only.");
    return saveCopy({lib, source, length, alloc, scratch}, pages, command.pages);
  }
  if (!Number.isInteger(index) || !pages[index] || !Number.isInteger(turns) || turns < 0 || turns > 3)
    throw Error("Invalid PDF page or rotation.");
  const page = lib.FPDF_LoadPage(doc, index);
  if (!page) throw Error("Unable to load PDF page.");
  try {
    if (type === "render") return render(page, command);
    if (type === "text") return extract(page, command);
    throw Error("Unknown PDF request.");
  } finally {
    lib.FPDF_ClosePage(page);
  }
}

// Install the handler synchronously. Bun can deliver the first request
// while an entry module with top-level await is still loading.
self.onmessage = async ({data:{id, command, bytes}}) => {
  try {
    await (ready ??= initialize());
    if (!source) {
      length = bytes.byteLength;
      source = alloc(length);
      wasm.HEAPU8.set(bytes, source);
    }
    const result = execute(command);
    const buffer = (result.pixels ?? result.boxes ?? result)?.buffer;
    self.postMessage({id, result}, buffer ? [buffer] : []);
  } catch (error) {
    self.postMessage({id, error:String(error?.message ?? error)});
  }
};
