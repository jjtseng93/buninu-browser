// Canvas draws in the same task contribute to one captured bitmap.
import {canvasOriginClean, canvasResource} from './canvas-2d.js';

const captures = new WeakMap();
const released = new FinalizationRegistry(holder => holder.image?.delete());
const enqueue = globalThis.queueMicrotask;
const now = performance.now.bind(performance);

export function createCanvasCapture(canvas, rate, publish) {
  const holder = {image:null};
  const capture = {canvas, holder, width:canvas.width, height:canvas.height, requested:true, next:0, rate, publish, stop:stopCanvasCapture};
  let group = captures.get(canvas);
  if (!group) captures.set(canvas, group = {sources:new Set(), pending:false});
  capture.ref = new WeakRef(capture);
  group.sources.add(capture.ref);
  released.register(capture, holder, capture);
  return capture;
}

function stopCanvasCapture() {
  const source = this;
  const group = captures.get(source.canvas);
  if (!group?.sources.delete(source.ref)) return;
  if (!group.sources.size) captures.delete(source.canvas);
  source.holder.image?.delete();
  source.holder.image = null;
  released.unregister(source);
}

export function canvasCaptureChanged(canvas) {
  const group = captures.get(canvas);
  if (!group || group.pending) return;
  group.pending = true;
  enqueue(() => {
    group.pending = false;
    const time = now();
    let resource;
    for (const ref of group.sources) {
      const source = ref.deref();
      if (!source) { group.sources.delete(ref); continue; }
      if (!canvasOriginClean(canvas)) {
        source.holder.image?.delete();
        source.holder.image = null;
        continue;
      }
      if (!source.requested && (source.rate === 0 || time < source.next)) continue;
      resource ??= canvasResource(canvas, true);
      if (!resource?.originClean || !resource.image) continue;
      source.requested = false;
      source.next = source.rate ? time + 1000 / source.rate : time;
      source.holder.image?.delete();
      source.holder.image = resource.image.clone();
      source.width = source.holder.image.width();
      source.height = source.holder.image.height();
      source.publish(source);
    }
    if (!group.sources.size && captures.get(canvas) === group) captures.delete(canvas);
  });
}
