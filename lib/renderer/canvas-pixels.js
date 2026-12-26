import {encodingString} from './encoding-string.js';
import {validPixelSpace} from './image-data.js';

// Read dictionary members exactly once, in Web IDL order. This runs only
// on the first getContext call, before allocating any raster resources.
export function contextSettings(options) {
  const value=options?.attributes;
  const error=options?.typeError??(message=>new TypeError(message));
  const string=(raw,fallback)=>raw===undefined?fallback:encodingString(raw,(_,message)=>error(message));
  const a=value?.alpha;
  const alpha=a===undefined||Boolean(a);
  const colorSpace=string(value?.colorSpace,'srgb');
  if(!validPixelSpace(colorSpace))throw error('Invalid canvas color space');
  const colorType=string(value?.colorType,'unorm8');
  if(colorType!=='unorm8'&&colorType!=='float16')throw error('Invalid canvas color type');
  const desynchronized=Boolean(value?.desynchronized);
  const tone=value?.toneMapping;
  if(tone!=null&&typeof tone!=='object'&&typeof tone!=='function')throw error('Expected a tone mapping dictionary');
  const mode=string(tone?.mode,'standard');
  if(mode!=='standard'&&mode!=='extended')throw error('Invalid tone mapping mode');
  const willReadFrequently=Boolean(value?.willReadFrequently);
  // The CPU shim exposes sRGB and Display P3 surfaces. Keep linear spaces
  // in floating point until the API boundary to avoid clipping dark values.
  const p3=colorSpace.startsWith('display-p3');
  return {alpha,colorSpace,colorType,desynchronized,mode,willReadFrequently,
    float:colorType==='float16'||colorSpace.endsWith('-linear'),p3,
    storageSpace:p3?'display-p3':'srgb'};
}

export function contextAttributes(settings,prototype) {
  const {alpha,colorSpace,colorType,desynchronized,mode,willReadFrequently}=settings;
  const toneMapping=Object.setPrototypeOf({mode},prototype);
  return Object.setPrototypeOf({alpha,colorSpace,colorType,desynchronized,toneMapping,willReadFrequently},prototype);
}

// Skia unpremultiplies into a temporary allocation. The JS shim does not
// return a Float16Array on its own, so use an explicit destination/stride.
// Never expose an alias of the WASM heap to page code.
export function readCanvasPixels(kit,state,x,y,width,height) {
  const {float:wide,storageSpace:colorSpace,p3}=state.pixels;
  const stride=width*(wide?8:4);
  const memory=kit.Malloc(Uint8Array,stride*height);
  try {
    const result=state.canvas.readPixels(x,y,{width,height,
      alphaType:kit.AlphaType.Unpremul,colorType:wide?kit.ColorType.RGBA_F16:kit.ColorType.RGBA_8888,
      colorSpace:p3?kit.ColorSpace.DISPLAY_P3:kit.ColorSpace.SRGB},memory,stride);
    if(!result)throw new Error('Canvas readback failed');
    const Pixels=wide?Float16Array:Uint8ClampedArray;
    const data=new Pixels(kit.HEAPU8.buffer,memory.byteOffset,width*height*4).slice();
    return {width,height,data,colorSpace,wide};
  } finally {kit.Free(memory);}
}
