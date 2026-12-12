import {uncloneableFacade} from './uncloneable.js';

// Inspect only lists that have actually been rasterized. A prepaint tile
// can extend well beyond the viewport, including entirely offscreen text.
export function visiblePaint(items, viewport, background) {
  let painted = background !== 'rgba(255, 255, 255, 1)' && background !== 'rgba(0, 0, 0, 0)';
  for (const item of items) {
    const b = item.bounds;
    if (!b || b.width <= 0 || b.height <= 0 || item.opacity === 0) continue;
    const x = item.fixed ? 0 : viewport.x, y = item.fixed ? 0 : viewport.y;
    if (b.x >= x + viewport.width || b.y >= y + viewport.height ||
        b.x + b.width <= x || b.y + b.height <= y) continue;
    if (item.op === 'drawText' && !item.text?.trim()) continue;
    if (item.op === 'drawText' || item.op === 'drawImage' || item.op === 'drawBackgroundImage' ||
        item.op === 'drawSvg' || item.op === 'drawVideo') return 2;
    painted = true;
  }
  return painted ? 1 : 0;
}

export function createPaintTiming(PerformanceEntry, data, clock, record, global) {
  const state = value => {
    const entry = data.get(value);
    if (entry?.entryType !== 'paint') throw new (global().TypeError)('Illegal invocation');
    return entry;
  };
  const baseJSON = PerformanceEntry.prototype.toJSON;
  class PerformancePaintTiming extends PerformanceEntry {
    get [Symbol.toStringTag]() { return 'PerformancePaintTiming'; }
    get paintTime() { return state(this).paintTime; }
    get presentationTime() { return state(this).startTime; }
    toJSON() {
      const {paintTime, startTime} = state(this);
      const result = Reflect.apply(baseJSON, this, []);
      Object.defineProperties(result, {
        paintTime: {value:paintTime, enumerable:true, writable:true, configurable:true},
        presentationTime: {value:startTime, enumerable:true, writable:true, configurable:true},
      });
      return result;
    }
  }
  for (const key of ['paintTime','presentationTime','toJSON'])
    Object.defineProperty(PerformancePaintTiming.prototype, key, {enumerable:true});
  function add(name, raster, presented) {
    const entry = uncloneableFacade(Object.create(PerformancePaintTiming.prototype));
    data.set(entry, {entryType:'paint', name, duration:0, paintTime:clock.relative(raster), startTime:clock.relative(presented)});
    record(entry);
  }
  return {PerformancePaintTiming, add};
}
