import {areaAxes} from '../style/anchor-position.js';

export function usesAnchorPosition(style) {
  return style && (style.width?.unit === 'anchor-size' || style.height?.unit === 'anchor-size' || style.positionArea && style.positionArea !== 'none' ||
    style.positionTryFallbacks && style.positionTryFallbacks !== 'none' ||
    style.inset?.some(value => value?.unit === 'anchor'));
}

// A popover's invoking element is its implicit anchor while open.
export const implicitAnchors = new WeakMap();

// Only boxes already laid out may supply geometry. Never cross a shadow
// boundary or resolve a descendant as the anchor of its own ancestor.
export function findAnchor(ctx, target, name) {
  if (name === 'none') return null;
  const element = target.node.domNode;
  const implicit = !name || name === 'auto' || name === 'normal';
  const source = implicit && (target.node.picker?.select ?? implicitAnchors.get(element));
  if (implicit && !source) return null;
  let match = null, matchElement;
  for (const record of ctx.boxes) {
    if (!implicit && (!record.style?.anchorName || record.style.anchorName === 'none' ||
        !record.style.anchorName.split(', ').includes(name))) continue;
    const anchor = ctx.tree.nodesById.get(record.nodeId), node = anchor?.domNode;
    // The picker's implicit anchor is its originating element. The two
    // boxes share a DOM identity, but only the principal box can anchor it.
    if (!node || !element || (target.node.picker && node === source ? anchor.pseudo : element.contains(node))) continue;
    if (implicit ? node !== source : node.getRootNode() !== element.getRootNode()) continue;
    if (matchElement === node) {
      const x = Math.min(match.x,record.x), y = Math.min(match.y,record.y);
      match = {...match,x,y,width:Math.max(match.x+match.width,record.x+record.width)-x,
        height:Math.max(match.y+match.height,record.y+record.height)-y};
    } else if (!matchElement || (matchElement.compareDocumentPosition(node) & 4)) {
      match = record; matchElement = node;
    }
  }
  // Fixed insets use viewport coordinates. An anchor inside another
  // viewport-fixed stacking context is already in that coordinate space.
  if (match && target.viewportFixed) {
    for (let layer = match.layer; layer; layer = layer.parent) {
      if (ctx.outOfFlowBoxes.get(ctx.tree.nodesById.get(layer.nodeId))?.viewportFixed) return match;
    }
    ctx.anchorScroll ??= {x:ctx.scrollX, y:ctx.scrollY};
    if (ctx.scrollX || ctx.scrollY) return {...match, x:match.x-ctx.scrollX, y:match.y-ctx.scrollY};
  }
  return match;
}

const opposite = {top:'bottom',bottom:'top',left:'right',right:'left',start:'end',end:'start','self-start':'self-end','self-end':'self-start'};
export function anchorCoordinate(value, side, box, containing, rtl, flipped) {
  if (!box) return null;
  const horizontal = !!(side % 2);
  let edge = value.edge;
  if (flipped) edge = typeof edge === 'number' ? 1-edge : opposite[edge] ?? edge;
  let fraction;
  if (edge === 'inside' || edge === 'outside') fraction = Number((side === 1 || side === 2) === (edge === 'inside'));
  else if (edge === 'center') fraction = 0.5;
  else if (typeof edge === 'number') fraction = horizontal && rtl ? 1-edge : edge;
  else if (['start','end','self-start','self-end'].includes(edge)) fraction = Number(edge.endsWith('end') !== (horizontal && rtl));
  else {
    if (horizontal !== (edge === 'left' || edge === 'right')) return null;
    fraction = Number(edge === 'right' || edge === 'bottom');
  }
  const offset = horizontal ? box.x-containing.x+fraction*box.width : box.y-containing.y+fraction*box.height;
  return side === 1 ? containing.width-offset : side === 2 ? containing.height-offset : offset;
}

export function positionArea(area, anchor, containing, rtl, flips, transpose = false) {
  const axes = areaAxes(area,rtl);
  const alignment = [], anchorCenters = [], region = {...containing};
  for (const [axis, pos, size, start, end] of [[0,'x','width','left','right'],[1,'y','height','top','bottom']]) {
    let term = axes[transpose ? 1-axis : axis];
    if (transpose) {
      const edges = rtl ? {top:'right',right:'top',bottom:'left',left:'bottom'} : {top:'left',left:'top',bottom:'right',right:'bottom'};
      term = term.replace(/left|right|top|bottom/, edge => edges[edge]);
    }
    if (flips[axis]) term = term.replace(/left|right|top|bottom/, edge => opposite[edge]);
    const a = anchor[pos], b = a+anchor[size];
    const lo = Math.min(containing[pos],a), hi = Math.max(containing[pos]+containing[size],b);
    const from = term === end ? b : term === 'center' || term === 'span-'+end ? a : lo;
    const to = term === start ? a : term === 'center' || term === 'span-'+start ? b : hi;
    region[pos] = from; region[size] = to-from;
    anchorCenters.push(term === 'span-all' ? (a + b) / 2 : null);
    alignment.push(term === start || term === 'span-'+start ? 1 : term === end || term === 'span-'+end ? 0 : 0.5);
  }
  return {region, alignment, anchorCenters};
}
