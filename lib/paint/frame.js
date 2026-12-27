import {fastPng} from './fast-png.js';

/**
 * Compositor frames: a raster tile of the page plus where it sits, and the
 * two operations the compositor needs without CanvasKit: cutting the
 * viewport out of a tile and encoding it (with Bun.Image).
 *
 * A tile covers a rectangle of the page in CSS pixels (x, y, width, height)
 * rasterized at `scale` device pixels per CSS pixel; `pixels` is RGBA
 * (unpremultiplied), `pixelWidth` x `pixelHeight`.
 */

/**
 * On Windows Bun.Image tries the system's WIC decoder first and reports a WIC failure as an
 * error instead of falling back to its own. The BMP wrapper below is plain 32-bit BITMAPV4
 * with BI_BITFIELDS, which Bun's own decoder reads exactly as on Linux, but a WIC that
 * cannot decode it (LiberNT's) would fail every encode, and with it the compositor
 * worker's startup. Only decode and the HEIC/AVIF/TIFF codecs differ by backend; PNG, JPEG and
 * WebP always use Bun's own codecs, so other platforms are left as they are.
 */
export function preferBuiltInImageCodecs(platform = process.platform, image = globalThis.Bun?.Image) {
  if (platform === "win32" && image) image.backend = "bun";
}
preferBuiltInImageCodecs();

/**
 * The viewport's device pixels at a scroll position. Parts of the viewport
 * the tile does not cover show the page background, as Chrome's compositor
 * shows a checkerboard until the missing tiles are rasterized.
 * The returned pixels may be a view of the immutable tile. Callers must not
 * modify them, including while an asynchronous image encoder is using them.
 * @returns {{ pixels: Uint8Array, width: number, height: number }}
 */
export function cropViewport(tile, scrollX, scrollY, viewportWidth, viewportHeight, exact = false) {
  const scale = tile.scale;
  const width = Math.max(1, Math.round((exact ? viewportWidth : Math.floor(viewportWidth)) * scale));
  const height = Math.max(1, Math.round((exact ? viewportHeight : Math.floor(viewportHeight)) * scale));
  const offsetX = Math.round((scrollX - tile.x) * scale);
  const offsetY = Math.round((scrollY - tile.y) * scale);
  // Raster tiles are normally viewport-wide. A full-width crop is already
  // contiguous RGBA, including a viewport cut out of a taller prepaint tile.
  if (offsetX === 0 && width === tile.pixelWidth && offsetY >= 0 && offsetY + height <= tile.pixelHeight) {
    const start = offsetY * width * 4;
    return { pixels: tile.pixels.subarray(start, start + width * height * 4), width, height };
  }
  const pixels = new Uint8Array(width * height * 4);
  const fromX = Math.max(0, -offsetX);
  const toX = Math.min(width, tile.pixelWidth - offsetX);
  // Background is only needed when the crop extends outside the raster tile.
  let rowFill = null;
  if (fromX > 0 || toX < width || offsetY < 0 || offsetY + height > tile.pixelHeight) {
    const fill = new Uint8Array(tile.background ?? [255, 255, 255, 255]);
    rowFill = new Uint8Array(width * 4);
    new Uint32Array(rowFill.buffer).fill(new Uint32Array(fill.buffer)[0]);
  }
  for (let row = 0; row < height; row++) {
    const sourceRow = row + offsetY;
    const target = row * width * 4;
    if (sourceRow < 0 || sourceRow >= tile.pixelHeight || toX <= fromX) {
      pixels.set(rowFill, target);
      continue;
    }
    if (fromX > 0 || toX < width) pixels.set(rowFill, target);
    const source = (sourceRow * tile.pixelWidth + fromX + offsetX) * 4;
    pixels.set(tile.pixels.subarray(source, source + (toX - fromX) * 4), target + fromX * 4);
  }
  return { pixels, width, height };
}

const IMAGE_FORMATS = new Set(["png", "jpeg", "webp"]);

/**
 * Fast PNG snapshots take straight RGBA. For other encodes Bun.Image does not read raw pixels, so
 * they are wrapped in an uncompressed BMP first. This copies the contiguous
 * pixel bytes once to add the header, without converting channels or rows.
 * @param {{ format?: "png" | "jpeg" | "webp", quality?: number, optimizeForSpeed?: boolean }} options
 */
export async function encodeImage(pixels, width, height, { format = "png", quality = 80, optimizeForSpeed = false } = {}) {
  return encodePixels(pixels, width, height, format, quality, optimizeForSpeed, "bytes");
}

/** CDP needs base64; let Bun produce it without copying encoded bytes into a Buffer. */
export async function encodeImageBase64(pixels, width, height, { format = "png", quality = 80, optimizeForSpeed = false } = {}) {
  return encodePixels(pixels, width, height, format, quality, optimizeForSpeed, "toBase64");
}

async function encodePixels(pixels, width, height, format, quality, optimizeForSpeed, terminal) {
  if (format === 'png' && optimizeForSpeed) return fastPng(pixels,width,height,terminal==='toBase64');
  const bitmap = rgbaBitmap(pixels, width, height);
  try {
    const image = new Bun.Image(bitmap);
    const kind = IMAGE_FORMATS.has(format) ? format : "png";
    const level = Math.min(100, Math.max(0, Number.isFinite(quality) ? quality : 80));
    const pipeline = kind === "png" ? image.png() : image[kind]({ quality: level });
    return await pipeline[terminal]();
  } finally {
    // Bun.Image borrows input until its terminal settles. Release only this
    // owned temporary afterwards, instead of waiting for a large-heap GC.
    // The caller's pixels and the encoded output remain independent.
    bitmap.buffer.transfer(0);
  }
}

/** A 32-bit BMP (BITMAPV4HEADER, BI_BITFIELDS in RGBA byte order, top-down rows) around RGBA pixels. */
export function rgbaBitmap(pixels, width, height) {
  const headerSize = 14 + 108;
  const bitmap = new Uint8Array(headerSize + pixels.byteLength);
  const view = new DataView(bitmap.buffer);
  view.setUint8(0, 0x42);
  view.setUint8(1, 0x4d);
  view.setUint32(2, bitmap.byteLength, true);
  view.setUint32(10, headerSize, true);
  view.setUint32(14, 108, true);
  view.setInt32(18, width, true);
  view.setInt32(22, -height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true);
  view.setUint32(30, 3, true);
  view.setUint32(34, pixels.byteLength, true);
  view.setUint32(54, 0x000000ff, true);
  view.setUint32(58, 0x0000ff00, true);
  view.setUint32(62, 0x00ff0000, true);
  view.setUint32(66, 0xff000000, true);
  view.setUint32(70, 0x73524742, true);
  bitmap.set(pixels, headerSize);
  return bitmap;
}

/** RGBA bytes for a CSS color string such as "rgba(255, 255, 255, 1)". */
export function backgroundBytes(color) {
  const match = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(String(color));
  if (!match) return [255, 255, 255, 255];
  return [Number(match[1]), Number(match[2]), Number(match[3]), Math.round(Number(match[4] ?? 1) * 255)];
}

/** Raw screenshot payload, owned independently of a recyclable raster tile. */
export function rawFrame(pixels, width, height, format, { takeOwnership = false, inputFormat = "rgba" } = {}) {
  if (!['rgba', 'bgra'].includes(format) || !['rgba', 'bgra'].includes(inputFormat) || width * height > 16777216) throw Error('Invalid raw screenshot');
  // Only private composition/crop snapshots may be consumed in place. The
  // default keeps raw captures independent of immutable/recyclable tiles.
  const data = takeOwnership && pixels.buffer instanceof ArrayBuffer && pixels.byteOffset % 4 === 0 ? pixels : new Uint8Array(pixels);
  if (format !== inputFormat) {
    // Swap R/B as packed pixels, preserving G and alpha (Bun targets are little-endian).
    const words = new Uint32Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 4));
    for (let i = 0; i < words.length; i++) {
      const p = words[i];
      words[i] = (p & 0xff00ff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff);
    }
  }
  return {format, width, height, pixels:data};
}

// CDP clip coordinates are document CSS pixels, not viewport-relative pixels.
export function captureViewport(tile, x, y, width, height, clip) {
  if (!clip) return withHeader(cropViewport(tile,x,y,width,height),tile,0,0);
  if (![clip.x,clip.y,clip.width,clip.height,clip.scale].every(Number.isFinite)
      || clip.width<=0 || clip.height<=0 || clip.scale<=0 || clip.scale>8)
    throw Error('Invalid screenshot clip');
  const w=Math.max(1,Math.round(clip.width*tile.scale*clip.scale));
  const h=Math.max(1,Math.round(clip.height*tile.scale*clip.scale));
  const sourceW=Math.max(1,Math.round(clip.width*tile.scale));
  const sourceH=Math.max(1,Math.round(clip.height*tile.scale));
  if(Math.max(w,h,sourceW,sourceH)>8192 || w*h>16777216 || sourceW*sourceH>16777216)
    throw Error('Invalid screenshot clip size');
  const frame=withHeader(cropViewport(tile,clip.x,clip.y,clip.width,clip.height,true),tile,
    Math.round((clip.x-x)*tile.scale),Math.round((clip.y-y)*tile.scale));
  if(clip.scale===1)return frame;
  const pixels=new Uint8Array(w*h*4);
  for(let row=0;row<h;row++)for(let col=0;col<w;col++) {
    const from=(Math.min(frame.height-1,Math.floor(row/clip.scale))*frame.width+Math.min(frame.width-1,Math.floor(col/clip.scale)))*4;
    pixels.set(frame.pixels.subarray(from,from+4),(row*w+col)*4);
  }
  return {pixels,width:w,height:h};
}

function withHeader(frame, tile, x, y) {
  const header = tile.fixedHeader;
  if (!header) return frame;
  const left = Math.max(x, 0), top = Math.max(y, 0);
  const right = Math.min(x + frame.width, header.width), bottom = Math.min(y + frame.height, header.height + 1);
  if (right <= left || bottom <= top) return frame;
  // A full-width crop can alias the leased document pixels.
  const pixels = frame.pixels.buffer === tile.pixels.buffer ? new Uint8Array(frame.pixels) : frame.pixels;
  for (let row = top; row < bottom; row++) {
    const start = (row * header.width + left) * 4;
    if (row === header.height) {
      // The final antialiased edge can be translucent. Both inputs are straight RGBA.
      let dst = ((row - y) * frame.width + left - x) * 4;
      for (let src = start; src < start + (right - left) * 4; src += 4, dst += 4) {
        const alpha = header.pixels[src + 3];
        if (!alpha) continue;
        const under = pixels[dst + 3] * (1 - alpha / 255);
        for (let c = 0; c < 3; c++)
          pixels[dst + c] = Math.round((header.pixels[src + c] * alpha + pixels[dst + c] * under) / (alpha + under));
        pixels[dst + 3] = Math.round(alpha + under);
      }
      break;
    }
    pixels.set(header.pixels.subarray(start, start + (right - left) * 4),
      ((row - y) * frame.width + left - x) * 4);
  }
  return {...frame, pixels};
}
