import {controlKind} from '../style/computed-style.js';
import {transformRect} from '../paint/display-list.js';
import {multiply,svgImageInstances} from '../render-tree/svg.js';
import {viewportMatrix} from '../render-tree/svg-viewport.js';
import {area, bounds, empty, intersect, rectUnionArea} from './timing-geometry.js';
import {uncloneableFacade} from './uncloneable.js';

const HTML = 'http://www.w3.org/1999/xhtml';

// The text of a block includes its inline descendants, across line breaks
// and anonymous text fragments. A nested formatting context starts its own
// group. Use the render tree here to also account for generated content.
function textContainers(tree) {
  const containers = new Map();
  function walk(node, parent) {
    if (node.type === 'text') {
      if (parent && node.pseudo !== 'marker') containers.set(node.id, parent);
      return;
    }
    if (node.type !== 'inline' && node.type !== 'contents' && node.domNode?.nodeType === 1)
      parent = node.domNode;
    for (const child of node.children) walk(child, parent);
  }
  walk(tree.root, null);
  return containers;
}

function visibleRect(item, viewport, rect) {
  const view = item.fixed ? {...viewport, x:0, y:0} : viewport;
  const clipped = intersect(rect, view);
  if (!area(clipped)) return empty;
  return {x:clipped.x - view.x, y:clipped.y - view.y, width:clipped.width, height:clipped.height};
}

function imageGeometry(item) {
  const box = item.pictureRect ? intersect(item.pictureRect, item.rect) : item.paintRect ?? item.rect;
  return item.transform ? transformRect(item.transform, box) : box;
}

function embeddedImageGeometry(item,shape) {
  const {svg,rect}=item;
  const view=viewportMatrix(svg.viewBox,rect.width,rect.height,svg.preserveAspectRatio);
  const [a,b,c,d,e,f]=multiply(view,shape.matrix);
  const box=intersect(shape.rect,shape.picture);
  const local=transformRect({a,b,c,d,e:e+rect.x,f:f+rect.y},box);
  return item.transform?transformRect(item.transform,local):local;
}

// https://www.w3.org/TR/largest-contentful-paint/#sec-effective-visual-size
function candidateSize({rect, image, display, element}, viewport) {
  const width = Math.ceil(rect.width), height = Math.ceil(rect.height);
  let size = width * height;
  if (size >= area(viewport)) return null;
  if (image) {
    const naturalArea = image.width * image.height;
    if (!naturalArea) return null;
    const displayArea = Math.ceil(display.width) * Math.ceil(display.height);
    if (displayArea > naturalArea) size = Math.floor(size * naturalArea / displayArea);
    // Apply the low-information image heuristic to the effective area.
    // Opaque cross-origin resources must not reveal their encoded length
    // through eligibility for LCP.
    if (image.encodedBytes < size * 0.004 && (image.originClean || image.url.startsWith('data:') ||
        URL.canParse(image.url) && new URL(image.url).origin === element.ownerDocument.location?.origin)) return null;
  }
  return {width, height, size:Math.floor(size)};
}

function resourceURL(image) {
  const url = image?.requestedURL ?? image?.url ?? '';
  return url.startsWith('data:') ? url.slice(0, 100) : url;
}

export function createContentPaintTiming({PerformanceEntry, entryData, document, clock, paint, queueEntry,
  global, readOnlyRect, wrap, active, softNavigation}) {
  const baseJSON = PerformanceEntry.prototype.toJSON;
  function define(name, type, attributes, elements) {
    function state(entry) {
      const data = entryData.get(entry);
      if (data?.entryType !== type) throw new (global().TypeError)('Illegal invocation');
      return data;
    }
    const C = class extends PerformanceEntry {
      toJSON() {
        const data = state(this), result = Reflect.apply(baseJSON, this, []);
        for (const key of attributes)
          Object.defineProperty(result, key, {value:data[key], writable:true, enumerable:true, configurable:true});
        return result;
      }
    };
    Object.defineProperty(C, 'name', {value:name, configurable:true});
    Object.defineProperty(C.prototype, Symbol.toStringTag, {value:name, configurable:true});
    Object.defineProperty(C.prototype, 'toJSON', {enumerable:true});
    for (const key of [...attributes, ...elements]) {
      const element = elements.includes(key);
      const descriptor = Object.getOwnPropertyDescriptor({
        get [key]() {
          const value = state(this)[key];
          return element ? value() : value;
        },
      }, key);
      Object.defineProperty(C.prototype, key, descriptor);
    }
    return C;
  }
  const mixin = ['paintTime', 'presentationTime'];
  const LargestContentfulPaint = define('LargestContentfulPaint', 'largest-contentful-paint',
    ['renderTime', 'loadTime', 'size', 'id', 'url', ...mixin], ['element']);
  const PerformanceElementTiming = define('PerformanceElementTiming', 'element',
    ['renderTime', 'loadTime', 'intersectionRect', 'identifier', 'naturalWidth', 'naturalHeight', 'id', 'url', ...mixin],
    ['element']);
  const PerformanceContainerTiming = define('PerformanceContainerTiming', 'container',
    ['identifier', 'intersectionRect', 'size', 'firstRenderTime', ...mixin], ['lastPaintedElement', 'rootElement']);
  function reference(element) {
    const weak = new WeakRef(element);
    return () => {
      const target = weak.deref();
      return active() && target?.getRootNode() === document ? wrap(target) : null;
    };
  }
  const send = entry => queueEntry(entry, 150);
  function emit(C, data) {
    const entry = uncloneableFacade(Object.create(C.prototype));
    entryData.set(entry, {duration:0, name:'', ...data});
    paint.publish(entry, send);
  }

  // Container roots accumulate the union of newly painted regions. A
  // single frame may affect several roots, and reports each at most once.
  const roots = new WeakMap();
  function collectContainers({element, rect}, changes) {
    for (let node = element; node; node = node.parentElement) {
      if (node.namespaceURI !== HTML) continue;
      const identifier = node.getAttributeNS(null, 'containertiming');
      if (identifier !== null) {
        let change = changes.get(node);
        if (!change) changes.set(node, change = {identifier, rects:[], largest:0});
        change.rects.push(rect);
        if (area(rect) > change.largest) {
          change.largest = area(rect);
          change.element = element;
        }
      }
      if (node.hasAttributeNS(null, 'containertimingignore')) break;
    }
  }
  function updateContainer(root, {identifier, rects, element}, times) {
    let data = roots.get(root);
    if (!data || data.identifier !== identifier) {
      data = {identifier, firstRenderTime:times.startTime, rects:[], bounds:empty, size:0};
      roots.set(root, data);
    }
    const n = data.rects.length;
    for (const rect of rects) data.rects.push(rect);
    const size = rectUnionArea(data.rects);
    if (size <= data.size) {
      data.rects.length = n;
      return;
    }
    data.size = size;
    for (const rect of rects) data.bounds = bounds(data.bounds, rect);
    if (area(data.bounds) === size) data.rects = [data.bounds];
    emit(PerformanceContainerTiming, {
      ...times, entryType:'container', identifier, firstRenderTime:data.firstRenderTime, size:Math.floor(size),
      intersectionRect:readOnlyRect(data.bounds), lastPaintedElement:reference(element), rootElement:reference(root),
    });
  }

  let lastItems, lastViewport, lastTree, owners;
  const paintedText = new WeakSet(), paintedImages = new WeakMap();
  let largest = null, stopped = false;
  function input(event) {
    if (event.type === 'scroll') softNavigation?.stop();
    if (event.type === 'keydown' || event.type === 'pointerdown' || event.type === 'mousedown' || event.type === 'scroll')
      stopped = true;
  }
  function frame({list, tree, viewport, raster, presented, parserReady, imagesBoundAt}) {
    if (!tree || raster == null || !active()) return;
    if (lastItems === list.items && viewport.x === lastViewport.x && viewport.y === lastViewport.y &&
        viewport.width === lastViewport.width && viewport.height === lastViewport.height) return;
    lastItems = list.items;
    lastViewport = viewport;
    const previousTree=lastTree;
    if (tree !== lastTree) {
      owners = null;
      lastTree = tree;
    }
    const images = [], text = new Map();
    function recordImage(item,element,image,shape) {
      if (!image?.url || !image.image || element?.nodeType!==1) return;
      const key = image.animation ?? image;
      // Recreating a layout object (for example after display:none) makes
      // an already available image newly visible to the paint pipeline.
      const newLayout=previousTree && !previousTree.nodesById.has(item.nodeId);
      let seen = newLayout ? undefined : paintedImages.get(element);
      const repeated = seen?.has(key);
      const state = softNavigation?.owner(element);
      if (repeated && !state) return;
      const display = shape ? embeddedImageGeometry(item,shape) : imageGeometry(item);
      const rect = visibleRect(item, viewport, intersect(item.bounds, display));
      if (!area(rect)) return;
      if (!seen) paintedImages.set(element, seen = new WeakSet());
      seen.add(key);
      const loadedAt=Math.max(image.decodedAt ?? raster, newLayout ? imagesBoundAt ?? 0 : 0);
      images.push({image, element, display, rect, state, repeated, loadedAt});
    }
    for (const item of list.items) {
      if (!item.bounds || item.opacity === 0) continue;
      if (item.op === 'drawText' && !item.selectionOnly && item.text.trim()) {
        const rect = visibleRect(item, viewport, item.bounds);
        if (!area(rect)) continue;
        const element = (owners ??= textContainers(tree)).get(item.nodeId);
        if (!element) continue;
        const state = softNavigation?.owner(tree.nodesById.get(item.nodeId)?.domNode, element);
        const repeated = paintedText.has(element);
        if (repeated && !state) continue;
        const prior = text.get(element);
        text.set(element, {element, repeated, rect:bounds(prior?.rect ?? empty, rect),
          state:(state?.generation ?? 0) > (prior?.state?.generation ?? 0) ? state : prior?.state});
      } else if (item.op === 'drawBackgroundImage' || item.op === 'drawImage' && !item.canvas || item.op === 'drawVideo') {
        const image = list.images[item.image];
        recordImage(item,tree.nodesById.get(item.nodeId)?.domNode,image?.poster??image);
      } else if (item.op==='drawSvg' && item.svgImages) {
        for (const {element,shape} of svgImageInstances(item.svg)) {
          const image=list.images[item.svgImages[shape.index]];
          recordImage(item,element,image,shape);
        }
      }
    }
    if (!images.length && !text.size) return;
    const times = paint.times(raster, presented);
    const changes = new Map(), interactions = new Map(), elements = [];
    let candidate, best = largest;
    function consider(piece) {
      const {element, image, rect} = piece;
      // The editor content of a text control belongs to its UA shadow
      // tree. Its text may contribute to a paint, but the editor node is
      // never exposed in the public entry.
      const kind = image ? null : controlKind(element);
      const privateText = kind === 'text' || kind === 'textarea';
      const exposed = !privateText && element.getRootNode() === document;
      const identifier = exposed && !piece.repeated ? element.getAttributeNS(null, 'elementtiming') : null;
      if (!stopped && exposed && element.namespaceURI === HTML) collectContainers(piece, changes);
      const context = piece.state?.context;
      const size = (!stopped || context) && candidateSize(piece, viewport);
      const isLarger = !stopped && size?.size > (best?.size ?? 0);
      const attributed = context && size?.size > (interactions.get(context)?.size ?? context.best);
      if (context && !image) context.seenText.add(element);
      if (!isLarger && !attributed && identifier === null) return;
      const data = {
        ...times, renderTime:times.startTime, element:privateText ? () => null : reference(element),
        id:exposed ? element.getAttributeNS(null, 'id') ?? '' : '', url:resourceURL(image),
        loadTime:image ? Math.max(0, clock.relative(Math.max(piece.loadedAt, parserReady ?? 0))) : 0,
      };
      if (attributed) interactions.set(context, {size:size.size, data});
      if (isLarger) {
        candidate = data;
        best = size;
      }
      if (identifier !== null) elements.push({
        ...data, entryType:'element', name:image ? 'image-paint' : 'text-paint', identifier,
        intersectionRect:readOnlyRect(rect), naturalWidth:image?.width ?? 0, naturalHeight:image?.height ?? 0,
      });
    }
    for (const piece of images) consider(piece);
    for (const piece of text.values()) {
      paintedText.add(piece.element);
      consider(piece);
    }
    for (const [context, {size, data}] of interactions)
      softNavigation.painted(context, size, data, LargestContentfulPaint);
    // A soft navigation committed by this frame also owns other entries
    // originating from the same paint.
    for (const data of elements) emit(PerformanceElementTiming, data);
    if (candidate && (!largest || best.width - largest.width > 3 || best.height - largest.height > 3)) {
      largest = best;
      emit(LargestContentfulPaint, {...candidate, entryType:'largest-contentful-paint', size:best.size});
    }
    for (const [root, change] of changes) updateContainer(root, change, times);
  }
  return {interfaces:{LargestContentfulPaint, PerformanceElementTiming, PerformanceContainerTiming}, frame, input};
}
