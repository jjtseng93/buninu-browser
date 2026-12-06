// Canvas draws in the same task contribute to one captured bitmap.
import {canvasOriginClean, canvasResource} from './canvas-2d.js';

const captures = new WeakMap();
const released = new FinalizationRegistry(holder => holder.image?.delete());
const enqueue = globalThis.queueMicrotask;
const now = performance.now.bind(performance);

export function createCanvasCapture(canvas, rate, publish) {
  const holder = {image:null};
  const capture = {canvas, holder, requested:true, next:0, rate, publish};
  let group = captures.get(canvas);
  if (!group) captures.set(canvas, group = {sources:new Set(), pending:false});
  group.sources.add(new WeakRef(capture));
  released.register(capture, holder);
  return capture;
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
      source.publish(source);
    }
    if (!group.sources.size) captures.delete(canvas);
  });
}
