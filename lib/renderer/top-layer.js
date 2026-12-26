// The top layer is ordered by entry time across APIs, independent of z-index.
const order = new WeakMap();
let sequence = 0;
export function enterTopLayer(node) {
  order.set(node, ++sequence);
}
export function compareTopLayer(a, b) {
  return (order.get(a) ?? 0) - (order.get(b) ?? 0);
}

