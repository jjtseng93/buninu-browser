// CSS Containment applies along logical axes, while contain-intrinsic-size
// has physical longhands. A zero override still suppresses the natural size.
function vertical(style) {
  return style.writingMode?.startsWith('vertical') || style.writingMode?.startsWith('sideways');
}

// A box may disappear (e.g. display:none) without the element losing its
// last remembered size. Store logical content dimensions on the element.
const remembered = new WeakMap();

export function pruneIntrinsicSizes(element, style) {
  const previous = remembered.get(element);
  if (!previous) return;
  const {containIntrinsicWidth:width, containIntrinsicHeight:height} = style;
  const rotated = vertical(style);
  if (!(rotated ? height : width)?.auto) previous.inline = null;
  if (!(rotated ? width : height)?.auto) previous.block = null;
  if (previous.inline == null && previous.block == null) remembered.delete(element);
}

// Run after animation frame callbacks and layout, immediately before the
// ResizeObserver delivery. Synchronous geometry reads never advance this.
export function rememberIntrinsicSizes(tree, layout, tracked, viewport) {
  let invalidated = false;
  for (const element of tracked) {
    if (!element.isConnected) invalidated = remembered.delete(element) || invalidated;
    if (!remembered.has(element)) tracked.delete(element);
  }
  if (!layout?.intrinsicBoxes) return invalidated;
  for (const box of layout.intrinsicBoxes) {
    const node = tree.nodesById.get(box.nodeId);
    const element = node?.domNode, style = box.style;
    if (!element?.isConnected || node.pseudo || style.contentVisibility === 'hidden') continue;
    // CSS Containment permits the UA to extend the viewport for relevance
    // checks. Keep a viewport of overscan so nearby scrolling content can
    // still update its intrinsic size before it becomes visible.
    const x = box.x - (style.position === 'fixed' ? 0 : viewport.x);
    const y = box.y - (style.position === 'fixed' ? 0 : viewport.y);
    const far = x + box.width < -viewport.width || y + box.height < -viewport.height
      || x > 2*viewport.width || y > 2*viewport.height;
    if (far && style.contentVisibility === 'auto') {
      const previous = remembered.get(element);
      if (previous) previous.far = true;
      continue;
    }
    if (style.contentVisibility === 'auto' && remembered.get(element)?.far) invalidated = true;
    const content = (size, i) => Math.max(0, size - style.borderWidths[i] - style.borderWidths[i+2]
      - style.padding[i] - style.padding[i+2]);
    const width = style.containIntrinsicWidth?.auto ? content(box.width, 1) : null;
    const height = style.containIntrinsicHeight?.auto ? content(box.height, 0) : null;
    remembered.set(element, vertical(style) ? {inline:height, block:width, far} : {inline:width, block:height, far});
    tracked.add(element);
  }
  return invalidated;
}

export function containedSize(node, horizontal, empty = 0) {
  const style = node.style;
  if (!style) return null;
  const {contain,containerType,contentVisibility} = style;
  if (contentVisibility !== 'hidden' && contain !== 'strict' && !contain?.startsWith('size')
    && !containerType?.startsWith('size')) {
    if (!(contain?.startsWith('inline-size') || containerType?.startsWith('inline-size'))
      || horizontal === !!vertical(style)) return null;
  }
  const size = horizontal ? style.containIntrinsicWidth : style.containIntrinsicHeight;
  if (size?.auto && (contentVisibility === 'hidden' || contentVisibility === 'auto')) {
    const last = remembered.get(node.domNode);
    const value = horizontal === !!vertical(style) ? last?.block : last?.inline;
    if (value != null && (contentVisibility === 'hidden' || last.far)) return value;
  }
  return size?.length ?? empty;
}
