import {uncloneableFacade} from './uncloneable.js';

const later = globalThis.setTimeout;

// Inspect only lists that have actually been rasterized. A prepaint tile
// can extend well beyond the viewport, including entirely offscreen text.
export function visiblePaint({items,images}, viewport, background, tree) {
  let painted = background !== 'rgba(255, 255, 255, 1)' && background !== 'rgba(0, 0, 0, 0)';
  for (const item of items) {
    const b = item.bounds;
    if (!b || b.width <= 0 || b.height <= 0 || item.opacity === 0) continue;
    const x = item.fixed ? 0 : viewport.x, y = item.fixed ? 0 : viewport.y;
    if (b.x >= x + viewport.width || b.y >= y + viewport.height ||
        b.x + b.width <= x || b.y + b.height <= y) continue;
    if (item.op === 'drawText' && !item.text?.trim()) continue;
    // A child document reports its own contentful paints. Its composited
    // surface and a video's controls can still count as a first paint.
    if (item.op === 'drawImage' && tree.nodesById.get(item.nodeId)?.tagName !== 'IFRAME' ||
        item.op === 'drawVideo' && (images[item.image]?.poster?.image || images[item.image]?.image) || item.op === 'drawText' ||
        item.op === 'drawBackgroundImage' || item.op === 'drawSvg') return 2;
    painted = true;
  }
  return painted ? 1 : 0;
}

export function createPaintTiming(PerformanceEntry, data, clock, record, global, isolated) {
  const state = value => {
    const entry = data.get(value);
    if (entry?.entryType !== 'paint') throw new (global().TypeError)('Illegal invocation');
    return entry;
  };
  const baseJSON = PerformanceEntry.prototype.toJSON;
  class PerformancePaintTiming extends PerformanceEntry {
    get [Symbol.toStringTag]() { return 'PerformancePaintTiming'; }
    get paintTime() { return state(this).paintTime; }
    get presentationTime() { return state(this).presentationTime; }
    toJSON() {
      const {paintTime, presentationTime} = state(this);
      const result = Reflect.apply(baseJSON, this, []);
      Object.defineProperties(result, {
        paintTime: {value:paintTime, enumerable:true, writable:true, configurable:true},
        presentationTime: {value:presentationTime, enumerable:true, writable:true, configurable:true},
      });
      return result;
    }
  }
  for (const key of ['paintTime','presentationTime','toJSON'])
    Object.defineProperty(PerformancePaintTiming.prototype, key, {enumerable:true});
  // Paint Timing §5.3.3. Coarsen presentation feedback for a non-isolated
  // window and wait until that time before exposing the entry. A shared
  // queue preserves order for paint and content entries in the same frame.
  function times(raster, presented) {
    const paintTime = clock.relative(raster);
    if (presented == null) return {paintTime, presentationTime:null, startTime:paintTime};
    const observed = clock.relative(presented);
    const time = isolated ? observed : (Math.floor(observed / 4) + 1) * 4;
    const presentationTime = time > paintTime ? time : null;
    return {paintTime, presentationTime, startTime:presentationTime ?? paintTime};
  }
  const pending = [];
  function flush() {
    const now = clock.now();
    let count = 0;
    for (const {entry, send, time} of pending) {
      if (time > now) break;
      send(entry);
      count++;
    }
    pending.splice(0, count);
    if (pending.length) later(flush, Math.ceil(pending[0].time - now));
  }
  function publish(entry, send, time = data.get(entry).startTime) {
    if (!pending.length) {
      const wait = time - clock.now();
      if (wait <= 0) return send(entry);
      later(flush, Math.ceil(wait));
    }
    pending.push({entry, send, time});
  }
  function add(name, raster, presented) {
    const entry = uncloneableFacade(Object.create(PerformancePaintTiming.prototype));
    data.set(entry, {entryType:'paint', name, duration:0, ...times(raster, presented)});
    publish(entry, record);
  }
  return {PerformancePaintTiming, add, times, publish};
}
