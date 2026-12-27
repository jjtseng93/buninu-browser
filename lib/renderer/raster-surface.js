const rasterSurfaces = new WeakMap();
const opacityKernels = new WeakMap();
// Built from raster-opacity.wat. Import the existing CanvasKit memory so the
// SIMD scan reads raster pixels without copying them into a second heap.
const opacityModuleBytes = 'AGFzbQEAAAABCQFgBH9/f38BfwISAQZyYXN0ZXIGbWVtb3J5AgABAwIBAAcKAQZvcGFxdWUAAAqqAQGnAQICfwF7QYCAgHj9ESEGAkADQCADRQ0BIAAhBCAAIAFqIQUCQANAIAUgBGtBwABJDQEgBiAGIAT9AAQAIAT9AAQQ/U4gBP0ABCAgBP0ABDD9Tv1O/U79N/2jAUUEQEEADwsgBEHAAGohBAwACwsCQANAIAQgBU8NASAELQADQf8BRwRAQQAPCyAEQQRqIQQMAAsLIAAgAmohACADQQFrIQMMAAsLQQEL';
let opacityModule;

function rasterOpacity(kit, start, width, height, stride) {
  const memory = kit.wasmMemory;
  if (!memory || memory.buffer !== kit.HEAPU8.buffer) return null;
  let kernel = opacityKernels.get(memory);
  if (kernel === undefined) {
    try {
      opacityModule ??= new WebAssembly.Module(Buffer.from(opacityModuleBytes, 'base64'));
      kernel = new WebAssembly.Instance(opacityModule, { raster: { memory } }).exports.opaque;
    } catch { kernel = null; }
    opacityKernels.set(memory, kernel);
  }
  if (!kernel) return null;
  return stride === width
    ? kernel(start, width * height * 4, 0, 1)
    : kernel(start, width * 4, stride * 4, height);
}

const alphaMask = new Uint32Array(Uint8Array.of(0, 0, 0, 255).buffer)[0] | 0;

/** Skia's fast software blending uses premultiplied pixels internally.
 * Readback/export still explicitly requests ordinary unpremultiplied RGBA.
 * Keep the allocation tied to its own CanvasKit instance, including finalizers.
 */
export function makeRasterSurface(kit,width,height,options) {
  const wide=options?.float,p3=options?.p3;
  const stride=width*(wide?8:4);
  if(stride*height>0x7fffffff)return null;
  const memory=kit.Malloc(Uint8Array,stride*height);
  let surface;
  try {
    surface=kit.MakeRasterDirectSurface({width,height,
      colorType:wide?kit.ColorType.RGBA_F16:kit.ColorType.RGBA_8888,alphaType:kit.AlphaType.Premul,
      colorSpace:p3?kit.ColorSpace.DISPLAY_P3:kit.ColorSpace.SRGB},memory,stride);
    if(!surface){kit.Free(memory);return null;}
    surface.getCanvas().clear(options?.alpha===false?kit.BLACK:kit.TRANSPARENT);
    // The raw-copy and SIMD opacity paths assume 8-bit sRGB pixels.
    if(!wide&&!p3)rasterSurfaces.set(surface,{kit,memory,width,height});
    let disposed=false;
    surface.dispose=()=>{
      if(disposed)return;
      disposed=true;rasterSurfaces.delete(surface);
      try {surface.delete();} finally {kit.Free(memory);}
    };
    return surface;
  } catch(error) {surface?.delete();kit.Free(memory);throw error;}
}

/** Copy known RGBA/SRGB raster storage without Skia's alpha conversion.
 * Premultiplied and straight RGB are identical only when every copied alpha
 * is 255. Unknown surfaces and translucent straight-alpha output keep using
 * readPixels. Never retain a WASM heap view: growth replaces its buffer.
 */
export function copyRasterSurfacePixels(surface,target,{x=0,y=0,width,height,
  offset=0,stride=width*4,premultiplied=false}={}) {
  const owned=rasterSurfaces.get(surface);
  if(!owned||!(target instanceof Uint8Array))return false;
  if(![x,y,width,height,offset,stride].every(Number.isSafeInteger)
    ||x<0||y<0||width<1||height<1||offset<0||stride<width*4
    ||x+width>owned.width||y+height>owned.height
    ||offset+(height-1)*stride+width*4>target.length)return false;
  const source = rasterPixels(owned,x,y,width,height,premultiplied);
  if (!source || target.buffer === source.buffer) return false;
  const sourceStride=owned.width*4;
  if(width===owned.width && stride===sourceStride){
    target.set(source.subarray(y*sourceStride,(y+height)*sourceStride),offset);
    return true;
  }
  for(let row=0;row<height;row++){
    const begin=(y+row)*sourceStride+x*4;
    target.set(source.subarray(begin,begin+width*4),offset+row*stride);
  }
  return true;
}

// Borrowed for synchronous read-only work after flush. A subsequent draw or
// WASM allocation can invalidate this view; never retain it across either.
export function opaqueRasterRegion(surface, {x,y,width,height}) {
  const owned=rasterSurfaces.get(surface);
  if (!owned || ![x,y,width,height].every(Number.isSafeInteger) || x<0 || y<0 ||
      width<1 || height<1 || x+width>owned.width || y+height>owned.height) return null;
  const bytes=rasterPixels(owned,x,y,width,height,false);
  return bytes && {bytes,offset:(y*owned.width+x)*4,stride:owned.width*4};
}

function rasterPixels(owned,x,y,width,height,premultiplied) {
  const {kit,memory}=owned;
  const bytes=owned.width*owned.height*4;
  const start=memory.byteOffset;
  if(!Number.isSafeInteger(start)||start<0||start+bytes>kit.HEAPU8.byteLength)return null;
  const source=new Uint8Array(kit.HEAPU8.buffer,start,bytes);
  if (!premultiplied) {
    if (width * height >= 256) {
      const opaque = rasterOpacity(kit, start + (y * owned.width + x) * 4, width, height, owned.width);
      if (opaque !== null) return opaque ? source : null;
    }
    // CanvasKit malloc aligns the RGBA rows. Reduce eight pixels at once;
    // all alpha bits survive the AND only if every pixel is opaque.
    if (start % 4 !== 0) return null;
    const words = new Uint32Array(source.buffer, start, bytes / 4);
    if (!opaquePixelRows(words, y * owned.width + x, width, height, owned.width)) return null;
  }
  return source;
}

// All eight alpha bytes must be 255 for their bitwise intersection to be 255.
// Words use the host byte order, including when this scans a decoded JS frame.
export function opaquePixelRows(words, start, width, height, stride) {
  for (let row = 0; row < height; row++) {
    let i = start + row * stride;
    const end = i + width;
    for (; i + 7 < end; i += 8) {
      const common = words[i] & words[i+1] & words[i+2] & words[i+3]
        & words[i+4] & words[i+5] & words[i+6] & words[i+7];
      if ((common & alphaMask) !== alphaMask) return false;
    }
    for (; i < end; i++) if ((words[i] & alphaMask) !== alphaMask) return false;
  }
  return true;
}

// Trim only completely transparent rows of an isolated raster layer. The
// original filter still runs at the full surface origin and resolution.
export function paintedRasterRows(surface) {
  const owned = rasterSurfaces.get(surface);
  if (!owned) return null;
  const {width, height} = owned;
  const source = rasterPixels(owned, 0, 0, width, height, true);
  if (!source || source.byteOffset % 4) return null;
  const pixels = new Uint32Array(source.buffer, source.byteOffset, width * height);
  let first = 0, end = pixels.length;
  while (first < end && !pixels[first]) first++;
  while (end > first && !pixels[end - 1]) end--;
  return {top:Math.floor(first / width), bottom:Math.ceil(end / width)};
}
