import {uncloneableFacade} from './uncloneable.js';

// Layout Instability API, https://wicg.github.io/layout-instability/.
// Paint hits already account for ancestor opacity, transforms, visibility
// and overflow clips. Keep only those immutable geometries between frames.
const attributions = new WeakMap();
const threshold = 3;
const empty = {x:0, y:0, width:0, height:0};
const area = rect => rect.width * rect.height;
const right = rect => rect.x + rect.width;
const bottom = rect => rect.y + rect.height;

function intersect(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const width = Math.min(right(a), right(b)) - x;
  const height = Math.min(bottom(a), bottom(b)) - y;
  return width > 0 && height > 0 ? {x, y, width, height} : empty;
}

function bounds(a, b) {
  if (!area(a)) return b;
  if (!area(b)) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return {x, y, width:Math.max(right(a), right(b)) - x, height:Math.max(bottom(a), bottom(b)) - y};
}

// Sweep over vertical edges, keeping the length of the union of active
// y intervals in a segment tree. Avoid quadratic overlap comparisons on
// long lists of siblings shifted by one insertion.
export function rectUnionArea(rects) {
  if (!rects.length) return 0;
  if (rects.length === 1) return area(rects[0]);
  if (rects.length === 2) return area(rects[0]) + area(rects[1]) - area(intersect(...rects));
  const ys = new Set(), edges = [];
  for (const rect of rects) {
    if (!area(rect)) continue;
    const y = rect.y, end = bottom(rect);
    ys.add(y);
    ys.add(end);
    edges.push({x:rect.x, y, end, delta:1}, {x:right(rect), y, end, delta:-1});
  }
  if (!edges.length) return 0;
  const points = [...ys].sort((a, b) => a - b);
  const index = new Map(points.map((p, i) => [p, i]));
  const cover = new Int32Array(points.length * 4);
  const lengths = new Float64Array(cover.length);
  function update(node, lo, hi, start, end, delta) {
    if (start <= lo && end >= hi) cover[node] += delta;
    else {
      const mid = Math.floor((lo + hi) / 2);
      if (start < mid) update(2 * node, lo, mid, start, end, delta);
      if (end > mid) update(2 * node + 1, mid, hi, start, end, delta);
    }
    lengths[node] = cover[node] ? points[hi] - points[lo]
      : hi === lo + 1 ? 0 : lengths[2 * node] + lengths[2 * node + 1];
  }
  edges.sort((a, b) => a.x - b.x);
  let total = 0, last = edges[0].x;
  for (const {x, y, end, delta} of edges) {
    total += (x - last) * lengths[1];
    update(1, 0, points.length - 1, index.get(y), index.get(end), delta);
    last = x;
  }
  return total;
}

function visible(hit, viewport) {
  const rect = hit.clipRect ? intersect(hit.rect, hit.clipRect) : hit.rect;
  const view = hit.fixed ? {...viewport, x:0, y:0} : viewport;
  const clip = intersect(rect, view);
  if (!area(clip)) return empty;
  return {x:clip.x - view.x, y:clip.y - view.y, width:clip.width, height:clip.height};
}

function snapshot(list) {
  const boxes = new Map();
  for (const hit of list.hits ?? []) {
    if (hit.transparent || !hit.localRect || !area(hit.localRect) || hit.textRun && !hit.textRun.text?.trim()) continue;
    const previous = boxes.get(hit.nodeId);
    if (!previous) boxes.set(hit.nodeId, hit);
    else if (Array.isArray(previous)) previous.push(hit);
    else boxes.set(hit.nodeId, [previous, hit]);
  }
  return boxes;
}

function impact(boxes, viewport, region) {
  let result = empty;
  for (const hit of Array.isArray(boxes) ? boxes : [boxes]) {
    const rect = visible(hit, viewport);
    if (!area(rect)) continue;
    result = bounds(result, rect);
    region.push(rect);
  }
  return result;
}

function encloses(a, b) {
  return !area(b) || a.x <= b.x && a.y <= b.y && right(a) >= right(b) && bottom(a) >= bottom(b);
}

function addSource(sources, node, before, after) {
  for (const source of sources) {
    if (encloses(source.before, before) && encloses(source.after, after)) return;
  }
  const size = area(before) + area(after) - area(intersect(before, after));
  for (let i = sources.length - 1; i >= 0; i--) {
    const source = sources[i];
    if (encloses(before, source.before) && encloses(after, source.after)) sources.splice(i, 1);
  }
  if (sources.length === 5 && sources[4].size >= size) return;
  sources.push({node, before, after, size});
  sources.sort((a, b) => b.size - a.size);
  if (sources.length > 5) sources.pop();
}

function measureShift(previous, current, tree, viewport, lastViewport) {
  const region = [], sources = [];
  let distance = 0;
  for (const [id, fragments] of current) {
    const oldFragments = previous.get(id);
    if (!oldFragments) continue;
    const a = Array.isArray(oldFragments) ? oldFragments[0] : oldFragments;
    const b = Array.isArray(fragments) ? fragments[0] : fragments;
    if (a.fixed !== b.fixed) continue;
    const node = tree.nodesById.get(id);
    if (!node) continue;
    const style = node.style;
    if (style?.position === 'sticky') continue;
    const vertical = /^(vertical|sideways)/.test(style?.writingMode);
    const rtl = style?.direction === 'rtl';
    const fromRight = vertical ? style.writingMode.endsWith('-rl') : rtl;
    const fromBottom = vertical && rtl;
    // Both the untransformed layout position and the displayed position
    // must move. Pure scrolling or transforming, and counter-moves which
    // leave a node stationary on screen, are excluded.
    const localX = fromRight ? right(b.localRect) - right(a.localRect) : b.localRect.x - a.localRect.x;
    const localY = fromBottom ? bottom(b.localRect) - bottom(a.localRect) : b.localRect.y - a.localRect.y;
    if (Math.max(Math.abs(localX), Math.abs(localY)) < threshold) continue;
    const dx = fromRight ? right(b.rect) - right(a.rect) : b.rect.x - a.rect.x;
    const dy = fromBottom ? bottom(b.rect) - bottom(a.rect) : b.rect.y - a.rect.y;
    const move = Math.max(Math.abs(dx), Math.abs(dy));
    if (!Number.isFinite(move) || move < threshold) continue;
    const scrollX = b.fixed ? 0 : viewport.x - lastViewport.x;
    const scrollY = b.fixed ? 0 : viewport.y - lastViewport.y;
    if (Math.max(Math.abs(dx - scrollX), Math.abs(dy - scrollY)) < threshold) continue;

    // Empty, undecorated blocks have no visual effect when moved.
    if (node.type === 'block' && !node.children.length && !style?.borderWidths?.some(Boolean)
        && (!style?.backgroundColor || style.backgroundColor === 'rgba(0, 0, 0, 0)')
        && (!style?.backgroundImage || style.backgroundImage === 'none') && !style?.boxShadow?.length) continue;
    const start = region.length;
    const before = impact(oldFragments, viewport, region);
    const after = impact(fragments, viewport, region);
    if (region.length === start) continue;
    if ((!area(before) || !area(after)) && Math.abs(vertical ? dx : dy) < threshold) {
      region.length = start;
      continue;
    }
    distance = Math.max(distance, move);
    addSource(sources, node.pseudo ? null : node.domNode, before, after);
  }
  if (!distance) return null;
  const fraction = rectUnionArea(region) / area(viewport);
  const value = fraction * Math.min(1, distance / Math.max(viewport.width, viewport.height));
  return value > 0 ? {sources, value} : null;
}

export function createLayoutShiftTiming({PerformanceEntry, entryData, queueEntry, clock, global, wrap, document, readOnlyRect}) {
  const baseJSON = PerformanceEntry.prototype.toJSON;
  function state(entry) {
    const data = entryData.get(entry);
    if (data?.entryType !== 'layout-shift') throw new (global().TypeError)('Illegal invocation');
    return data;
  }
  function attribution(source) {
    const data = attributions.get(source);
    if (!data) throw new (global().TypeError)('Illegal invocation');
    return data;
  }
  class LayoutShift extends PerformanceEntry {
    get value() { return state(this).value; }
    get hadRecentInput() { return state(this).hadRecentInput; }
    get lastInputTime() { return state(this).lastInputTime; }
    get sources() { return state(this).sources; }
    toJSON() {
      const data = state(this), result = Reflect.apply(baseJSON, this, []);
      for (const key of ['value', 'hadRecentInput', 'lastInputTime'])
        Object.defineProperty(result, key, {value:data[key], enumerable:true, writable:true, configurable:true});
      return result;
    }
  }
  class LayoutShiftAttribution {
    constructor() { throw new (global().TypeError)('Illegal constructor'); }
    get node() { return attribution(this).node(); }
    get previousRect() { return attribution(this).previousRect; }
    get currentRect() { return attribution(this).currentRect; }
  }
  for (const C of [LayoutShift, LayoutShiftAttribution]) {
    Object.defineProperty(C.prototype, Symbol.toStringTag, {value:C.name, configurable:true});
    for (const name of Object.getOwnPropertyNames(C.prototype)) {
      if (name !== 'constructor') Object.defineProperty(C.prototype, name, {enumerable:true});
    }
  }
  function source({node, before, after}) {
    const result = uncloneableFacade(Object.create(LayoutShiftAttribution.prototype));
    const ref = node && new WeakRef(node);
    attributions.set(result, {
      node() {
        const target = ref?.deref();
        return target?.getRootNode() === document ? wrap(target) : null;
      },
      previousRect:readOnlyRect(before), currentRect:readOnlyRect(after),
    });
    return result;
  }
  let boxes, hits, lastViewport, lastInput = null;
  const pendingTouches = new Set(), pending = [];
  function report({sources, value}, startTime) {
    const entry = uncloneableFacade(Object.create(LayoutShift.prototype));
    entryData.set(entry, {
      entryType:'layout-shift', name:'', duration:0, startTime, value,
      hadRecentInput:lastInput !== null && startTime - lastInput < 500, lastInputTime:lastInput ?? 0,
      sources:Object.freeze(Object.setPrototypeOf(sources.map(source), global().ArrayPrototype)),
    });
    queueEntry(entry, 150);
  }
  function input(event) {
    // A touch down may become a scroll. Wait until release/cancellation
    // before classifying shifts that occur during that gesture.
    if (event.type === 'pointerdown' && event.pointerType === 'touch') pendingTouches.add(event.pointerId);
    else if (event.type === 'pointerup' || event.type === 'pointercancel') {
      pendingTouches.delete(event.pointerId);
      if (event.type === 'pointerup') lastInput = clock.now();
      if (!pendingTouches.size) for (const shift of pending.splice(0)) report(shift, clock.now());
    } else if (event.type === 'mousedown' || event.type === 'mouseup' || event.type === 'keydown' ||
        event.type === 'pointerdown' || event.type === 'change') lastInput = clock.now();
  }
  function frame({list, tree, viewport}) {
    if (!tree) return;
    if (lastViewport && (lastViewport.width !== viewport.width || lastViewport.height !== viewport.height)) lastInput = clock.now();
    if (hits !== list.hits) {
      const next = snapshot(list);
      const shift = boxes && measureShift(boxes, next, tree, viewport, lastViewport);
      hits = list.hits;
      boxes = next;
      if (shift) {
        if (!pendingTouches.size) report(shift, clock.now());
        else if (pending.length < 150) pending.push(shift);
      }
    }
    lastViewport = viewport;
  }
  return {interfaces:{LayoutShift, LayoutShiftAttribution}, frame, input};
}
