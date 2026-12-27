// Replaced sizes may be measured more than once, including intrinsic width
// probes with an indefinite basis before the final percentage sizes resolve.
// Only retain geometry if no such measurement needed the decoded image.
const resolved = new WeakSet();
const intrinsic = new WeakSet();

export function recordPendingImageSize(node, autoWidth, autoHeight, widthOnly) {
  if (!node.domNode) return;
  // A min-content contribution can survive in a layout cache across render
  // tree rebuilds. Keep that veto on the element, but require positive proof
  // on the exact render node supplying the current fragment.
  if (autoWidth || autoHeight && !widthOnly) intrinsic.add(node.domNode);
  else if (!widthOnly) resolved.add(node);
}

export function hasResolvedImageSize(node) {
  return resolved.has(node) && !intrinsic.has(node.domNode);
}
