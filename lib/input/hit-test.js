import { firstBlockBoxes, hitTarget, inverseTransformPoint } from "../paint/display-list.js";
import {areaAtPoint} from '../happy-dom/image-maps.js';
import {composedParentElement, composedContains} from '../happy-dom/shadow-tree.js';
import {hasResolvedImageSize} from '../layout/image-size-dependencies.js';
import {isInert} from '../happy-dom/inert.js';

// An iframe takes clicks for its own document (the renderer forwards them).
const INTERACTIVE_TAGS = new Set(["A", "AUDIO", "BUTTON", "IFRAME", "INPUT", "LABEL", "SELECT", "SUMMARY", "TEXTAREA", "VIDEO"]);
// Form controls, labels and iframes are hit over their whole box, not only
// where text is drawn (an unchecked checkbox or an empty field has none; a
// block label is clickable beside its text).
const CONTROL_TAGS = new Set(["AUDIO", "BUTTON", "IFRAME", "INPUT", "LABEL", "SELECT", "TEXTAREA"]);

export function interactiveRegions(tree, layout, scroll = { x: 0, y: 0 }, viewport = {}) {
  const regions = [];
  const byElement = new Map();
  const hittable = hitTestable(tree);
  // DOM interaction attributes can change while layout stays identical. Share
  // ancestor walks only during this synchronous collection, never across input
  // events or hint requests, including cached misses on noninteractive parents.
  const interactiveOwners = new Map();
  const inert = new Map();

  for (const fragment of layout.fragments) {
    for (const run of fragment.runs) {
      const top = (run.vertical ? run.y : fragment.y) - scroll.y;
      const left = run.x - scroll.x;
      const right = left + run.width;
      const bottom = top + (run.vertical ? run.height : fragment.height);
      if (right <= 0 || bottom <= 0 || left >= (viewport.width ?? Infinity) || top >= (viewport.height ?? Infinity)) {
        continue;
      }
      const renderNode = tree.nodesById.get(run.nodeId);
      const element = closestInteractive(renderNode?.domNode, interactiveOwners);
      if (!element || !hittable(renderNode, inert)) continue;
      const rect = Object.freeze({ left, top, right, bottom, width: run.width, height: bottom - top });
      let region = byElement.get(element);
      if (!region) {
        region = { element, rects: [] };
        byElement.set(element, region);
        regions.push(region);
      }
      region.rects.push(rect);
    }
  }

  for (const box of layout.boxes ?? []) {
    const top = box.y - scroll.y;
    const left = box.x - scroll.x;
    const right = left + box.width;
    const bottom = top + box.height;
    if (box.width <= 0 || box.height <= 0 || right <= 0 || bottom <= 0
      || left >= (viewport.width ?? Infinity) || top >= (viewport.height ?? Infinity)) {
      continue;
    }
    const renderNode = tree.nodesById.get(box.nodeId);
    const element = renderNode?.domNode;
    if (!element || element.nodeType !== 1 || !CONTROL_TAGS.has(element.tagName) || !hittable(renderNode, inert)) continue;
    const rect = Object.freeze({ left, top, right, bottom, width: box.width, height: box.height });
    let region = byElement.get(element);
    if (!region) {
      region = { element, rects: [] };
      byElement.set(element, region);
      regions.push(region);
    }
    region.rects.push(rect);
  }

  return regions.map((region) => Object.freeze({
    element: region.element,
    rects: Object.freeze(region.rects),
  }));
}

/** The innermost interactive element under a point (a checkbox before its label). */
export function hitTest(tree, layout, x, y, scroll, viewport) {
  const hits = interactiveRegions(tree, layout, scroll, viewport).map((region) => ({
    ...region,
    area: Math.min(...region.rects.filter((rect) => x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom)
      .map((rect) => rect.width * rect.height)),
  })).filter((region) => Number.isFinite(region.area));
  const deepest = hits.filter((region) => !hits.some((other) => other !== region && composedContains(region.element, other.element)));
  return deepest.sort((left, right) => left.area - right.area)[0] ?? null;
}

/**
 * The element a pointer event at a viewport point targets: the topmost one
 * painted there (its own box or its text), skipping those that take no
 * pointer events. Null when the point hits nothing.
 */
export function elementAtPoint(tree, displayList, x, y, scroll, svgHits) {
  const domNode = renderNodeAtPoint(tree, displayList, x, y, scroll, svgHits)?.domNode;
  return domNode?.nodeType === 1 ? domNode : composedParentElement(domNode);
}

function mappedArea(render, hit, x, y, scroll) {
  const image = render?.domNode;
  if (image?.localName !== 'img' || !image.hasAttributeNS(null, 'usemap')) return null;
  if (!hit.fixed) { x += scroll.x; y += scroll.y; }
  let rect = hit.rect;
  if (hit.transform && hit.localRect) {
    ({x, y} = inverseTransformPoint(hit.transform, x, y));
    rect = hit.localRect;
  }
  const area = areaAtPoint(image, x - rect.x, y - rect.y);
  return area && !isInert(area) ? area : null;
}

/** All hit elements in reverse paint order, coalescing adjacent text/box hits. */
export function elementsAtPoint(tree, displayList, x, y, scroll, svgHits) {
  const accepts = hitTestable(tree), elements = [];
  hitTarget(displayList, x, y, scroll, (id,hit) => {
    const render = tree.nodesById.get(id);
    if (render?.svg && svgHits) svgHits(render,hit,x,y,elements);
    if (accepts(render,undefined,hit)) {
      const node = mappedArea(render,hit,x,y,scroll) ?? render?.domNode;
      const element = node?.nodeType === 1 ? node : composedParentElement(node);
      if (element && elements.at(-1) !== element) elements.push(element);
    }
    return true; // Keep scanning the existing transform/clip-aware hit list.
  });
  return elements;
}

/** Also preserves generated controls, whose owning DOM element differs from their render node. */
export function renderNodeAtPoint(tree, displayList, x, y, scroll, svgHits) {
  const hittable = hitTestable(tree);
  let shape;
  const nodeId = hitTarget(displayList, x, y, scroll, (id,hit) => {
    const render = tree.nodesById.get(id);
    if (render?.svg && svgHits && (shape = svgHits(render,hit,x,y))) return false;
    if (!hittable(render,undefined,hit)) return true;
    shape = mappedArea(render,hit,x,y,scroll);
    return false;
  });
  if (shape) return {domNode:shape};
  return nodeId == null ? null : tree.nodesById.get(nodeId) ?? null;
}

/** Conservative visibility for IntersectionObserver, using the painted hit
 * order rather than pointer targeting (pointer-events:none can still cover a
 * target). Fully transparent hits are interactive but do not obscure it. */
export function intersectionVisibility(tree, displayList, element, rectangle, scroll) {
  if (!tree || !displayList || !element?.isConnected || !(rectangle.width>0 && rectangle.height>0)) return false;
  const render = renderNodesByElement(tree).get(element);
  if (!render || render.style?.visibility !== 'visible') return false;
  for (let node=element; node; node=composedParentElement(node)) {
    const style=renderNodesByElement(tree).get(node)?.style;
    if (!style) continue;
    if ((style.opacity ?? 1) !== 1 || style.filter && style.filter !== 'none'
      || style.backdropFilter && style.backdropFilter !== 'none'
      || style.mixBlendMode && style.mixBlendMode !== 'normal'
      || style.maskImage && style.maskImage !== 'none') return false;
    if (style.transform?.affine?.operations?.some(op=>(op.kind==='rotatex'||op.kind==='rotatey')
      && (Math.abs(Math.sin(op.angle))>1e-12 || Math.cos(op.angle)<1-1e-12))) return false;
  }
  const own=localBoxHit(displayList,render.id);
  const matrix=own?.transform;
  if (matrix && ((matrix.b ?? 0)!==0 || (matrix.c ?? 0)!==0 || matrix.a!==matrix.d || matrix.a<1)) return false;
  const hits=displayList.hits ?? [];
  for (let index=hits.length-1;index>=0;index--) {
    const hit=hits[index];
    if(hit.transparent)continue;
    const node=tree.nodesById.get(hit.nodeId)?.domNode;
    if (node===element) return true;
    if (!node || composedContains(element,node)) continue;
    const left=hit.rect.x-(hit.fixed?0:scroll.x),top=hit.rect.y-(hit.fixed?0:scroll.y);
    if (Math.max(left,rectangle.left)<Math.min(left+hit.rect.width,rectangle.right)
      && Math.max(top,rectangle.top)<Math.min(top+hit.rect.height,rectangle.bottom)) return false;
  }
  return false;
}

// Layout objects are immutable after the layout pass. Keeping their lookup
// tables under a weak key releases old document nodes when a layout is dropped.
const geometryIndexes = new WeakMap();

// Geometry readers want the first local box, unlike pointer hit testing's
// reverse paint order. Index the immutable hit array, shared by image-only
// display-list updates, without retaining discarded lists or documents.
const localHitIndexes = new WeakMap();
export function localBoxHit(displayList, nodeId) {
  const hits = displayList?.hits;
  if (!hits) return undefined;
  let index = localHitIndexes.get(hits);
  if (!index) {
    if (!Object.isFrozen(hits)) return hits.find(hit => hit.nodeId === nodeId && hit.localRect);
    index = new Map();
    for (const hit of hits) if (hit.localRect && !index.has(hit.nodeId)) index.set(hit.nodeId, hit);
    localHitIndexes.set(hits, index);
  }
  return index.get(nodeId);
}

function geometryIndex(tree, layout) {
  let index = geometryIndexes.get(layout);
  if (index?.tree === tree) return index;
  index = { tree, boxes: null, textBounds: null };
  geometryIndexes.set(layout, index);
  return index;
}

// A render tree can be laid out repeatedly. Share its element index while
// keeping each layout's first box for a node in that layout's own index.
const elementIndexes = new WeakMap();
function renderNodesByElement(tree) {
  let nodes = elementIndexes.get(tree);
  if (!nodes) {
    nodes = new WeakMap();
    for (const node of tree.nodesById.values()) {
      if (!node.pseudo && node.domNode?.nodeType === 1 && !nodes.has(node.domNode)) nodes.set(node.domNode, node);
    }
    if (Object.isFrozen(tree)) elementIndexes.set(tree, nodes);
  }
  return nodes;
}

function firstRenderNode(tree, element) {
  for (const node of tree.nodesById.values()) {
    if (!node.pseudo && node.domNode === element) return node;
  }
}

function clientEntry(node, box) {
  if (node.type === "contents" || node.style?.display === "contents"
      || node.style?.display === "none" || (box.inline && node.type !== "image")) return null;
  return {node, box};
}

/** The first real render node and block box belonging to an element. */
export function elementBox(tree, layout, element, includeInlineImages = false) {
  if (!tree || !layout) return null;
  const index = geometryIndex(tree, layout);
  const nodes = index.elements ??= renderNodesByElement(tree);
  const node = nodes.get(element);
  if (!node) return null;
  // The tree owns element identities, while a layout's box array can also
  // serve paint and transform queries. Pair only the requested node and box.
  const boxes = index.boxes ??= firstBlockBoxes(layout.boxes);
  const box = boxes.get(node.id);
  // Inline replaced content has a border box even without a block box.
  if (!box && includeInlineImages && node.type === "image") return elementClientBox(tree, layout, element);
  return box ? {node, box} : null;
}

/** Untransformed box for client metrics, including inline replaced content.
 * Keep elementBox's block-only contract for scrolling and offset consumers. */
export function elementClientBox(tree, layout, element) {
  if (!tree || !layout) return null;
  const index = geometryIndex(tree, layout);
  if (!index.clientBoxes) return firstClientBox(index, tree, layout, element);
  return indexedClientBox(index, layout, element);
}

function firstClientBox(index, tree, layout, element) {
  // A layout forced by a single width/height read often lasts for just
  // that element. Promote to the full index on the next distinct query.
  if (index.firstClient === undefined && element?.nodeType === 1) {
    const nodes = index.elements ?? elementIndexes.get(tree);
    const node = nodes ? nodes.get(element) : firstRenderNode(tree, element);
    let entry = null;
    if (node) {
      const box = layout.boxes.find(box => box.nodeId === node.id);
      entry = box ? clientEntry(node, box) : inlineImageBox(index, layout, node, false);
    }
    index.firstClient = node ? {element, entry} : null;
    return entry;
  }
  if (index.firstClient && index.firstClient.element === element) return index.firstClient.entry;
  // Resolve principal nodes through the tree's shared element index.
  // Size the initial storage from the box count, not the largest render id.
  index.elements ??= renderNodesByElement(tree);
  const boxes = index.clientBoxes = new Array(layout.boxes.length + 1);
  // Store the first fragment offset until queried. Only then resolve the
  // client box and replace the offset with its entry (or a cached miss).
  for (let i = 0; i < layout.boxes.length; i++) {
    const id = layout.boxes[i].nodeId;
    if (boxes[id] === undefined) boxes[id] = i;
  }
  if (index.firstClient) {
    const {element, entry} = index.firstClient;
    boxes[index.elements.get(element).id] = entry;
    index.firstClient = null;
  }
  return indexedClientBox(index, layout, element);
}

function indexedClientBox(index, layout, element) {
  const node = index.elements.get(element);
  if (!node) return null;
  const entry = index.clientBoxes[node.id];
  if (typeof entry === 'object') return entry;
  const result = entry === undefined ? inlineImageBox(index, layout, node, true)
    : clientEntry(node, layout.boxes[entry]);
  index.clientBoxes[node.id] = result;
  return result;
}

function inlineImageBox(index, layout, node, indexRuns) {
  if (node?.type !== "image" || node.style?.display === "none" || node.style?.display === "contents") return null;
  const run = imageRun(index, layout, node, indexRuns);
  if (!run) return null;
  const style = node.style;
  const padding = style?.padding, border = style?.borderWidths;
  // Only resolved numeric padding participates in inline replaced geometry.
  const inset = side => (Number.isFinite(padding?.[side]) ? padding[side] : 0) + (border?.[side] ?? 0);
  const left = inset(3), top = inset(0);
  const imageBox = {x:run.x-left, y:run.y-top,
    width:run.width+left+inset(1), height:run.height+top+inset(2), style};
  return {node, box: imageBox};
}

function imageRun(index, layout, node, indexRuns = true) {
  if (!indexRuns && !index.clientImages) {
    for (const fragment of layout.fragments) for (const run of fragment.runs) {
      if (run.type === "image" && run.nodeId === node.id) return run;
    }
    return null;
  }
  // Ordinary geometry reads need no text or image fragment scan.
  if (!index.clientImages) {
    index.clientImages = new Map();
    for (const fragment of layout.fragments) for (const run of fragment.runs) {
      if (run.type === "image" && !index.clientImages.has(run.nodeId)) index.clientImages.set(run.nodeId, run);
    }
  }
  return index.clientImages.get(node.id);
}

// Decoding can change the intrinsic ratio even when fallback dimensions
// happen to match the HTML attributes. Require a matching content run and
// either fixed CSS sizes or proof that layout resolved the percentages.
export function imageResourceChange(tree, layout, element) {
  if (!tree || !layout) return 'layout';
  const index = geometryIndex(tree, layout);
  // A single image on a fresh layout is cheaper to find directly. Reuse
  // existing geometry indexes or build them when further images arrive.
  const elements = index.elements ?? elementIndexes.get(tree);
  const indexRuns = index.imageLookupStarted === true;
  index.imageLookupStarted = true;
  let node;
  if (elements || indexRuns) {
    index.elements = elements ?? renderNodesByElement(tree);
    node = index.elements.get(element);
  } else {
    node = firstRenderNode(tree, element);
  }
  // An IMG has a replaced render node even before its resource arrives.
  // If it has none, revealing/inserting it will build one with the live image.
  if (!node && element.tagName === 'IMG') return 'none';
  if (node?.type !== "image") return 'layout';
  const {width, height} = node.style ?? {};
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    if (!hasResolvedImageSize(node)) return 'layout';
    return imageRun(index, layout, node, indexRuns) ? 'paint' : 'layout';
  }
  const run = imageRun(index, layout, node, indexRuns);
  return run && Math.abs(run.width - width) < 0.01 && Math.abs(run.height - height) < 0.01 ? 'paint' : 'layout';
}

// Keep anonymous text fragments out of the block box index. Decorated
// inlines already have physical border boxes in content order, including
// vertical-rl columns. Construct per-line text bounds only when a caller
// explicitly asks for individual rectangles of an undecorated inline.
export function inlineClientFragments(tree,layout,element,includeText=false){
  if(!tree||!layout)return null;
  const index=geometryIndex(tree,layout);
  const elements=index.elements??=renderNodesByElement(tree);
  if(elements.get(element)?.style?.display!=='inline')return null;
  if(!index.inlineBoxes){
    const boxes=index.inlineBoxes=new WeakMap();
    for(const box of layout.boxes){
      if(!box.inline)continue;
      const node=tree.nodesById.get(box.nodeId);
      if(node?.pseudo||node?.domNode?.nodeType!==1||node.type==='image')continue;
      const parts=boxes.get(node.domNode);
      if(parts)parts.push(box);
      else boxes.set(node.domNode,[box]);
    }
  }
  const boxes=index.inlineBoxes.get(element);
  if(boxes||!includeText)return boxes;
  if(!index.lineBoxes){
    index.lineBoxes=new WeakMap();
    for(const line of layout.fragments){
      for(const anchor of line.anchors??[]){
        const node=tree.nodesById.get(anchor.nodeId);
        if(node?.pseudo||node?.domNode?.nodeType!==1)continue;
        let parts=index.lineBoxes.get(node.domNode);
        if(!parts)index.lineBoxes.set(node.domNode,parts=[]);
        parts.push({nodeId:anchor.nodeId,x:anchor.x,y:anchor.y??line.y,width:anchor.width??0,height:anchor.height??line.height});
      }
      for(const run of line.runs){
        const render=tree.nodesById.get(run.nodeId);
        if(!render||render.pseudo)continue;
        const individual=run.vertical||run.type==='image';
        const x=run.x, y=individual?run.y??line.y:line.y;
        const w=run.width,h=individual?run.height??line.height:line.height;
        for(let item=composedParentElement(render.domNode);item;item=composedParentElement(item)){
          const node=elements.get(item);
          if(node?.style?.display==='contents')continue;
          if(node?.style?.display!=='inline')break;
          if(index.inlineBoxes.has(item))continue;
          let parts=index.lineBoxes.get(item);
          if(!parts)index.lineBoxes.set(item,parts=[]);
          const last=parts.at(-1);
          if(last?.line===line){
            last.width=Math.max(last.x+last.width,x+w)-Math.min(last.x,x);
            last.height=Math.max(last.y+last.height,y+h)-Math.min(last.y,y);
            last.x=Math.min(last.x,x);last.y=Math.min(last.y,y);
          }else parts.push({nodeId:run.nodeId,line,x,y,width:w,height:h});
        }
      }
    }
  }
  return index.lineBoxes.get(element);
}

function textBoundsIndex(tree, layout) {
  const bounds = new WeakMap();
  let owner = null, left, top, right, bottom;
  function flush() {
    for (let node = owner; node; node = composedParentElement(node)) {
      const rect = bounds.get(node);
      if (!rect) {
        bounds.set(node, {left, top, right, bottom});
        continue;
      }
      // Every earlier union at this node already reached its ancestors.
      if (rect.left <= left && rect.top <= top && rect.right >= right && rect.bottom >= bottom) break;
      rect.left = Math.min(rect.left, left);
      rect.top = Math.min(rect.top, top);
      rect.right = Math.max(rect.right, right);
      rect.bottom = Math.max(rect.bottom, bottom);
    }
  }
  // Consecutive runs of wrapped text often belong to one element. Merge
  // them before propagating their bounds up the composed tree.
  function extend(next, x1, y1, x2, y2) {
    if (owner === next) {
      left = Math.min(left, x1);
      top = Math.min(top, y1);
      right = Math.max(right, x2);
      bottom = Math.max(bottom, y2);
    } else {
      flush();
      owner = next;
      left = x1;
      top = y1;
      right = x2;
      bottom = y2;
    }
  }
  for (const fragment of layout.fragments) {
    // An empty inline element is a zero-width box where the line placed it: its font's
    // content area on the baseline, or nothing tall when no line holds it.
    for (const anchor of fragment.anchors ?? []) {
      const owner = tree.nodesById.get(anchor.nodeId)?.domNode;
      const top = anchor.y ?? fragment.y, height = anchor.height ?? fragment.height;
      if (owner?.nodeType === 1) extend(owner, anchor.x, top, anchor.x + (anchor.width??0), top + height);
    }
    for (const run of fragment.runs) {
      const renderNode = tree.nodesById.get(run.nodeId);
      const owner = renderNode?.domNode?.nodeType === 1
        ? renderNode.domNode
        : composedParentElement(renderNode?.domNode);
      if (!owner) continue;
      // Replaced elements and vertical runs have individual physical bounds.
      const ownHeight = run.vertical || run.type === "image" && run.y != null;
      const top = ownHeight ? run.y : fragment.y;
      const right = run.x + run.width;
      const bottom = top + (ownHeight ? run.height : fragment.height);
      extend(owner, run.x, top, right, bottom);
    }
  }
  flush();
  return bounds;
}

/** Returns the content-coordinate bounds contributed by an element's text descendants. */
export function elementBounds(tree, layout, element) {
  const index = geometryIndex(tree, layout);
  index.textBounds ??= textBoundsIndex(tree, layout);
  const rect = index.textBounds.get(element);
  if (!rect) return null;
  if (rect.width === undefined) {
    rect.width = rect.right - rect.left;
    rect.height = rect.bottom - rect.top;
    Object.freeze(rect);
  }
  return rect;
}

/**
 * Whether a render node takes clicks: not when its element is
 * visibility: hidden or pointer-events: none (both inherited, so a visible
 * or pointer-events: auto descendant still does). Text uses its element's style.
 */
const hitTestableIndexes = new WeakMap();
function hitTestable(tree) {
  const cached = hitTestableIndexes.get(tree);
  if (cached) return cached;
  const styles = new Map();
  for (const node of tree.nodesById.values()) {
    if (node.domNode?.nodeType === 1 && node.style && !node.pseudo && !styles.has(node.domNode)) {
      styles.set(node.domNode, node.style);
    }
  }
  const accepts = (renderNode, inert, hit) => {
    const domNode = renderNode?.domNode;
    const element = domNode?.nodeType === 1 ? domNode : composedParentElement(domNode);
    // The backdrop has its own visibility and pointer-events, even though
    // the associated dialog is the event target for both boxes.
    const style = hit?.backdrop ? renderNode.style.backdrop
      : (renderNode?.pseudo ? renderNode.style : null) ?? styles.get(element);
    return (!style || (style.visibility !== "hidden" && style.visibility !== "collapse" && style.pointerEvents !== "none")) && !isInert(element, inert);
  };
  hitTestableIndexes.set(tree, accepts);
  return accepts;
}

function closestInteractive(node, cache) {
  if (!node) return null;
  if (cache.has(node)) return cache.get(node);
  const visited = node.nodeType === 1 ? [] : [node];
  let result = null;
  for (let current = node?.nodeType === 1 ? node : composedParentElement(node); current; current = composedParentElement(current)) {
    if (cache.has(current)) { result = cache.get(current); break; }
    visited.push(current);
    if (INTERACTIVE_TAGS.has(current.tagName) || current.hasAttribute("onclick") || current.hasAttribute("tabindex")) {
      result = current;
      break;
    }
  }
  for (const current of visited) cache.set(current, result);
  return result;
}
