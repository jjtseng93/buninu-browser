import {contextSettings,contextAttributes,readCanvasPixels} from './canvas-pixels.js';
import {makeCanvasGradient} from './canvas-gradient.js';
import {canvasColor,canvasColorText,wideCanvasColor} from './canvas-color.js';
import {createWorkerGL} from "./webgl/worker-context.js";
import {roundRect,roundRectArguments} from './canvas-round-rect.js';
import {matrix2D,path2DRecord} from './canvas-path2d.js';
import {encodingString} from './encoding-string.js';
import {geometryNumber} from './geometry-number.js';
import {createImageDataInterface,imageDataBytes,imageDataRecord} from './image-data.js';
import {canvasFontString,setCanvasFont,setCanvasTextProperty} from './canvas-text-state.js';
import {canvasPathArity,canvasPathNumbers} from './canvas-path-arguments.js';
import {lineDashSequence} from './canvas-line-dash.js';
import {makeMultiDashedPath} from './canvas-dashed-path.js';
import {parseColorFilter, computedFilterOperations, filterMatrix} from '../style/color-filter.js';
/**
 * Page `<canvas>` 2d contexts, drawn by this process's CanvasKit.
 *
 * `loadGraphics` calls `setCanvasKit` with the instance the page is rasterized
 * with. A second CanvasKit cannot share images with that one, so a page canvas
 * is `CanvasKit.MakeCanvas`, not a separate software bitmap.
 *
 * MakeCanvas has no width or height. Setting either on the element disposes
 * that surface and opens another (HTML resets the bitmap and the drawing
 * state). The object the page holds stays the same and forwards to whichever
 * context is current.
 *
 * `getImageData` builds its array on `readPixels().buffer`, which can be the
 * whole WASM heap. The copy handed back is only the requested rectangle.
 */

// qml handle begin: consume local-QML DOM snapshots without exposing native images
import { drawQmlDomImage } from "../qml/canvas-dom.js";
// qml handle end

import { copyRasterSurfacePixels, makeRasterSurface } from "./raster-surface.js";

import { createSoftwareGL } from "./webgl/context.js";

let CanvasKit = null,createKit;

/** The CanvasKit `loadGraphics` instantiated. Page canvases share it. */
export function setCanvasKit(kit) {
  CanvasKit = kit;
}
// Dedicated workers share compiled code, never a mutable Skia heap. Most
// CPU workers draw nothing and should not allocate one at startup.
export function deferCanvasKit(create) {
  createKit=create;
}
/** The same CanvasKit, for code that makes images page canvases draw (ImageBitmap). */
export function canvasKit() {
  if (!CanvasKit && createKit) {
    const create=createKit;
    createKit=null;
    CanvasKit=create();
  }
  return CanvasKit;
}

const surfaces = new WeakMap();
const defaultImages = createImageDataInterface();
const transformArity = Object.freeze({scale:2,translate:2,rotate:1,transform:6,setTransform:0});
const maxFloat = 3.4028234663852886e38;
// A WeakMap does not release the malloc-backed CanvasKit surface. Track
// resources without retaining DOM nodes or context proxies, so either page
// teardown or collection of an unused canvas can release them.
const documentSurfaces = new WeakMap();
const documentChanges = new WeakMap();
const collectedContexts = new FinalizationRegistry(releaseSurface);
const DRAW_METHODS = new Set(["clearRect", "drawImage", "fill", "fillRect", "fillText", "stroke", "strokeRect", "strokeText"]);
const FILTERED_DRAW_METHODS = new Set(["drawImage", "fill", "fillRect", "fillText", "stroke", "strokeRect", "strokeText"]);
// The transparent part of the infinite source changes the destination in
// these Porter-Duff modes. Skia's per-primitive coverage alone is too small.
const FULL_CLIP_MODES = new Set(['copy','source-in','source-out','destination-in','destination-atop']);
const CONTEXT_METHODS = new Set(("arc arcTo beginLayer beginPath bezierCurveTo clearRect clip closePath createImageData createConicGradient createLinearGradient createPattern createRadialGradient drawFocusIfNeeded drawImage ellipse endLayer fill fillRect fillText fillTextCluster getContextAttributes getImageData getLineDash getTransform isPointInPath isPointInStroke lineTo measureText moveTo putImageData quadraticCurveTo rect reset resetTransform restore rotate roundRect save scale setLineDash setTransform stroke strokeRect strokeText strokeTextCluster transform translate").split(" "));
const CONTEXT_PROPERTIES = new Set(("canvas direction fillStyle filter font fontKerning fontStretch fontVariantCaps globalAlpha globalCompositeOperation imageSmoothingEnabled imageSmoothingQuality lang letterSpacing lineCap lineDashOffset lineJoin lineWidth miterLimit shadowBlur shadowColor shadowOffsetX shadowOffsetY strokeStyle textAlign textBaseline textRendering wordSpacing").split(" "));
// Native pattern shaders are requested synchronously by the drawing context.
// A pattern may be shared across contexts: sampling belongs to the consumer.
let patternSampling = { imageSmoothingEnabled: true, imageSmoothingQuality: "low" };
const nativeStyles = new WeakMap();
const publicStyles = new WeakMap();
const patternImages = new WeakMap();
const gradientDescriptions = new WeakMap();
const imagePaints = new WeakMap();
function imagePaint(context) {
  let key=imagePaints.get(context);
  if(key===undefined){
    // Cache the field name, never the Paint: restore() replaces and deletes
    // the old base Paint. Copying it avoids building a fill-style shader.
    key=Object.keys(context).find(name=>context[name] instanceof CanvasKit.Paint);
    if(key!==undefined)imagePaints.set(context,key);
  }
  const paint=key!==undefined?context[key].copy():context.Ke();
  paint.setShader(null);paint.setAlphaf(context.globalAlpha);
  return paint;
}
function nativeFilter(operations) {
  let filter = null;
  try {
    for (const op of operations ?? []) {
      let next;
      if (op.name === 'blur') next = CanvasKit.ImageFilter.MakeBlur(op.amount, op.amount, CanvasKit.TileMode.Decal, filter);
      else if (op.name === 'drop-shadow') next = CanvasKit.ImageFilter.MakeDropShadow(op.x, op.y, op.blur, op.blur,
        CanvasKit.parseColorString(op.color ?? 'black'), filter);
      else {
        const color = CanvasKit.ColorFilter.MakeMatrix(filterMatrix(op.name, op.amount));
        try {next = CanvasKit.ImageFilter.MakeColorFilter(color, filter);} finally {color.delete();}
      }
      filter?.delete(); filter = next;
    }
    return filter;
  } catch (error) {filter?.delete(); throw error;}
}

// CanvasKit exposes saveLayer, but not Skia's saveLayerFilters. The latter
// composites a shadow and its foreground separately for non-associative blends.
// A native picture records only those uncommon layers, then replays the same
// commands for each pass. Ordinary layers stay on the existing raster canvas.
const contextCanvasKeys = new WeakMap();
function setDrawingCanvas(state, canvas) {
  const context = state.context;
  let key = contextCanvasKeys.get(context);
  if (key === undefined) {
    key = Object.keys(context).find(name => context[name] instanceof CanvasKit.Canvas);
    if (key === undefined) throw new Error("CanvasKit context has no drawing canvas");
    contextCanvasKeys.set(context, key);
  }
  context[key] = canvas;
  state.canvas = canvas;
}

// Skia's drop-shadow filter quantizes its tint to sRGB. A separate
// floating-point SrcIn filter preserves the source mask and wide tint.
function shadowOnly(context,color,filter,wideShadow){
  const sigma=context.shadowBlur/2;
  const shadow=CanvasKit.ImageFilter.MakeDropShadowOnly(context.shadowOffsetX,context.shadowOffsetY,
    sigma,sigma,wideShadow?CanvasKit.BLACK:color,filter);
  if(!wideShadow)return shadow;
  let tint;
  try {
    tint=CanvasKit.ColorFilter.MakeBlend(color,CanvasKit.BlendMode.SrcIn,CanvasKit.ColorSpace.SRGB);
    return CanvasKit.ImageFilter.MakeColorFilter(tint,shadow);
  } finally {tint?.delete();shadow?.delete();}
}

function startLayer(state, context, operations, layerOperations, wideShadow) {
  const canvas = state.canvas, saved = canvas.getSaveCount();
  const matrix = canvas.getTotalMatrix(), inverse = CanvasKit.Matrix.invert(matrix);
  const blend = context.globalCompositeOperation;
  const color = wideShadow?.rgba??CanvasKit.parseColorString(context.shadowColor);
  const shadow = blend !== 'copy' && color[3] > 0 &&
    (context.shadowBlur !== 0 || context.shadowOffsetX !== 0 || context.shadowOffsetY !== 0);
  const layer = {canvas, saved};
  if (!inverse) {
    // Opening with a singular matrix makes the whole group non-rasterizable,
    // even when author code restores an invertible transform inside it.
    canvas.save();
    canvas.clipRect(CanvasKit.LTRBRect(0, 0, 0, 0), CanvasKit.ClipOp.Intersect, false);
    canvas.saveLayer(null);
    return layer;
  }
  if (!shadow && !operations) {
    let paint, filter;
    try {
      filter = nativeFilter(layerOperations); paint = imagePaint(context);
      paint.setImageFilter(filter); canvas.saveLayer(paint);
    } finally {paint?.delete(); filter?.delete();}
    return layer;
  }
  // Shadow blur and offsets are in canvas bitmap pixels, independent of CTM.
  const sigma = context.shadowBlur / 2;
  const split = shadow && (wideShadow || operations || !['source-over', 'source-atop', 'destination-out'].includes(blend));
  let filter, paint, contextFilter, layerFilter;
  try {
    contextFilter = nativeFilter(operations);
    layerFilter = nativeFilter(layerOperations);
    filter = !shadow ? null : split
      ? shadowOnly(context,color,contextFilter,wideShadow)
      : CanvasKit.ImageFilter.MakeDropShadow(context.shadowOffsetX, context.shadowOffsetY, sigma, sigma, color, contextFilter);
    paint = imagePaint(context); paint.setAlphaf(1); paint.setImageFilter(filter ?? contextFilter);
    if (split) {
      const recorder = new CanvasKit.PictureRecorder();
      // SkRect::MakeLargest: culling must not discard source pixels outside
      // the bitmap which a shadow/filter can move back into the visible clip.
      const largest = 3.4028234663852886e38;
      const recording = recorder.beginRecording(CanvasKit.LTRBRect(-largest, -largest, largest, largest), true);
      const foreground = imagePaint(context); foreground.setAlphaf(1); foreground.setImageFilter(contextFilter);
      layer.recorder = recorder; layer.shadow = paint; layer.foreground = foreground; layer.inverse = inverse;
      paint = null;
      recording.concat(matrix);
      setDrawingCanvas(state, recording);
    } else {
      canvas.save(); canvas.concat(inverse);
      canvas.saveLayer(paint);
      canvas.concat(matrix);
    }
    const alpha = new CanvasKit.Paint();
    alpha.setAlphaf(context.globalAlpha); alpha.setImageFilter(layerFilter);
    try {state.canvas.saveLayer(alpha);} finally {alpha.delete();}
    return layer;
  } catch (error) {
    finishLayer(state, layer, false);
    throw error;
  } finally {filter?.delete(); paint?.delete(); contextFilter?.delete(); layerFilter?.delete();}
}

function finishLayer(state, layer, composite) {
  if (!layer.recorder) {
    layer.canvas.restoreToCount(layer.saved);
    return;
  }
  let picture;
  try {
    if (composite) picture = layer.recorder.finishRecordingAsPicture();
    setDrawingCanvas(state, layer.canvas);
    if (picture) {
      const saved = layer.canvas.save();
      try {
        layer.canvas.concat(layer.inverse);
        for (const paint of [layer.shadow, layer.foreground]) {
          const before = layer.canvas.getSaveCount();
          layer.canvas.saveLayer(paint);
          try {layer.canvas.drawPicture(picture);} finally {layer.canvas.restoreToCount(before);}
        }
      } finally {layer.canvas.restoreToCount(saved);}
    }
  } finally {
    picture?.delete(); layer.recorder.delete(); layer.shadow?.delete(); layer.foreground?.delete();
  }
}

// SkRecord bounds include stroke expansion even for empty paths. Reject
// those before recording: an empty source must not become a transparent copy
// layer that erases the destination. As with the native canvas/paint handles,
// cache only the private field name because beginPath() replaces the builder.
const contextPathKeys = new WeakMap();
function currentPathHasGeometry(context, stroke) {
  let key = contextPathKeys.get(context);
  if (key === undefined) {
    key = Object.keys(context).find(name => context[name] instanceof CanvasKit.PathBuilder);
    if (key !== undefined) contextPathKeys.set(context, key);
  }
  if (key === undefined) return true;
  const path = context[key];
  if (path.isEmpty()) return false;
  const bounds = path.getBounds();
  if (!bounds.every(Number.isFinite)) return false;
  if (stroke) return bounds[2] !== bounds[0] || bounds[3] !== bounds[1];
  return path.countPoints() >= 3 && bounds[2] > bounds[0] && bounds[3] > bounds[1];
}

// Draw a single filtered primitive into a native picture so clipping applies
// to the effect's output, not prematurely to its input. Bounds computation
// excludes recordings containing only state changes; path geometry is checked
// separately because a conservative stroke bound can exist without a segment.
function startFilteredDraw(state, context, operations, wideShadow) {
  const canvas = state.canvas, matrix = canvas.getTotalMatrix();
  const inverse = CanvasKit.Matrix.invert(matrix);
  const mode = context.globalCompositeOperation, color = context.shadowColor;
  const layer = {canvas, inverse, mode, color};
  let filter, shadowFilter;
  try {
    filter = nativeFilter(operations);
    layer.foreground = imagePaint(context); layer.foreground.setAlphaf(1); layer.foreground.setImageFilter(filter);
    const rgba = wideShadow?.rgba??CanvasKit.parseColorString(color);
    if (mode !== 'copy' && rgba[3] > 0 && (context.shadowBlur || context.shadowOffsetX || context.shadowOffsetY)) {
      shadowFilter = shadowOnly(context,rgba,filter,wideShadow);
      layer.shadow = layer.foreground.copy(); layer.shadow.setImageFilter(shadowFilter);
    }
    layer.recorder = new CanvasKit.PictureRecorder();
    const largest = 3.4028234663852886e38;
    const recording = layer.recorder.beginRecording(CanvasKit.LTRBRect(-largest, -largest, largest, largest), true);
    recording.concat(matrix);
    setDrawingCanvas(state, recording);
    state.filterDepth++;
    context.globalCompositeOperation = 'source-over'; context.shadowColor = 'transparent';
    return layer;
  } catch (error) {
    setDrawingCanvas(state, canvas);
    layer.recorder?.delete(); layer.shadow?.delete(); layer.foreground?.delete();
    throw error;
  } finally {filter?.delete(); shadowFilter?.delete();}
}

function finishFilteredDraw(state, context, layer, success) {
  let picture;
  try {
    // An author conversion/callback can have replaced the bitmap. Never put
    // the discarded native canvas back into the new context in cleanup.
    if (state.context !== context) return;
    if (success) picture = layer.recorder.finishRecordingAsPicture();
    setDrawingCanvas(state, layer.canvas);
    context.globalCompositeOperation = layer.mode; context.shadowColor = layer.color;
    state.filterDepth--;
    // beginRecording(..., true) enables SkRTreeFactory, so Skia replaces the
    // initial MakeLargest cull rect with conservative recorded-command bounds.
    // This is only an empty-recording guard, never a pixel coverage estimate.
    const bounds = picture?.cullRect();
    if (picture && layer.inverse && bounds[2] > bounds[0] && bounds[3] > bounds[1]) {
      const saved = layer.canvas.save();
      try {
        layer.canvas.concat(layer.inverse);
        for (const paint of layer.shadow ? [layer.shadow, layer.foreground] : [layer.foreground]) {
          const before = layer.canvas.getSaveCount();
          layer.canvas.saveLayer(paint);
          try {layer.canvas.drawPicture(picture);} finally {layer.canvas.restoreToCount(before);}
        }
      } finally {layer.canvas.restoreToCount(saved);}
    }
  } finally {
    picture?.delete(); layer.recorder.delete(); layer.shadow?.delete(); layer.foreground.delete();
  }
}

const collectedStyles = new FinalizationRegistry(native => native.ie());

const gradientColors=new WeakMap();

export function canvasPaintInterfaces(type,dom){
  // Methods brand-check the receiver, even when borrowed across realms.
  class CanvasGradient {
    constructor(){throw type('Illegal constructor');}
    addColorStop(offset,color){
      const native=nativeStyles.get(this);
      if(!gradientDescriptions.has(native))throw type('Illegal invocation');
      if(arguments.length<2)throw type('addColorStop requires two arguments');
      const n=geometryNumber(offset,message=>{throw type(message);});
      if(!Number.isFinite(n))throw type('Offset must be finite');
      const source=encodingString(color,(_name,message)=>type(message));
      if(n<0||n>1)throw dom('Offset is outside the gradient','IndexSizeError');
      const parsed=canvasColor(source,gradientColors.get(this));
      if(!parsed)throw dom('Invalid gradient color','SyntaxError');
      native.addColorStop(n,parsed,source);
    }
  }
  class CanvasPattern {
    constructor(){throw type('Illegal constructor');}
    setTransform(transform=undefined){
      const native=nativeStyles.get(this);
      if(!native||gradientDescriptions.has(native))throw type('Illegal invocation');
      const fail=message=>{throw type(message);};
      const values=matrix2D(transform,value=>geometryNumber(value,fail),fail);
      if(!values.every(Number.isFinite))return;
      const [a,b,c,d,e,f]=values;
      native._transform=[a,c,e,b,d,f,0,0,1];
    }
  }
  for(const [ctor,key] of [[CanvasGradient,'addColorStop'],[CanvasPattern,'setTransform']]){
    Object.defineProperty(ctor.prototype,key,{enumerable:true});
    Object.defineProperty(ctor.prototype,Symbol.toStringTag,{value:ctor.name,configurable:true});
  }
  return {CanvasGradient,CanvasPattern};
}
const defaultPaints=canvasPaintInterfaces(message=>new TypeError(message),(message,name)=>new DOMException(message,name));

// Keep CanvasKit's shader handles and disposal methods private.
function publicStyle(native, patternResource = null, paints = null, currentColor = null) {
  if (native === null || typeof native !== "object") return native;
  let wrapper = publicStyles.get(native)?.deref();
  if (wrapper) return wrapper;
  const gradient = gradientDescriptions.has(native);
  const name=gradient?'CanvasGradient':'CanvasPattern';
  const proto=(paints??defaultPaints)[name].prototype;
  wrapper=Object.create(paints?proto:null);
  if(!paints){
    // Plain renderer contexts have no Window or Worker interface prototype.
    const method=gradient?'addColorStop':'setTransform';
    Object.defineProperty(wrapper,method,Object.getOwnPropertyDescriptor(proto,method));
    Object.defineProperty(wrapper,Symbol.toStringTag,{value:name,configurable:true});
  }
  if(gradient&&currentColor)gradientColors.set(wrapper,currentColor);
  // A gradient reused after its creator's bitmap reset can own a later
  // shader outside that old context's cleanup list. Its facade owns that
  // last shader; use a weak reverse link so finalizer holdings cannot retain
  // the facade through this map. Context style/save state keeps it alive.
  publicStyles.set(native, new WeakRef(wrapper));
  nativeStyles.set(wrapper, native);
  // The current pattern shim may retain its page-supplied image object;
  // do not root that DOM graph in finalizer holdings. Gradients retain only
  // numeric coordinates/colors and their private native shader.
  if (patternResource) collectedStyles.register(wrapper, patternResource, patternResource);
  if (gradient) {
    collectedStyles.unregister(native);
    collectedStyles.register(wrapper, native, native);
  }
  return wrapper;
}

const contextMethods = new WeakMap();
const contextLineDashSetters = new WeakMap();
/** Per-document interface: libraries may feature-detect or extend its prototype. */
export function canvasRenderingContextInterface(name = "CanvasRenderingContext2D",typeError=message=>new TypeError(message),arrayPrototype=()=>Array.prototype) {
  function CanvasRenderingContext2D(){throw typeError('Illegal constructor');}
  for(const name of CONTEXT_METHODS) {
    if(name === 'drawFocusIfNeeded')continue;
    Object.defineProperty(CanvasRenderingContext2D.prototype,name,{configurable:true,writable:true,enumerable:true,
      value:function(...args){
        const read=contextMethods.get(this);
        if(!read)throw typeError('Illegal invocation');
        const method=read(name);
        if(typeof method!=='function')throw typeError('Unsupported Canvas operation');
        return method(...args);
      }});
    if(name==='getLineDash'){
      const invoke=CanvasRenderingContext2D.prototype[name];
      Object.defineProperty(CanvasRenderingContext2D.prototype,name,{value:function getLineDash(){
        // A sequence result is a fresh Array in this method's defining realm,
        // including when this prototype method is borrowed by another realm.
        return Object.setPrototypeOf(Reflect.apply(invoke,this,[]),arrayPrototype());
      }});
    }
    if(name==='setLineDash')
      Object.defineProperty(CanvasRenderingContext2D.prototype,name,{value:function setLineDash(segments){
        const set=contextLineDashSetters.get(this);
        if(!set)throw typeError('Illegal invocation');
        return set(arguments,message=>{throw typeError(message);});
      }});
    else if(name==='isPointInPath'||name==='isPointInStroke')
      Object.defineProperty(CanvasRenderingContext2D.prototype[name],'length',{value:2,configurable:true});
    else if(name==='roundRect')
      Object.defineProperty(CanvasRenderingContext2D.prototype[name],'length',{value:4,configurable:true});
    else if(Object.hasOwn(canvasPathArity,name))
      Object.defineProperty(CanvasRenderingContext2D.prototype[name],'length',{value:canvasPathArity[name],configurable:true});
    else if(Object.hasOwn(transformArity,name))
      Object.defineProperty(CanvasRenderingContext2D.prototype[name],'length',{value:transformArity[name],configurable:true});
  }
  Object.defineProperty(CanvasRenderingContext2D,'name',{value:name,configurable:true});
  Object.defineProperty(CanvasRenderingContext2D,'prototype',{writable:false});
  Object.defineProperty(CanvasRenderingContext2D.prototype,Symbol.toStringTag,{value:name,configurable:true});
  return CanvasRenderingContext2D;
}

/** Drawing changes paint, without requiring a DOM mutation or full layout. */
export function observeDocumentCanvases(document, changed) {
  documentChanges.set(document, changed);
}

// CanvasKit's dirty-rectangle overload draws an image with source-over.
// Canvas pixel writes must replace alpha as well, independently of the drawing state.
function putDirtyPixels(state, image, bytes, dx, dy, sx=0, sy=0, sw=image.width, sh=image.height) {
  const width = image.width, height = image.height;
  const left = Math.max(0, -dx, Math.min(sx, sx + sw));
  const top = Math.max(0, -dy, Math.min(sy, sy + sh));
  const right = Math.min(width, state.width - dx, Math.max(sx, sx + sw));
  const bottom = Math.min(height, state.height - dy, Math.max(sy, sy + sh));
  if (right <= left || bottom <= top) return;
  const w = right - left, h = bottom - top;
  const {float,p3,alpha}=state.pixels;
  const size=float?8:4;
  let pixels;
  if (alpha&&(w === width || h === 1)) {
    const start = (top * width + left) * size;
    pixels = bytes.subarray(start, start + w * h * size);
  } else {
    pixels = new Uint8Array(w * h * size);
    for (let row = 0; row < h; row++) {
      const start = ((top + row) * width + left) * size;
      pixels.set(bytes.subarray(start, start + w * size), row * w * size);
    }
    if(!alpha){
      const values=float?new Float16Array(pixels.buffer):pixels;
      for(let i=3;i<values.length;i+=4)values[i]=float?1:255;
    }
  }
  if(!float&&!p3)state.canvas.writePixels(pixels, w, h, dx + left, dy + top);
  else state.canvas.writePixels(pixels,w,h,dx+left,dy+top,CanvasKit.AlphaType.Unpremul,
    float?CanvasKit.ColorType.RGBA_F16:CanvasKit.ColorType.RGBA_8888,
    p3?CanvasKit.ColorSpace.DISPLAY_P3:CanvasKit.ColorSpace.SRGB);
  return {x:dx + left, y:dy + top, right:dx + right, bottom:dy + bottom};
}

function changed(state, presented = false, bounds = null) {
  // Open layers are not part of the displayed bitmap until their outermost
  // endLayer. Keep the last root snapshot and avoid repainting unchanged pixels.
  if (state.layerCount) return;
  if(!state.pixels.alpha)state.canvas.drawColor(CanvasKit.BLACK,CanvasKit.BlendMode.DstOver);
  // Only a direct successor can describe changes relative to a displayed
  // snapshot. An unbounded draw invalidates the entire pending interval.
  if (!bounds) state.pendingDamage = null;
  else if (state.resource) state.pendingDamage = {previous:new WeakRef(state.resource), ...bounds};
  else if (state.pendingDamage) {
    const d = state.pendingDamage;
    d.x = Math.min(d.x,bounds.x); d.y = Math.min(d.y,bounds.y);
    d.right = Math.max(d.right,bounds.right); d.bottom = Math.max(d.bottom,bounds.bottom);
  }
  state.image?.delete();
  state.image = null;
  state.resource = null;
  const node = state.node.deref();
  if (node && !state.offscreen) documentChanges.get(node.ownerDocument)?.(node, presented);
}

function clearGradientCache(state) {
  for(const entry of state.gradientCache?.values()??[])entry.image.delete();
  state.gradientCache?.clear();state.gradientCandidates?.clear();state.gradientCacheBytes=0;
}

function disposeSavedStates(state) {
  // The CanvasKit shim does not delete the Paint copies in its save stack.
  // Unwind before disposing a reset/discarded canvas, including layer saves.
  for (let i = state.savedStates.length - 1; i >= 0; i--) {
    const frame = state.savedStates[i];
    if (frame.layer !== undefined) finishLayer(state, frame.layer, false);
    state.context.restore();
  }
  state.savedStates.length = 0;
  state.layerCount = 0;
}

function assertClosedLayers(state) {
  if (state?.layerCount) throw new DOMException("Canvas has open layers.", "InvalidStateError");
}

function releaseSurface(state) {
  clearGradientCache(state);
  if (!state.surface) return;
  for(const pattern of state.patterns??[])pattern.ie();
  state.patterns?.clear();
  state.gl?.dispose();
  state.image?.delete();
  state.image = state.resource = null;
  disposeSavedStates(state);
  state.surface.dispose();
  state.surface = null;
  state.raster = null;
  state.canvas = null;
  state.context = null;
  state.owner?.delete(state);
  collectedContexts.unregister(state);
}

/** Release connected and detached canvases belonging to a discarded document. */
export function disposeDocumentCanvases(document) {
  documentChanges.delete(document);
  const owned = documentSurfaces.get(document);
  if (!owned) return;
  for (const state of owned) releaseSurface(state);
  documentSurfaces.delete(document);
}

/** The element's 2d context, or null for any other context id or before CanvasKit loads. */
export function canvasContext(node, type, options = null) {
  if (!["2d", "webgl", "experimental-webgl", "webgl2"].includes(type) || !canvasKit()) return null;
  const kind=type==='experimental-webgl'?'webgl':type;
  let entry = surfaces.get(node);
  let pixels;
  if (!entry&&kind==='2d') {
    pixels=contextSettings(options);
    entry=surfaces.get(node); // Dictionary getters may have created a context.
  }
  if (!entry) {
    entry = open(node,pixels);
    if (!entry) return null;
    entry.kind=kind;
    if(kind!=='2d'){
      entry.state.resizeDrawingBuffer=resizeDrawingBuffer;
      const gl=(kind==="webgl2" ? createWorkerGL : createSoftwareGL)(CanvasKit,entry.state,changed,options,kind==='webgl2');
      entry.gl=gl;
      entry.state.gl={dispose:gl.dispose,reset:gl.reset,flush:gl.flush,asyncPresentation:gl.asyncPresentation,preserveDrawingBuffer:Boolean(options?.preserveDrawingBuffer),canDiscardPresented:gl.canDiscardPresented,discardDrawingBuffer:gl.discardDrawingBuffer};
      collectedContexts.unregister(entry.state);
      collectedContexts.register(gl.proxy,entry.state,entry.state);
    }
    surfaces.set(node, entry);
  }
  if(entry.kind!==kind)return null;
  if (options) {if(entry.gl)entry.gl.configure(options);else entry.configure(options);}
  return entry.gl?.proxy ?? entry.proxy;
}

// Keep the canvas locked to WebGL while lost. Reopening creates a fresh
// graphics state, including a new command stream for WebGL2. The binding
// swaps it behind the same JS WebGLRenderingContext object.
export function loseCanvasContext(node,raw) {
  const entry=surfaces.get(node);
  if(!entry?.state.surface||entry.gl?.proxy!==raw)return;
  changed(entry.state);
  releaseSurface(entry.state);
  entry.state.gl=null;
  return options=>{
    if(surfaces.get(node)!==entry)return null;
    surfaces.delete(node);
    const gl=canvasContext(node,entry.kind,options);
    if(!gl)surfaces.set(node,entry);
    return gl;
  };
}

// WebGL drawingBufferStorage changes the backing resolution independently
// of the canvas element's reflected dimensions.
function resizeDrawingBuffer(width,height) {
  return surfaces.get(this.node.deref())?.reopen({width,height});
}

/** Setting width or height clears the bitmap and the drawing state. */
export function resetCanvas(node) {
  const entry=surfaces.get(node);entry?.reopen();entry?.state.gl?.reset();
}

/** A refcounted native snapshot: no PNG/base64/readPixels round trip. */
export function canvasOriginClean(node) {
  return surfaces.get(node)?.state.originClean !== false;
}

// CanvasKit objects cannot cross heaps. Only a transferred DOM placeholder
// needs a frame, in the same premultiplied format on both sides.
export function threadCanvasFrame(node) {
  const state=surfaces.get(node)?.state;
  if(!state?.raster||state.layerCount)return null;
  const {width,height,originClean}=state;
  if(!node.width||!node.height)return {width:node.width,height:node.height,originClean};
  state.gl?.flush();
  state.raster.flush();
  const pixels=new Uint8Array(width*height*4);
  if(!copyRasterSurfacePixels(state.raster,pixels,{width,height,premultiplied:true})){
    const data=state.canvas.readPixels(0,0,{width,height,alphaType:CanvasKit.AlphaType.Premul,
      colorType:CanvasKit.ColorType.RGBA_8888,colorSpace:CanvasKit.ColorSpace.SRGB});
    if(!data)return null;
    pixels.set(data);
  }
  return {width,height,originClean,pixels};
}

export function presentThreadCanvas(node,{width,height,originClean,pixels}) {
  if(node.width!==width||node.height!==height){
    node.width=width;
    node.height=height;
    resetCanvas(node);
  }
  if(!pixels||!canvasContext(node,'2d'))return;
  const state=surfaces.get(node).state;
  if(!state.canvas.writePixels(pixels,width,height,0,0,CanvasKit.AlphaType.Premul,
    CanvasKit.ColorType.RGBA_8888,CanvasKit.ColorSpace.SRGB))return;
  state.originClean=originClean;
  changed(state,true);
}

export function canvasResource(node, forDisplay = false) {
  const state = surfaces.get(node)?.state;
  if (!state?.surface || !state.raster) return null;
  if (!forDisplay) assertClosedLayers(state);
  if (!forDisplay || !state.gl?.asyncPresentation) state.gl?.flush();
  if (!state.resource) {
    state.raster.flush();
    state.image = state.raster.makeImageSnapshot();
    if (!state.image) return null;
    state.resource = { image: state.image, width: state.width, height: state.height, originClean: state.originClean };
    if (state.pendingDamage) state.resource.canvasDamage = state.pendingDamage;
    state.pendingDamage = null;
  }
  return state.resource;
}

/** Keep the presented snapshot alive while resetting the default GL framebuffer. */
export function presentedCanvasResource(node) {
  const resource = canvasResource(node, true);
  const gl = surfaces.get(node)?.state.gl;
  if (resource && gl && !gl.preserveDrawingBuffer && gl.lastPresented !== resource &&
      (!gl.canDiscardPresented || gl.canDiscardPresented())) {
    gl.lastPresented = resource;
    gl.discardDrawingBuffer();
  }
  return resource;
}

/** Transfer the backing pixels while preserving the 2D transform, clip and styles. */
export function takeCanvasBitmap(node) {
  const state=surfaces.get(node)?.state;
  if (!state?.raster) throw new DOMException("Canvas has no context","InvalidStateError");
  assertClosedLayers(state);
  if (!node.width || !node.height) throw new DOMException("Canvas bitmap is empty","InvalidStateError");
  state.gl?.flush();
  const image=state.raster.makeImageSnapshot();
  if (!image) throw new DOMException("Could not snapshot canvas","InvalidStateError");
  const {width,height,originClean}=state;
  try {
    // writePixels uses bitmap coordinates and ignores the current transform and clip.
    const pixels=new Uint8Array(width*height*4);
    if(!state.pixels.alpha)for(let i=3;i<pixels.length;i+=4)pixels[i]=255;
    if (!state.canvas.writePixels(pixels,width,height,0,0,CanvasKit.AlphaType.Premul,
      CanvasKit.ColorType.RGBA_8888,CanvasKit.ColorSpace.SRGB)) throw new Error("Canvas clear failed");
    state.gl?.discardDrawingBuffer();
    state.originClean=true;
    changed(state);
    return {image,width,height,originClean};
  } catch(error) {image.delete();throw error;}
}

/** Encoded bytes are only needed when the page explicitly exports its canvas. */
export function encodeCanvas(node, requestedType = "image/png", quality) {
  assertClosedLayers(surfaces.get(node)?.state);
  if (!node.width || !node.height) return null;
  canvasContext(node, "2d");
  const state = surfaces.get(node).state;
  if (!state.originClean) throw new DOMException("The canvas contains cross-origin image data.", "SecurityError");
  const type = String(requestedType).toLowerCase();
  const format = type === "image/jpeg" ? CanvasKit.ImageFormat.JPEG
    : type === "image/webp" ? CanvasKit.ImageFormat.WEBP : CanvasKit.ImageFormat.PNG;
  let supportedType = format === CanvasKit.ImageFormat.JPEG ? "image/jpeg"
    : format === CanvasKit.ImageFormat.WEBP ? "image/webp" : "image/png";
  const image = canvasResource(node)?.image;
  const level = typeof quality === "number" && quality >= 0 && quality <= 1 ? Math.round(quality * 100) : 92;
  let bytes = image?.encodeToBytes(format ?? CanvasKit.ImageFormat.PNG, level);
  // CanvasKit builds may omit optional encoders. HTML requires the PNG
  // fallback for unsupported types rather than a mislabeled or empty result.
  if (!bytes && format !== CanvasKit.ImageFormat.PNG) {
    bytes = image?.encodeToBytes(CanvasKit.ImageFormat.PNG, level);
    supportedType = "image/png";
  }
  return bytes ? { bytes, type: supportedType } : null;
}

// A zero bitmap makes MakeSurface fail and getImageData reject the rectangle.
// The element can still report 0; drawing uses one pixel until it grows.
function bitmapSize(node) {
  return [Math.max(1, node.width >>> 0), Math.max(1, node.height >>> 0)];
}

function open(node,pixels=contextSettings()) {
  const surface = makeSurface(node,pixels);
  if (!surface) return null;
  let owner = null;
  if (node.ownerDocument) {
    owner = documentSurfaces.get(node.ownerDocument);
    if (!owner) documentSurfaces.set(node.ownerDocument, owner = new Set());
  }
  const [width, height] = bitmapSize(node);
  const state = { surface, pixels, raster: nativeSurface(surface), context: surface.getContext("2d"), owner,
    node: new WeakRef(node), width, height, image: null, resource: null, originClean: true, layerCount: 0, filterDepth: 0, savedStates: [] };
  state.canvas = state.raster.getCanvas();
  owner?.add(state);
  const methods = new Map();
  let currentColor = null, paints = null, publicCanvas = null, resolveImage = null, parseFont = null, text = null, textMetrics = null;
  let {ImageData,makeImageData,imageSettings}=defaultImages;
  let createMatrix,objectPrototype;
  let canvasTypeError=message=>new TypeError(message);
  let canvasDOMException=(message,name)=>new DOMException(message,name);
  let canvasRangeError=message=>new RangeError(message);
  const pathStringError=(_name,message)=>canvasTypeError(message);
  const pathNumberError=message=>{throw canvasTypeError(message);};
  // [EnforceRange] long truncates towards zero before checking the bounds.
  function pixelCoordinate(value){
    const number=Math.trunc(geometryNumber(value,pathNumberError));
    if(!(number>=-2147483648&&number<=2147483647))throw canvasTypeError('Pixel coordinate outside the signed long range');
    return number;
  }
  const textDefaults = () => ({ imageSmoothingEnabled: true, imageSmoothingQuality: "low", parsedFont: { fontSize: 10, fontFamily: ["sans-serif"], fontWeight: 400, fontStyle: "normal", fontStretch: 100 },
    fontStretch: "normal", fontVariantCaps: "normal", fontKerning: "auto", letterSpacing: "0px", wordSpacing: "0px", textRendering: "auto",
    textAlign: "start", textBaseline: "alphabetic", direction: "inherit", lang: "inherit", filter: "none", filterOperations: null, layerEffects: false });
  let settings = textDefaults();
  let styleValues = { fillStyle: null, strokeStyle: null };
  const saveState = (layer) => state.savedStates.push({ settings: { ...settings }, styles: { ...styleValues },
    layer });
  const restoreState = () => {
    const frame = state.savedStates.pop();
    settings = frame.settings;
    styleValues = frame.styles;
    // Canvas save retains gradient/pattern identity, including later mutations.
    for (const name of ["fillStyle", "strokeStyle"])
      if (styleValues[name]&&typeof styleValues[name]!=='string') state.context[name] = nativeStyles.get(styleValues[name]);
  };
  const currentContext = () => {
    if (!state.context) throw canvasDOMException("The canvas document has been discarded.", "InvalidStateError");
    return state.context;
  };
  function fillRule(value){
    if(value===undefined)return 'nonzero';
    const rule=typeof value==='string'?value:encodingString(value,pathStringError);
    if(rule!=='nonzero'&&rule!=='evenodd')throw canvasTypeError('Invalid fill rule');
    return rule;
  }
  function normalizeCurrentPathArguments(property,args){
    // Never send author ge()/native-looking objects to CanvasKit.
    if(property==='stroke'){
      if(args[0]!==undefined)throw canvasTypeError('A Path2D is required');
    }else{
      if(args.length>1)throw canvasTypeError('A Path2D is required');
      args[0]=fillRule(args[0]);
    }
  }
  function currentRoundRect(args){
    currentContext();
    const converted=roundRectArguments(args,pathNumberError,message=>{throw canvasRangeError(message);});
    if(converted)return roundRect(currentContext(),...converted);
  }
  function currentLineDash(args,fail=pathNumberError){
    currentContext();
    if(!args.length)fail('setLineDash requires 1 argument');
    const values=lineDashSequence(args[0],fail);
    // Iterator getters and element conversions may resize/reset this canvas.
    if(values)currentContext().setLineDash(values);
  }
  function transformOperation(property,args){
    currentContext();
    if(property==='setTransform'&&args.length<=1){
      args=matrix2D(args[0],v=>geometryNumber(v,pathNumberError),pathNumberError);
      if(!args.every(Number.isFinite))return;
    }else{
      const count=transformArity[property]||6;
      if(args.length<count)throw canvasTypeError(property+' requires '+count+' arguments');
      if(!canvasPathNumbers(args,count,pathNumberError))return;
      args.length=count;
    }
    // Skia takes single precision. Saturate finite doubles before the
    // native conversion can turn an invertible scale into infinity.
    for(let i=0;i<args.length;i++)args[i]=Math.max(-maxFloat,Math.min(maxFloat,args[i]));
    return currentContext()[property](...args);
  }
  function currentPathOperation(property,count,args){
    currentContext();
    if(args.length<count)throw canvasTypeError(property+' requires '+count+' arguments');
    if(!canvasPathNumbers(args,count,pathNumberError))return;
    if((property==='arc'&&args[2]<0)||(property==='arcTo'&&args[4]<0)||
       (property==='ellipse'&&(args[2]<0||args[3]<0)))
      throw canvasDOMException('Radius must not be negative','IndexSizeError');
    if(property==='arc'||property==='ellipse'){args[count]=!!args[count];args.length=count+1;}
    else args.length=count;
    // Coercion can resize/reset the canvas. Never call a deleted old context.
    // An empty rect starts a subpath but has no segment for a round cap.
    if(property==='rect'&&!args[2]&&!args[3])return currentContext().moveTo(args[0],args[1]);
    return currentContext()[property](...args);
  }
  function drawPath2D(property,path,ruleValue){
    const rule=property==='stroke'?'nonzero':fillRule(ruleValue);
    if(path.kit!==CanvasKit)throw canvasTypeError('Path belongs to another graphics instance');
    // String conversion may reset the canvas or mutate the path.
    const context=currentContext();
    const effects=property!=='clip'&&(settings.filterOperations||settings.layerEffects);
    if(effects || (property==='stroke' && context.lineCap!=='butt')){
      const bounds=path.builder.getBounds();
      if(path.builder.isEmpty()||!bounds.every(Number.isFinite)||
        (property==='stroke'?bounds[2]===bounds[0]&&bounds[3]===bounds[1]
          :path.builder.countPoints()<3||bounds[2]<=bounds[0]||bounds[3]<=bounds[1]))return;
    }
    const snapshot=path.builder.snapshot(),adapter={ge:()=>snapshot};
    const previousSampling=patternSampling;
    let filtered,succeeded=false;
    patternSampling=settings;
    try{
      if(effects)filtered=startFilteredDraw(state,context,settings.filterOperations,settings.wideShadow);
      if(property==='stroke')context.stroke(adapter);else context[property](adapter,rule);
      succeeded=true;
    }finally{
      patternSampling=previousSampling;
      // The shim normally deletes its argument. Catch exceptions before that
      // point too, without changing the ordinary draw method's finally shape.
      if(!snapshot.isDeleted())snapshot.delete();
      if(filtered)finishFilteredDraw(state,context,filtered,succeeded);
    }
    if(property!=='clip')changed(state);
  }
  function hitTestPath(property,args){
    currentContext();
    const fill=property==='isPointInPath',maximum=fill?4:3,count=Math.min(args.length,maximum);
    if(count<2)throw canvasTypeError(property+' requires at least two arguments');
    let path=null,offset=0;
    // Web IDL distinguishes the overlapping three-argument fill overload by
    // the first argument's interface brand; maximum arity requires Path2D.
    if(count===maximum||(fill&&count===3&&path2DRecord(args[0]))){
      path=path2DRecord(args[0]);if(!path)throw canvasTypeError('A Path2D is required');
      offset=1;
    }
    const x=geometryNumber(args[offset],pathNumberError),y=geometryNumber(args[offset+1],pathNumberError);
    const rule=fill?fillRule(args[offset+2]):'nonzero';
    const context=currentContext();
    if(path&&path.kit!==CanvasKit)throw canvasTypeError('Path belongs to another graphics instance');
    if(!Number.isFinite(x)||!Number.isFinite(y))return false;
    // Queries use canvas coordinates, independently of the bitmap size/clip.
    // CanvasKit keeps the current path in inverse-current-transform space.
    const inverse=CanvasKit.Matrix.invert(state.canvas.getTotalMatrix());
    if(!inverse)return false;
    const point=[x,y];CanvasKit.Matrix.mapPoints(inverse,point);
    if(!point.every(Number.isFinite))return false;
    let builder=path?.builder;
    if(!builder){
      let key=contextPathKeys.get(context);
      if(key===undefined){key=Object.keys(context).find(name=>context[name] instanceof CanvasKit.PathBuilder);if(key!==undefined)contextPathKeys.set(context,key);}
      if(key===undefined)return false;
      builder=context[key];
    }
    const snapshot=builder.snapshot();let dashed=null,outline=null;
    try{
      snapshot.setFillType(rule==='evenodd'?CanvasKit.FillType.EvenOdd:CanvasKit.FillType.Winding);
      if(fill)return snapshot.contains(point[0],point[1]);
      let source=snapshot;
      const dash=context.getLineDash();
      // Keep the common native on/off pair; longer patterns use native
      // contour extraction so gaps, caps and closed-contour joins agree.
      if(dash.length===2&&(dash[0]||dash[1])){
        dashed=snapshot.makeDashed(dash[0],dash[1],context.lineDashOffset);
        if(!dashed)return false;
        source=dashed;
      }else if(dash.length>2){
        dashed=makeMultiDashedPath(CanvasKit,snapshot,dash,context.lineDashOffset);
        if(!dashed)return false;
        source=dashed;
      }
      outline=source.makeStroked({width:context.lineWidth,miter_limit:context.miterLimit,
        cap:context.lineCap==='round'?CanvasKit.StrokeCap.Round:context.lineCap==='square'?CanvasKit.StrokeCap.Square:CanvasKit.StrokeCap.Butt,
        join:context.lineJoin==='round'?CanvasKit.StrokeJoin.Round:context.lineJoin==='bevel'?CanvasKit.StrokeJoin.Bevel:CanvasKit.StrokeJoin.Miter,
        precision:.3});
      return outline?outline.contains(point[0],point[1]):false;
    }finally{outline?.delete();dashed?.delete();snapshot.delete();}
  }
  let proxy;
  const target=Object.create(null);
  const handler = {
    get(_target, property) {
      if (property === "canvas") return publicCanvas;
      if (!CONTEXT_METHODS.has(property) && !CONTEXT_PROPERTIES.has(property)) return undefined;
      const context = currentContext();
      if (text && property === "font") return canvasFontString(settings);
      if (Object.hasOwn(settings, property) && property !== "parsedFont") return settings[property];
      // The shim's strokeStyle getter assumes every value is a color, even
      // after accepting a gradient. Keep the page's branded style identity.
      if ((property === "fillStyle" || property === "strokeStyle") && styleValues[property]) return styleValues[property];
      const value = property === "filter" ? context[property] ?? "none" : context[property];
      if (property === "fillStyle" || property === "strokeStyle") return canvasColorText(publicStyle(value));
      if (property === "shadowColor") return settings.wideShadow?.text??canvasColorText(value);
      const clusterDrawing = property === "fillTextCluster" || property === "strokeTextCluster";
      const custom = clusterDrawing || property === "getContextAttributes" || property === "createConicGradient" || property === "getTransform" || property === "roundRect" || property === "reset" || property === "beginLayer" || property === "endLayer";
      if (typeof value !== "function" && !custom) return value;
      let method = methods.get(property);
      if (!method) {
        if(property==='createLinearGradient'||property==='createRadialGradient'||property==='createConicGradient'){
          const arity=property==='createLinearGradient'?4:property==='createRadialGradient'?6:3;
          method=function(...args){
            if(args.length<arity)throw canvasTypeError('Missing gradient coordinates');
            const coordinates=[];
            for(let i=0;i<arity;i++){
              const value=geometryNumber(args[i],pathNumberError);
              if(!Number.isFinite(value))throw canvasTypeError('Expected a finite gradient coordinate');
              coordinates.push(value);
            }
            if(arity===6&&(coordinates[2]<0||coordinates[5]<0))
              throw canvasDOMException('A gradient radius cannot be negative','IndexSizeError');
            const native=makeCanvasGradient(CanvasKit,property,coordinates);
            gradientDescriptions.set(native,native);
            return publicStyle(native,null,paints,currentColor);
          }.bind(proxy);
          methods.set(property,method);return method;
        }
        if(Object.hasOwn(transformArity,property)){
          method=function(...args){return transformOperation(property,args);}.bind(proxy);
          methods.set(property,method);return method;
        }
        if(property==='setLineDash'){
          method=function(...args){return currentLineDash(args);}.bind(proxy);
          methods.set(property,method);return method;
        }
        // Select a numeric boundary once, keeping ordinary drawing calls out
        // of conversion dispatch and preserving their existing hot function.
        if(property==='getContextAttributes'){
          method=()=>contextAttributes(pixels,objectPrototype?.()??Object.prototype);
          methods.set(property,method);return method;
        }
        if(property==='roundRect'){
          method=function(...args){return currentRoundRect(args);}.bind(proxy);
          methods.set(property,method);return method;
        }
        if(Object.hasOwn(canvasPathArity,property)){
          const count=canvasPathArity[property];
          method=function(...args){return currentPathOperation(property,count,args);}.bind(proxy);
          methods.set(property,method);return method;
        }
        // Keep hit-test argument work and native ownership outside the hot
        // drawing function; ordinary fill/stroke/rect calls gain no branch.
        if(property==='isPointInPath'||property==='isPointInStroke'){
          method=function(...args){return hitTestPath(property,args);}.bind(proxy);
          methods.set(property,method);return method;
        }
        const pathDrawing=property==='fill'||property==='stroke'||property==='clip';
        const rectangle=property==='strokeRect'||property==='fillRect'||property==='clearRect';
        // A saved method follows width/height resets too. Binding the proxy
        // keeps its resource alive while a caller retains only the method.
        method = function (...args) {
          let context = currentContext();
          if(rectangle){
            if(args.length<4)throw canvasTypeError(property+' requires four arguments');
            if(!canvasPathNumbers(args,4,pathNumberError))return;
            // Only strokeRect can draw a line when one dimension vanishes.
            if((!args[2]||!args[3])&&(property!=='strokeRect'||(!args[2]&&!args[3])))return;
            args.length=4;
            context=currentContext();
          }
          if(pathDrawing&&args.length){
            const path=path2DRecord(args[0]);
            if(path)return drawPath2D(property,path,args[1]);
            normalizeCurrentPathArguments(property,args);
            context=currentContext();
          }
          if (property === "reset") { resetCanvas(node); return; }
          if (property === "beginLayer") {
            const options = args[0];
            if (options != null && typeof options !== "object" && typeof options !== "function")
              throw canvasTypeError("Layer options must be a dictionary.");
            // Read options before retaining any drawing state: getters and
            // string conversion can synchronously resize/reset this canvas.
            const optionFilter = options?.filter;
            let layerOperations = null;
            if (optionFilter != null && typeof optionFilter !== 'object' && typeof optionFilter !== 'function') {
              if (typeof optionFilter === 'symbol') throw canvasTypeError("Invalid layer filter");
              const normalized = parseColorFilter(String(optionFilter), true, false, () => NaN);
              if (normalized?.includes('(')) layerOperations = computedFilterOperations(normalized);
            }
            context = currentContext();
            // Save the native shim first, so paths keep their usual lifetime
            // while transforms, clipping and drawing styles restore at end.
            context.save();
            let layer;
            try { layer = startLayer(state, context, settings.filterOperations, layerOperations, settings.wideShadow); }
            catch (error) { context.restore(); throw error; }
            saveState(layer);
            state.layerCount++;
            context.globalAlpha = 1;
            context.globalCompositeOperation = "source-over";
            context.shadowOffsetX = context.shadowOffsetY = context.shadowBlur = 0;
            context.shadowColor = "rgba(0, 0, 0, 0)"; settings.wideShadow=null;
            settings.filter = "none"; settings.filterOperations = null; settings.layerEffects = false;
            return;
          }
          if (property === "endLayer") {
            const frame = state.savedStates.at(-1);
            if (!frame || frame.layer === undefined)
              throw canvasDOMException("No matching beginLayer inside the current save/restore pair.", "InvalidStateError");
            finishLayer(state, frame.layer, true);
            context.restore();
            restoreState();
            state.layerCount--;
            changed(state);
            return;
          }
          if (property === "restore" && state.savedStates.at(-1)?.layer !== undefined)
            throw canvasDOMException("No matching save inside the current layer.", "InvalidStateError");
          if (property === "createImageData") {
            if (args.length < 2) {
              const source=imageDataRecord(args[0]);
              if (!source) throw canvasTypeError('Expected an ImageData');
              return new ImageData(source.width,source.height,{colorSpace:source.colorSpace,pixelFormat:source.pixelFormat});
            }
            return new ImageData(Math.abs(pixelCoordinate(args[0])),Math.abs(pixelCoordinate(args[1])),imageSettings(args[2],pixels.colorSpace));
          }
          if (property === "putImageData") {
            const image=imageDataRecord(args[0]);
            if (!image||args.length<3) throw canvasTypeError('Expected an ImageData and two coordinates');
            const coords=args.slice(1,args.length>=7?7:3).map(pixelCoordinate);
            assertClosedLayers(state);
            const bytes=imageDataBytes(image,pixels.storageSpace,pixels.float);
            if (!bytes) throw canvasDOMException('Detached ImageData','InvalidStateError');
            const bounds = putDirtyPixels(state, image, bytes, ...coords);
            if (bounds) changed(state, false, bounds);
            return;
          }
          if (property === "getTransform") {
            const matrix = state.canvas.getTotalMatrix();
            if(createMatrix)return createMatrix([matrix[0],matrix[3],matrix[1],matrix[4],matrix[2],matrix[5]]);
            return { a: matrix[0], b: matrix[3], c: matrix[1], d: matrix[4], e: matrix[2], f: matrix[5], is2D: true,
              get isIdentity() { return this.a===1 && this.b===0 && this.c===0 && this.d===1 && this.e===0 && this.f===0; } };
          }
          if (text && (clusterDrawing || property==="fillText" || property==="strokeText" || property==="measureText")) {
            if(!clusterDrawing&&args.length<(property==='measureText'?1:3))throw canvasTypeError('Missing '+property+' arguments');
            const operation=clusterDrawing?property.slice(0,-7):property;
            let filtered,drawSettings=settings;
            if(clusterDrawing){
              const cluster=textMetrics.draw(args);
              args=cluster.args;
              drawSettings=cluster.settings;
              context=currentContext();
            }
            if (property !== "measureText" && (settings.filterOperations || settings.layerEffects)) {
              args = [String(args[0]), ...args.slice(1).map(Number)];
              context = currentContext();
              if (!Number.isFinite(args[1]) || !Number.isFinite(args[2]) || (args.length > 3 && !(args[3] > 0))) return;
              if (settings.filterOperations || settings.layerEffects) filtered = startFilteredDraw(state, context, settings.filterOperations, settings.wideShadow);
            }
            const previousSampling=patternSampling;
            let result, succeeded = false;
            patternSampling=settings;
            const style=styleValues[operation === "strokeText" ? "strokeStyle" : "fillStyle"];
            try { result = text({ operation, args, context, canvas: state.canvas, settings:drawSettings, textMetrics,
              paintStyle: typeof style==='string'?wideCanvasColor(style)?.rgba:nativeStyles.get(style),
            }); succeeded = true; } finally {
              patternSampling=previousSampling;
              if (filtered) finishFilteredDraw(state, context, filtered, succeeded);
            }
            if (property !== "measureText") changed(state);
            return result;
          }
          let readback;
          if (property === "getImageData") {
            if (args.length < 4) throw canvasTypeError('getImageData requires four arguments');
            let [x,y,width,height] = args.slice(0,4).map(pixelCoordinate);
            if(args[4]!==undefined||pixels.colorSpace!=='srgb')readback=imageSettings(args[4],pixels.colorSpace);
            context=currentContext();
            assertClosedLayers(state);
            if (!state.originClean) throw canvasDOMException("The canvas contains cross-origin image data.", "SecurityError");
            if (!width || !height) throw canvasDOMException('The source rectangle is empty.','IndexSizeError');
            if (width < 0) { x += width; width = -width; }
            if (height < 0) { y += height; height = -height; }
            if (width*height*(pixels.float||readback?.pixelFormat==='rgba-float16'?8:4)>0x7fffffff) throw canvasRangeError('ImageData is too large');
            // CanvasKit returns null when the source rectangle is entirely
            // outside the bitmap. HTML instead returns transparent pixels,
            // also padding partially outside rectangles to the requested size.
            if (x < 0 || y < 0 || x+width > state.width || y+height > state.height) {
              const data = pixels.float?new Float16Array(width*height*4):new Uint8ClampedArray(width*height*4);
              const left=Math.max(0,x),top=Math.max(0,y),right=Math.min(state.width,x+width),bottom=Math.min(state.height,y+height);
              if (right>left && bottom>top) {
                const part=pixels.float||pixels.p3?readCanvasPixels(CanvasKit,state,left,top,right-left,bottom-top)
                  :copyImageData(context.getImageData(left,top,right-left,bottom-top));
                for(let row=0;row<bottom-top;row++)data.set(part.data.subarray(row*(right-left)*4,(row+1)*(right-left)*4),((top-y+row)*width+left-x)*4);
              }
              return makeImageData({data,width,height,wide:pixels.float,colorSpace:pixels.storageSpace},readback);
            }
            if(pixels.float||pixels.p3)return makeImageData(readCanvasPixels(CanvasKit,state,x,y,width,height),readback);
            args=[x,y,width,height];
          }
          let source;
          if(property === 'createPattern') {
            if(args.length<2)throw canvasTypeError('createPattern requires a source and repetition');
            const repetition=args[1]===null?'repeat':encodingString(args[1],pathStringError)||'repeat';
            if(!['repeat','repeat-x','repeat-y','no-repeat'].includes(repetition))throw canvasDOMException('Invalid repetition','SyntaxError');
            const resource=resolveImage?resolveImage(args[0],true):canvasResource(args[0]);
            if(resource?.blankCanvas){
              // The uninitialized bitmap is transparent black. A pattern is
              // a snapshot and must not acquire a context on the source.
              const blank={ie(){this.shader?.delete();this.shader=null;},
                pe(){return this.shader??=CanvasKit.Shader.MakeColor(CanvasKit.Color(0,0,0,0));}};
              return publicStyle(blank,blank,paints);
            }
            if(!resource?.image){
              if(resource?.unavailable)return null;
              throw canvasTypeError('CanvasImageSource required');
            }
            // Retain a native snapshot handle, not a page object or a borrowed
            // image that a source-canvas draw/reset can delete underneath us.
            const image=resource.image.clone();let native;
            try{native=context.createPattern(image,repetition);}catch(error){image.delete();throw error;}
            // The upstream shim always uses bicubic filtering, even when an
            // author disables smoothing. Apart from the wrong pixel-art output,
            // that is very expensive for a repeated full-canvas background.
            // Canvas save retains the same mutable pattern, as the DOM does.
            // The upstream copy constructor also drops its image/transform.
            // Avoid appending the same handle to the shim cleanup list on every save.
            native.oe=undefined;
            native.pe=function(){
              this.ie();
              const sampling=patternSampling;
              return this.Td=sampling.imageSmoothingEnabled && sampling.imageSmoothingQuality==='high'
                ? image.makeShaderCubic(this.ve,this.we,1/3,1/3,this._transform)
                : image.makeShaderOptions(this.ve,this.we,
                  sampling.imageSmoothingEnabled?CanvasKit.FilterMode.Linear:CanvasKit.FilterMode.Nearest,
                  CanvasKit.MipmapMode.None,this._transform);
            };
            patternImages.set(native,{image,repetition,originClean:resource.originClean});
            const owned=state.patterns??=new Set();
            const pattern={ie(){if(!owned.delete(pattern))return;native.ie();image.delete();}};
            owned.add(pattern);
            return publicStyle(native,pattern,paints);
          }
          if (property === "drawImage" && resolveImage) {
            if(args.length>9)args.length=9;
            if(args.length!==3&&args.length!==5&&args.length!==9)throw canvasTypeError('Invalid drawImage arguments');
            if(!args[0]||typeof args[0]!=='object')throw canvasTypeError('Expected a CanvasImageSource');
            let finite=true;
            for(let i=1;i<args.length;i++){
              if(typeof args[i]!=='number')args[i]=geometryNumber(args[i],pathNumberError);
              if(!Number.isFinite(args[i]))finite=false;
            }
            if(!finite)return;
            // Negative extents grow the rectangle in the opposite direction.
            // Pixel order is unchanged for both source and destination.
            for(let i=1;i+3<args.length;i+=4){
              if(args[i+2]<0){args[i]+=args[i+2];args[i+2]=-args[i+2];}
              if(args[i+3]<0){args[i+1]+=args[i+3];args[i+3]=-args[i+3];}
            }
            source = resolveImage(args[0]);
            if (source?.blankCanvas) {
              // An unused canvas has a transparent bitmap without an
              // allocated surface. Reading it must not acquire a 2D context.
              const numbers = args.slice(1);
              if (numbers.length >= 4 && (!numbers.at(-1) || !numbers.at(-2))) return;
              if (numbers.length === 8) {
                const [x,y,w,h] = numbers;
                if (!w || !h || Math.max(x,x+w) <= 0 || Math.min(x,x+w) >= source.width ||
                    Math.max(y,y+h) <= 0 || Math.min(y,y+h) >= source.height) return;
              }
              if (FULL_CLIP_MODES.has(currentContext().globalCompositeOperation) && CanvasKit.Matrix.invert(state.canvas.getTotalMatrix())) {
                state.canvas.clear(CanvasKit.TRANSPARENT);
                changed(state);
              }
              return;
            }
            if (!source?.image) return;

            // qml handle begin: temporary DOM images have synchronous ownership
            const drawQmlEffects = settings.filterOperations || settings.layerEffects ? image => {
              const converted = [image, ...args.slice(1).map(Number)];
              if (!converted.slice(1).every(Number.isFinite)) return;
              context = currentContext();
              let filtered, succeeded = false;
              if (settings.filterOperations || settings.layerEffects)
                filtered = startFilteredDraw(state, context, settings.filterOperations, settings.wideShadow);
              try {context.drawImage(...converted); succeeded = true;}
              finally {if (filtered) finishFilteredDraw(state, context, filtered, succeeded);}
            } : null;
            if (drawQmlDomImage(source, state.node.deref(), context, args, drawQmlEffects)) {
              if (source.originClean === false) state.originClean = false;
              changed(state);
              return;
            }
            // qml handle end

            if (source.displayScaleX !== undefined) {
              if (args.length === 3) args.push(source.width,source.height);
              else if (args.length === 9) {
                args[1] *= source.displayScaleX;
                args[2] *= source.displayScaleY;
                args[3] *= source.displayScaleX;
                args[4] *= source.displayScaleY;
              }
            }
            args[0] = source.image;
          }
          let filtered;
          // A zero-length contour with round or square caps can leave a dot
          // in Skia. Avoid extra path inspection for ordinary butt strokes.
          if (property === "stroke" && context.lineCap !== "butt" &&
              !currentPathHasGeometry(context,true)) return;
          if ((settings.filterOperations || settings.layerEffects) && FILTERED_DRAW_METHODS.has(property)) {
            // Convert numeric arguments before recording: author valueOf hooks
            // may resize the canvas or change its drawing state.
            if (property === "drawImage") {
              args = [args[0], ...args.slice(1).map(Number)];
              if (!args.slice(1).every(Number.isFinite)) return;
            } else if (property === "fillText" || property === "strokeText") {
              args = [String(args[0]), ...args.slice(1).map(Number)];
              if (!Number.isFinite(args[1]) || !Number.isFinite(args[2]) || !args[0]) return;
            }
            context = currentContext();
            // The current path is native state, not an author-provided Path2D.
            // Preserve invalid overload/fill-rule handling in the existing shim.
            const currentFill = property === "fill" && (!args.length ||
              (args.length === 1 && (args[0] === "nonzero" || args[0] === "evenodd")));
            if ((currentFill || (property === "stroke" && context.lineCap === "butt")) &&
                !currentPathHasGeometry(context, property === "stroke")) return;
            if (settings.filterOperations || settings.layerEffects) filtered = startFilteredDraw(state, context, settings.filterOperations, settings.wideShadow);
          }
          const previousSampling=patternSampling;
          let result, succeeded = false;
          patternSampling=settings;
          try {
            if (property === "fillRect" && fillCachedGradient(state,context,nativeStyles.get(styleValues.fillStyle),args)) {
              // Cache radial rasters and reduce vertical gradients to one column.
            } else if (property === "fillRect" && fillPatternTiles(state,context,settings,nativeStyles.get(styleValues.fillStyle),args)) {
              // Integer, unsmoothed tiles can use Skia's image blit pipeline.
            } else if (property === "drawImage" && [3,5,9].includes(args.length)) {
              // Images use globalAlpha, never the current fill color/pattern.
              const image=args[0],paint=imagePaint(context);
              const src=args.length===9?CanvasKit.XYWHRect(...args.slice(1,5)):CanvasKit.XYWHRect(0,0,image.width(),image.height());
              const dst=args.length===9?CanvasKit.XYWHRect(...args.slice(5,9))
                :CanvasKit.XYWHRect(args[1],args[2],args[3]??image.width(),args[4]??image.height());
              try {
                const canvas=state.canvas;
                if(settings.imageSmoothingEnabled && settings.imageSmoothingQuality==='high')
                  canvas.drawImageRectCubic(image,src,dst,1/3,1/3,paint);
                else canvas.drawImageRectOptions(image,src,dst,
                  settings.imageSmoothingEnabled?CanvasKit.FilterMode.Linear:CanvasKit.FilterMode.Nearest,
                  CanvasKit.MipmapMode.None,paint);
              } finally { paint.delete(); }
            } else result = context[property](...args);
            succeeded = true;
          } finally {
            patternSampling=previousSampling;
            if (filtered) finishFilteredDraw(state, context, filtered, succeeded);
          }
          if (property === "save") saveState(undefined);
          else if (property === "restore" && state.savedStates.length) restoreState();
          if (source?.originClean === false) state.originClean = false;
          if (DRAW_METHODS.has(property)) changed(state);


          // ImageData the page can test with instanceof and construct itself (image-bitmap.js).
          if (property === "getImageData") return makeImageData(copyImageData(result),readback);
          return result;
        }.bind(proxy);
        methods.set(property, method);
      }
      return method;
    },
    set(_target, property, value) {
      if (!CONTEXT_PROPERTIES.has(property) || property === "canvas") return false;
      if (property === "fillStyle" || property === "strokeStyle") {
        const native = value !== null && typeof value === "object" ? nativeStyles.get(value) : undefined;
        // Only pass our branded wrappers or parsed strings to the private
        // shader protocol. Author string conversions may re-enter the setter.
        const source=native?null:typeof value==="string"?value:encodingString(value,pathStringError);
        const wide=!native&&(pixels.float||pixels.p3)?wideCanvasColor(source):null;
        const paint=native??wide?.rgba??canvasColor(source,currentColor);
        if (!paint) return true;
        currentContext()[property] = paint;
        if(state.originClean&&native&&patternImages.get(native)?.originClean===false){
          state.originClean=false;
          // Style assignment can taint without drawing, even with a cached bitmap.
          if(state.resource)state.resource={...state.resource,originClean:false};
        }
        styleValues[property] = native ? value : wide?.text??null;
        return true;
      }
      if (property === "filter") {
        if (typeof value === "symbol") throw canvasTypeError("Cannot convert a Symbol to a string");
        const input = String(value);
        const normalized = parseColorFilter(input, true, false, () => NaN);
        if (normalized === "none" || normalized?.includes('(')) {
          settings.filter = input;
          settings.filterOperations = normalized === "none" ? null : computedFilterOperations(normalized);
        }
        return true;
      }
      if (text && property === "font") {
        const parsed = parseFont?.(encodingString(value,pathStringError));
        if (parsed) setCanvasFont(settings,parsed);
        return true;
      }
      if (property === "imageSmoothingEnabled") { settings[property]=Boolean(value); return true; }
      if (property === "imageSmoothingQuality") {
        if (["low","medium","high"].includes(String(value))) settings[property]=String(value);
        return true;
      }
      if (Object.hasOwn(settings, property)) {
        const string = encodingString(value,pathStringError);
        setCanvasTextProperty(settings,property,string);
        return true;
      }
      if(property==="shadowColor"){
        const source=encodingString(value,pathStringError);
        value=canvasColor(source,currentColor);
        if(!value)return true;
        if(pixels.float||pixels.p3)settings.wideShadow=wideCanvasColor(source);
      }
      if(property==="globalAlpha"||property==="lineWidth"||property==="lineDashOffset"||property==="miterLimit"||
         property==="shadowBlur"||property==="shadowOffsetX"||property==="shadowOffsetY"){
        value=geometryNumber(value,pathNumberError);
        if(!Number.isFinite(value))return true;
        if(property==="globalAlpha"&&(value<0||value>1)||property==="shadowBlur"&&value<0||
           (property==="lineWidth"||property==="miterLimit")&&value<=0)return true;
      }
      currentContext()[property] = value;
      if (property === "globalCompositeOperation" || property === "shadowColor" || property === "shadowBlur" ||
          property === "shadowOffsetX" || property === "shadowOffsetY") {
        // Derive this only on state changes, not on every ordinary draw.
        // The shim's zero-blur shadow disposal dereferences a null mask
        // filter; the native effect pipeline also preserves image shadows.
        const context = currentContext();
        settings.layerEffects = FULL_CLIP_MODES.has(context.globalCompositeOperation) ||
          Boolean((context.shadowBlur || context.shadowOffsetX || context.shadowOffsetY) &&
          CanvasKit.parseColorString(context.shadowColor)[3] > 0);
      }
      return true;
    },
    has(_target, property) {
      return property === "canvas" || property === "getContextAttributes" || property === "fillTextCluster" || property === "strokeTextCluster" || property === "createConicGradient" || property === "getTransform" || property === "roundRect" || property === "reset" || property === "beginLayer" || property === "endLayer" || (CONTEXT_METHODS.has(property) || CONTEXT_PROPERTIES.has(property)) && (property in currentContext() || text && Object.hasOwn(settings, property));
    },
  };
  proxy=new Proxy(target,{...handler,
    get(target,property,receiver){return property in target?Reflect.get(target,property,receiver):handler.get(target,property);},
    has(target,property){return property in target||handler.has(target,property);},
  });
  contextMethods.set(proxy,property=>handler.get(target,property));
  contextLineDashSetters.set(proxy,currentLineDash);
  collectedContexts.register(proxy, state, state);
  return {
    state,
    proxy,
    configure(options) {
      state.offscreen = Boolean(options.offscreen);
      publicCanvas = options.canvas;
      if(options.prototype)Object.setPrototypeOf(target,options.prototype);
      resolveImage = options.resolveImage;
      ImageData = options.ImageData ?? defaultImages.ImageData;
      createMatrix = options.createMatrix;
      objectPrototype = options.objectPrototype;
      makeImageData = options.makeImageData ?? defaultImages.makeImageData;
      imageSettings = options.imageSettings ?? defaultImages.imageSettings;
      paints = options.paints;
      currentColor = options.currentColor;
      parseFont = options.parseFont;
      text = options.text;
      textMetrics = options.textMetrics;
      canvasTypeError=options.typeError??canvasTypeError;
      canvasDOMException=options.domException??canvasDOMException;
      canvasRangeError=options.rangeError??canvasRangeError;
    },
    reopen(dimensions=node) {
      if (!state.surface) return;
      const next = makeSurface(dimensions,pixels);
      if (!next) return;
      const previous = state.surface;
      disposeSavedStates(state);
      clearGradientCache(state);
      state.surface = next;
      state.raster = nativeSurface(next);
      state.canvas = state.raster.getCanvas();
      state.context = next.getContext("2d");
      state.filterDepth = 0;
      state.originClean = true;
      settings = textDefaults();
      styleValues = { fillStyle: null, strokeStyle: null };
      [state.width, state.height] = bitmapSize(dimensions);
      changed(state);
      previous.dispose();
      return true;
    },
  };
}

// Cache shadow-free source-over gradient rectangles. Vertical gradients
// shade one device-pixel column and repeat it without interpolation. The raster includes
// the device transform but excludes alpha and clipping, which apply at blit.
// Keys include mutable stops; no DOM or author object is retained by entries.
function fillCachedGradient(state,context,style,args) {
  // A layer effect can move source pixels from outside the bitmap into view.
  // These root-bitmap tile shortcuts intentionally crop that input.
  if (state.layerCount || state.filterDepth) return false;
  const gradient=gradientDescriptions.get(style);
  if(!gradient||args.length!==4||!args.every(Number.isFinite)
    ||context.globalCompositeOperation!=='source-over'
    ||CanvasKit.parseColorString(context.shadowColor)[3]!==0)return false;
  const canvas=state.canvas,matrix=canvas.getTotalMatrix();
  if(matrix[1]!==0||matrix[3]!==0||matrix[6]!==0||matrix[7]!==0||matrix[8]!==1||matrix[0]<=0||matrix[4]<=0)return false;
  const [x,y,w,h]=args;if(w<=0||h<=0)return false;
  const left=Math.max(0,Math.floor(x*matrix[0]+matrix[2])),top=Math.max(0,Math.floor(y*matrix[4]+matrix[5]));
  const right=Math.min(state.width,Math.ceil((x+w)*matrix[0]+matrix[2])),bottom=Math.min(state.height,Math.ceil((y+h)*matrix[4]+matrix[5]));
  const width=right-left,height=bottom-top,bytes=width*height*4;
  if(width<=0||height<=0)return true;
  if(bytes>8*1024*1024)return false;
  const vertical=gradient.kind==='createLinearGradient'&&gradient.coordinates[0]===gradient.coordinates[2];
  if(gradient.kind==='createLinearGradient'&&!vertical)return false;
  if(vertical&&[x*matrix[0]+matrix[2],(x+w)*matrix[0]+matrix[2]].some(v=>Math.abs(v-Math.round(v))>1e-4))return false;
  const rasterWidth=vertical?1:width;
  const key=JSON.stringify([gradient.kind,gradient.coordinates,gradient.stops,args,Array.from(matrix),left,top,width,height]);
  // Admit a full radial raster only after reuse, so animated unique
  // gradients retain their ordinary shader path without snapshot churn.
  if(!vertical){
    const candidates=state.gradientCandidates??=new Set();
    if(!candidates.has(key)){
      if(candidates.size>=16)candidates.delete(candidates.values().next().value);
      candidates.add(key);return false;
    }
  }
  const cache=state.gradientCache??=new Map();let entry=cache.get(key);
  if(!entry){
    const surface=makeRasterSurface(CanvasKit,rasterWidth,height);if(!surface)return false;
    let paint;
    try {
      paint=context.Ke();paint.setAlphaf(1);
      const target=surface.getCanvas();target.translate(-left,-top);target.concat(matrix);
      target.drawRect(CanvasKit.XYWHRect(x,y,w,h),paint);
      entry={image:surface.makeImageSnapshot(),bytes};
    } finally {paint?.dispose();surface.dispose();}
    while(cache.size>=8||(state.gradientCacheBytes??0)+bytes>8*1024*1024){
      const oldest=cache.keys().next().value,victim=cache.get(oldest);
      cache.delete(oldest);state.gradientCacheBytes-=victim.bytes;victim.image.delete();
    }
    state.gradientCacheBytes=(state.gradientCacheBytes??0)+bytes;
  } else cache.delete(key);
  cache.set(key,entry);
  const paint=imagePaint(context),inverse=CanvasKit.Matrix.invert(matrix);
  canvas.save();
  try{canvas.concat(inverse);
    if(vertical)canvas.drawImageRectOptions(entry.image,CanvasKit.XYWHRect(0,0,1,height),CanvasKit.XYWHRect(left,top,width,height),CanvasKit.FilterMode.Nearest,CanvasKit.MipmapMode.None,paint);
    else canvas.drawImage(entry.image,left,top,paint);}
  finally{canvas.restore();paint.delete();}
  return true;
}

// Avoid the generic repeated-image shader for a few pixel-aligned tiles.
// Restrict this to source-over and nearest sampling: rotated, filtered, shadowed
// and densely repeated fills keep the complete native shader implementation.
function fillPatternTiles(state,context,settings,style,args) {
  if (state.layerCount || state.filterDepth) return false;
  const resource=patternImages.get(style);
  if(!resource || settings.imageSmoothingEnabled || context.globalCompositeOperation!=='source-over'
    || CanvasKit.parseColorString(context.shadowColor)[3]!==0 || args.length!==4
    || !args.every(Number.isSafeInteger))return false;
  const matrix=state.canvas.getTotalMatrix(),m=style._transform;
  if(matrix[0]!==1||matrix[4]!==1||matrix[1]!==0||matrix[3]!==0
    ||matrix[6]!==0||matrix[7]!==0||matrix[8]!==1
    ||!Number.isSafeInteger(matrix[2])||!Number.isSafeInteger(matrix[5])
    ||m[0]!==1||m[4]!==1||m[1]!==0||m[3]!==0
    ||!Number.isSafeInteger(m[2])||!Number.isSafeInteger(m[5]))return false;
  let [x,y,w,h]=args;if(w<0){x+=w;w=-w;}if(h<0){y+=h;h=-h;}
  if(!w||!h)return true;
  // The canvas itself already clips this fill. Bound iteration by its visible
  // rectangle, even when authors fill an enormous offscreen area.
  const left=Math.max(x,-matrix[2]),top=Math.max(y,-matrix[5]);
  const right=Math.min(x+w,state.width-matrix[2]),bottom=Math.min(y+h,state.height-matrix[5]);
  if(right<=left||bottom<=top)return true;
  const {image,repetition}=resource,iw=image.width(),ih=image.height();
  let x0=Math.floor((left-m[2])/iw),x1=Math.ceil((right-m[2])/iw);
  let y0=Math.floor((top-m[5])/ih),y1=Math.ceil((bottom-m[5])/ih);
  if(repetition==='repeat-y'||repetition==='no-repeat'){x0=Math.max(0,x0);x1=Math.min(1,x1);}
  if(repetition==='repeat-x'||repetition==='no-repeat'){y0=Math.max(0,y0);y1=Math.min(1,y1);}
  if((x1-x0)*(y1-y0)>16)return false;
  const canvas=state.canvas,paint=context.Ke();
  paint.setShader(null);canvas.save();
  try {
    canvas.clipRect(CanvasKit.XYWHRect(left,top,right-left,bottom-top),CanvasKit.ClipOp.Intersect,false);
    const source=CanvasKit.XYWHRect(0,0,iw,ih);
    for(let ty=y0;ty<y1;ty++)for(let tx=x0;tx<x1;tx++)
      canvas.drawImageRectOptions(image,source,CanvasKit.XYWHRect(m[2]+tx*iw,m[5]+ty*ih,iw,ih),
        CanvasKit.FilterMode.Nearest,CanvasKit.MipmapMode.None,paint);
  } finally {canvas.restore();paint.dispose();}
  return true;
}

function makeSurface(node,pixels) {
  const kit=CanvasKit;
  const [width, height] = bitmapSize(node);
  // Skia's fast raster pipelines use premultiplied pixels. The CanvasKit
  // HTML shim allocates an unpremultiplied surface, forcing conversion while
  // blending every image/pattern. Only exports need unpremultiplied RGBA.
  // MakeCanvas constructs its private context synchronously through MakeSurface.
  const factory=kit.MakeSurface;
  let allocated=null;
  kit.MakeSurface=(w,h)=>(allocated=makeRasterSurface(kit,w,h,pixels));
  try { return kit.MakeCanvas(width,height); }
  catch(error){allocated?.dispose();throw error;}
  finally { kit.MakeSurface=factory; }
}

function nativeSurface(canvas) {
  // The bundled CanvasKit canvas shim owns its SkSurface in an enumerable
  // field, renamed by minification. Use its native API instead of depending
  // on that generated field name or encoding/decoding a canvas data URL.
  return Object.values(canvas).find(value => value && typeof value.makeImageSnapshot === "function"
    && typeof value.getCanvas === "function") ?? null;
}

function copyImageData(image) {
  if (!image?.data) throw new DOMException("The source rectangle is empty.", "IndexSizeError");
  const count = image.width * image.height * 4;
  // Current CanvasKit returns a fresh, exact-sized copy from readPixels.
  // Keep that array; only copy when the backing buffer exposes other pixels
  // (or the WASM heap), as some CanvasKit versions do.
  let data = image.data;
  if (!(data instanceof Uint8ClampedArray) || data.byteOffset !== 0 || data.buffer.byteLength !== count || data.length !== count) {
    data = new Uint8ClampedArray(count);
    const source = new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, Math.min(count, image.data.length));
    data.set(source);
  }
  return { width: image.width, height: image.height, data, colorSpace: "srgb" };
}

// qml handle begin: software fragment effects draw into the existing canvas surface
export function paintQmlCanvas(node, draw) {
  if (!canvasContext(node, "2d")) throw Error('Canvas renderer is unavailable');
  const state = surfaces.get(node).state;
  if (!state.raster) throw Error('Canvas surface is unavailable');
  const canvas = state.canvas;
  canvas.save();
  try {
    const inverse = CanvasKit.Matrix.invert(canvas.getTotalMatrix());
    if (!inverse) throw Error("Noninvertible QML canvas transform");
    canvas.concat(inverse); draw(canvas);
  }
  finally { canvas.restore(); changed(state); }
}
// qml handle end
