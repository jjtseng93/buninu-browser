export const empty = {x:0, y:0, width:0, height:0};
export const area = rect => rect.width * rect.height;
export const right = rect => rect.x + rect.width;
export const bottom = rect => rect.y + rect.height;

export function intersect(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const width = Math.min(right(a), right(b)) - x;
  const height = Math.min(bottom(a), bottom(b)) - y;
  return width > 0 && height > 0 ? {x, y, width, height} : empty;
}

export function bounds(a, b) {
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
    if (!(end > y)) continue;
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
