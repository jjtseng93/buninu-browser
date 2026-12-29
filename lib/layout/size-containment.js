// CSS Containment applies along logical axes, while contain-intrinsic-size
// has physical longhands. A zero override still suppresses the natural size.
function vertical(style) {
  return style.writingMode?.startsWith('vertical') || style.writingMode?.startsWith('sideways');
}

export function containedSize(node, horizontal) {
  const style = node.style;
  if (!style) return null;
  const {contain,containerType,contentVisibility} = style;
  if (contentVisibility !== 'hidden' && contain !== 'strict' && !contain?.startsWith('size')
    && !containerType?.startsWith('size')) {
    if (!(contain?.startsWith('inline-size') || containerType?.startsWith('inline-size'))
      || horizontal === !!vertical(style)) return null;
  }
  const size = horizontal ? style.containIntrinsicWidth : style.containIntrinsicHeight;
  return size?.length ?? 0;
}
