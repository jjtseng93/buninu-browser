import {geometryNumber} from './geometry-number.js';
import {encodingString} from './encoding-string.js';
import {parseCSSComponentValues} from '../style/css-value-tokens.js';

/**
 * Per-document layout observers. A layout/scroll notification schedules one
 * measurement pass per phase. Deliver resize observations before sampling
 * intersections, then notify intersection observers in a separate task.
 * Geometry comes from the renderer, never from Happy DOM's zero-size boxes.
 */
export function createLayoutObservers({ nodeOf, boundsOf, resizeBox = boundsOf, computedStyle, viewport, schedule, cancel, call, now, visible = () => false,
  measure = schedule, cancelMeasurement = cancel, checkpoint, prepareResize,
  readOnlyRect = rectangle, arrayPrototype = () => Array.prototype, typeError = message => new TypeError(message),
  rangeError = message => new RangeError(message),
  domException = (message,name) => new DOMException(message,name) }) {
  const intersections = new Set();
  const pageArray = values => Object.setPrototypeOf(values, arrayPrototype());
  function checkOptions(value) {
    if (value != null && typeof value !== 'object' && typeof value !== 'function')
      throw typeError('Expected an observer options dictionary');
  }
  const resizes = new Set();
  let pending = null;
  let measuring = false;
  let disposed = false;
  let lastGeometry = null;
  let lastPaint = null;
  let resizeDirty = true;
  let intrinsic = false;
  let delayed = null;

  const resizeEntryData = new WeakMap(), sizeData = new WeakMap();
  class ResizeObserverEntry {
    constructor() { throw typeError('Illegal constructor'); }
  }
  class ResizeObserverSize {
    constructor() { throw typeError('Illegal constructor'); }
  }
  for (const [Interface, slots, keys] of [
    [ResizeObserverEntry, resizeEntryData, ['target', 'contentRect', 'contentBoxSize', 'borderBoxSize', 'devicePixelContentBoxSize']],
    [ResizeObserverSize, sizeData, ['inlineSize', 'blockSize']],
  ]) {
    for (const key of keys) Object.defineProperty(Interface.prototype, key, {
      configurable:true, enumerable:true,
      get() {
        const data = slots.get(this);
        if (!data) throw typeError('Illegal invocation');
        return data[key];
      },
    });
  }
  function boxSize(width, height, vertical) {
    const size = Object.create(ResizeObserverSize.prototype);
    sizeData.set(size, {inlineSize:vertical ? height : width, blockSize:vertical ? width : height});
    return Object.freeze(pageArray([size]));
  }
  const entryData = new WeakMap();
  const fields = ['boundingClientRect', 'intersectionRatio', 'intersectionRect', 'isIntersecting',
    'isVisible', 'rootBounds', 'target', 'time'];
  const rectFields = new Set(['boundingClientRect', 'intersectionRect', 'rootBounds']);
  class IntersectionObserverEntry {
    constructor(init) {
      const data = {};
      for (const key of fields) {
        let value = init?.[key];
        if (value === undefined) throw typeError('Missing ' + key);
        if (rectFields.has(key)) {
          value = key === 'rootBounds' && value === null ? null : readOnlyRect(value);
        } else if (key === 'target') {
          if (nodeOf(value)?.nodeType !== 1) throw typeError('Expected an Element');
        } else if (key === 'time' || key === 'intersectionRatio') {
          value = geometryNumber(value, message => { throw typeError(message); });
          if (!Number.isFinite(value)) throw typeError('Expected a finite number');
        } else value = Boolean(value);
        data[key] = value;
      }
      entryData.set(this, data);
    }
  }
  // Dictionary conversion reads members alphabetically. The interface
  // attributes on the resulting entry have their own declaration order.
  for (const key of ['time','rootBounds','boundingClientRect','intersectionRect',
    'isIntersecting','isVisible','intersectionRatio','target']) Object.defineProperty(IntersectionObserverEntry.prototype, key, {
    configurable: true, enumerable: true,
    get() {
      const data = entryData.get(this);
      if (!data) throw typeError('Illegal invocation');
      if (data.pendingRects && rectFields.has(key) && !Object.hasOwn(data, key))
        data[key] = readOnlyRect(data.pendingRects[key]);
      return data[key];
    },
  });
  const queue = () => {
    if (disposed || measuring || pending !== null || (!intersections.size && !resizes.size && !intrinsic)) return;
    pending = measure(flush);
  };
  // Intersection notifications share one document task after rendering.
  // Leave each queue live until its turn: earlier callbacks and their
  // microtasks may take records or stop observing a target.
  let notification = null;
  const ready = new Set();
  function deliverIntersections() {
    notification = null;
    const batch = [...ready];
    ready.clear();
    let delivered = false;
    for (const observer of batch) {
      if (delivered) checkpoint?.();
      delivered = false;
      if (disposed) break;
      const state = intersectionStates.get(observer);
      if (!state.records.length) continue;
      if (state.lazy) {
        for (const [node,target] of state.records.splice(0)) {
          if (state.targets.get(node)!==target) continue;
          state.targets.delete(node);
          if (node.isConnected) target.resume(node);
        }
        if (!state.targets.size) intersections.delete(observer);
        continue;
      }
      call(state.callback, observer, [pageArray(state.records.splice(0)), observer], 'IntersectionObserverCallback');
      delivered = true;
    }
  }
  function flush() {
    pending = null;
    if (delayed !== null) cancel(delayed);
    delayed = null;
    if (disposed) return;
    measuring = true;
    const deliveries = [];
    let deferred = Infinity;
    // Multiple observers commonly watch the same ancestor or target.
    const bounds = new Map();
    const sizes = new Map();
    const styles = new Map();
    const rectOf = (node) => {
      if (!bounds.has(node)) bounds.set(node, node?.isConnected ? boundsOf(node) : null);
      return bounds.get(node);
    };
    const styleOf = (node) => {
      if (!styles.has(node)) styles.set(node, computedStyle(node));
      return styles.get(node);
    };
    try {
      // Flush once before sampling. Hidden targets otherwise keep the page
      // dirty and repeat the style pass for each successive measurement.
      // Consume layout notifications here, but retain later callback writes.
      if (resizeDirty && (resizes.size || intrinsic)) prepareResize?.();
      const checkResizes = resizeDirty;
      resizeDirty = false;
      for (const observer of checkResizes ? resizes : []) {
        const state = resizeStates.get(observer);
        const entries = [];
        for (const [node, target] of state.targets) {
          // CSS transforms affect intersection geometry, never layout box sizes.
          if (!sizes.has(node)) sizes.set(node, node.isConnected ? resizeBox(node) : null);
          const rect = sizes.get(node);
          const borderWidth = rect?.width ?? 0, borderHeight = rect?.height ?? 0;
          if (target.box === "border-box" && borderWidth === borderHeight && borderWidth === target.lastInline && borderHeight === target.lastBlock) continue;
          const style = rect ? styleOf(node) : null;
          const border = style?.borderWidths ?? ZERO_EDGES;
          const padding = style?.padding ?? ZERO_EDGES;
          const width = Math.max(0, borderWidth - sum(border, 1, 3) - sum(padding, 1, 3));
          const height = Math.max(0, borderHeight - sum(border, 0, 2) - sum(padding, 0, 2));
          const vertical = style?.writingMode === "vertical-rl" || style?.writingMode === "vertical-lr";
          const scale = viewport().devicePixelRatio || 1;
          const deviceWidth = Math.round(width * scale), deviceHeight = Math.round(height * scale);
          const observedWidth = target.box === "border-box" ? borderWidth : target.box === "content-box" ? width : deviceWidth;
          const observedHeight = target.box === "border-box" ? borderHeight : target.box === "content-box" ? height : deviceHeight;
          const inline = vertical ? observedHeight : observedWidth;
          const block = vertical ? observedWidth : observedHeight;
          if (target.lastInline === inline && target.lastBlock === block) continue;
          target.lastInline = inline;
          target.lastBlock = block;
          const entry = Object.create(ResizeObserverEntry.prototype);
          resizeEntryData.set(entry, {
            target: target.wrapper,
            contentRect: readOnlyRect({ x: number(padding[3]), y: number(padding[0]), width, height }),
            borderBoxSize: boxSize(borderWidth, borderHeight, vertical),
            contentBoxSize: boxSize(width, height, vertical),
            devicePixelContentBoxSize: boxSize(deviceWidth, deviceHeight, vertical),
          });
          entries.push(entry);
        }
        if (entries.length) deliveries.push([state.callback, observer, entries]);
      }
      // Resize callbacks can move targets, change clips or start observing
      // new nodes. Finish their microtasks before sampling intersections.
      for (const [callback, observer, entries] of deliveries) {
        call(callback, observer, [pageArray(entries), observer], 'ResizeObserverCallback');
        checkpoint?.();
        if (disposed) return;
      }
      if (deliveries.length) styles.clear();
      // One document update has a single observation time, including
      // explicit roots. Geometry reads must not advance delay checks.
      let time, screen;
      for (const observer of intersections) {
        const state = intersectionStates.get(observer);
        let rootNode, rootRect, rootBounds, rootClip;
        for (const [node, target] of state.targets) {
          if (!target.pending) continue;
          time ??= now();
          const remaining = state.delay - (time - target.checked);
          if (remaining>0) {deferred=Math.min(deferred,remaining);continue;}
          // Delay layout until the first eligible target for this root.
          if (!rootBounds) {
            rootNode = nodeOf(state.root);
            if (rootNode?.nodeType === 1) rootRect = rectOf(rootNode);
            else {
              screen ??= viewport();
              rootRect = {left:0, top:0, width:screen.width, height:screen.height};
            }
            rootBounds = rootRect ? marginRect(rectangle(rootRect), state.margin) : rectangle(ZERO_RECT);
            // scrollMargin changes the clip, not the rootBounds exposed to script.
            rootClip = state.scrollMargin && rootRect && (rootNode?.nodeType !== 1 || scrollable(styleOf(rootNode)))
              ? marginRect(rootBounds, state.scrollMargin) : rootBounds;
          }
          target.checked=time;
          target.pending=false;
          const raw = rectOf(node);
          const boundingClientRect = rectangle(raw ?? ZERO_RECT);
          // Ancestor clips can only shrink the intersection. Reject disjoint
          // targets before walking their ancestors, retaining edge contact
          // and both margins already included in the effective root clip.
          let intersection = raw && rootRect
            && boundingClientRect.left <= rootClip.right && boundingClientRect.right >= rootClip.left
            && boundingClientRect.top <= rootClip.bottom && boundingClientRect.bottom >= rootClip.top
            && (rootNode?.nodeType !== 1 || rootNode.contains(node))
            ? boundingClientRect : null;
          // Clip through scrolling/overflow ancestors before the root.
          for (let ancestor = node.parentElement; intersection && ancestor && ancestor !== rootNode; ancestor = ancestor.parentElement) {
            const style = styleOf(ancestor);
            if (style?.overflowX === "clip" || style?.overflowY === "clip") {
              // Viewport overflow is clipped by rootBounds. Applying the
              // originating element's box too can hide visible descendants.
              const document = ancestor.ownerDocument;
              const root = document.documentElement;
              if (ancestor === root) continue;
              if (ancestor === document.body && ancestor.parentElement === root
                && root.localName === "html" && ancestor.localName === "body"
                && root.namespaceURI === "http://www.w3.org/1999/xhtml") {
                const rootStyle = styleOf(root);
                if (rootStyle?.overflowX === "visible" && rootStyle.overflowY === "visible"
                  && rootStyle.contain === "none" && style.contain === "none") continue;
              }
              const clip = rectOf(ancestor);
              const margin = scrollable(style) ? state.scrollMargin : null;
              intersection = clip ? intersect(intersection, marginRect(rectangle(clip), margin),
                style.overflowX === "clip", style.overflowY === "clip") : null;
            }
          }
          if (intersection) intersection = intersect(intersection, rootClip);
          const isIntersecting = intersection !== null;
          if (state.lazy) {
            if (isIntersecting || !node.isConnected) state.records.push([node,target]);
            continue;
          }
          const isVisible = Boolean(state.trackVisibility && isIntersecting && visible(node,boundingClientRect));
          const area = boundingClientRect.width * boundingClientRect.height;
          const ratio = area ? (intersection ? intersection.width * intersection.height / area : 0) : (isIntersecting ? 1 : 0);
          const thresholdIndex = state.thresholds.findIndex((threshold) => threshold > ratio);
          const index = thresholdIndex === -1 ? state.thresholds.length : thresholdIndex;
          if (target.index !== index || target.intersecting !== isIntersecting || target.visible !== isVisible) {
            target.index = index;
            target.intersecting = isIntersecting;
            target.visible = isVisible;
            const entry = Object.create(IntersectionObserverEntry.prototype);
            entryData.set(entry, {target:target.wrapper, time, isIntersecting, isVisible,
              intersectionRatio:ratio, pendingRects:{boundingClientRect, intersectionRect:intersection ?? rectangle(ZERO_RECT), rootBounds}});
            state.records.push(entry);
          }
        }
        if (state.records.length) ready.add(observer);
      }
    } finally {
      measuring = false;
    }
    if (ready.size && notification === null) notification = schedule(deliverIntersections);
    if (Number.isFinite(deferred)) delayed=schedule(()=>{delayed=null;queue();},Math.max(1,deferred));
    if (resizeDirty && (resizes.size || intrinsic)) queue();
  }

  const element = (target) => {
    const node = nodeOf(target);
    if (node?.nodeType !== 1) throw typeError("The target must be an Element.");
    return node;
  };
  const intersectionStates = new WeakMap();
  // HTML's lazy-load intersection observer is document-private. Reuse
  // ordinary root/ancestor clips and edge contacts without exposing an
  // observer or its records to script. Our network connection reports 4G.
  const lazyObservers=new Map();
  function observeLazy(node,resume) {
    const frame=node.tagName==='IFRAME';
    let lazyObserver=lazyObservers.get(frame);
    if (!lazyObserver) {
      if (!resume) return;
      lazyObserver={lazy:true,targets:new Map(),records:[],delay:0,root:null,
        scrollMargin:parseMargin(frame?'2500px':'1250px 625px',domException,typeError)};
      lazyObservers.set(frame,lazyObserver);
      intersectionStates.set(lazyObserver,lazyObserver);
    }
    if (!resume) {
      lazyObserver.targets.delete(node);
      if (!lazyObserver.targets.size) intersections.delete(lazyObserver);
    } else if (node.isConnected && !lazyObserver.targets.has(node)) {
      lazyObserver.targets.set(node,{resume,checked:-Infinity,pending:true});
      intersections.add(lazyObserver);
      queue();
    }
  }
  function thresholdList(raw) {
    const values = [];
    const append = input => {
      const number = geometryNumber(input, message => { throw typeError(message); });
      if (!Number.isFinite(number)) throw typeError('IntersectionObserver threshold must be finite.');
      values.push(Math.fround(number));
    };
    const object = value => value !== null && (typeof value === 'object' || typeof value === 'function');
    const method = object(raw) ? raw[Symbol.iterator] : undefined;
    if (method == null) append(raw);
    else {
      if (typeof method !== 'function') throw typeError('Expected an iterator method');
      const iterator = Reflect.apply(method, raw, []);
      if (!object(iterator)) throw typeError('Expected an iterator');
      const next = iterator.next;
      if (typeof next !== 'function') throw typeError('Expected iterator.next');
      for (;;) {
        const step = Reflect.apply(next, iterator, []);
        if (!object(step)) throw typeError('Expected an iterator result');
        if (step.done) break;
        append(step.value);
      }
    }
    if (values.some(value => value < 0 || value > 1))
      throw rangeError('IntersectionObserver thresholds must be between 0 and 1.');
    return values.length ? values.sort((a,b) => a-b) : [0];
  }
  class IntersectionObserver {
    constructor(callback, options = {}) {
      if (typeof callback !== "function") throw typeError("IntersectionObserver callback must be a function.");
      checkOptions(options);
      const rawDelay=options?.delay;
      const delay=rawDelay===undefined?0:geometryNumber(rawDelay,message=>{throw typeError(message);});
      if (!Number.isFinite(delay)) throw typeError('IntersectionObserver delay must be finite.');
      const root = options?.root ?? null;
      const rootNode = root === null ? null : nodeOf(root);
      if (root !== null && rootNode?.nodeType !== 1 && rootNode?.nodeType !== 9) {
        throw typeError("IntersectionObserver root must be an Element or Document.");
      }
      const margin = parseMargin(options?.rootMargin, domException, typeError);
      const scrollMargin = parseMargin(options?.scrollMargin, domException, typeError);
      const thresholds = thresholdList(options?.threshold ?? 0);
      const trackVisibility=Boolean(options?.trackVisibility);
      if (trackVisibility && delay<100) throw domException('Visibility tracking requires a delay of at least 100 milliseconds.','NotSupportedError');
      intersectionStates.set(this, { callback, root, margin, scrollMargin, delay, trackVisibility, thresholds: Object.freeze(thresholds), targets: new Map(), records: [] });
    }
    get root() { return intersectionState(this).root; }
    get rootMargin() { return serializeMargin(intersectionState(this).margin); }
    get scrollMargin() { return serializeMargin(intersectionState(this).scrollMargin); }
    get thresholds() { return Object.freeze(pageArray(intersectionState(this).thresholds.slice())); }
    get delay() { return Math.trunc(intersectionState(this).delay); }
    get trackVisibility() { return intersectionState(this).trackVisibility; }
    observe(target) {
      const state = intersectionState(this);
      const node = element(target);
      if (state.targets.has(node)) return;
      state.targets.set(node, { wrapper: target, index: -1, intersecting: false, visible:false, checked:-Infinity, pending:true });
      intersections.add(this);
      queue();
    }
    unobserve(target) {
      const state = intersectionState(this);
      state.targets.delete(element(target));
      if (state.records.length) state.records = state.records.filter(entry => entryData.get(entry).target !== target);
      if (!state.targets.size) intersections.delete(this);
      if (!intersections.size && delayed !== null) {cancel(delayed);delayed=null;}
    }
    disconnect() {
      const state = intersectionState(this);
      state.targets.clear();
      state.records.length = 0;
      intersections.delete(this);
      if (!intersections.size && delayed !== null) {cancel(delayed);delayed=null;}
    }
    takeRecords() { return pageArray(intersectionState(this).records.splice(0)); }
  }
  const intersectionState = (observer) => {
    const state = intersectionStates.get(observer);
    if (!state) throw typeError("Illegal invocation");
    return state;
  };

  const resizeStates = new WeakMap();
  class ResizeObserver {
    constructor(callback) {
      if (typeof callback !== "function") throw typeError("ResizeObserver callback must be a function.");
      resizeStates.set(this, { callback, targets: new Map() });
    }
    observe(target, options = {}) {
      const state = resizeState(this);
      const node = element(target);
      checkOptions(options);
      const raw = options?.box;
      const box = raw === undefined ? "content-box" : encodingString(raw, (_,message) => typeError(message));
      if (!["content-box", "border-box", "device-pixel-content-box"].includes(box)) throw typeError("Invalid ResizeObserver box option.");
      if (state.targets.get(node)?.box === box) return;
      state.targets.set(node, { wrapper: target, box, lastInline: null, lastBlock: null });
      resizes.add(this);
      resizeDirty=true;
      queue();
    }
    unobserve(target) {
      const state = resizeState(this);
      state.targets.delete(element(target));
      if (!state.targets.size) resizes.delete(this);
    }
    disconnect() {
      resizeState(this).targets.clear();
      resizes.delete(this);
    }
  }
  const resizeState = (observer) => {
    const state = resizeStates.get(observer);
    if (!state) throw typeError("Illegal invocation");
    return state;
  };

  // Web IDL puts enumerable operations after the attributes, followed
  // by the non-enumerable constructor. Preserve the original functions.
  for (const C of [ResizeObserver, ResizeObserverEntry, ResizeObserverSize, IntersectionObserver, IntersectionObserverEntry]) {
    const prototype = C.prototype;
    const methods = [];
    for (const key of Object.getOwnPropertyNames(prototype)) {
      if (key === 'constructor') continue;
      if (Object.getOwnPropertyDescriptor(prototype, key).get)
        Object.defineProperty(prototype, key, {enumerable:true});
      else methods.push(key);
    }
    for (const key of [...methods.sort(), 'constructor']) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
      delete prototype[key];
      Object.defineProperty(prototype, key, {...descriptor, enumerable:key !== 'constructor'});
    }
  }

  return {
    IntersectionObserver, IntersectionObserverEntry, ResizeObserver, ResizeObserverEntry, ResizeObserverSize,
    observeLazy,
    observeIntrinsic(active) { intrinsic = active; },
    requestIntrinsicMeasurement() {
      if (intrinsic) {
        resizeDirty = true;
        queue();
      }
    },
    update(...geometry) {
      // Video frames and screenshots can repaint without changing layout.
      // They must not cause an O(targets × ancestors) observer pass each time.
      if (geometry.length && lastGeometry && geometry.every((value, index) => value === lastGeometry[index])) return;
      lastGeometry = geometry;
      resizeDirty=true;
      for (const observer of intersections) for (const target of intersectionStates.get(observer).targets.values()) target.pending=true;
      queue();
    },
    updateVisibility(paint) {
      if (paint===lastPaint) return;
      lastPaint=paint;
      let dirty=false;
      for (const observer of intersections) {
        const state=intersectionStates.get(observer);
        if (!state.trackVisibility) continue;
        for (const target of state.targets.values()) target.pending=true;
        dirty=true;
      }
      if (dirty) queue();
    },
    dispose() {
      disposed = true;
      if (notification !== null) cancel(notification);
      notification = null;
      ready.clear();
      if (pending !== null) cancelMeasurement(pending);
      if (delayed !== null) cancel(delayed);
      delayed=null;
      pending = null;
      intersections.clear();
      lazyObservers.clear();
      resizes.clear();
    },
  };
}

const ZERO_RECT = Object.freeze({ left: 0, top: 0, width: 0, height: 0 });
const ZERO_EDGES = Object.freeze([0, 0, 0, 0]);
const number = (value) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const sum = (edges, a, b) => number(edges[a]) + number(edges[b]);
function rectangle({ x, y, left = x, top = y, width, height }) {
  return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height,
    toJSON() { return { x: this.x, y: this.y, width: this.width, height: this.height,
      top: this.top, right: this.right, bottom: this.bottom, left: this.left }; } };
}
const scrollable = style => style?.overflowScrollX || style?.overflowScrollY;
const pixelsPerUnit = new Map([['px',1],['in',96],['cm',96/2.54],['mm',96/25.4],['q',96/101.6],['pt',96/72],['pc',16]]);
function serializeMargin(margin) {
  return margin ? margin.map(({value,unit}) => `${value}${unit}`).join(' ') : '0px 0px 0px 0px';
}
function parseMargin(value, domException, typeError) {
  if (value === undefined || value === '0px') return null;
  const text = encodingString(value, (_,message) => typeError(message));
  const tokens = parseCSSComponentValues(text)?.tokens;
  const invalid = () => domException('Expected up to four absolute lengths or percentages.', 'SyntaxError');
  if (!tokens || tokens.length > 4) throw invalid();
  if (!tokens.length) return null;
  const parts = tokens.map(token => {
    if (token.kind !== 'dimension') throw invalid();
    if (token.unit === '%') return {value:Number(token.value), unit:'%'};
    const scale = pixelsPerUnit.get(token.unit.toLowerCase());
    if (!scale) throw invalid();
    return {value:Math.floor(Number(token.value) * scale), unit:'px'};
  });
  const [top, right = top, bottom = top, left = right] = parts;
  return [top, right, bottom, left];
}
function marginRect(rect, margin) {
  if (!margin) return rect;
  const [top, right, bottom, left] = margin.map(({ value, unit }, i) =>
    unit === "%" ? Math.trunc(value * (i % 2 ? rect.width : rect.height) / 100) : value);
  return rectangle({ left: rect.left - left, top: rect.top - top, width: rect.width + left + right, height: rect.height + top + bottom });
}
function intersect(a, b, x = true, y = true) {
  const left = x ? Math.max(a.left, b.left) : a.left;
  const right = x ? Math.min(a.right, b.right) : a.right;
  const top = y ? Math.max(a.top, b.top) : a.top;
  const bottom = y ? Math.min(a.bottom, b.bottom) : a.bottom;
  return left <= right && top <= bottom ? rectangle({ left, top, width: right - left, height: bottom - top }) : null;
}
