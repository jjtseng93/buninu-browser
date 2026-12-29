// Apply a snapshot to a second PDFium document. No changes (including a
// half-finished save) can affect the reader, undo history or original download.
import {PDF_BYTE_LIMIT} from "./session.js";

const subtypes = new Map([["line", 4], ["rect", 5], ["highlight", 9],
  ["text", 13], ["image", 13], ["pen", 15]]);
const rotation = n => Number.isInteger(n) && n >= 0 && n < 4;
const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;
function check(ok, message = "Could not write PDF annotation.") {
  if (!ok) throw Error(message);
  return ok;
}

function validate(pages, count) {
  check(Array.isArray(pages) && pages.length > 0 && pages.length <= count, "Invalid PDF page count.");
  const keep = new Set();
  let bytes = 0, points = 0, marks = 0;
  for (const {index, turns, annotations} of pages) {
    check(Number.isInteger(index) && index >= 0 && index < count && !keep.has(index) &&
      rotation(turns) && Array.isArray(annotations), "Invalid PDF page order.");
    keep.add(index);
    for (const m of annotations) {
      check(++marks <= 2000 && subtypes.has(m.kind) && rotation(m.turns) &&
        Array.isArray(m.points) && m.points.length >= 2 && m.points.length <= 8192 &&
        (m.kind === "pen" || m.points.length === 2) && (points += m.points.length) <= 100000 &&
        m.points.every(p => Array.isArray(p) && p.length === 2 && p.every(unit)), "Invalid annotation geometry.");
      if (m.kind === "image" || m.kind === "text") {
        const {width, height, pixels} = m.stamp;
        check([width,height].every(n => Number.isInteger(n) && n >= 1 && n <= 4096) &&
          pixels instanceof Uint8Array && pixels.length === width * height * 4 &&
          (bytes += pixels.length) <= 32*1024*1024, "Invalid or oversized PDF stamp.");
        if (m.kind === "text") check(typeof m.text === "string" && m.text.length <= 4096 && !m.text.includes("\0"));
      } else {
        check(typeof m.color === "string" && /^#[0-9a-f]{6}$/i.test(m.color) &&
          Number.isFinite(m.width) && m.width >= 0.1 && m.width <= 72);
      }
    }
  }
  return keep;
}

function wide({lib, alloc}, text, use) {
  const bytes = Buffer.from(text + "\0", "utf16le"), ptr = alloc(bytes.length);
  try {
    lib.pdfium.HEAPU8.set(bytes, ptr);
    check(use(ptr));
  } finally {
    lib.pdfium._free(ptr);
  }
}

// A stamp's image axes point right and up. Derive them from three corners
// so existing /Rotate and CropBox offsets also apply to signature images.
function stamp(state, doc, annot, mark, corners) {
  const {lib} = state;
  const {width,height,pixels} = mark.stamp;
  const [tl,,br,bl] = corners;
  if (mark.kind === "text") wide(state, mark.text, ptr => lib.FPDFAnnot_SetStringValue(annot, "Contents", ptr));
  const bitmap = check(lib.FPDFBitmap_Create(width, height, 1));
  let image;
  try {
    const start = lib.FPDFBitmap_GetBuffer(bitmap);
    const target = lib.pdfium.HEAPU8;
    for (let i = 0; i < pixels.length; i += 4) {
      target[start+i] = pixels[i+2];
      target[start+i+1] = pixels[i+1];
      target[start+i+2] = pixels[i];
      target[start+i+3] = pixels[i+3];
    }
    image = check(lib.FPDFPageObj_NewImageObj(doc));
    check(lib.FPDFImageObj_SetBitmap(0, 0, image, bitmap));
    check(lib.FPDFImageObj_SetMatrix(image, br[0]-bl[0], br[1]-bl[1], tl[0]-bl[0], tl[1]-bl[1], bl[0], bl[1]));
    check(lib.FPDFAnnot_AppendObject(annot, image));
    image = 0; // ownership transferred to the annotation
  } finally {
    if (image) lib.FPDFPageObj_Destroy(image);
    lib.FPDFBitmap_Destroy(bitmap);
  }
}

// Device coordinates at the rotation active when a stroke was made. The
// document's final rotation is applied only after all annotations are in place.
function annotate(state, doc, page, mark) {
  const {lib, alloc, scratch} = state;
  const wasm = lib.pdfium;
  function point([x, y]) {
    const scale = 1000000;
    check(lib.FPDF_DeviceToPage(page, 0, 0, scale, scale, mark.turns,
      Math.round(x * scale), Math.round(y * scale), scratch, scratch+8));
    const a = wasm.HEAPF64[scratch/8], b = wasm.HEAPF64[scratch/8+1];
    check(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) < 1e9 && Math.abs(b) < 1e9);
    return [a,b];
  }
  const {kind, width} = mark;
  const isStamp = kind === "text" || kind === "image";
  const isHighlight = kind === "highlight";
  const [[x,y],[x2,y2]] = mark.points;
  const points = (kind === "line" || kind === "pen" ? mark.points :
    [[x,y],[x2,y],[x2,y2],[x,y2]]).map(point);
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const pad = isStamp || isHighlight ? 0 : width / 2;
  const rect = [Math.min(...xs)-pad, Math.max(...ys)+pad, Math.max(...xs)+pad, Math.min(...ys)-pad];
  const annot = check(lib.FPDFPage_CreateAnnot(page, subtypes.get(kind)));
  try {
    wasm.HEAPF32.set(rect, scratch / 4);
    check(lib.FPDFAnnot_SetRect(annot, scratch));
    check(lib.FPDFAnnot_SetFlags(annot, 4)); // printable
    if (isStamp) return stamp(state, doc, annot, mark, points);
    const rgb = mark.color.slice(1).match(/../g).map(c => parseInt(c,16));
    check(lib.FPDFAnnot_SetColor(annot, 0, ...rgb, isHighlight ? 92 : 255));
    if (isHighlight) {
      const [tl,tr,br,bl] = points;
      wasm.HEAPF32.set([...tl,...tr,...bl,...br], scratch/4);
      check(lib.FPDFAnnot_AppendAttachmentPoints(annot, scratch));
    } else {
      check(lib.FPDFAnnot_SetBorder(annot, 0, 0, width));
      if (kind === "pen") {
        const ptr = alloc(points.length*8);
        try {
          wasm.HEAPF32.set(points.flat(), ptr/4);
          check(lib.FPDFAnnot_AddInkStroke(annot, ptr, points.length) >= 0);
        } finally { wasm._free(ptr); }
      } else if (kind === "line") {
        wasm.HEAPF32.set(points.flat(), scratch/4);
        check(lib.EPDFAnnot_SetLine(annot, scratch, scratch+8));
      }
    }
    // A normal appearance stream makes the same mark visible in readers
    // that don't synthesize appearances. Only numeric operands are emitted.
    const number = n => n.toFixed(4);
    const path = points.map((p,i) => p.map(number).join(" ") + (i ? " l" : " m")).join("\n");
    const color = rgb.map(n => number(n/255)).join(" ");
    const appearance = isHighlight ? `/GS gs ${color} rg\n${path}\nh f` :
      `${color} RG ${number(width)} w 1 J 1 j\n${path}\n${kind === "rect" ? "h " : ""}S`;
    wide(state, appearance, ptr => lib.FPDFAnnot_SetAP(annot, 0, ptr));
  } finally {
    lib.FPDFPage_CloseAnnot(annot);
  }
}

function serialize({lib, alloc}, doc) {
  const writer = check(lib.PDFiumExt_OpenFileWriter(), "Could not create PDF writer.");
  try {
    check(lib.FPDF_SaveAsCopy(doc, writer, 0), "Could not save PDF.");
    const size = lib.PDFiumExt_GetFileWriterSize(writer);
    check(size > 0 && size <= PDF_BYTE_LIMIT, "Saved PDF exceeds 64 MiB.");
    const ptr = alloc(size);
    try {
      check(lib.PDFiumExt_GetFileWriterData(writer, ptr, size) === size, "Incomplete PDF output.");
      return lib.pdfium.HEAPU8.slice(ptr, ptr + size);
    } finally { lib.pdfium._free(ptr); }
  } finally { lib.PDFiumExt_CloseFileWriter(writer); }
}

export function saveCopy(state, original, pages) {
  const {lib, source, length, scratch} = state;
  const keep = validate(pages, original.length);
  const doc = check(lib.FPDF_LoadMemDocument(source, length, null), "Could not reopen PDF.");
  try {
    for (const {index, turns, annotations} of pages) {
      if (!turns && !annotations.length) continue;
      const page = check(lib.FPDF_LoadPage(doc, index), "Could not open PDF page.");
      try {
        for (const mark of annotations) annotate(state, doc, page, mark);
        if (turns) lib.FPDFPage_SetRotation(page, (lib.FPDFPage_GetRotation(page) + turns) % 4);
      } finally { lib.FPDF_ClosePage(page); }
    }
    // Preserve the existing catalog, links and text. Don't rasterize pages
    // or import them into a new, empty PDF.
    const order = [];
    for (let i = original.length - 1; i >= 0; i--) {
      if (keep.has(i)) order.push(i);
      else lib.FPDFPage_Delete(doc, i);
    }
    order.reverse();
    check(lib.FPDF_GetPageCount(doc) === pages.length, "Could not remove PDF page.");
    for (let i = 0; i < pages.length; i++) {
      if (order[i] === pages[i].index) continue;
      const from = order.indexOf(pages[i].index, i);
      lib.pdfium.HEAP32[scratch / 4] = from;
      check(lib.FPDF_MovePages(doc, scratch, 1, i), "Could not reorder PDF pages.");
      order.splice(i, 0, ...order.splice(from, 1));
    }
    return serialize(state, doc);
  } finally { lib.FPDF_CloseDocument(doc); }
}
