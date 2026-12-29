import {snapPort} from './scroll-snap.js';

// CSS Scroll Anchoring. Node IDs belong to the retained render tree. A DOM
// mutation may already have detached or moved the old children, so selection
// and suppression both walk layout snapshots, never the live DOM ancestry.
const indices = new WeakMap();
const disabling = ['margin','padding','inset','position','width','height',
  'minWidth','minHeight','maxWidth','maxHeight','transform','translate','rotate','scale'];
const outOfFlow = style => style?.position === 'absolute' || style?.position === 'fixed';
const optedOut = style => style?.localKeywords?.overflowAnchor === 'none';
const scrolling = style => !!(style?.overflowScrollX || style?.overflowScrollY);
const clips = style => scrolling(style) || style?.overflowX === 'clip' || style?.overflowY === 'clip' ||
  style?.contain === 'strict' || style?.contain === 'content' || style?.contain?.split(' ').includes('paint');

function indexLayout(tree,layout) {
  const cached = indices.get(layout);
  if (cached?.tree === tree) return cached;
  const rectangles = new Map(), parents = new Map(), elements = new Map(), bottoms = new Map();
  for (const node of tree.nodesById.values()) {
    if (node.type !== 'text' && !node.pseudo) elements.set(node.domNode,node);
    for (const child of node.children) parents.set(child.id,node);
  }
  for (const box of layout.boxes) if (!rectangles.has(box.nodeId)) rectangles.set(box.nodeId,box);
  // Each text node is a single anchor even if it spans multiple lines.
  for (const line of layout.fragments) for (const run of line.runs) {
    if (run.type === 'atomic') continue;
    const x = run.x, y = run.y ?? line.y, width = run.width, height = run.height ?? line.height;
    if (!(width > 0 && height > 0)) continue;
    const rect = rectangles.get(run.nodeId);
    if (!rect) rectangles.set(run.nodeId,{x,y,width,height});
    else if (tree.nodesById.get(run.nodeId)?.type === 'text') {
      const right = Math.max(rect.x+rect.width,x+width), bottom = Math.max(rect.y+rect.height,y+height);
      rectangles.set(run.nodeId,{x:Math.min(rect.x,x),y:Math.min(rect.y,y),
        width:right-Math.min(rect.x,x),height:bottom-Math.min(rect.y,y)});
    }
  }
  // Expand a non-clipping block toward positive overflow only. A negative
  // protrusion must not change the anchoring edge of its containing block.
  const order = [tree.root];
  for (const node of order) for (const child of node.children) order.push(child);
  for (let i = order.length-1; i > 0; --i) {
    const node = order[i], parent = parents.get(node.id), style = parent.style;
    if (node.style?.position === 'fixed' || clips(style)) continue;
    const rect = rectangles.get(node.id);
    const end = Math.max(rect ? rect.y+rect.height : -Infinity,bottoms.get(node.id) ?? -Infinity);
    if (end > (bottoms.get(parent.id) ?? -Infinity)) bottoms.set(parent.id,end);
  }
  const result = {tree,rectangles,parents,elements,bottoms};
  indices.set(layout,result);
  return result;
}

function portOf(index,root,viewport) {
  if (!root) return {x:0,y:0,width:viewport.width,height:viewport.height};
  const box = index.rectangles.get(root.id);
  if (!box) return null;
  const [top,right,bottom,left] = root.style.borderWidths;
  return {x:box.x+left,y:box.y+top,width:box.width-left-right,height:box.height-top-bottom};
}

function excluded(index,node,root) {
  const style = node.style;
  if (optedOut(style) || style?.position === 'fixed' || style?.position === 'sticky') return true;
  if (root && style?.position === 'absolute') {
    // A positioned descendant whose containing block is outside the
    // scrollport does not move with its scrolled contents.
    for (let parent=index.parents.get(node.id);parent;parent=index.parents.get(parent.id)) {
      if (index.rectangles.get(parent.id)?.absoluteContainingBlock) return false;
      if (parent === root) return true;
    }
  }
  return false;
}

function selectAnchor(index,root,port,focused,offsets) {
  let right = port.x+port.width, bottom = port.y+port.height;
  function examine(node) {
    if (node.type === 'inline' || node.type === 'contents') return 'continue';
    const rect = index.rectangles.get(node.id);
    if (!rect) return 'continue';
    const end = Math.max(rect.y+rect.height,index.bottoms.get(node.id) ?? -Infinity);
    if (rect.width <= 0 || end <= rect.y || rect.x >= right || rect.y >= bottom ||
        rect.x+rect.width <= port.x || end <= port.y) return 'skip';
    return rect.x >= port.x && rect.y >= port.y && rect.x+rect.width <= right && end <= bottom
      ? 'contained' : 'partial';
  }
  // A visible focused editing host is a priority candidate. Do not cross
  // another scrolling box or an opted-out subtree to get to it.
  const focus = focused && index.elements.get(focused);
  if (focus && focus !== root && (focus.tagName === 'INPUT' || focus.tagName === 'TEXTAREA' ||
      focused.isContentEditable || focused.hasAttribute('contenteditable'))) {
    let node = focus;
    while (node && node !== root && !excluded(index,node,root) &&
        (node === focus || !scrolling(node.style))) node = index.parents.get(node.id);
    if ((root ? node === root : !node) && ['contained','partial'].includes(examine(focus))) return focus;
  }
  // A partially visible candidate constrains the search to its subtree.
  // A fully visible candidate wins immediately.
  let anchor = null;
  const pending = root ? root.children.slice().reverse() : [index.tree.root];
  while (pending.length) {
    const node = pending.pop();
    if (excluded(index,node,root)) continue;
    const state = examine(node);
    if (state === 'skip') continue;
    if (state === 'contained') return node;
    if (state === 'partial') {
      anchor = node;
      pending.length = 0;
      if (offsets.has(node.domNode)) return node;
      if (clips(node.style)) {
        const rect = index.rectangles.get(node.id);
        port.x = Math.max(port.x,rect.x);
        port.y = Math.max(port.y,rect.y);
        right = Math.min(right,rect.x+rect.width);
        bottom = Math.min(bottom,rect.y+rect.height);
      }
    }
    for (let i=node.children.length-1;i>=0;i--) pending.push(node.children[i]);
  }
  return anchor;
}

function suppressed(old,current,node,root) {
  for (let ancestor=node;ancestor && ancestor !== root;ancestor=old.parents.get(ancestor.id)) {
    const next = current.tree.nodesById.get(ancestor.id);
    if (!next || current.parents.get(next.id)?.id !== old.parents.get(ancestor.id)?.id ||
        optedOut(next.style)) return true;
    if (ancestor.style === next.style) continue;
    // A change to a computed size suppresses the adjustment. A change to
    // the used size of an auto-sized ancestor does not.
    for (const key of disabling) {
      const before=ancestor.style?.[key], after=next.style?.[key];
      if (before !== after && !Bun.deepEquals(before,after)) return true;
    }
  }
  return false;
}

export function scrollAnchorAdjustments(previous,tree,layout,viewport,offsets,rootStyle,focused) {
  const old = indexLayout(previous.tree,previous.layout), current = indexLayout(tree,layout);
  const disabled = new Set();
  // Changing between in-flow and out-of-flow suppresses the adjustment
  // even for siblings outside the chosen anchor's ancestor chain.
  for (const node of tree.nodesById.values()) {
    const before = old.tree.nodesById.get(node.id);
    if (!before || before === node || outOfFlow(before.style) === outOfFlow(node.style)) continue;
    for (let parent=current.parents.get(node.id);parent;parent=current.parents.get(parent.id)) {
      if (scrolling(parent.style)) disabled.add(parent.domNode);
    }
    disabled.add(null);
  }
  const changes = new Map();
  function measure(element,offset) {
    if (disabled.has(element)) return;
    const root=element && old.elements.get(element), next=element && current.elements.get(element);
    if (element && (!root || !next || !scrolling(next.style))) return;
    const style=root?.style ?? rootStyle;
    if (optedOut(style) || optedOut(next?.style)) return;
    const horizontal=style?.writingMode?.startsWith('vertical');
    const axis=horizontal?'x':'y';
    if (!offset[axis]) return;
    const from=portOf(old,root,viewport), to=portOf(current,next,viewport);
    if (!from || !to) return;
    const port=snapPort(style,from.width,from.height);
    if (!port.width || !port.height) return;
    port.x+=from.x+offset.x;
    port.y+=from.y+offset.y;
    const node=selectAnchor(old,root,port,focused,offsets);
    if (!node || suppressed(old,current,node,root)) return;
    const before=old.rectangles.get(node.id), after=current.rectangles.get(node.id);
    if (!after) return;
    const flipped=style?.writingMode==='vertical-rl';
    const delta=after[axis]-to[axis]-(before[axis]-from[axis])+(flipped?after.width-before.width:0);
    if (Number.isFinite(delta) && Math.abs(delta)>1e-7) {
      changes.set(element,{x:offset.x,y:offset.y,[axis]:offset[axis]+delta});
    }
  }
  if (viewport.x || viewport.y) measure(null,viewport);
  for (const [element,offset] of offsets) measure(element,offset);
  return changes;
}
