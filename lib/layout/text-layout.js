import {UPRIGHT_TEXT,hasUprightText} from './text-orientation.js';
import {flexLines,flexLinePositions,wrapsFlex} from './flex-lines.js';
import {flexBaselineAlignment,shareFlexBaseline,flexBaselinePosition,flexContainerBaselines} from './flex-baselines.js';
import {absoluteGridArea} from './grid-absolute.js';
import {collectGridBaseline,alignGridBaselines,gridBaselineShims,gridContainerBaselines} from './grid-baselines.js';
import {recordPendingImageSize} from './image-size-dependencies.js';
import {containedSize,pruneIntrinsicSizes} from './size-containment.js';
import {unicodeOpportunities} from './line-break.js';
import {transformText} from '../style/text-transform.js';
import {evaluateAnchorInset} from '../style/anchor-position.js';
import {usesAnchorPosition, findAnchor, anchorCoordinate, positionArea} from './anchor-position.js';
import {builtinCounterStyles, symbolicCounterStyles, formatCounter} from '../style/counter-format.js';
/**
 * Box-tree layout: block formatting contexts with margin collapsing, inline
 * formatting contexts with line boxes, atomic inlines, and flex layout
 * (CSS Flexbox §9: row/column flexible length resolution, row wrapping,
 * alignment), and grid
 * layout (CSS Grid 2 §8 placement and §12 track sizing, including named areas
 * and row/column auto-flow). Relative, absolute and fixed positioning
 * place boxes after flow layout; positioned boxes get their own paint layer.
 *
 * The block/inline structure follows concepts from Dropflow
 * (chearon/dropflow@13552695d3446ac68f39952ea89dc69c4499dde2, MIT,
 * src/layout-flow.ts): block containers hold either block-level boxes or one
 * inline formatting context, anonymous block boxes wrap inline runs between
 * blocks, and adjacent/parent-child margins collapse through margin struts.
 * The code is a project-owned implementation over RenderNode input.
 *
 * Output stays flat for painting and hit testing: `boxes` in paint (pre-)order
 * and `fragments` as positioned line boxes sorted by y.
 */
import {containsLayoutOrPaint, absoluteContainingBlock, fixedContainingBlock, stackingContext} from '../style/will-change.js';
import {usedAlignment,alignmentOffset,alignmentDistribution} from '../style/alignment-values.js';
import {layoutMath, mathContentWidth, mathPaintApi} from './mathml.js';
const ZERO_BOX = Object.freeze([0, 0, 0, 0]);
const ZERO_OFFSET = Object.freeze({ x: 0, y: 0 });
const ZERO_STRUT = Object.freeze({ positive: 0, negative: 0 });
const DEFAULT_ASCENT = 0.93;
const DEFAULT_CONTENT_HEIGHT = 1.17;

// CSS 2 §8.4: all four percentage paddings use the containing block's width.
// Cyclic percentages contribute zero during intrinsic sizing.
function paddingBox(style, width = 0) {
  const padding = style?.padding ?? ZERO_BOX;
  return padding.every(Number.isFinite) ? padding
    : padding.map(value => Math.max(0, numberOrZero(resolveLength(value, width))));
}

// CSS Box: vertical percentages also use the containing inline size. Keep
// auto distinct for the layout algorithm, and preserve signed math results.
function marginBox(style, width = 0) {
  const margin = style?.margin ?? ZERO_BOX;
  return margin.every(value => typeof value !== "object") ? margin
    : margin.map(value => value === "auto" ? value : numberOrZero(resolveLength(value, width)));
}

// Gap percentages use their own content-box axis, unlike margin and padding.
// Intrinsic contributions use a zero basis; calc() retains its length term.
function usedGap(value, basis = 0) {
  return Math.max(0, numberOrZero(resolveLength(value, basis ?? 0)));
}

const ROOT_LAYER = Object.freeze({ z: 0, order: 0, context: true, parent: null });

// BODY is the first retained render node. Resolve its HTML containing
// block separately, keeping the initial containing block at viewport size.
export function htmlContainingBlock(style, width, height) {
  if (!style || style.display === 'none') return null;
  const padding = paddingBox(style,width), border = borderWidths(style);
  const margin = marginBox(style,width);
  const top = padding[0]+border[0], right = padding[1]+border[1];
  const bottom = padding[2]+border[2], left = padding[3]+border[3];
  const horizontal = left+right, vertical = top+bottom;
  const ml = numberOrZero(margin[3]), mr = numberOrZero(margin[1]);
  const xSize = value => numberOrNull(resolveLength(value,width));
  const ySize = value => numberOrNull(resolveLength(value,height));
  const borderBox = style.boxSizing === 'border-box';
  const inner = (value,extra) => Math.max(0,borderBox ? value-extra : value);
  const clampSize = (value,min,max,extra) => Math.max(inner(min??0,extra),
    max===null ? value : Math.min(value,inner(max,extra)));
  const specified = xSize(style.width);
  const contentWidth = clampSize(specified===null ? Math.max(0,width-horizontal-ml-mr) : inner(specified,horizontal),
    xSize(style.minWidth),xSize(style.maxWidth),horizontal);
  const available = Math.max(0,width-contentWidth-horizontal-ml-mr);
  const x = margin[3]==='auto' ? available/(margin[1]==='auto'?2:1) : ml;
  const y = numberOrZero(margin[0]);
  const h = ySize(style.height), minHeight = ySize(style.minHeight), maxHeight = ySize(style.maxHeight);
  const contentHeight = h===null ? null : clampSize(inner(h,vertical),minHeight,maxHeight,vertical);
  return {x,y,contentX:x+left,contentY:y+top,contentWidth,contentHeight,
    width:contentWidth+horizontal,vertical,minHeight:inner(minHeight??0,vertical),
    maxHeight:maxHeight===null?Infinity:inner(maxHeight,vertical),marginRight:mr,marginBottom:numberOrZero(margin[2])};
}

export function layoutText(tree, options = {}) {
  const columns = positiveInteger(options.columns, 40);
  const x = finiteNumber(options.x, 16);
  const y = finiteNumber(options.y, 12);
  const columnWidth = positiveNumber(options.columnWidth, 13);
  const viewportWidth = positiveNumber(options.width, 0);
  const measureText = typeof options.measureText === "function"
    ? options.measureText
    : (text) => Bun.stringWidth(text) * columnWidth;
  const ctx = {
    tree,
    fragments: [],
    boxes: [],
    lineHeight: options.lineHeight == null ? null : positiveNumber(options.lineHeight, 31),
    fallbackLineHeight: 31,
    measure: options.measureCache ?? cachedMeasure(measureText),
    metrics: options.metricsCache ?? cachedMetrics(options.fontMetrics),
    // Glyph ink extents ({ascent, descent} or null), which MathML tokens are sized by.
    ink: typeof options.inkMetrics === "function" ? options.inkMetrics : () => null,
    maxContent: options.maxContentCache ?? new WeakMap(),
    minContent: options.minContentCache ?? new WeakMap(),
    blockResults: options.blockResultCache ?? null,
    // Paint layers: positioned boxes and stacking-context triggers add layers
    // to the root's in-flow content. `parent` is the DOM stacking owner even
    // when absolute geometry is deferred to a different containing block.
    layer: ROOT_LAYER,
    stackingContext: ROOT_LAYER,
    stackingLayers: new Map(),
    layerCount: 1,
    initialContainingBlock: null,
    scrollX: options.scrollX ?? 0,
    scrollY: options.scrollY ?? 0,
    // The content box of the block being laid out: the containing block of
    // its in-flow children, for percentages in their relative offsets.
    containing: null,
    // Static positions recorded for out-of-flow boxes, in order (see
    // cacheBlockResult), and those boxes by node for replays.
    staticPositions: [],
    outOfFlowBoxes: new Map(),
  };

  containingBlocks = [];
  stackingBoxes = [];
  outOfFlowBoxes = ctx.outOfFlowBoxes;
  let root;
  try {
    root = buildBox(tree.root, inheritedFlags(tree.root, { preserve: false, wrap: true }));
  } finally {
    containingBlocks = null;
    stackingBoxes = null;
    outOfFlowBoxes = null;
  }
  // An independently moved sibling can invalidate a retained positioned subtree.
  if (ctx.blockResults) for (const box of ctx.outOfFlowBoxes.values()) {
    if (!usesAnchorPosition(box.style)) continue;
    const affected = ctx.anchorDependents ??= new WeakSet();
    for (let node = box.node.domNode; node && !affected.has(node); node = node.parentNode ?? node.host) {
      affected.add(node);
    }
  }
  const containingWidth = options.measureText || viewportWidth
    ? Math.max(1, (viewportWidth || columns * columnWidth) - x * 2)
    : columns * columnWidth;
  ctx.initialContainingBlock = {
    x: 0,
    y: 0,
    width: viewportWidth || containingWidth + x * 2,
    height: positiveNumber(options.viewportHeight, 0),
  };
  const html = options.html ?? null;
  const bodyWidth = html?.contentWidth ?? containingWidth;
  const horizontal = resolveHorizontal(ctx, root, html?.contentX ?? x, bodyWidth, false);
  const rootY = (html?.contentY ?? y) + strutValue(topStrut(ctx, root, bodyWidth));
  ctx.containing = { width:bodyWidth, height:html?.contentHeight ?? (ctx.initialContainingBlock.height || null) };
  const result = layoutBlock(ctx, root, horizontal.x, horizontal.width, rootY, collapsesThroughTop(root));
  let height = rootY + result.height + strutValue(bottomStrut(ctx, root, bodyWidth));
  let htmlBox = null;
  if (html) {
    const contentHeight = html.contentHeight ?? Math.max(html.minHeight,Math.min(html.maxHeight,height-html.contentY));
    htmlBox = Object.freeze({x:html.x,y:html.y,width:html.width,height:contentHeight+html.vertical});
    height = Math.max(height,htmlBox.y+htmlBox.height+html.marginBottom);
  }

  // Stable sort keeps insertion order for fragments on the same line.
  const fragments = ctx.fragments
    .sort((left, right) => left.y - right.y)
    .map((fragment, index) => Object.freeze({ id: `${tree.generation}:${index}`, ...fragment }));
  const boxes = ctx.boxes;
  let intrinsicBoxes;
  let right = 0;
  for (const box of boxes) {
    right = Math.max(right, box.x + box.width);
    if (box.style?.containIntrinsicWidth?.auto || box.style?.containIntrinsicHeight?.auto)
      (intrinsicBoxes ??= []).push(box);
    if (!Object.isFrozen(box)) Object.freeze(box);
  }
  return Object.freeze({
    generation: tree.generation,
    viewport: Object.freeze(ctx.initialContainingBlock),
    anchorScroll: ctx.anchorScroll,
    intrinsicBoxes: intrinsicBoxes && Object.freeze(intrinsicBoxes),
    columns,
    columnWidth,
    html,htmlBox,
    width: Math.max(viewportWidth, x + right, html ? html.x+html.width+html.marginRight : 0),
    height,
    boxes: Object.freeze(boxes),
    fragments: Object.freeze(fragments),
  });
}

/**
 * Long-lived layout entry point. Expensive shaping measurements are valid as
 * long as their immutable computed-style identity is valid, so retain them
 * across incremental updates instead of starting cold on every reflow.
 * Formatting-context result caches are added to this same owner.
 */
export class LayoutEngine {
  #measure;
  #metrics;
  #ink;
  #maxContent = new WeakMap();
  #minContent = new WeakMap();
  #blockResults = new WeakMap();

  constructor({ measureText = (text) => Bun.stringWidth(text) * 13, fontMetrics = null, inkMetrics = null } = {}) {
    this.#measure = cachedMeasure(measureText);
    this.#metrics = cachedMetrics(fontMetrics);
    this.#ink = inkMetrics;
  }

  // Remembered sizes can change without a new computed-style identity.
  // Drop dependent subtree sizes, retaining the text-shaping caches.
  invalidateIntrinsicSizes() {
    this.#maxContent = new WeakMap();
    this.#minContent = new WeakMap();
    this.#blockResults = new WeakMap();
  }

  layout(tree, options = {}) {
    return layoutText(tree, {
      ...options,
      measureCache: this.#measure,
      metricsCache: this.#metrics,
      inkMetrics: this.#ink,
      maxContentCache: this.#maxContent,
      minContentCache: this.#minContent,
      blockResultCache: this.#blockResults,
    });
  }
}

// ---------------------------------------------------------------------------
// Box tree construction

// Absolutely positioned boxes register with their containing block while the
// box tree is built. Building is synchronous and scoped to layoutText.
let containingBlocks = null;
let stackingBoxes = null;
let outOfFlowBoxes = null;

// Text nodes carry their parent's style, so only element boxes can be positioned.
const UNPOSITIONABLE = new Set(["root", "text", "line-break", "contents"]);

function isPositioned(node) {
  return !UNPOSITIONABLE.has(node.type) && ["relative", "absolute", "fixed", "sticky"].includes(node.style?.position);
}

function isOutOfFlow(node) {
  return !UNPOSITIONABLE.has(node.type) && ["absolute", "fixed"].includes(node.style?.position);
}

/** Builds an absolutely positioned box and hands it to its containing block. */
function outOfFlowBox(node, flags) {
  const holder = node.style.position === "fixed"
    ? containingBlocks.findLast(box => box.establishesFixed) ?? containingBlocks[0]
    : containingBlocks.at(-1);
  return buildBox(node, inheritedFlags(node, flags), true, false, holder);
}

// Retained render nodes keep their computed style across reflows. A flex or
// grid item can move into normal flow without changing the render node, so
// keep its layout role in the cache key. Ancestor ownership is always live.
const boxEffectCaches = Array.from({length: 4}, () => new WeakMap());
function boxEffects(node, blockified, item) {
  const cache = boxEffectCaches[Number(blockified) + Number(item) * 2];
  const prior = cache.get(node);
  if (prior) return prior;
  const effects = {
    absolute: absoluteContainingBlock(node, blockified),
    fixed: fixedContainingBlock(node, blockified),
    context: stackingContext(node, {blockified, item}),
  };
  if (Object.isFrozen(node) && Object.isFrozen(node.style)) cache.set(node, effects);
  return effects;
}

function buildBox(node, flags, blockified = false, item = false, absoluteHolder = null) {
  if (node.style && !node.pseudo) pruneIntrinsicSizes(node.domNode, node.style);
  const style = node.style ?? null;
  const effects = boxEffects(node, blockified, item);
  // The root (<body>) keeps its own node type, but lays its children out
  // by its display: body { display: grid } or flex is common.
  const display = node.type === "root" ? style?.display : node.type;
  // The two physical solvers use increasing x and y. Map the logical
  // main axis once here so intrinsic sizing uses the same choice.
  const flex = ["flex", "inline-flex"].includes(display)
    ? !!style?.flexDirection?.startsWith("column") !== !!style?.writingMode?.startsWith("vertical") ? "column" : "row"
    : null;
  const grid = ["grid", "inline-grid"].includes(display);
  const table = ["table", "inline-table"].includes(node.type);
  const box = {
    kind: "block",
    node,
    style,
    item,
    establishesAbsolute: effects.absolute,
    establishesFixed: effects.fixed,
    stackingContext: effects.context,
    stackingOwner: stackingBoxes?.at(-1) ?? null,
    replaced: node.type === 'image',
    // <math>: its MathML descendants are laid out by lib/layout/mathml.js.
    math: node.type === "math" || node.type === "math-block",
    flex,
    grid,
    table: null,
    bfc: blockified || style?.display === 'flow-root' || containsLayoutOrPaint(node) || node.type === 'image' || flex !== null || grid || table || isAtomic(node)
      || node.type !== 'root' && !!(style?.overflowScrollX || style?.overflowScrollY)
      || !!style?.containerType?.includes('size'),
    // Atomic inlines are sized shrink-to-fit, so their main size is indefinite.
    shrinkToFit: isAtomic(node),
    children: [],
    absolutes: [],
  };
  // Register the ancestor before visiting descendants. A fixed descendant
  // can use an outer CB yet still belong to this box's stacking context.
  if (absoluteHolder) {
    box.outOfFlow = true;
    if (node.style.position === 'fixed' && !absoluteHolder.establishesFixed) box.viewportFixed = true;
    absoluteHolder.absolutes.push(box);
    outOfFlowBoxes?.set(node, box);
  }
  if (box.replaced || box.math) return box;
  const containing = node.type === "root" || box.establishesAbsolute;
  if (containing) containingBlocks?.push(box);
  if (box.stackingContext) stackingBoxes?.push(box);
  try {
    if (table) box.table = tableStructure(node, flags);
    else box.children = flex || grid ? flexItems(node, flags, box) : blockChildren(node, flags);
  } finally {
    if (containing) containingBlocks?.pop();
    if (box.stackingContext) stackingBoxes?.pop();
  }
  return box;
}

// Ordinary CSS whitespace alone contributes no line in a collapsing context.
const NON_COLLAPSIBLE_TEXT = /[^\t\n\f\r ]/;
function hasTextContent(value, flags) {
  if (flags.preserve) return value.length > 0;
  return NON_COLLAPSIBLE_TEXT.test(value) || (flags.preserveBreaks && /[\r\n]/.test(value));
}

function blockChildren(node, flags) {
  if (node.children.length === 0) return [];
  if (node.children.length === 1 && node.children[0].type === "text") {
    const child = node.children[0];
    const hasText = hasTextContent(child.text, flags);
    if (!hasText) return [];
    return [{ kind: "ifc", node, style: node.style ?? null, items: [textItem(child, flags)] }];
  }
  const children = [];
  const openInlines = [];
  let items = [];
  const flush = () => {
    if (!items.length) return;
    if (hasInlineContent(items)) children.push({ kind: "ifc", node, style: node.style ?? null, items });
    else {
      // Inline elements with nothing in them make no line, nor take space or part margins
      // (CSS 2 §9.4.2), but still have a place for their geometry: an "anchors" child, laid out
      // like a placeholder, marks it.
      const empty = items.filter((item) => item.kind === "open").map((item) => item.node);
      if (empty.length) children.push({ kind: "anchors", nodes: empty });
    }
    items = [];
  };

  function walk(child, childFlags) {
    if (child.type === "contents") {
      const flags = inheritedFlags(child, childFlags);
      for (const grandchild of child.children) walk(grandchild, flags);
    } else if (isOutOfFlow(child)) {
      const box = outOfFlowBox(child, childFlags);
      // Inline placeholders occupy no advance. Resolve their static
      // position only after text measurement, wrapping and alignment.
      if ((child.style.display==="inline" || child.style.display?.startsWith("inline-")) && hasInlineContent(items))
        items.push({kind:"placeholder",box});
      else if (!openInlines.length && !hasInlineContent(items)) children.push({ kind: "placeholder", box });
    } else if (child.type === "text") {
      items.push(textItem(child, childFlags));
    } else if (child.type === "line-break") {
      items.push({ kind: "break", node: child });
    } else if (isBlockLevel(child)) {
      // A block inside an inline splits the inline around the block.
      for (let i = openInlines.length - 1; i >= 0; i--) items.push({ kind: "close", node: openInlines[i] });
      flush();
      children.push(buildBox(child, inheritedFlags(child, childFlags)));
      for (const open of openInlines) items.push({ kind: "open", node: open, style: open.style ?? null });
    } else if (child.type === "image") {
      items.push({ kind: "image", node: child, wrap:childFlags.wrap });
    } else if (isAtomic(child)) {
      items.push({ kind: "atomic", node: child, wrap:childFlags.wrap, box: buildBox(child, inheritedFlags(child, childFlags)) });
    } else {
      items.push({ kind: "open", node: child, style: child.style ?? null });
      openInlines.push(child);
      const grandchildFlags = inheritedFlags(child, childFlags);
      for (const grandchild of child.children) walk(grandchild, grandchildFlags);
      openInlines.pop();
      items.push({ kind: "close", node: child });
    }
  }

  for (const child of node.children) walk(child, flags);
  flush();
  return children;
}

/**
 * Flex and grid items: every in-flow child element is blockified; each
 * contiguous run of non-white-space text becomes an anonymous item.
 */
function flexItems(node, flags, parent) {
  const items = [];
  let text = [], ordered = false;
  const flush = () => {
    if (!text.length) return;
    items.push({
      kind: "block",
      node,
      style: null,
      anonymous: true,
      bfc: true,
      children: [{ kind: "ifc", node, style: node.style ?? null, items: text }],
    });
    text = [];
  };
  for (const child of boxChildren(node)) {
    if (child.type === "line-break") continue;
    if (child.type === "text") {
      if (child.text.trim()) text.push(textItem(child, inheritedFlags(child, flags)));
      continue;
    }
    if (isOutOfFlow(child)) {
      const absolute = outOfFlowBox(child, flags);
      if (parent.flex) (parent.flexPlaceholders??=[]).push(absolute);
      // A static grid can supply the static position even when the actual
      // containing block is an ancestor outside this formatting context.
      if (parent.grid && !(child.style.position === "fixed" ? parent.establishesFixed : parent.establishesAbsolute))
        (parent.gridPlaceholders ??= []).push(absolute);
      continue;
    }
    flush();
    if (child.style?.order) ordered = true;
    const item=buildBox(child, inheritedFlags(child, flags), true, true);
    if (item.replaced && parent.flex) item.flexAxis=parent.flex;
    items.push(item);
  }
  flush();
  // CSS Display order-modified document order applies before line breaking
  // or auto-placement. Equal orders keep their original DOM order.
  if (ordered) {
    items.sort((a,b)=>(a.style?.order??0)-(b.style?.order??0));
    // Paint each item's text with its box. Otherwise all in-flow text
    // would be emitted above every sibling's overlapping background.
    for (const item of items) item.orderedItem = true;
  }
  return items;
}

/** display:contents contributes its descendants directly to the box tree. */
function* boxChildren(node) {
  for (const child of node.children) {
    if (child.type === "contents") yield* boxChildren(child);
    else yield child;
  }
}

function textItem(node, flags) {
  const item={ kind: "text", node, style: node.style ?? null, text: node.text, preserve: flags.preserve, preserveBreaks: flags.preserveBreaks, wrap: flags.wrap };
  item.text=transformText(node.text,node.style?.textTransform,node.domNode,flags.preserve,item);
  return item;
}

function inheritedFlags(node, flags) {
  const whiteSpace = node.style?.whiteSpace;
  if (whiteSpace) {
    if (whiteSpace.includes(' ') || whiteSpace.startsWith('discard-')) {
      const {whiteSpaceCollapse:collapse,textWrapMode:mode}=node.style.inheritedKeywords??{};
      return {preserve:collapse==='preserve'||collapse==='break-spaces',preserveBreaks:collapse==='preserve-breaks',wrap:mode!=='nowrap'};
    }
    return { preserve: ["pre", "pre-wrap", "break-spaces"].includes(whiteSpace), preserveBreaks: whiteSpace === "pre-line", wrap: !["pre", "nowrap"].includes(whiteSpace) };
  }
  if (node.tagName === "PRE") return { preserve: true, wrap: false };
  return flags;
}

// Table parts found outside a table are laid out as blocks.
const TABLE_PARTS = new Set([
  "table-row-group", "table-header-group", "table-footer-group", "table-row", "table-cell", "table-caption",
  "table-column", "table-column-group",
]);

function isBlockLevel(node) {
  return ["block", "flex", "grid", "table", "math-block"].includes(node.type) || TABLE_PARTS.has(node.type)
    || (node.type === "image" && (node.style?.display === "block" || node.style?.display === "flow-root"));
}

function isAtomic(node) {
  return ["inline-block", "inline-flex", "inline-grid", "inline-table", "math"].includes(node.type);
}

function hasInlineContent(items) {
  return items.some((item) => item.kind === "text"
    ? hasTextContent(item.text, item)
    : ["break", "image", "atomic"].includes(item.kind));
}

// ---------------------------------------------------------------------------
// Block layout

/**
 * Lays out a block-level box, then its absolutely positioned descendants,
 * then applies relative offsets and translations to everything it produced.
 */
function layoutBlock(ctx, box, x, width, y, absorbTop = false, forcedHeight = null, measureOnly = false, clamp = null) {
  const style = box.style;
  const previousContext = ctx.stackingContext;
  ctx.stackingContext = ctx.stackingLayers.get(box.stackingOwner?.node.id) ?? ctx.stackingContext;
  // Its containing block, for percentages in relative offsets.
  const containing = ctx.containing;
  const key = `${blockCacheKey(width, absorbTop, forcedHeight, containing)}\n${box.marginBasis ?? containing?.width ?? width}${box.stretchKey ?? ""}`;
  // A descendant's remaining line budget depends on earlier siblings.
  const cached = !clamp && cachedBlockResult(ctx, box, key, y, x, measureOnly);
  if (cached) { ctx.stackingContext = previousContext; return cached; }
  const boxStart = ctx.boxes.length;
  const fragmentStart = ctx.fragments.length;
  const layerStart = ctx.layerCount;
  const staticStart = ctx.staticPositions.length;
  const previousLayer = ctx.layer;
  const containingContext = ctx.stackingContext;
  // Anonymous boxes reuse their container's node but are never positioned themselves.
  if (!box.anonymous && (isPositioned(box.node) || box.stackingContext || box.orderedItem)) {
    const context = !!box.stackingContext;
    ctx.layer = Object.freeze({
      z: (style.position !== 'static' || box.item) && Number.isInteger(style.zIndex) ? style.zIndex : 0,
      nodeId: box.node.id,
      order: ctx.layerCount++,
      context,
      parent: ctx.stackingContext,
    });
    // A positioned auto-z box without another trigger does not group descendants.
    if (context) {
      ctx.stackingContext = ctx.layer;
      ctx.stackingLayers.set(box.node.id, ctx.layer);
    }
  }
  const result = layoutBlockContent(ctx, box, x, width, y, absorbTop, forcedHeight, clamp);
  const record = ctx.boxes[boxStart];
  record.fixedContainingBlock = !!box.establishesFixed;
  record.absoluteContainingBlock = !!box.establishesAbsolute;
  if (box.absolutes?.length) layoutAbsolutes(ctx, box, record);
  let dx = 0;
  let dy = 0;
  const offset = relativeOffset(style, containing ?? { width, height: null });
  if (offset) {
    dx = offset.x;
    dy = offset.y;
  }
  // Individual translate precedes the transform list; its offset is in the
  // parent's coordinates and is not multiplied by the list's own scale.
  for (const translation of [style?.translate, style?.transform]) if (translation) {
    dx += numberOrZero(resolveLength(translation.x, record.width));
    dy += numberOrZero(resolveLength(translation.y, record.height));
  }
  if (dx || dy) shiftOutput(ctx, boxStart, fragmentStart, dx, dy);
  const retain = !!ctx.blockResults && !box.anonymous;
  finishRecords(ctx.boxes, boxStart, ctx.layer, retain);
  finishRecords(ctx.fragments, fragmentStart, ctx.layer, retain);
  ctx.layer = previousLayer;
  ctx.stackingContext = previousContext;
  if (!clamp) cacheBlockResult(ctx, box, key, x, y, result, {
    boxStart, fragmentStart, layerStart, staticStart, layer: previousLayer, context: containingContext,
  });
  return result;
}

// A retained descendant already has its final layer. Ancestor translations
// replace records, so finish the replacements before sharing them in a cache.
function finishRecords(records, start, layer, retain) {
  for (let i = start; i < records.length; i++) {
    const record = records[i];
    if (retain && Object.isFrozen(record)) continue;
    record.layer ??= layer;
    if (retain) Object.freeze(record);
  }
}

function blockCacheKey(width, absorbTop, forcedHeight, containing) {
  const key = `${width}\n${absorbTop ? 1 : 0}\n${forcedHeight ?? "auto"}`;
  return containing ? `${key}\n${containing.width}\n${containing.height ?? "auto"}` : key;
}

/**
 * The offset of a relatively positioned box (CSS 2 §9.4.3). Percentages are
 * of its containing block; one of an indefinite height is auto.
 */
function relativeOffset(style, containing) {
  if (style?.position !== "relative" || !style.inset) return null;
  const [top, right, bottom, left] = style.inset.map((value, index) => value === "auto"
    ? null
    : numberOrNull(resolveLength(value, (index % 2 ? containing?.width : containing?.height) ?? NaN)));
  const x = left ?? (right != null ? -right : 0);
  const y = top ?? (bottom != null ? -bottom : 0);
  return x || y ? { x, y } : null;
}

/** Where an out-of-flow box would have been in flow; recorded so that a replayed block sets it again. */
function setStaticPosition(ctx, box, position) {
  box.staticPosition = position;
  ctx.staticPositions.push({ node: box.node, position });
}

/** Replays a retained formatting-context result at its new flow position. */
function cachedBlockResult(ctx, box, key, y, x, measureOnly) {
  if (!ctx.blockResults || box.anonymous || ctx.anchorDependents?.has(box.node.domNode)) return null;
  const cached = ctx.blockResults.get(box.node)?.get(key);
  if (!cached) return null;
  const dx = x - cached.x;
  const dy = y - cached.y;
  // The block's own paint layers are made again, in their order, after the
  // layers laid out before it; -1 is the layer and stacking context it is in.
  if (cached.pendingLayers) {
    const paint = retainedBlockLayers(cached.boxes, cached.fragments, cached.pendingLayers);
    if (!paint) return null;
    cached.paint = paint.local ? indexBlockLayers(paint, cached.boxes, cached.fragments) : paint;
    cached.pendingLayers = null;
  }
  const layers = [];
  for (const layer of cached.paint.layers) {
    layers.push(Object.freeze({
      z: layer.z,
      nodeId: layer.nodeId,
      order: ctx.layerCount++,
      context: layer.context,
      parent: layer.parent === -1 ? ctx.stackingContext : layers[layer.parent],
    }));
    if (layer.context) ctx.stackingLayers.set(layer.nodeId, layers.at(-1));
  }
  const layerAt = (index) => index === -1 ? ctx.layer : layers[index];
  // Retained output is frozen: where it neither moved nor changed layer, the
  // same objects are output again.
  const moved = dx !== 0 || dy !== 0;
  // A dry layout reads only height and baseline. Layers above and static
  // positions below are still needed by the following placement pass.
  if (!measureOnly) {
    cached.boxes.forEach((record, index) => {
      const layer = cached.paint.boxLayers ? layerAt(cached.paint.boxLayers[index]) : ctx.layer;
      ctx.boxes.push(!moved && record.layer === layer ? record : { ...record, x: record.x + dx, y: record.y + dy, layer });
    });
    cached.fragments.forEach((fragment, index) => {
      const layer = cached.paint.fragmentLayers ? layerAt(cached.paint.fragmentLayers[index]) : ctx.layer;
      ctx.fragments.push(!moved && fragment.layer === layer ? fragment : { ...shiftedFragment(fragment, dx, dy), layer });
    });
  }
  // Out-of-flow boxes whose containing block is outside this one still need their static positions.
  for (const entry of cached.staticPositions) {
    const {node, position} = entry;
    const replay = moved ? {node, position: {...position, x: position.x + dx, y: position.y + dy}} : entry;
    const outOfFlow = ctx.outOfFlowBoxes.get(node);
    if (outOfFlow) outOfFlow.staticPosition = replay.position;
    ctx.staticPositions.push(replay);
  }
  return {
    height: cached.result.height,
    baseline: cached.result.baseline == null ? null : cached.result.baseline + dy,
  };
}

// Dry measurements and subsequent placement can write the same node repeatedly.
// Only its final position is visible to a replay. Keep small ranges as slices;
// compact larger ones in the live log too, before enclosing blocks retain them.
function retainedStaticPositions(positions, start) {
  if (positions.length - start < 16) return positions.slice(start);
  const last = new Map();
  for (let i = start; i < positions.length; i++) last.set(positions[i].node, positions[i]);
  if (last.size === positions.length - start) return positions.slice(start);
  positions.length = start;
  for (const entry of last.values()) positions.push(entry);
  return positions.slice(start);
}

/**
 * Retains a block's output for replay (cachedBlockResult). Positioned boxes
 * inside it make paint layers of their own; those are kept by creation
 * order relative to the layer and stacking context the block is in, and the
 * static positions it recorded go along. Output in a layer made before the
 * block (which should not occur) prevents replay.
 */
function cacheBlockResult(ctx, box, key, x, y, result, start) {
  if (!ctx.blockResults || box.anonymous || ctx.anchorDependents?.has(box.node.domNode)) return;
  const boxes = ctx.boxes.slice(start.boxStart);
  const fragments = ctx.fragments.slice(start.fragmentStart);

  let entries = ctx.blockResults.get(box.node);
  if (!entries) ctx.blockResults.set(box.node, entries = new Map());
  // A node normally sees one containing width. Bound unusual cases such as a
  // reused table cell so the retained cache cannot grow without limit.
  if (!entries.has(key) && entries.size >= 4) {
    entries.delete(entries.keys().next().value);
  }
  entries.set(key, {
    x,
    y,
    result: { ...result },
    paint: enclosingBlockLayer,
    // Layer order advances on both creation and replay. If it did not
    // advance, all output is in the enclosing layer. Otherwise defer the
    // subtree scan until this particular cache entry actually gets reused.
    pendingLayers: ctx.layerCount === start.layerStart ? null : start,
    boxes,
    fragments,
    // Positions are replaced on assignment. Ancestor caches can share the records.
    staticPositions: retainedStaticPositions(ctx.staticPositions, start.staticStart),
  });
}

// Ordinary flow can replay every record into the enclosing layer. Share
// its description instead of retaining a parallel array of -1 per record.
const enclosingBlockLayer = {layers: [], boxLayers: null, fragmentLayers: null};
function retainedBlockLayers(boxes, fragments, start) {
  let local;
  function collect(records) {
    for (const record of records) {
      let layer = record.layer;
      if (layer === start.layer) continue;
      // Only the enclosing layer can be represented by a borrowed record.
      // Every local layer must trace back to the starting stacking context.
      if (layer === start.context) return false;
      local ??= new Set();
      while (layer !== start.context && !local.has(layer)) {
        if (!layer || layer.order < start.layerStart) return false;
        local.add(layer);
        layer = layer.parent;
      }
    }
    return true;
  }
  if (!collect(boxes) || !collect(fragments)) return null;
  if (!local) return enclosingBlockLayer;
  return {local, context: start.context, enclosing: start.layer};
}

// Only a replay needs relative layer indices for every retained record.
function indexBlockLayers({local, context, enclosing}, boxes, fragments) {
  const ordered = [...local].sort((left, right) => left.order - right.order);
  const indices = new Map(ordered.map((layer, index) => [layer, index]));
  const layers = [];
  for (const layer of ordered) {
    const parent = layer.parent === context ? -1 : indices.get(layer.parent);
    layers.push({ z: layer.z, nodeId: layer.nodeId, context: layer.context, parent });
  }
  const indexOf = record => record.layer === enclosing ? -1 : indices.get(record.layer);
  return {layers, boxLayers: boxes.map(indexOf), fragmentLayers: fragments.map(indexOf)};
}

// A self-aligned box and its containing block can have different writing
// modes. Physical low/high coordinates are left/right or top/bottom.
function reversedAxis(style, verticalAxis) {
  return style?.writingMode?.startsWith("vertical")
    ? (verticalAxis ? style.direction === "rtl" : style.writingMode === "vertical-rl")
    : !verticalAxis && style?.direction === "rtl";
}

/** The end edge of a flex container also follows its main/cross-axis reversals. */
export function reversedOverflowAxis(style, vertical) {
  const reversed = reversedAxis(style, vertical);
  if (style?.display !== "flex" && style?.display !== "inline-flex") return reversed;
  const column = style.flexDirection?.startsWith("column") ?? false;
  const main = vertical === (column !== !!style.writingMode?.startsWith("vertical"));
  return reversed !== (main ? !!style.flexDirection?.endsWith("-reverse") : style.flexWrap === "wrap-reverse");
}

function selfOffset(value, free, container, style, verticalAxis) {
  return alignmentOffset(value,free,{
    axis:"x",direction:reversedAxis(container,verticalAxis)?"rtl":"ltr",
    selfDirection:reversedAxis(style,verticalAxis)?"rtl":"ltr",
  });
}

function positionalSelf(value) {
  return value && !["auto","normal","stretch","anchor-center","safe normal","unsafe normal"].includes(value);
}

// CSS Align §4.4.1.2. Default and safe alignment may use space up to
// the union of the original and inset-modified containing blocks.
function absoluteAlignment(value, container, style, verticalAxis, start, end, size, outer) {
  const free=size-start-end-outer;
  const offset=start+selfOffset(value.replace(/^safe /,""),free,container,style,verticalAxis);
  if(free>=0||value.startsWith("unsafe "))return offset;
  const low=Math.min(start,0),high=size-Math.min(end,0)-outer;
  return high<low ? (reversedAxis(container,verticalAxis)?high:low)
    : Math.min(high,Math.max(low,offset));
}

// CSS Flexbox §4.1. A flex child's static position treats it as the
// only item in the content box, independently of its absolute containing
// block. The main axis uses justify-content, the cross axis align-self.
function flexStaticOffset(position,style,vertical,outer) {
  const container=position.flexContainer;
  const verticalWriting=container.writingMode?.startsWith('vertical');
  const main=vertical===((container.flexDirection?.startsWith('column')??false)!==!!verticalWriting);
  const size=vertical?position.height:position.width;
  const reversed=reversedAxis(container,vertical);
  const flipped=main ? container.flexDirection?.endsWith('-reverse')
    : container.flexWrap?.startsWith('wrap-reverse');
  let value=main?container.justifyContent:style.alignSelf;
  if (!value||value==='auto') value=main?'normal':container.alignItems;
  const free=size-outer;
  if (value==='space-around'||value==='space-evenly'||value==='center') return free/2;
  if (value==='space-between'||value==='normal'||value==='stretch'||!value) value='flow-start';
  // No baseline sharing group exists for a lone positioned item. The
  // baseline fallback uses the container's start/end, unlike self-start.
  if (value==='baseline') value='start';
  if (value==='last baseline') value='end';
  if (vertical&&!verticalWriting&&(value==='left'||value==='right'))value='start';
  const reverse=reversed!==!!flipped;
  const offset=alignmentOffset(value,free,{
    axis:'x',flex:true,self:!main,reverse,direction:reversed?'rtl':'ltr',
    selfDirection:reversedAxis(style,vertical)?'rtl':'ltr',
  });
  return reverse ? free-offset : offset;
}

// Stretch fills the available *margin* box. The sizing box and the
// percentage basis can both be different from that available rectangle.
function stretchSize(size, start, end, edges, borderBox) {
  return Math.max(borderBox ? edges : 0,
    size - numberOrZero(start) - numberOrZero(end) - (borderBox ? 0 : edges));
}

// Resolve stretch against a particular layout opportunity, leaving
// percentages relative to the original containing block.
function stretchBox(box, width, height, basis, parentPadding = null, parentBorder = null) {
  const style = box.style;
  if (!style) return box;
  const x = Number.isFinite(width) && (style.width === "stretch" || style.minWidth === "stretch" || style.maxWidth === "stretch");
  const y = Number.isFinite(height) && (style.height === "stretch" || style.minHeight === "stretch" || style.maxHeight === "stretch");
  if (!x && !y) return box;
  const margin = marginBox(style, basis);
  const padding = paddingBox(style, basis);
  const border = borderWidths(style);
  const used = {...style};
  // A block margin can collapse through an unpadded, unbordered side of
  // the containing block. For sizing, ignore that margin even if siblings
  // intervene. The original margins still participate in positioning.
  const side = i => parentPadding && !parentPadding[i] && !parentBorder[i] ? 0 : margin[i];
  const resolve = (size, axis, keys) => {
    const edges = padding[axis] + padding[axis+2] + border[axis] + border[axis+2];
    const value = stretchSize(size, side(axis), side(axis+2), edges, style.boxSizing === "border-box" && !box.replaced);
    for (const key of keys) if (style[key] === "stretch") used[key] = value;
    return value;
  };
  const usedWidth = x && resolve(width, 1, ["width", "minWidth", "maxWidth"]);
  const usedHeight = y && resolve(height, 0, ["height", "minHeight", "maxHeight"]);
  return {...box, style:used, node:box.replaced ? {...box.node, style:used} : box.node,
    stretchKey:`\nstretch ${usedWidth} ${usedHeight}`};
}

/** CSS 2 §10.3.7/§10.6.4 absolute placement against the padding box. */
function layoutAbsolutes(ctx, box, record) {
  const border = borderWidths(box.style);
  const icb = ctx.initialContainingBlock;
  const block = box.node.type === "root" && !box.establishesAbsolute
    ? { ...icb, height: icb.height || record.y + record.height }
    : {
      x: record.x + border[3],
      y: record.y + border[0],
      width: record.width - border[1] - border[3],
      height: record.height - border[0] - border[2],
    };
  for (const absolute of box.absolutes) {
    const style = absolute.style;
    const containing = style?.position === "fixed" && !box.establishesFixed
      ? { ...icb, height: icb.height || block.height }
      : box.absoluteGrid ? absoluteGridArea(box.absoluteGrid,style,block) : block;
    const anchored = usesAnchorPosition(style);

    const previousContaining = ctx.containing;
    let placement;
    const choices = anchored && style.positionTryFallbacks !== 'none' ? ['', ...style.positionTryFallbacks.split(', ')] : [''];
    try {
      for (const choice of choices) {
        const words = choice.split(' ');
        let style = words[0].startsWith('--') ? absolute.style.positionTryStyles?.[words[0]] : absolute.style;
        if (!style) continue;
        for (const dimension of ['width', 'height']) {
          const ref = style[dimension];
          if (ref?.unit !== 'anchor-size') continue;
          const anchor = findAnchor(ctx, absolute, ref.name ?? style.positionAnchor);
          const axis = ref.axis ?? dimension;
          const vertical = (axis.startsWith('self-') ? style : box.style)?.writingMode?.startsWith('vertical');
          const physical = /inline|block/.test(axis) ? (axis.endsWith('inline') !== !!vertical ? 'width' : 'height') : axis;
          style = {...style, [dimension]:anchor?.[physical] ?? ref.fallback ?? 'auto'};
        }
        const target = findAnchor(ctx,absolute,style.positionAnchor);
        const transpose = words.includes('flip-start');
        const flips = [words.includes('flip-inline') !== words.includes('flip-x'), words.includes('flip-block') !== words.includes('flip-y')];
        const candidateArea = choice && !words[0].startsWith('--') && !words[0].startsWith('flip-') ? choice : style.positionArea;
        const area = target && candidateArea !== 'none'
          ? positionArea(candidateArea, target, containing, style.direction === 'rtl', flips, transpose) : null;
        const region = area?.region ?? containing;
        ctx.containing = region;
        const insets = style?.inset ?? ['auto','auto','auto','auto'];
        const [top, right, bottom, left] = insets.map((_, side) => {
          const flipped = flips[side % 2 ? 0 : 1];
          const sourceSide = flipped ? (side+2)%4 : side;
          const value = insets[transpose ? (style.direction === 'rtl' ? [1,0,3,2] : [3,2,1,0])[sourceSide] : sourceSide];
          const basis = side % 2 ? region.width : region.height;
          if (value?.unit === 'anchor') {
            return evaluateAnchorInset(value, basis, ref => {
              const box = ref.name ? findAnchor(ctx,absolute,ref.name) : target;
              if (transpose && typeof ref.edge === 'string') {
                const edges = style.direction === 'rtl' ? {top:'right',right:'top',bottom:'left',left:'bottom'} : {top:'left',left:'top',bottom:'right',right:'bottom'};
                ref = {...ref,edge:edges[ref.edge] ?? ref.edge};
              }
              return anchorCoordinate(ref,side,box,region,style.direction === 'rtl',flipped)
                ?? (ref.fallback == null ? null : resolveLength(ref.fallback,basis));
            });
          }
          return value === 'auto' ? null : resolveLength(value,basis);
        });
        const staticPosition = absolute.staticPosition ?? region;
        // With both insets auto, the start inset is the static position.
        // Otherwise an auto inset leaves the entire remaining span free.
        const availableWidth = region.width - (left ?? 0) - (right ?? 0)
          - (left == null && right == null && !area ? staticPosition.x - region.x : 0);
        const availableHeight = region.height - (top ?? 0) - (bottom ?? 0)
          - (top == null && bottom == null && !area ? staticPosition.y - region.y : 0);
        const candidateBox = stretchBox(style === absolute.style ? absolute : {...absolute,style},
          availableWidth, availableHeight, region.width);
        style = candidateBox.style;
        const margin = marginBox(style, region.width);
        let [marginTop, marginRight, marginBottom, marginLeft] = margin.map(numberOrZero);
        const vertical=box.style?.writingMode?.startsWith("vertical");
        const horizontalSelf=vertical?style.alignSelf:style.justifySelf;
        const verticalSelf=vertical?style.justifySelf:style.alignSelf;
        // Absolute replaced boxes use intrinsic dimensions when both
        // insets are specified, unless explicit stretch alignment applies.
        const table=style.display==='table'||style.display==='inline-table';
        const intrinsicBox=candidateBox.replaced||table;
        const alignX=left!=null&&right!=null&&positionalSelf(horizontalSelf);
        const alignY=top!=null&&bottom!=null&&positionalSelf(verticalSelf);
        const specifiedWidth = numberOrNull(resolveLength(style?.width, region.width));
        const specifiedHeight = numberOrNull(resolveLength(style?.height, region.height));
        const stretchHeight = area && style.alignSelf === "stretch";
        let forcedHeight = specifiedHeight == null && !intrinsicSize(style.height)
          && (stretchHeight || top != null && bottom != null && !alignY && (!intrinsicBox||verticalSelf==='stretch'))
          ? Math.max(0, region.height - (top ?? 0) - (bottom ?? 0) - marginTop - marginBottom)
          : null;
        let width;
        if (area && specifiedWidth == null && style.justifySelf === "stretch") {
          width = Math.max(0, region.width - (left ?? 0) - (right ?? 0) - marginLeft - marginRight);
        } else if (specifiedWidth == null && left != null && right != null && !alignX && !intrinsicSize(style.width) && (!intrinsicBox||horizontalSelf==='stretch')) {
          // Clamp the stretched size before testing whether this fallback fits.
          width = style.minWidth === 'auto' && style.maxWidth === 'none'
            ? Math.max(0, region.width - left - right - marginLeft - marginRight)
            : resolveHorizontal(ctx, candidateBox, 0, region.width - left - right,
              false, region.width, forcedHeight).width;
          if(table)width=Math.max(width,minContentWidth(ctx,candidateBox));
        } else {
          width = resolveHorizontal(ctx, candidateBox, 0, region.width - (left ?? 0) - (right ?? 0),
            "fit-content", region.width, forcedHeight).width;
        }
        // CSS 2 §10.3.7: with both insets and width resolved, auto margins
        // absorb the remaining space. Normal-flow margin resolution above is
        // only used to size the box; its x is not the absolute position.
        if ((specifiedWidth != null || alignX || intrinsicSize(style.width)) && left != null && right != null) {
          const remaining = region.width-left-right-width-marginLeft-marginRight;
          const autoLeft=margin[3]==="auto",autoRight=margin[1]==="auto";
          if(autoLeft&&autoRight) {
            if(remaining>=0)marginLeft=marginRight=remaining/2;
            else if(style.direction==="rtl"){marginLeft=remaining;marginRight=0;}
            else {marginLeft=0;marginRight=remaining;}
          }else if(autoLeft)marginLeft=remaining;
          else if(autoRight)marginRight=remaining;
        }
        let x = left != null ? region.x + left + marginLeft
          : right != null ? region.x + region.width - right - marginRight - width
            : staticPosition.x + marginLeft;
        if(left==null && right==null && staticPosition.flexContainer)
          x+=flexStaticOffset(staticPosition,style,false,width+marginLeft+marginRight);
        if(left==null && right==null && staticPosition.inlineSize!=null && !staticPosition.inlineVertical)
          x+=selfOffset(style.justifySelf==="auto"?"start":style.justifySelf,staticPosition.inlineSize-width-marginLeft-marginRight,staticPosition.containerStyle ?? box.style,style,false);
        if (right != null && left != null && !alignX && reversedAxis(box.style, false))
          x = region.x + region.width - right - marginRight - width;
        // With both insets auto, the grid area is the static-position
        // rectangle. A definite grid line changes that rectangle even if
        // neither physical inset was specified.
        const staticGrid=box.absoluteGrid&&staticPosition===region&&!area&&containing!==block;
        if(staticGrid&&left==null&&right==null)
          x=region.x+marginLeft+selfOffset(horizontalSelf==='auto'?'start':horizontalSelf,
            region.width-width-marginLeft-marginRight,box.style,style,false);
        if(alignX&&margin[1]!=="auto"&&margin[3]!=="auto")
          x=region.x+marginLeft+absoluteAlignment(horizontalSelf,box.style,style,false,left,right,region.width,width+marginLeft+marginRight);
        if(table&&forcedHeight!=null)forcedHeight=Math.max(forcedHeight,measureBlockHeight(ctx,candidateBox,width));
        let height = forcedHeight;
        if (height == null && top == null && bottom != null) height = measureBlockHeight(ctx, candidateBox, width);
        let y = top != null ? region.y + top + marginTop
          : bottom != null ? region.y + region.height - bottom - marginBottom - height
            : staticPosition.y + marginTop;
        if(top==null && bottom==null && staticPosition.flexContainer) {
          height??=measureBlockHeight(ctx,candidateBox,width);
          y+=flexStaticOffset(staticPosition,style,true,height+marginTop+marginBottom);
        }
        if(top==null && bottom==null && staticPosition.inlineSize!=null && staticPosition.inlineVertical) {
          height??=measureBlockHeight(ctx,candidateBox,width);
          y+=selfOffset(style.justifySelf==="auto"?"start":style.justifySelf,staticPosition.inlineSize-height-marginTop-marginBottom,box.style,style,true);
        }
        if(staticGrid&&top==null&&bottom==null){
          height??=measureBlockHeight(ctx,candidateBox,width);
          y=region.y+marginTop+selfOffset(verticalSelf==='auto'?'start':verticalSelf,
            region.height-height-marginTop-marginBottom,box.style,style,true);
        }
        if(top!=null&&bottom!=null&&(alignY||margin[0]==="auto"||margin[2]==="auto")){
          height??=measureBlockHeight(ctx,candidateBox,width);
          const outer=height+marginTop+marginBottom;
          if(margin[0]==="auto"||margin[2]==="auto"){
            const free=region.height-top-bottom-outer;
            if(margin[0]==="auto")marginTop=margin[2]==="auto"?free/2:free;
            y=region.y+top+marginTop;
          }else y=region.y+marginTop+absoluteAlignment(verticalSelf,box.style,style,true,top,bottom,region.height,outer);
        }
        if (area || choices.length > 1) {
          height ??= measureBlockHeight(ctx,candidateBox,width);
          if (area && left == null && right == null) x = region.x+marginLeft+(region.width-width-marginLeft-marginRight)*area.alignment[0];
          if (area && top == null && bottom == null) y = region.y+marginTop+(region.height-height-marginTop-marginBottom)*area.alignment[1];
          if (area?.anchorCenters[0] != null && left == null && right == null && ['auto','normal','anchor-center'].includes(style.justifySelf))
            x = area.anchorCenters[0] - width / 2 + (marginLeft - marginRight) / 2;
          if (area?.anchorCenters[1] != null && top == null && bottom == null && ['auto','normal','anchor-center'].includes(style.alignSelf))
            y = area.anchorCenters[1] - height / 2 + (marginTop - marginBottom) / 2;
        }
        const candidate = {x,y,width,forcedHeight,region,candidateBox, anchorNodeId:target?.nodeId, usedInsets:anchored ? [top,right,bottom,left] : null};
        placement ??= candidate;
        if (choices.length === 1 || (x-marginLeft >= region.x && y-marginTop >= region.y &&
            x+width+marginRight <= region.x+region.width && y+height+marginBottom <= region.y+region.height)) {
          placement = candidate;
          break;
        }
      }
      const {x,y,width,forcedHeight,region,candidateBox} = placement;
      ctx.containing = region;
      const start = ctx.boxes.length;
      layoutBlock(ctx, candidateBox, x, width, y, false, forcedHeight);
      if (ctx.boxes[start]) {
        const placed = ctx.boxes[start];
        ctx.boxes[start] = {...placed, usedInsets:placement.usedInsets,
          anchorNodeId:placement.anchorNodeId, anchorContainingNodeId:style.position === "fixed" && !box.establishesFixed ? ctx.tree.root.id : box.node.id,
          positionOverflows:x < region.x || y < region.y || x + placed.width > region.x + region.width || y + placed.height > region.y + region.height};
      }
    } finally {
      ctx.containing = previousContaining;
    }
  }
}

/** CSS Sizing 4: a degenerate ratio behaves as auto; replaced boxes can prefer their natural ratio. */
function preferredAspectRatio(style, natural = null) {
  const value = style?.aspectRatio;
  if (!value || value.auto && natural != null) return natural;
  const ratio = value.numerator / value.denominator;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : natural;
}

/**
 * justify-content in a column flex container (Flexbox §8.2): `free` is the
 * height left over once the items are stacked, as with a min-height or height
 * taller than them. Each item's output moves by its share; shifts are applied
 * item by item because shiftOutput moves everything after a start index.
 */
function justifyColumn(ctx, items, style, free) {
  const justify=style?.justifyContent??"normal";
  const rtl=reversedAxis(style,true);
  const distribution=alignmentDistribution(justify,free,items.length,
    {axis:rtl?"x":"y",direction:rtl?"rtl":"ltr",flex:true,reverse:reversedOverflowAxis(style,true)});
  const autoMargins = items.reduce((sum, item) => sum + Number(item.autoTop) + Number(item.autoBottom), 0);
  if (!free) return;
  let autoOffset = 0;
  const offset = (index) => {
    if (autoMargins && free > 0) {
      autoOffset += Number(items[index].autoTop) * free / autoMargins;
      const result = autoOffset;
      autoOffset += Number(items[index].autoBottom) * free / autoMargins;
      return result;
    }
    return distribution.offset+distribution.between*index;
  };
  let applied = 0;
  items.forEach((item, index) => {
    const delta = offset(index) - applied;
    if (delta) shiftOutput(ctx, item.boxStart, item.fragmentStart, 0, delta);
    applied += delta;
  });
}

/** Moves output already produced; records are replaced, as retained ones are frozen and shared. */
function shiftOutput(ctx, boxStart, fragmentStart, dx, dy, boxEnd=ctx.boxes.length, fragmentEnd=ctx.fragments.length) {
  for (let index = boxStart; index < boxEnd; index++) {
    const record = ctx.boxes[index];
    ctx.boxes[index] = { ...record, x: record.x + dx, y: record.y + dy };
  }
  for (let index = fragmentStart; index < fragmentEnd; index++) {
    ctx.fragments[index] = shiftedFragment(ctx.fragments[index], dx, dy);
  }
}

function shiftedFragment(fragment, dx, dy) {
  if (dx === 0 && dy === 0) return fragment;
  return {
    ...fragment,
    x: fragment.x + dx,
    y: fragment.y + dy,
    baseline: fragment.baseline == null ? null : fragment.baseline + dy,
    runs: Object.freeze(fragment.runs.map((run) => Object.freeze({
      ...run,
      x: run.x + dx,
      y: run.y == null ? run.y : run.y + dy,
    }))),
    ...(fragment.anchors ? { anchors: Object.freeze(fragment.anchors.map((anchor) => Object.freeze({ ...anchor,
      x: anchor.x + dx, ...(anchor.y == null ? {} : { y: anchor.y + dy }) }))) } : {}),
  };
}

function layoutBlockContent(ctx, box, x, width, y, absorbTop = false, forcedHeight = null, clamp = null) {
  const basis = box.marginBasis ?? ctx.containing?.width ?? width;
  const padding = paddingBox(box.style, ctx.containing?.width ?? width);
  const margin = marginBox(box.style, basis);
  const style = box.style && (padding !== box.style.padding || margin !== box.style.margin)
    ? { ...box.style, padding, margin } : box.style;
  const border = borderWidths(style);
  const record = { nodeId: box.node.id, x, y, width, height: 0, style };
  ctx.boxes.push(record);
  if (box.replaced) {
    // Percentage dimensions use the containing block, not the already
    // resolved width of the replaced box. Auto SVGs fit the available slot.
    const dimensions = box.gridDimensions ?? imageDimensions(box.node, style?.width === "auto" ? width : basis, ctx.containing?.height,
      box.flexAxis==='row' ? Math.max(0,width-padding[1]-padding[3]-border[1]-border[3]) : null);
    if (box.flexAxis && forcedHeight!=null)
      dimensions.height=Math.max(0,forcedHeight-padding[0]-padding[2]-border[0]-border[2]);
    const imageX = x + border[3] + padding[3];
    const imageY = y + border[0] + padding[0];
    ctx.fragments.push(lineFragment(box.node.id, box.style, "￼", [box.node.id], [{
      nodeId: box.node.id,
      type: "image",
      text: "",
      start: 0,
      end: 1,
      style,
      x: imageX,
      y: imageY,
      width: dimensions.width,
      height: dimensions.height,
      resource: box.node.resource,
      video: box.node.tagName === "VIDEO",
      audio: box.node.tagName === "AUDIO",
      svg: box.node.svg ?? null,
    }], imageX, imageY, dimensions.width, dimensions.height));
    record.height = dimensions.height + padding[0] + padding[2] + border[0] + border[2];
    return { height: record.height, baseline: null };
  }

  const contentX = x + border[3] + padding[3];
  const contentWidth = Math.max(1, width - border[1] - border[3] - padding[1] - padding[3]);
  const contentTop = y + border[0] + padding[0];
  const firstChildBox = ctx.boxes.length;
  const firstFragment = ctx.fragments.length;
  let contentBottom = contentTop;
  // Column flex items and grid rows, aligned once the height is known.
  let columnItems = null, flexPlacement = null;
  let gridResult = null;
  let baseline = null;
  const toContentHeight = (value) => style.boxSizing === "border-box"
    ? Math.max(0, value - border[0] - border[2] - padding[0] - padding[2])
    : value;
  // A percentage height (and min/max) resolves against the containing block
  // only when that height is definite (CSS 2 §10.5); otherwise it is auto.
  const containingHeight = ctx.containing?.height;
  const resolveHeight = (value) => {
    if (value === "stretch" && Number.isFinite(containingHeight)) {
      const edges = style.boxSizing === "border-box" ? 0 : border[0]+border[2]+padding[0]+padding[2];
      return Math.max(0, containingHeight - numberOrZero(margin[0]) - numberOrZero(margin[2]) - edges);
    }
    return numberOrNull(resolveLength(value, containingHeight ?? NaN));
  };
  const specifiedHeight = resolveHeight(style?.height);
  const ratio = preferredAspectRatio(style);
  // The transferred height uses the box selected by box-sizing. It is
  // definite for descendants (including percentage heights and grid tracks).
  let ratioHeight = specifiedHeight == null && forcedHeight == null && ratio != null
    ? style.boxSizing === "border-box" ? toContentHeight(width / ratio) : contentWidth / ratio
    : null;
  const minHeight = resolveHeight(style?.minHeight);
  const maxHeight = style?.maxHeight === "none" ? null : resolveHeight(style?.maxHeight);
  if (ratioHeight != null) {
    if (maxHeight != null) ratioHeight = Math.min(ratioHeight, toContentHeight(maxHeight));
    if (minHeight != null) ratioHeight = Math.max(ratioHeight, toContentHeight(minHeight));
  }
  const previousContaining = ctx.containing;
  ctx.containing = {
    width: contentWidth,
    height: forcedHeight != null
      ? Math.max(0, forcedHeight - border[0] - border[2] - padding[0] - padding[2])
      : specifiedHeight != null ? toContentHeight(specifiedHeight) : ratioHeight,
  };

  // A definite gap basis is the final constrained content height. A min/max
  // constraint alone does not make an auto-height flex box definite. A forced
  // flex/grid item height already comes from its parent's sizing algorithm.
  const gapHeight = ctx.containing.height == null || forcedHeight != null
    ? ctx.containing.height
    : Math.max(minHeight == null ? 0 : toContentHeight(minHeight),
      Math.min(maxHeight == null ? Infinity : toContentHeight(maxHeight), ctx.containing.height));
  if (box.math) {
    const result = layoutMath(mathPaintApi(ctx, lineFragment, resolveLength), box, contentX, contentWidth, contentTop);
    contentBottom = result.bottom;
    baseline = result.baseline;
  } else if (box.table) {
    const result = layoutTable(ctx, box, contentX, contentWidth, contentTop);
    contentBottom = result.bottom;
    baseline = result.baseline;
  } else if (box.grid) {
    gridResult = layoutGrid(ctx, box, contentX, contentWidth, contentTop, gapHeight,
      minHeight == null ? 0 : toContentHeight(minHeight), maxHeight == null ? Infinity : toContentHeight(maxHeight));
    record.gridColumns = gridResult.vertical?gridResult.rows:gridResult.columns;
    record.gridRows = gridResult.vertical?gridResult.columns:gridResult.rows;
    if (gridResult.readingPositions) record.readingPositions = gridResult.readingPositions;
    contentBottom = gridResult.bottom;
    baseline = gridResult.baseline;
  } else if (box.flex === "row") {
    const result = layoutFlexRow(ctx, box, contentX, contentWidth, contentTop, gapHeight,
      minHeight == null ? 0 : toContentHeight(minHeight), maxHeight == null ? Infinity : toContentHeight(maxHeight));
    contentBottom = result.bottom;
    baseline = result.baseline;
    flexPlacement = result.lines;
  } else if (box.flex === "column") {
    const result = layoutFlexColumn(ctx, box, contentX, contentWidth, contentTop, gapHeight,
      minHeight == null ? 0 : toContentHeight(minHeight), maxHeight == null ? Infinity : toContentHeight(maxHeight));
    contentBottom = result.bottom;
    baseline = result.baseline;
    columnItems = result.items;
    flexPlacement = result.lines ?? [columnItems];
  } else if (verticalTextBox(box)) {
    const inlineSize = gapHeight ?? autoVerticalInlineSize(ctx, box.children[0], containingHeight);
    layoutVerticalText(ctx, box.children[0], contentX, contentTop, contentWidth, inlineSize);
    contentBottom = contentTop + inlineSize;
  } else {
    let blockOffset = 0;
    let cursor = contentTop;
    let pending = null;
    let firstInFlow = true;
    if (style?.webkitLineClamp && style.webkitBoxOrient === "vertical" &&
        (style.display === "-webkit-box" || style.display === "-webkit-inline-box")) {
      clamp = {remaining:style.webkitLineClamp};
    }
    box.children.forEach((child) => {
      if (clamp?.remaining === 0) return;
      if (child.kind === "placeholder") {
        const vertical=style?.writingMode?.startsWith('vertical');
        setStaticPosition(ctx,child.box,{x:contentX,y:cursor+strutValue(pending??ZERO_STRUT),
          inlineSize:vertical?ctx.containing.height:contentWidth,inlineVertical:vertical});
        return;
      }
      if (child.kind === "anchors") {
        const at = cursor + strutValue(pending ?? ZERO_STRUT);
        ctx.fragments.push(lineFragment(box.node.id, box.style, "", [], [], contentX, at, 0, 0, at,
          child.nodes.map((inline) => ({ nodeId: inline.id, x: contentX }))));
        return;
      }
      const first = firstInFlow;
      firstInFlow = false;
      if (child.kind === "ifc") {
        cursor += strutValue(pending ?? ZERO_STRUT);
        pending = ZERO_STRUT;
        const result = layoutInline(ctx, child, contentX, contentWidth, cursor, clamp);
        cursor = result.bottom;
        baseline = result.baseline ?? baseline;
        return;
      }
      const combined = first && absorbTop
        ? ZERO_STRUT
        : combineStruts(pending ?? ZERO_STRUT, topStrut(ctx, child, contentWidth));
      const childY = cursor + strutValue(combined);
      // In block flow a positional justify-self makes the automatic inline
      // size fit-content. Auto margins consume free space before alignment.
      const vertical = style?.writingMode?.startsWith('vertical') || style?.writingMode?.startsWith('sideways');
      if (!box.bfc) {
        child = stretchBox(child, vertical ? contentWidth : null, vertical ? null : ctx.containing.height,
          contentWidth, padding, border);
      }
      const align = child.style?.justifySelf === "auto" ? style?.justifyItems : child.style?.justifySelf;
      const positional = positionalSelf(align);
      // In orthogonal flow an auto physical width is the child's block
      // size, which comes from its content rather than the available width.
      const orthogonal = !vertical && child.style?.writingMode?.startsWith("vertical");
      const shrink = positional && !vertical || orthogonal ? "fit-content" : Boolean(child.table);
      const placed = resolveHorizontal(ctx, child, contentX, contentWidth, shrink);
      if (vertical) {
        const fromRight = style.writingMode.endsWith('-rl');
        const childX = fromRight ? contentX + contentWidth - blockOffset - placed.marginRight - placed.width
          : contentX + blockOffset + placed.marginLeft;
        const available = ctx.containing.height;
        const margin = marginBox(child.style, contentWidth);
        let y = contentTop + numberOrZero(margin[0]);
        let height = null;
        if (available != null) {
          const room = available - numberOrZero(margin[0]) - numberOrZero(margin[2]);
          const autoStart = margin[0] === "auto", autoEnd = margin[2] === "auto";
          if (!positional && child.style?.height === "auto" && !child.replaced && !child.table)
            height = Math.max(0, room);
          if (autoStart || autoEnd || positional || style.direction === "rtl") {
            const free = room - (height ?? measureBlockHeight(ctx, child, placed.width));
            if (autoStart || autoEnd) {
              if (autoStart) y += Math.max(0, free) / (autoEnd ? 2 : 1);
            } else y += selfOffset(align ?? "normal", free, style, child.style, true);
          }
        }
        const result = layoutBlock(ctx, child, childX, placed.width, y, false, height);
        blockOffset += placed.width + placed.marginLeft + placed.marginRight;
        cursor = Math.max(cursor, y + result.height + numberOrZero(margin[2]));
        return;
      }
      if (positional && child.style.margin?.[1] !== "auto" && child.style.margin?.[3] !== "auto") {
        placed.x += selfOffset(align, contentWidth - placed.width - placed.marginLeft - placed.marginRight,
          style, child.style, false);
      } else if (align === "normal" && (style?.textAlign === "-webkit-center" || style?.textAlign === "-webkit-right")) {
        const remaining = Math.max(0, contentWidth - placed.width - placed.marginLeft - placed.marginRight);
        placed.x += textAlignmentOffset(style.textAlign, remaining);
      } else if (style?.direction === "rtl") {
        // CSS 2 §10.3.3 resolves an over-constrained width against the
        // containing block's inline-start edge, including negative space.
        placed.x = contentX + contentWidth - placed.marginRight - placed.width;
      }
      const result = layoutBlock(ctx, child, placed.x, placed.width, childY, collapsesThroughTop(child), null, false,
        child.bfc ? null : clamp);
      if (result.height === 0 && selfCollapsing(child)) {
        // Empty blocks do not separate adjoining margins (CSS 2 §8.3.1).
        if (first && absorbTop) {
          // Both margins and the next sibling's top already participated
          // in the parent's collapsed top strut.
          firstInFlow = true;
        } else pending = combineStruts(combined, bottomStrut(ctx, child, contentWidth));
      } else {
        cursor = childY + result.height;
        pending = bottomStrut(ctx, child, contentWidth);
      }
      baseline = result.baseline ?? baseline;
    });
    contentBottom = collapsesThroughBottom(box) ? cursor : cursor + strutValue(pending ?? ZERO_STRUT);
  }

  ctx.containing = previousContaining;
  // The in-flow end includes the final child's collapsed margin. Its
  // border box alone cannot describe a scrolling block's full extent.
  if (style?.overflowScrollY && contentBottom > contentTop) {
    record.scrollContentHeight = contentBottom - contentTop + padding[0] + padding[2];
  }
  const naturalHeight = sizeOverride(box, false) ?? Math.max(0, contentBottom - contentTop);
  let contentHeight = naturalHeight;
  if (specifiedHeight != null) contentHeight = toContentHeight(specifiedHeight);
  else if (ratioHeight != null) contentHeight = style.minHeight === "auto" && style.overflowY === "visible"
    ? Math.max(contentHeight, ratioHeight) : ratioHeight;
  // For a normal block the min- and max-content block sizes coincide. Read
  // the natural extent before clamping an explicitly specified height.
  if (maxHeight != null) contentHeight = Math.min(contentHeight, toContentHeight(maxHeight));
  else if (intrinsicSize(style?.maxHeight)) contentHeight = Math.min(contentHeight,naturalHeight);
  if (minHeight != null) contentHeight = Math.max(contentHeight, toContentHeight(minHeight));
  else if (intrinsicSize(style?.minHeight)) contentHeight = Math.max(contentHeight,naturalHeight);
  if (forcedHeight != null) contentHeight = Math.max(0, forcedHeight - padding[0] - padding[2] - border[0] - border[2]);
  if (box.flexPlaceholders) {
    for (const child of box.flexPlaceholders) setStaticPosition(ctx,child,{
      x:contentX,y:contentTop,width:contentWidth,height:contentHeight,flexContainer:style,
    });
  }
  if (columnItems?.length) {
    baseline=positionColumn(ctx,columnItems,style,contentTop,contentHeight,contentBottom,baseline);
    alignColumnBaselines(ctx,columnItems,style,contentX,contentWidth);
  }
  if (flexPlacement && (box.item || style.display === "inline-flex")) {
    record.flexBaselines=flexContainerBaselines(ctx,record,flexPlacement,box.flex==="row");
    if (!style.writingMode?.startsWith("vertical") && record.flexBaselines[0]!=null)
      baseline=record.y+record.flexBaselines[0];
  }
  if (gridResult) {
    const free=contentHeight-gridResult.contentsHeight;
    if(free||gridResult.hasBaselines){
      const alignment=gridResult.vertical?style.justifyContent:style.alignContent;
      const distribution=alignmentDistribution(alignment,free,gridResult.rowCount,
        gridResult.reverseY?{axis:'x',direction:'rtl'}:{axis:'y'});
      alignGridContent(ctx,gridResult,distribution);
      if(baseline!=null&&gridResult.baselinePlacement)baseline+=gridResult.baselinePlacement.dy??0;
      if(box.absoluteGrid){
        const rows=box.absoluteGrid.rows;
        if(gridResult.reverseY)rows.origin+=distribution.offset+distribution.between*Math.max(0,gridResult.rowCount-1);
        else rows.offset=distribution.offset;
        rows.between=distribution.between;
      }
    }
    if (gridResult.placements.length && (box.item || style.display === "inline-grid")) {
      record.gridBaselines = gridContainerBaselines(ctx,gridResult,record);
      if (!gridResult.vertical && record.gridBaselines[0] != null) baseline = record.y + record.gridBaselines[0];
    }
  }
  record.height = forcedHeight ?? contentHeight + padding[0] + padding[2] + border[0] + border[2];
  // The assigned cell height includes any space reserved by its own CSS
  // height. Align the in-flow content against that space before caching.
  if (forcedHeight != null && box.node.type === "table-cell" &&
      (style.verticalAlign === "middle" || style.verticalAlign === "bottom")) {
    const free = contentHeight - Math.max(0, contentBottom - contentTop);
    if (free > 0) shiftOutput(ctx, firstChildBox, firstFragment, 0, style.verticalAlign === "middle" ? free / 2 : free);
  }
  // Summary's disclosure marker participates in its inline content.
  const summaryMarker = box.node.tagName === "SUMMARY" && ["disclosure-open", "disclosure-closed"].includes(style?.listStyleType);
  if (style?.display === "list-item" && !summaryMarker) placeListMarker(ctx, box, contentX, contentTop, contentWidth, firstFragment);
  return { height: record.height, baseline };
}

/**
 * Outside list markers (CSS Lists 3): the marker's inline end touches the
 * principal box's content edge, on the baseline of the item's first line.
 */
function placeListMarker(ctx, box, contentX, contentTop, contentWidth, firstFragment) {
  const style = box.node.marker ?? box.style;
  const text = typeof box.node.marker?.content === 'string' ? box.node.marker.content
    : markerText(box.style.listStyleType, box.node.ordinal ?? listOrdinal(box.node), box.style.direction);
  if (!text) return;
  const width = ctx.measure(text, style);
  const metrics = textMetrics(ctx, style);
  const firstLine = ctx.fragments.slice(firstFragment).find((fragment) => fragment.baseline != null);
  const baseline = firstLine?.baseline ?? contentTop + metrics.ascent;
  const x = box.style.direction === 'rtl' ? contentX + contentWidth : contentX - width;
  ctx.fragments.push(lineFragment(box.node.id, style, text, [box.node.id], [{
    nodeId: box.node.id,
    type: "marker",
    text,
    start: 0,
    end: text.length,
    style,
    x,
    y: baseline - metrics.contentAscent,
    width,
    height: null,
  }], x, baseline - metrics.ascent, width, metrics.ascent + metrics.descent, baseline));
}

function listOrdinal(node) {
  const element = node.domNode;
  const list = element?.parentElement;
  let ordinal = list?.tagName === "OL" && Number.isInteger(Number(list.getAttribute("start")))
    && list.hasAttribute("start") ? Number(list.getAttribute("start")) : 1;
  for (let sibling = element?.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
    if (sibling.tagName === "LI") ordinal++;
  }
  const value = Number(element?.getAttribute?.("value"));
  return element?.hasAttribute?.("value") && Number.isInteger(value) ? value : ordinal;
}

function markerText(type, ordinal, direction) {
  if (!builtinCounterStyles.has(type) || type === "none") return "";
  const symbol = symbolicCounterStyles.has(type), label = formatCounter(type, ordinal);
  return direction === "rtl" ? (symbol ? " " : " .") + label : label + (symbol ? " " : ". ");
}

// ---------------------------------------------------------------------------
// Flex layout (CSS Flexbox §9)

function positionColumn(ctx,items,style,top,height,bottom,baseline) {
  justifyColumn(ctx,items,style,height-(bottom-top));
  if(reversedOverflowAxis(style,true)) {
    for(const [index,item] of items.entries()){
      const record=ctx.boxes[item.boxStart];
      const position=item.mainY+record.y-item.initialY;
      const delta=2*top+height-2*position-item.mainHeight;
      if(index===0&&baseline!=null)baseline+=delta;
      const next=items[index+1];
      shiftOutput(ctx,item.boxStart,item.fragmentStart,0,delta,
        next?.boxStart??ctx.boxes.length,next?.fragmentStart??ctx.fragments.length);
    }
  }
  return baseline;
}

function alignColumnBaselines(ctx,items,style,x,width) {
  let groups;
  for(const item of items){
    if(!flexBaselineAlignment(style,item.box.style))continue;
    const margin=item.box.style?.margin;
    if(margin?.[1]==="auto"||margin?.[3]==="auto")continue;
    shareFlexBaseline(groups??=[],ctx,item,style,"x",item.horizontal.marginLeft,item.horizontal.marginRight);
  }
  if(groups)for(const item of items){
    if(!item.shared)continue;
    const dx=x+flexBaselinePosition(item.shared,width)-item.horizontal.x;
    if(dx)shiftOutput(ctx,item.boxStart,item.fragmentStart,dx,0,item.boxEnd,item.fragmentEnd);
  }
}

function horizontalFlexGap(style,basis) {
  const gap=style?.writingMode?.startsWith("vertical")?style?.rowGap:style?.columnGap;
  return usedGap(gap??style?.gap??0,basis);
}
function verticalFlexGap(style,basis) {
  const gap=style?.writingMode?.startsWith("vertical")?style?.columnGap:style?.rowGap;
  return usedGap(gap??style?.gap??0,basis);
}

function layoutFlexColumn(ctx, box, x, width, y, gapHeight, minHeight, maxHeight) {
  const style = box.style;
  const reverse=reversedOverflowAxis(style,true);
  const margins=child=>{const m=marginBox(child.style,width);return reverse?[m[2],m[1],m[0],m[3]]:m;};
  const definiteHeight = ctx.containing?.height;
  const gap = verticalFlexGap(style,gapHeight);
  // Most column containers have auto height. Without a main-axis constraint
  // or definite basis there is no flexible free space to distribute, so a
  // single layout pass suffices even for deeply nested application shells.
  const wrapping=wrapsFlex(style);
  const unconstrained = !wrapping && definiteHeight == null && minHeight === 0 && maxHeight === Infinity
    && box.children.every(child => numberOrNull(resolveLength(child.style?.flexBasis, NaN)) == null);
  if (unconstrained) {
    let cursor = y;
    let baseline = null;
    const items = [];
    for (const [index, child] of box.children.entries()) {
      if (index) cursor += gap;
      const horizontal = columnHorizontal(ctx, child, style, x, width);
      const margin = margins(child);
      items.push({box:child,horizontal,boxStart:ctx.boxes.length,fragmentStart:ctx.fragments.length,
        autoTop:margin[0] === "auto",autoBottom:margin[2] === "auto"});
      const result = layoutBlock(ctx, child, horizontal.x, horizontal.width, cursor + numberOrZero(margin[0]));
      Object.assign(items.at(-1),{mainY:cursor+numberOrZero(margin[0]),mainHeight:result.height,
        initialY:ctx.boxes[items.at(-1).boxStart].y,boxEnd:ctx.boxes.length,fragmentEnd:ctx.fragments.length});
      cursor += numberOrZero(margin[0]) + result.height + numberOrZero(margin[2]);
      baseline ??= result.baseline;
    }
    return {bottom:cursor,baseline,items};
  }
  const items = box.children.map(child => {
    const childStyle = child.style;
    const horizontal = wrapping ? resolveHorizontal(ctx,child,x,width,true)
      : columnHorizontal(ctx, child, style, x, width);
    const margin = margins(child);
    const padding = paddingBox(childStyle, width);
    const border = borderWidths(childStyle);
    const extra = padding[0] + padding[2] + border[0] + border[2];
    const contentBox = value => Math.max(0, childStyle?.boxSizing === "border-box" ? value - extra : value);
    const resolve = value => value === "stretch" && definiteHeight != null
      ? stretchSize(definiteHeight, margin[0], margin[2], extra, childStyle.boxSizing === "border-box")
      : numberOrNull(resolveLength(value, definiteHeight ?? NaN));
    const naturalHeight = measureBlockHeight(ctx, child, horizontal.width);
    const content = Math.max(0, naturalHeight - extra);
    const specified = resolve(childStyle?.height);
    const basis = childStyle?.flexBasis ?? "auto";
    const definiteBasis = resolve(basis);
    const base = definiteBasis != null ? contentBox(definiteBasis)
      : basis === "auto" && specified != null ? contentBox(specified) : content;
    const minSize = resolve(childStyle?.minHeight);
    // The automatic minimum is content-based except for scrollable items.
    const scrollable = ["auto", "scroll", "hidden"].includes(childStyle?.overflowScrollY);
    let min = minSize != null ? contentBox(minSize) : scrollable || childStyle?.minHeight === "stretch" ? 0
      : Math.min(content, specified == null ? Infinity : contentBox(specified));
    const maxSize = resolve(childStyle?.maxHeight);
    const max = maxSize == null ? Infinity : contentBox(maxSize);
    min = Math.min(min, max);
    return { box:child, horizontal, extra, base, min, max, naturalHeight,
      definite:definiteHeight != null || definiteBasis != null,
      hypothetical:Math.min(max, Math.max(min, base)), grow:childStyle?.flexGrow ?? 0, shrink:childStyle?.flexShrink ?? 1,
      // The shared main-axis solver names these left/right; columns use top/bottom.
      marginLeft:numberOrZero(margin[0]), marginRight:numberOrZero(margin[2]),
      autoTop:margin[0] === "auto", autoBottom:margin[2] === "auto" };
  });
  const natural=line=>gap*Math.max(0,line.length-1)+line.reduce((sum,item)=>
    sum+item.hypothetical+item.extra+item.marginLeft+item.marginRight,0);
  const limit=Math.max(minHeight, Math.min(maxHeight, definiteHeight ?? Infinity));
  if(!wrapping)return layoutColumnItems(ctx,items,y,Math.max(minHeight,Math.min(limit,definiteHeight??natural(items))),gap);

  const lines=flexLines(items,style,limit,gap);
  const sizes=lines.map(line=>line.reduce((max,{horizontal:h})=>
    Math.max(max,h.width+h.marginLeft+h.marginRight),0));
  const columnGap=horizontalFlexGap(style,width);
  const positions=flexLinePositions(sizes,style,width,columnGap,'x');
  let available=definiteHeight==null ? minHeight : limit;
  if(definiteHeight==null) for(const line of lines)available=Math.max(available,Math.min(limit,natural(line)));
  let baseline=null;
  // Align one column before starting another. The shift ranges then
  // include only that line's descendants, even in column-reverse.
  for(const [index,line] of lines.entries()){
    const {start,size,reverse:crossReverse}=positions[index];
    for(const item of line)
      item.horizontal=columnHorizontal(ctx,item.box,style,x+start,size,width,crossReverse);
    const result=layoutColumnItems(ctx,line,y,available,gap);
    const first=positionColumn(ctx,line,style,y,available,result.bottom,result.baseline);
    alignColumnBaselines(ctx,line,style,x+start,size);
    baseline??=first;
  }
  return {bottom:y+available,baseline,lines};
}

function layoutColumnItems(ctx,items,y,available,gap) {
  resolveFlexibleLengths(items, available - gap*Math.max(0,items.length-1));
  let cursor = y;
  let baseline = null;
  for (const [index, item] of items.entries()) {
    if (index) cursor += gap;
    item.boxStart = ctx.boxes.length;
    item.fragmentStart = ctx.fragments.length;
    const targetHeight = item.target + item.extra;
    const forcedHeight = item.definite || Math.abs(targetHeight - item.naturalHeight) > 1e-9 ? targetHeight : null;
    const result = layoutBlock(ctx, item.box, item.horizontal.x, item.horizontal.width,
      cursor + item.marginLeft, false, forcedHeight);
    Object.assign(item,{mainY:cursor+item.marginLeft,mainHeight:result.height,initialY:ctx.boxes[item.boxStart].y,
      boxEnd:ctx.boxes.length,fragmentEnd:ctx.fragments.length});
    cursor += item.marginLeft + result.height + item.marginRight;
    baseline ??= result.baseline;
  }
  return { bottom:cursor, baseline, items };
}

function columnHorizontal(ctx, child, style, x, width, basis=width, reverse=reversedAxis(style,false)) {
  const alignment = ["auto", undefined].includes(child.style?.alignSelf)
    ? style?.alignItems ?? "normal" : child.style.alignSelf;
  const options={axis:"x",self:true,direction:reversedAxis(style,false)?"rtl":"ltr",
    selfDirection:reversedAxis(child.style,false)?"rtl":"ltr",flex:true,reverse};
  const margin = child.style?.margin ?? ZERO_BOX;
  const shrink = margin[1]==="auto"||margin[3]==="auto"||!["normal", "stretch"].includes(usedAlignment(alignment,options));
  const horizontal = resolveHorizontal(ctx, child, x, width, shrink,basis);
  if (margin[1] !== "auto" && margin[3] !== "auto") {
    const free = width - horizontal.width - horizontal.marginLeft - horizontal.marginRight;
    const offset=alignmentOffset(alignment,free,options);
    horizontal.x += reverse ? free-offset : offset;
  }
  return horizontal;
}

function layoutFlexRow(ctx, box, x, width, y, constrainedHeight, minHeight, maxHeight) {
  const style = box.style;
  const columnGap = horizontalFlexGap(style,width);
  const rowGap = verticalFlexGap(style,constrainedHeight);
  const reverse=reversedOverflowAxis(style,false);
  const items = box.children.map((child) => {
    const item=flexItem(ctx,child,width);
    if(reverse) {
      [item.marginLeft,item.marginRight]=[item.marginRight,item.marginLeft];
      [item.autoLeft,item.autoRight]=[item.autoRight,item.autoLeft];
    }
    return item;
  });

  const lines=flexLines(items,style,width,columnGap);
  const wrapping=wrapsFlex(style);
  // Unlike nowrap, a wrapping container with only one actual line must
  // still honor align-content. Resolve all line cross sizes before placement.
  const sizes=lines.map(lineItems=>{
    const gaps=columnGap*(lineItems.length-1);
    resolveFlexibleLengths(lineItems, width - gaps, !box.shrinkToFit);
    const definiteCrossSize = !wrapping ? constrainedHeight : null;
    let measured=0,groups;
    for (const item of lineItems) {
      item.target += item.extra;
      if (definiteCrossSize != null && !item.autoCross) {
        const self = item.box.style?.alignSelf;
        const alignment = self === "auto" || self === undefined ? style?.alignItems : self;
        if (alignment === "start" || alignment === "flow-start" || alignment === "self-start") {
          item.height = null;
          continue;
        }
      }
      if(!item.autoCross&&flexBaselineAlignment(style,item.box.style)){
        item.boxStart=ctx.boxes.length;
        item.fragmentStart=ctx.fragments.length;
        item.height=layoutBlock(ctx,item.box,0,item.target,0).height;
        item.fragmentEnd=ctx.fragments.length;
        shareFlexBaseline(groups??=[],ctx,item,style,"y",item.marginTop,item.marginBottom);
        ctx.boxes.length=item.boxStart;
        ctx.fragments.length=item.fragmentStart;
      }else item.height = measureBlockHeight(ctx, item.box, item.target);
      measured=Math.max(measured,item.height+item.marginTop+item.marginBottom);
    }
    if(groups)for(const group of groups)if(group)measured=Math.max(measured,group.ascent+group.descent);
    // Clamp the single flex line before aligning its items. An auto height
    // remains indefinite for percentage gaps and descendants.
    return definiteCrossSize ?? (wrapping ? measured : Math.max(minHeight, Math.min(maxHeight, measured)));
  });
  const positions=wrapping ? flexLinePositions(sizes,style,constrainedHeight,rowGap,'y') : null;
  let bottom=y, baseline=null;
  lines.forEach((lineItems,lineIndex)=>{
    const line=positions?.[lineIndex];
    const cursor=y+(line?.start??0),crossSize=line?.size??sizes[lineIndex];
    const gaps=columnGap*(lineItems.length-1);

    // Main axis: auto margins absorb free space first, then justify-content.
    let free = width - gaps - lineItems.reduce((sum, item) => sum + item.target + item.marginLeft + item.marginRight, 0);
    const autoMargins = lineItems.reduce((sum, item) => sum + Number(item.autoLeft) + Number(item.autoRight), 0);
    const autoShare = autoMargins && free > 0 ? free / autoMargins : 0;
    if (autoMargins && free > 0) free = 0;
    const {offset,between}=alignmentDistribution(style?.justifyContent??"normal",free,lineItems.length,
      {axis:"x",direction:reversedAxis(style,false)?"rtl":"ltr",flex:true,reverse});

    let mainX = x + offset;
    for (const item of lineItems) {
      mainX += item.marginLeft + (item.autoLeft ? autoShare : 0);
      // The initial measurement used the container's cross size. A wider
      // sibling or align-content can change the actual line cross size.
      if (line && item.box.style) {
        const child = stretchBox(item.box, null, crossSize, width);
        if (child !== item.box) {
          item.box = child;
          item.height = measureBlockHeight(ctx, child, item.target);
        }
      }
      if (between>0 && style.justifyContent==='space-between' && item===lineItems.at(-1))
        mainX=x+width-item.target-item.marginRight;
      let itemY = cursor + item.marginTop;
      let forcedHeight = null;
      if (item.height !== null) {
        const alignment = ["auto", undefined].includes(item.box.style?.alignSelf)
          ? style?.alignItems ?? "normal"
          : item.box.style.alignSelf;
        const outerHeight = item.height + item.marginTop + item.marginBottom;
        const used=usedAlignment(alignment,{axis:"y",self:true,free:crossSize-outerHeight});
        if(item.shared) {
          itemY=cursor+flexBaselinePosition(item.shared,crossSize);
        } else if (item.autoCross) {
          // Auto cross margins absorb the free cross space (§8.1).
          const margin = item.box.style.margin;
          const free = Math.max(0, crossSize - outerHeight);
          const autos = Number(margin[0] === "auto") + Number(margin[2] === "auto");
          if (margin[0] === "auto") itemY += free / autos;
        } else if ((used==='normal'||used==='stretch') && (item.box.style?.height??'auto')==='auto') {
          forcedHeight=stretchedItemHeight(item,crossSize,ctx.containing?.height,width);
          if(line?.reverse)itemY+=crossSize-forcedHeight-item.marginTop-item.marginBottom;
        } else {
          const space=crossSize-outerHeight;
          const offset=alignmentOffset(alignment,space,{axis:"y",self:true,flex:true,reverse:line?.reverse});
          itemY+=line?.reverse?space-offset:offset;
        }
      }
      const itemX=reverse?x+width-(mainX-x)-item.target:mainX;
      item.boxStart=ctx.boxes.length;
      item.fragmentStart=ctx.fragments.length;
      const result = layoutBlock(ctx, item.box, itemX, item.target, itemY, false, forcedHeight);
      item.fragmentEnd=ctx.fragments.length;
      // A first flex item without a text baseline contributes its border-box
      // bottom, including its cross-axis alignment inside the flex line.
      baseline ??= result.baseline ?? itemY + result.height;
      mainX += item.target + item.marginRight + (item.autoRight ? autoShare : 0) + columnGap + between;
    }
    bottom=Math.max(bottom,cursor+crossSize);
  });
  return {bottom,baseline,lines};
}

function stretchedItemHeight(item,crossSize,basis,containerWidth) {
  // The automatic minimum is content-based on the main axis only. On
  // the cross axis the padding/border and explicit constraints are floors.
  const style=item.box.style;
  const target=crossSize-item.marginTop-item.marginBottom;
  if(!style)return Math.max(0,target);
  const padding=paddingBox(style,containerWidth),border=borderWidths(style);
  const edges=padding[0]+padding[2]+border[0]+border[2];
  const extra=style.boxSizing==='border-box'?0:edges;
  const min=numberOrNull(resolveLength(style.minHeight,basis??NaN))??0;
  const max=numberOrNull(resolveLength(style.maxHeight,basis??NaN))??Infinity;
  return Math.max(edges,min+extra,Math.min(max+extra,target));
}

// Intrinsic sizing uses computed overflow, independently of the private
// horizontal scroll offset of a clipped single-line editor.
function scrollableInlineOverflow(style) {
  return style.overflowScrollX && style.overflowValueX !== "clip";
}

function flexItem(ctx, box, containerWidth) {
  // Sizes below are content-box sizes, as in Blink's FlexItem
  // (base_content_size, hypothetical_content_size); `extra` is padding+border.
  const style = box.style;
  const padding = paddingBox(style, containerWidth);
  const extra = padding[1] + padding[3] + borderWidths(style)[1] + borderWidths(style)[3];
  const contentBox = (value) => Math.max(0, style?.boxSizing === "border-box" ? value - extra : value);
  const margin = marginBox(style, containerWidth);
  box.marginBasis = containerWidth;
  const resolve = value => value === "stretch"
    ? stretchSize(containerWidth, margin[1], margin[3], extra, style.boxSizing === "border-box")
    : numberOrNull(resolveLength(value, containerWidth));
  const specifiedWidth = resolve(style?.width);
  const basis = style?.flexBasis ?? "auto";
  const definiteBasis = resolve(basis);
  let base;
  if (definiteBasis != null) base = contentBox(definiteBasis);
  else if (basis === 'min-content') base = Math.max(0,minContentWidth(ctx,box,true)-extra);
  else if (basis === 'max-content' || basis === 'content') base = Math.max(0,maxContentWidth(ctx,box,true)-extra);
  else if (basis === 'fit-content' || basis?.unit === 'fit-content') {
    const limit=basis==='fit-content'?containerWidth-numberOrZero(margin[1])-numberOrZero(margin[3])-extra:
      contentBox(resolveLength(basis.limit,containerWidth));
    base=Math.max(0,minContentWidth(ctx,box,true)-extra,Math.min(limit,maxContentWidth(ctx,box,true)-extra));
  }
  else if (basis === "auto" && specifiedWidth != null) base = contentBox(specifiedWidth);
  else base = Math.max(0, maxContentWidth(ctx, box) - extra);

  const minWidth = resolve(style?.minWidth);
  // Flexbox §4.5: scrollable overflow (including hidden) has a zero
  // automatic minimum. Clip still uses the content size suggestion.
  // Check the computed axis before measuring a possibly very wide subtree.
  let min = minWidth != null
    ? contentBox(minWidth)
    : style?.minWidth === "auto" && scrollableInlineOverflow(style) ? 0
    : Math.min(Math.max(0, minContentWidth(ctx, box) - extra),
      specifiedWidth != null ? contentBox(specifiedWidth) : Infinity);
  const maxWidth = resolve(style?.maxWidth);
  const max = maxWidth != null ? contentBox(maxWidth) : Infinity;
  min = Math.min(min, max);
  return {
    box,
    extra,
    grow: style?.flexGrow ?? 0,
    shrink: style?.flexShrink ?? 1,
    base,
    min,
    max,
    hypothetical: Math.min(max, Math.max(min, base)),
    marginLeft: numberOrZero(margin[3]),
    marginRight: numberOrZero(margin[1]),
    marginTop: numberOrZero(margin[0]),
    marginBottom: numberOrZero(margin[2]),
    autoLeft: margin[3] === "auto",
    autoRight: margin[1] === "auto",
    autoCross: margin[0] === "auto" || margin[2] === "auto",
  };
}

/**
 * CSS Flexbox §9.7, following Blink's LineFlexer (line_flexer.cc): decide grow
 * vs. shrink once, freeze inflexible items, then repeatedly distribute free
 * space and freeze min/max violators. `available` excludes gaps; sizes are
 * content-box. Growing requires a definite main size (TermDOM layoutsolver).
 */
function resolveFlexibleLengths(items, available, definite = true) {
  const outer = (item, size) => size + item.extra + item.marginLeft + item.marginRight;
  const growing = items.reduce((sum, item) => sum + outer(item, item.hypothetical), 0) < available;
  for (const item of items) {
    item.target = item.hypothetical;
    const factor = growing ? item.grow : item.shrink;
    item.frozen = factor === 0 || (growing && !definite)
      || (growing ? item.base > item.hypothetical : item.base < item.hypothetical);
  }
  const freeSpace = () => available
    - items.reduce((sum, item) => sum + outer(item, item.frozen ? item.target : item.base), 0);
  const initialFree = freeSpace();

  for (let iteration = 0; iteration <= items.length; iteration++) {
    const unfrozen = items.filter((item) => !item.frozen);
    if (!unfrozen.length) break;
    for (const item of unfrozen) item.target = item.hypothetical;
    let free = freeSpace();
    const factors = unfrozen.reduce((sum, item) => sum + (growing ? item.grow : item.shrink), 0);
    if (factors > 0 && factors < 1 && Math.abs(initialFree * factors) < Math.abs(free)) free = initialFree * factors;
    // No free space in the flexing direction: items keep their hypothetical sizes.
    if (growing ? free <= 0 : free >= 0) break;
    const scaledShrink = unfrozen.reduce((sum, item) => sum + item.shrink * item.base, 0);
    let violation = 0;
    for (const item of unfrozen) {
      const size = growing
        ? item.base + free * item.grow / factors
        : item.base + (scaledShrink > 0 ? free * item.shrink * item.base / scaledShrink : 0);
      const clamped = Math.max(0, Math.min(item.max, Math.max(item.min, size)));
      item.violation = clamped - size;
      item.target = clamped;
      violation += item.violation;
    }
    if (Math.abs(violation) < 1e-9) break;
    for (const item of unfrozen) {
      if (violation > 0 ? item.violation > 0 : item.violation < 0) item.frozen = true;
    }
  }
}

// ---------------------------------------------------------------------------
// Grid layout (CSS Grid 2). Structure follows the spec's algorithm steps;
// behaviour is checked against TermDOM's hand-derived grid tests.

function layoutGrid(ctx, box, x, width, y, gapHeight, minHeight = 0, maxHeight = Infinity) {
  const style = box.style;
  const vertical=style?.writingMode?.startsWith('vertical');
  const reverseY=reversedAxis(style,true);
  const contentX=vertical?style.alignContent:style?.justifyContent;
  const contentY=vertical?style.justifyContent:style?.alignContent;
  const columnGap = usedGap((vertical?style.rowGap:style?.columnGap) ?? 0, width);
  const definiteHeight = ctx.containing?.height;
  const rowGapValue=(vertical?style.columnGap:style?.rowGap) ?? 0;
  let rowGap = usedGap(rowGapValue, gapHeight);
  if (box.gridPlaceholders) for (const absolute of box.gridPlaceholders) {
    setStaticPosition(ctx, absolute, {x, y, inlineSize:vertical?definiteHeight:width, inlineVertical:vertical, containerStyle:style});
  }
  const grid = gridStructure(ctx, box, width, columnGap, true, rowGap);
  const columns = sizeGridColumns(ctx, box, grid, width, columnGap, true);
  // justify-content distributes space left over after track sizing (css-align-3 §5.3).
  const visibleColumns = columns.filter((_, index) => !grid.columnCollapsed[index]).length;
  const used = columns.reduce((sum, size) => sum + size, 0) + columnGap * Math.max(0, visibleColumns - 1);
  const free = width - used;
  const rtl=reversedAxis(style,false);
  const {offset,between}=alignmentDistribution(contentX??"normal",free,visibleColumns,
    {axis:"x",direction:rtl?'rtl':'ltr'});
  const effectiveGap = columnGap + between;
  // Distribution has positioned the track group in physical coordinates.
  // In RTL, logical column offsets run leftward from its right edge.
  const columnStarts = trackStarts(columns, grid.columnCollapsed, effectiveGap, rtl ? 0 : x + offset);
  const right = rtl && !visibleColumns ? x + width
    : x + offset + used + between * Math.max(0, visibleColumns - 1);

  // Row sizing: item heights at their column-area widths (§12.5 simplified).
  const areaWidth = (item) => spanSize(columns, grid.columnCollapsed, effectiveGap, item.column, item.columnSpan);
  const container = ctx.containing;
  let measuredBaselines;
  for (const item of grid.items) {
    item.width = areaWidth(item);
    const margin = marginBox(item.box.style, item.width);
    const start = columnStarts[item.column];
    item.areaX = rtl ? right - start - item.width : start;
    // Percentages on a ratio-dependent item are relative to its area.
    // Auto rows remain indefinite while the item contributes to their size.
    const ratio = preferredAspectRatio(item.box.style);
    if (ratio != null || verticalTextBox(item.box)) ctx.containing = {width:item.width, height:gridRowBasis(grid,item)};
    // The row is still indefinite. A stretched column can nevertheless
    // determine a replaced item's height through its intrinsic ratio.
    if (item.box.replaced) item.box = {...item.box, gridDimensions:gridImageSize(style, item, null)};
    const horizontal = gridHorizontal(ctx, style, item, item.areaX, item.width);
    item.horizontal = horizontal;
    // A percentage block size is cyclic until we know the grid area.
    ctx.containing = {width:item.width, height:null};
    const alignment = gridAlignment(style,item.box.style,true);
    const top = numberOrZero(margin[0]), bottom = numberOrZero(margin[2]);
    if ((alignment === "baseline" || alignment === "last baseline") && gridRowBasis(grid,item) == null) {
      const placement = {boxStart:ctx.boxes.length, fragmentStart:ctx.fragments.length};
      item.height = layoutBlock(ctx,item.box,0,horizontal.width,top).height + top + bottom;
      placement.fragmentEnd = ctx.fragments.length;
      collectGridBaseline(measuredBaselines ??= new Map(),ctx,placement,item,style,"y",alignment);
      ctx.boxes.length = placement.boxStart;
      ctx.fragments.length = placement.fragmentStart;
    } else item.height = measureBlockHeight(ctx, item.box, horizontal.width) + top + bottom;
    ctx.containing = container;
  }
  if (measuredBaselines) gridBaselineShims(measuredBaselines);
  let rows = sizeGridRows(grid, rowGap, definiteHeight, contentY);
  const intrinsicHeight = rows.reduce((sum, size) => sum + size, 0) + rowGap * Math.max(0, grid.visibleRows - 1);
  if (definiteHeight == null) {
    // Cyclic grid percentages do not contribute to intrinsic height. Once
    // that height (including min/max constraints) is known, resolve the gap
    // for placement, allowing overflow without feeding it back into height.
    const height = Math.max(minHeight, Math.min(maxHeight, intrinsicHeight));
    const resolved = usedGap(rowGapValue, height);
    if (resolved !== rowGap) {
      rowGap = resolved;
      rows = sizeGridRows(grid, rowGap, null, contentY);
    }
  }
  const rowStarts = trackStarts(rows, grid.rowCollapsed, rowGap, reverseY?0:y);
  const bottomEdge=y+rows.reduce((sum,size)=>sum+size,0)+rowGap*Math.max(0,grid.visibleRows-1);
  let rowOrdinals;
  if (grid.visibleRows < rows.length) {
    let visible = 0;
    rowOrdinals = rows.map((_, i) => grid.rowCollapsed[i] ? Math.max(0, visible - 1) : visible++);
  }
  if (box.absolutes.length) {
    box.absoluteGrid = {
      areas:style.gridTemplateAreas,vertical,
      columns:{key:vertical?'row':'column',start:grid.columnOrigin,explicit:grid.explicitColumnCount,names:grid.columnNames,
        sizes:columns,starts:columnStarts,origin:rtl?right:0,reverse:rtl},
      rows:{key:vertical?'column':'row',start:grid.rowOrigin,ordinals:rowOrdinals,explicit:grid.explicitRowCount,names:grid.rowNames,
        sizes:rows,starts:rowStarts,origin:reverseY?bottomEdge:0,reverse:reverseY},
    };
  }

  let baseline = null;
  const placements = [];
  let baselineGroups,baselinePlacement;
  // Reading order uses logical tracks, even in orthogonal writing modes
  // or when alignment moves an item away from its area's start edge.
  const readingPositions = style?.readingFlow==='grid-rows'||style?.readingFlow==='grid-columns' ? new Map() : null;
  for (const item of grid.items) {
    if (readingPositions) readingPositions.set(item.box.node.id,vertical?{row:item.column,column:item.row}:{row:item.row,column:item.column});
    const lastRow=item.row+item.rowSpan-1;
    const physicalRow=reverseY?grid.visibleRows-1-(rowOrdinals?.[lastRow]??lastRow):(rowOrdinals?.[item.row]??item.row);
    const placement = { item, row:physicalRow, boxStart:ctx.boxes.length, fragmentStart:ctx.fragments.length };
    const areaHeight = spanSize(rows, grid.rowCollapsed, rowGap, item.row, item.rowSpan);
    const areaY=reverseY?bottomEdge-rowStarts[item.row]-areaHeight:rowStarts[item.row];
    const itemStyle = item.box.style;
    const margin = verticalMargins(itemStyle, item.width);
    const alignment=gridAlignment(style,itemStyle,true);
    ctx.containing = {width:item.width, height:areaHeight};
    if (item.box.replaced || preferredAspectRatio(itemStyle) != null || verticalTextBox(item.box)) {
      // Now both areas are definite. Re-align horizontally, since the
      // resolved height can change an automatic width as well.
      if (item.box.replaced) item.box.gridDimensions = gridImageSize(style, item, areaHeight);
      item.horizontal = gridHorizontal(ctx, style, item, item.areaX, item.width);
    }
    const definite = numberOrNull(resolveLength(itemStyle?.height, areaHeight)) != null;
    const contentHeight = item.box.replaced || definite && typeof itemStyle.height !== "number"
      ? measureBlockHeight(ctx, item.box, item.horizontal.width)
      : item.height - margin.top - margin.bottom;
    let itemY = areaY + margin.top;
    let forcedHeight = null;
    const free=areaHeight-contentHeight-margin.top-margin.bottom,used=usedAlignment(alignment,{axis:"y",self:true,free});
    const autoTop=itemStyle?.margin?.[0]==="auto",autoBottom=itemStyle?.margin?.[2]==="auto";
    if(autoTop||autoBottom) {
      if(autoTop)itemY+=Math.max(0,free)/(Number(autoTop)+Number(autoBottom));
    } else if (!item.box.replaced && ["normal", "stretch"].includes(used) && !definite
      && (used === "stretch" || preferredAspectRatio(itemStyle) == null)) {
      // Track sizing has already applied the item's automatic minimum.
      // Stretch to the area, even if the contents will need to scroll.
      forcedHeight = stretchedItemHeight({box:item.box,marginTop:margin.top,marginBottom:margin.bottom},
        areaHeight,areaHeight,item.width);
    } else itemY+=selfOffset(alignment,free,style,itemStyle,true);
    const result = layoutBlock(ctx, item.box, item.horizontal.x, item.horizontal.width, itemY, false, forcedHeight);
    ctx.containing = container;
    if(baseline==null&&result.baseline!=null)baselinePlacement=placement;
    baseline ??= result.baseline;
    placements.push(Object.assign(placement, { boxEnd: ctx.boxes.length, fragmentEnd: ctx.fragments.length }));
    const horizontal=gridAlignment(style,itemStyle,false);
    if(horizontal==='baseline'||horizontal==='last baseline')
      collectGridBaseline(baselineGroups??=new Map(),ctx,placement,item,style,'x',horizontal);
    if(alignment==='baseline'||alignment==='last baseline')
      collectGridBaseline(baselineGroups??=new Map(),ctx,placement,item,style,'y',alignment);
  }
  if(baselineGroups)alignGridBaselines(baselineGroups);
  const height=bottomEdge-y;
  const usedNames = (names, origin) => origin && names.length ? new Array(origin).concat(names) : names;
  return { columns: {sizes:columns, names:usedNames(grid.columnNames, grid.columnOrigin)},
    rows: {sizes:rows, names:usedNames(grid.rowNames, grid.rowOrigin)},
    bottom:y + intrinsicHeight, contentsHeight:height, baseline, placements, readingPositions, rowCount:grid.visibleRows,vertical,reverseY,
    hasBaselines:!!baselineGroups,baselinePlacement };
}

/**
 * align-content for a grid taller than its rows (CSS Box Alignment 3 §5.3):
 * the free space goes before, between or around the rows. Each item moves
 * with its (first) row.
 */
function alignGridContent(ctx, grid, distribution) {
  if (!grid.rowCount) return;
  const offset=row=>distribution.offset+distribution.between*row;
  for (const placement of grid.placements) {
    const dx=placement.dx??0,dy=offset(placement.row)+(placement.dy??0);
    if (!dx&&!dy) continue;
    for (let index = placement.boxStart; index < placement.boxEnd; index++) {
      const record = ctx.boxes[index];
      ctx.boxes[index] = { ...record, x:record.x+dx, y: record.y + dy };
    }
    for (let index = placement.fragmentStart; index < placement.fragmentEnd; index++) {
      ctx.fragments[index] = shiftedFragment(ctx.fragments[index], dx, dy);
    }
  }
}

// ---------------------------------------------------------------------------
// Tables (CSS 2 §17; column widths as in the HTML/CSS automatic table layout)

/**
 * Rows in display order (header groups, body rows, footer groups) with their
 * cells, plus captions. Cells directly in a table or group get an anonymous
 * row; other stray content is not rendered.
 */
function tableStructure(node, flags, positionsOnly = false) {
  const header = [];
  const body = [];
  const footer = [];
  const captions = [];
  const tracks = [];
  const cellFor = positionsOnly ? tableCellPosition : tableCell;
  const addRows = (target, children, childFlags, group = null) => {
    let anonymous = null;
    for (const child of children) {
      if (child.type === "table-row") {
        anonymous = null;
        const rowFlags = inheritedFlags(child, childFlags);
        target.push({
          node: child, group,
          style: child.style ?? null,
          cells: [...boxChildren(child)].filter((cell) => cell.type === "table-cell").map((cell) => cellFor(cell, rowFlags)),
        });
      } else if (child.type === "table-cell") {
        if (!anonymous) target.push(anonymous = { node: null, group, style: null, cells: [] });
        anonymous.cells.push(cellFor(child, childFlags));
      }
    }
  };
  let loose = [];
  const flushLoose = () => {
    addRows(body, loose, flags);
    loose = [];
  };
  for (const child of boxChildren(node)) {
    if (child.type === "table-row" || child.type === "table-cell") {
      loose.push(child);
      continue;
    }
    flushLoose();
    if (!positionsOnly && child.type === "table-caption") captions.push(buildBox(child, inheritedFlags(child, flags), true));
    else if (child.type === "table-header-group") addRows(header, boxChildren(child), inheritedFlags(child, flags), child);
    else if (child.type === "table-footer-group") addRows(footer, boxChildren(child), inheritedFlags(child, flags), child);
    else if (child.type === "table-row-group") addRows(body, boxChildren(child), inheritedFlags(child, flags), child);
    else if (!positionsOnly && child.type === "table-column") tracks.push({column:child});
    else if (!positionsOnly && child.type === "table-column-group") {
      const start = tracks.length;
      for (const column of boxChildren(child)) {
        if (column.type === "table-column") tracks.push({column, group:child});
      }
      if (start === tracks.length) tracks.push({group:child});
    }
  }
  flushLoose();
  return { rows: [...header, ...body, ...footer], tracks, captions, grid: null };
}

function columnSpan(node) {
  return Math.max(1, Math.min(1000, Number.parseInt(node.columnSpan, 10) || 1));
}

function tableCellPosition(node) {
  const rows = Number.parseInt(node.rowSpan, 10);
  return { element:node.domNode, colspan:columnSpan(node), rowspan:rows >= 0 ? Math.min(rows, 65534) : 1 };
}

function tableCell(node, flags) {
  const {colspan,rowspan} = tableCellPosition(node);
  return { box: buildBox(node, inheritedFlags(node, flags), true), colspan, rowspan };
}

// Keyboard navigation uses the same section order, anonymous rows and
// span placement as layout, without building or measuring cell contents.
export function tableCellGrid(node) {
  if (node?.type !== "table" && node?.type !== "inline-table") return null;
  return tableGrid(tableStructure(node, null, true));
}

/** Places cells on the row/column grid, skipping slots taken by earlier rowspans. */
function tableGrid(table) {
  if (table.grid) return table.grid;
  const occupied = [];
  const cells = [];
  let columns = 0;
  let groupEnd = 0;
  table.rows.forEach((row, rowIndex) => {
    if (groupEnd <= rowIndex) {
      groupEnd = rowIndex + 1;
      while (groupEnd < table.rows.length && table.rows[groupEnd].group === row.group) groupEnd++;
    }
    let column = 0;
    for (const cell of row.cells) {
      while (occupied[column] > rowIndex) column++;
      const rowspan = Math.min(cell.rowspan || Infinity, groupEnd - rowIndex);
      if (rowspan > 1) {
        // A column needs just the end of its current span, even for
        // rowspan=0 cells that extend through a very long row group.
        for (let dc = 0; dc < cell.colspan; dc++)
          occupied[column + dc] = Math.max(occupied[column + dc] ?? 0, rowIndex + rowspan);
      }
      cells.push({ ...cell, row: rowIndex, column, rowspan });
      column += cell.colspan;
      columns = Math.max(columns, column);
    }
  });
  // Expand only columns used by the grid. A group with children ignores
  // its span, but still supplies the width when a child has none.
  const tracks = [];
  for (const track of table.tracks) {
    if (tracks.length >= columns) break;
    const width = track.column?.style?.width;
    track.width = width == null || width === "auto" ? track.group?.style?.width : width;
    const span = Math.min(columns - tracks.length, columnSpan(track.column ?? track.group));
    for (let i = 0; i < span; i++) tracks.push(track);
  }
  table.grid = { cells, columns, rows: table.rows.length, tracks };
  return table.grid;
}

function tableSpacing(style) {
  return style?.borderCollapse === "collapse" ? [0, 0] : style?.borderSpacing ?? [0, 0];
}

/** Minimum and maximum widths of every column; spanning cells spread their excess evenly. */
function tableColumnSizes(ctx, grid, spacingX, available = 0) {
  const mins = new Array(grid.columns).fill(0);
  const maxes = new Array(grid.columns).fill(0);
  grid.tracks.forEach((track, index) => {
    mins[index] = maxes[index] = numberOrZero(resolveLength(track.width, available));
  });
  const bySpan = [...grid.cells].sort((left, right) => left.colspan - right.colspan);
  for (const cell of bySpan) {
    // Cell min/max constraints apply to the inline axis. A specified
    // block size contributes directly to its row in vertical tables.
    const style = cell.box.style;
    const blockAxis = !!style?.writingMode?.startsWith("vertical");
    const size = blockAxis ? numberOrNull(style.width) : null;
    let min, max;
    if (size != null) {
      const padding = paddingBox(style), border = borderWidths(style);
      const edges = padding[1] + padding[3] + border[1] + border[3];
      min = max = style.boxSizing === "border-box" ? Math.max(size,edges) : size + edges;
    } else {
      max = maxContentWidth(ctx,cell.box,blockAxis);
      min = Math.min(max,minContentWidth(ctx,cell.box,blockAxis));
    }
    const span = [...Array(cell.colspan).keys()].map((offset) => cell.column + offset);
    const spread = (sizes, need) => {
      const have = span.reduce((sum, column) => sum + sizes[column], 0) + spacingX * (cell.colspan - 1);
      if (need > have) for (const column of span) sizes[column] += (need - have) / cell.colspan;
    };
    spread(mins, min);
    spread(maxes, max);
  }
  for (let column = 0; column < grid.columns; column++) maxes[column] = Math.max(maxes[column], mins[column]);
  return { mins, maxes };
}

/**
 * In fixed layout the column takes precedence over the first row's cell.
 * Auto columns share the remainder. With no auto columns, distribute
 * excess first to fixed lengths, preserving the percentage allocations.
 */
function fixedColumnSizes(grid, available, spacingX) {
  const widths = new Array(grid.columns).fill(null);
  const percent = new Set();
  grid.tracks.forEach(({width}, index) => {
    widths[index] = numberOrNull(resolveLength(width, available));
    if (width?.unit === "%") percent.add(index);
  });
  for (const cell of grid.cells) {
    if (cell.row !== 0) break;
    const width = cell.box.style?.width;
    const specified = numberOrNull(resolveLength(width, available));
    if (specified == null) continue;
    const share = Math.max(0, specified - spacingX * (cell.colspan - 1)) / cell.colspan;
    for (let index = cell.column; index < cell.column + cell.colspan; index++) {
      if (widths[index] != null) continue;
      widths[index] = share;
      if (width?.unit === "%") percent.add(index);
    }
  }
  const assigned = widths.reduce((sum, size) => sum + (size ?? 0), 0);
  const open = widths.filter((size) => size == null).length;
  const extra = Math.max(0, available - assigned);
  const fixed = widths.reduce((sum, size, index) => sum + (percent.has(index) ? 0 : size), 0);
  const sizes = widths.map((size, index) => {
    if (open) return size ?? extra / open;
    if (fixed && percent.has(index)) return size;
    return size + (assigned ? extra * size / (fixed || assigned) : extra / grid.columns);
  });
  return { mins: sizes, maxes: sizes };
}

function tableIntrinsicWidth(ctx, box, kind) {
  const grid = tableGrid(box.table);
  const [spacingX] = tableSpacing(box.style);
  const { mins, maxes } = tableColumnSizes(ctx, grid, spacingX);
  let columns = (kind === "min" ? mins : maxes).reduce((sum, size) => sum + size, 0);
  if (kind === "max" && grid.tracks.length) {
    let fraction = 0, other = columns;
    grid.tracks.forEach(({width}, i) => {
      if (width?.unit !== "%" || !width.value) return;
      const ratio = width.value / 100;
      columns = Math.max(columns, maxes[i] / ratio);
      fraction += ratio;
      other -= maxes[i];
    });
    if (fraction < 1) columns = Math.max(columns, other / (1 - fraction));
  }
  const captions = Math.max(0, ...box.table.captions.map((caption) =>
    kind === "min" ? minContentWidth(ctx, caption) : maxContentWidth(ctx, caption)));
  return Math.max(captions, grid.columns ? columns + spacingX * (grid.columns + 1) : 0);
}

function layoutTable(ctx, box, x, width, y) {
  const table = box.table;
  const [spacingX, spacingY] = tableSpacing(box.style);
  let cursor = y;
  for (const caption of table.captions) {
    const placed = resolveHorizontal(ctx, caption, x, width, false);
    const margin = verticalMargins(caption.style, width);
    cursor += margin.top + layoutBlock(ctx, caption, placed.x, placed.width, cursor + margin.top).height + margin.bottom;
  }
  const grid = tableGrid(table);
  if (!grid.columns) return { bottom: cursor, baseline: null };

  // Column widths: maximum widths when they fit, else interpolate from the
  // minimums; any remaining space is shared in proportion to the maximums.
  const available = Math.max(0, width - spacingX * (grid.columns + 1));
  const fixed = box.style?.tableLayout === "fixed" && numberOrNull(resolveLength(box.style?.width, width)) != null;
  const { mins, maxes } = fixed ? fixedColumnSizes(grid, available, spacingX) : tableColumnSizes(ctx, grid, spacingX, available);
  const sumMin = mins.reduce((sum, size) => sum + size, 0);
  const sumMax = maxes.reduce((sum, size) => sum + size, 0);
  let widths;
  if (fixed) widths = maxes;
  else if (sumMin >= available) widths = mins;
  else if (sumMax <= available) {
    const extra = available - sumMax;
    widths = maxes.map((size) => size + (sumMax > 0 ? extra * size / sumMax : extra / grid.columns));
  } else {
    const ratio = (available - sumMin) / (sumMax - sumMin);
    widths = mins.map((min, column) => min + (maxes[column] - min) * ratio);
  }
  const starts = [];
  let columnX = x + spacingX;
  for (const size of widths) {
    starts.push(columnX);
    columnX += size + spacingX;
  }
  const spanWidth = (cell) =>
    widths.slice(cell.column, cell.column + cell.colspan).reduce((sum, size) => sum + size, 0) + spacingX * (cell.colspan - 1);

  // Row heights: the tallest single-row cell (or a specified height); rowspans
  // add whatever they still need to their last row.
  const rowHeights = table.rows.map((row) => numberOrZero(numberOrNull(row.style?.height)));
  for (const cell of grid.cells) {
    cell.width = spanWidth(cell);
    cell.measured = measureBlockHeight(ctx, cell.box, cell.width);
    if (cell.rowspan === 1) rowHeights[cell.row] = Math.max(rowHeights[cell.row], cell.measured);
  }
  for (const cell of grid.cells) {
    if (cell.rowspan === 1) continue;
    const last = cell.row + cell.rowspan - 1;
    const have = rowHeights.slice(cell.row, last + 1).reduce((sum, size) => sum + size, 0) + spacingY * (cell.rowspan - 1);
    if (cell.measured > have) rowHeights[last] += cell.measured - have;
  }
  const rowTops = [];
  cursor += spacingY;
  for (const size of rowHeights) {
    rowTops.push(cursor);
    cursor += size + spacingY;
  }

  // Track boxes carry DOM geometry. Their backgrounds cover the cells
  // originating in that track (including spans), never the spacing gaps.
  const tracks = new Map();
  const trackBox = (node, left, top, w, h) => {
    if (!node) return;
    const previous = tracks.get(node);
    if (previous) {
      previous.width = Math.max(previous.width, left + w - previous.x);
      previous.height = Math.max(previous.height, top + h - previous.y);
      return;
    }
    const track = {nodeId:node.id, x:left, y:top, width:w, height:h, style:node.style, tableCells:[]};
    tracks.set(node, track);
    ctx.boxes.push(track);
  };
  for (const part of ["group", "column"]) {
    grid.tracks.forEach((track, index) => {
      trackBox(track[part], starts[index], rowTops[0], widths[index], cursor - spacingY - rowTops[0]);
    });
  }
  for (const part of ["group", "node"]) {
    table.rows.forEach((row, index) => {
      trackBox(row[part], x + spacingX, rowTops[index], Math.max(0, width - spacingX * 2), rowHeights[index]);
    });
  }
  let baseline = null, contentEdge = null;
  for (const cell of grid.cells) {
    const track = grid.tracks[cell.column], row = table.rows[cell.row];
    const id = cell.box.node.id;
    if (track?.group) tracks.get(track.group).tableCells.push(id);
    if (track?.column) tracks.get(track.column).tableCells.push(id);
    if (row.group) tracks.get(row.group).tableCells.push(id);
    if (row.node) tracks.get(row.node).tableCells.push(id);
    const top = rowTops[cell.row];
    const height = rowHeights.slice(cell.row, cell.row + cell.rowspan).reduce((sum, size) => sum + size, 0)
      + spacingY * (cell.rowspan - 1);
    const boxStart = ctx.boxes.length;
    const result = layoutBlock(ctx, cell.box, starts[cell.column], cell.width, top, false, height);
    // Only baseline-aligned cells contribute a line baseline. In their
    // absence use the lowest content edge in the first row, excluding
    // padding, borders and any overflow from positioned descendants.
    if (cell.row !== 0) continue;
    const style = ctx.boxes[boxStart].style;
    const edge = top + rowHeights[0] - borderWidths(style)[2] - (style?.padding?.[2] ?? 0);
    contentEdge = Math.max(contentEdge ?? edge, edge);
    const align = style?.verticalAlign;
    if (align !== "top" && align !== "middle" && align !== "bottom")
      baseline ??= result.baseline;
  }
  return { bottom: cursor, baseline: baseline ?? contentEdge };
}

function gridAlignment(container,item,verticalAxis){
  const inline=verticalAxis===!!container?.writingMode?.startsWith('vertical');
  const self=inline?item?.justifySelf:item?.alignSelf;
  return !self||self==='auto'?(inline?container?.justifyItems:container?.alignItems)??'normal':self;
}

// CSS Grid §6.2: replaced items use their natural size for 'normal'. Only
// explicit stretch makes an auto size definite, before ratio transfer.
function gridImageSize(container, item, areaHeight) {
  const {node,style} = item.box;
  const margin = marginBox(style, item.width);
  let width = style.width, height = style.height;
  if (width === "auto" && gridAlignment(container,style,false) === "stretch"
      && margin[1] !== "auto" && margin[3] !== "auto") {
    const {left,right} = inlineImageMargins(node,item.width);
    width = Math.max(0, item.width - left - right);
  }
  if (areaHeight != null && height === "auto" && gridAlignment(container,style,true) === "stretch"
      && margin[0] !== "auto" && margin[2] !== "auto") {
    const {top,bottom} = inlineImageVerticalInsets(node,item.width);
    height = Math.max(0, areaHeight - top - bottom);
  }
  const image = width === style.width && height === style.height ? node : {...node,style:{...style,width,height}};
  return imageDimensions(image,item.width,areaHeight);
}

/** Align within the grid area: stretch unless a width or alignment says otherwise. */
function gridHorizontal(ctx, containerStyle, item, areaX, areaWidth) {
  const style = item.box.style;
  const alignment=gridAlignment(containerStyle,style,false);
  const options={axis:'x',self:true,direction:reversedAxis(containerStyle,false)?'rtl':'ltr',selfDirection:reversedAxis(style,false)?'rtl':'ltr'};
  const shrink = style?.margin?.[1]==="auto"||style?.margin?.[3]==="auto"||!["normal","stretch"].includes(usedAlignment(alignment,options));
  const placed = resolveHorizontal(ctx,item.box,areaX,areaWidth,shrink?"fit-content":false,areaWidth,null,!shrink);
  const free = areaWidth - placed.width - placed.marginLeft - placed.marginRight;
  if(style?.margin?.[1]!=="auto"&&style?.margin?.[3]!=="auto")placed.x+=alignmentOffset(alignment,free,options);
  return placed;
}

/** Expands track lists and places items (§7.2, §8.5). */
function gridStructure(ctx, box, availableWidth, columnGap, definite, rowGap = 0) {
  const style = box.style;
  const vertical=style?.writingMode?.startsWith('vertical');
  const width=definite?availableWidth:null,height=definite?ctx.containing?.height:null;
  const explicitColumns = expandTrackList(style?.gridTemplateColumns, vertical?height:width, vertical?rowGap:columnGap);
  const explicitRows = expandTrackList(style?.gridTemplateRows, vertical?width:height, vertical?columnGap:rowGap);
  const areas = style?.gridTemplateAreas;
  const explicitColumnCount = Math.max(explicitColumns.tracks.length, areas?.columns ?? 0);
  const explicitRowCount = Math.max(explicitRows.tracks.length, areas?.rows ?? 0);
  const items = box.children.map((child) => ({ box: child,
    ...gridLines(child.style, explicitColumnCount, "Column", areas),
    ...gridLines(child.style, explicitRowCount, "Row", areas) }));
  // An item may create implicit tracks before line 1. Place items in
  // non-negative coordinates while keeping the explicit line numbers stable.
  let columnOrigin = 0, rowOrigin = 0;
  for (const item of items) {
    if (item.column != null) columnOrigin = Math.max(columnOrigin, -item.column);
    if (item.row != null) rowOrigin = Math.max(rowOrigin, -item.row);
  }
  if (columnOrigin || rowOrigin) for (const item of items) {
    if (item.column != null) item.column += columnOrigin;
    if (item.row != null) item.row += rowOrigin;
  }
  // The column-flow algorithm is the row-flow algorithm with its axes exchanged.
  const columnFlow = style?.gridAutoFlow?.column === true;
  if (columnFlow) for (const item of items) transposeGridItem(item);
  let { columnCount, rowCount } = placeGridItems(items,
    columnFlow ? explicitRowCount + rowOrigin : explicitColumnCount + columnOrigin,
    columnFlow ? explicitColumnCount + columnOrigin : explicitRowCount + rowOrigin, style?.gridAutoFlow?.dense === true);
  if (columnFlow) {
    for (const item of items) transposeGridItem(item);
    [columnCount, rowCount] = [rowCount, columnCount];
  }
  const columnTracks = Array.from({ length: columnCount }, (_, index) =>
    explicitColumns.tracks[index - columnOrigin] ?? cycle(style?.gridAutoColumns, index - columnOrigin - (index < columnOrigin ? 0 : explicitColumnCount)));
  const rowTracks = Array.from({ length: rowCount }, (_, index) =>
    explicitRows.tracks[index - rowOrigin] ?? cycle(style?.gridAutoRows, index - rowOrigin - (index < rowOrigin ? 0 : explicitRowCount)));
  // auto-fit: repeated tracks nobody occupies collapse (§7.2.3.2).
  const columnCollapsed = columnTracks.map((_, index) => explicitColumns.autoFit.has(index - columnOrigin)
    && !items.some((item) => index >= item.column && index < item.column + item.columnSpan));
  const rowCollapsed = explicitRows.autoFit.size ? rowTracks.map((_, index) => explicitRows.autoFit.has(index - rowOrigin)
    && !items.some(item => index >= item.row && index < item.row + item.rowSpan)) : [];
  // Auto-placement, named areas and negative line numbers use logical
  // columns and rows. The sizing and fragment passes work in physical x/y.
  if(vertical){
    for(const item of items)transposeGridItem(item);
    return {items,vertical:true,columnTracks:rowTracks,rowTracks:columnTracks,rowGap,definiteHeight:height,
      columnCollapsed:rowCollapsed,rowCollapsed:columnCollapsed,
      visibleRows:columnTracks.length-columnCollapsed.filter(Boolean).length,
      columnOrigin:rowOrigin,rowOrigin:columnOrigin,explicitColumnCount:explicitRowCount,explicitRowCount:explicitColumnCount,
      columnNames:explicitRows.names,rowNames:explicitColumns.names};
  }
  const visibleRows = rowTracks.length - rowCollapsed.filter(Boolean).length;
  return { items, columnTracks, rowTracks, columnCollapsed, rowCollapsed, visibleRows,rowGap,definiteHeight:height,
    columnOrigin, rowOrigin, explicitColumnCount, explicitRowCount,
    columnNames:explicitColumns.names, rowNames:explicitRows.names };
}

function transposeGridItem(item) {
  [item.row, item.column] = [item.column, item.row];
  [item.rowSpan, item.columnSpan] = [item.columnSpan, item.rowSpan];
}

function placeGridItems(items, explicitColumnCount, explicitRowCount, dense) {
  let columnCount = Math.max(items.length ? 1 : 0, explicitColumnCount);
  for (const item of items) {
    if (item.column != null) columnCount = Math.max(columnCount, item.column + item.columnSpan);
    else columnCount = Math.max(columnCount, item.columnSpan);
  }
  const occupied = [];
  // A large two-axis span should not allocate one slot per covered cell.
  let rectangles;
  const isFree = (row, column, rowSpan, columnSpan) => {
    if (rectangles) for (const item of rectangles) {
      if (row < item.row + item.rowSpan && item.row < row + rowSpan &&
          column < item.column + item.columnSpan && item.column < column + columnSpan) return false;
    }
    for (let r = row; r < row + rowSpan; r++) {
      if (!occupied[r]) continue;
      for (let c = column; c < column + columnSpan; c++) if (occupied[r]?.[c]) return false;
    }
    return true;
  };
  const occupy = (item) => {
    if (item.rowSpan * item.columnSpan > 4096) {
      (rectangles ??= []).push(item);
      return;
    }
    for (let r = item.row; r < item.row + item.rowSpan; r++) {
      occupied[r] ??= [];
      for (let c = item.column; c < item.column + item.columnSpan; c++) occupied[r][c] = true;
    }
  };

  // 1. Items locked to both axes; 2. items locked to a row.
  for (const item of items) if (item.row != null && item.column != null) occupy(item);
  for (const item of items) {
    if (item.row == null || item.column != null) continue;
    let column = 0;
    while (column + item.columnSpan <= columnCount && !isFree(item.row, column, item.rowSpan, item.columnSpan)) column++;
    item.column = column;
    columnCount = Math.max(columnCount, column + item.columnSpan);
    occupy(item);
  }
  // 3. Auto-placed items walk a cursor forward (sparse) or restart (dense).
  let cursorRow = 0;
  let cursorColumn = 0;
  for (const item of items) {
    if (item.row != null) continue;
    if (dense) {
      cursorRow = 0;
      cursorColumn = 0;
    }
    if (item.column != null) {
      if (item.column < cursorColumn) cursorRow++;
      cursorColumn = item.column;
      while (!isFree(cursorRow, item.column, item.rowSpan, item.columnSpan)) cursorRow++;
      item.row = cursorRow;
    } else {
      for (;;) {
        if (cursorColumn + item.columnSpan > columnCount) {
          cursorRow++;
          cursorColumn = 0;
        }
        if (isFree(cursorRow, cursorColumn, item.rowSpan, item.columnSpan)) break;
        cursorColumn++;
      }
      item.row = cursorRow;
      item.column = cursorColumn;
      cursorColumn += item.columnSpan;
    }
    occupy(item);
  }

  const rowCount = Math.max(explicitRowCount, ...items.map((item) => item.row + item.rowSpan), 0);
  return { columnCount, rowCount };
}

function cycle(tracks, index) {
  const list = tracks?.length ? tracks : [{ min: "auto", max: "auto" }];
  return list[((index % list.length) + list.length) % list.length];
}

const MAX_GRID_TRACKS = 10000;
function gridLines(style, explicitCount, axis, templateAreas) {
  const start = style?.[`grid${axis}Start`] ?? "auto";
  const end = style?.[`grid${axis}End`] ?? "auto";
  // Line numbers are 1-based; negatives count back from the explicit end line.
  const index = (line) => line > 0 ? line - 1 : explicitCount + 1 + line;
  const areaLine = (name, end) => {
    if (!name || !templateAreas) return null;
    const key = axis.toLowerCase();
    const direct = templateAreas.areas[name];
    if (direct) return direct[end ? `${key}End` : key];
    const suffix = /^(.*)-(start|end)$/.exec(name);
    const area = suffix && templateAreas.areas[suffix[1]];
    return area ? area[suffix[2] === "end" ? `${key}End` : key] : null;
  };
  let from = start.line != null ? index(start.line) : areaLine(start.name, false);
  let to = end.line != null ? index(end.line) : areaLine(end.name, true);
  let span = 1;
  if (from != null && to != null) {
    if (to < from) [from, to] = [to, from];
    span = Math.max(1, to - from);
  } else if (from != null) {
    span = end.span ?? 1;
  } else if (to != null) {
    span = start.span ?? 1;
    from = to - span;
  } else {
    // Two spans: the end span is discarded (§8.3.1).
    span = start.span ?? end.span ?? 1;
  }
  // Apply the repeat() limit to authored placements too, without clamping CSSOM.
  const limit = Math.max(MAX_GRID_TRACKS, explicitCount);
  if (from != null) from = Math.max(-limit, Math.min(from, limit - 1));
  span = Math.min(span, limit - (from ?? 0));
  return axis === "Column" ? { column: from, columnSpan: span } : { row: from, rowSpan: span };
}

/** Expands repeat() and resolves auto-fill/auto-fit repetitions (§7.2.3.2). */
function expandTrackList(list, available, gap) {
  const tracks = [];
  const autoFit = new Set();
  const names = [];
  if (!list) return { tracks, autoFit, names };
  const autoEntry = list.find((entry) => typeof entry.repeat === "string");
  let repetitions = 1;
  if (autoEntry && available != null) {
    const fixedSize = (track) => {
      const max = numberOrNull(resolveLength(track.max, available));
      const min = numberOrNull(resolveLength(track.min, available));
      return max ?? min;
    };
    let otherSize = 0, otherCount = 0;
    for (const entry of list) {
      if (entry === autoEntry) continue;
      const count = entry.repeat ?? 1;
      const group = entry.tracks ?? [entry];
      otherCount += group.length * count;
      otherSize += group.reduce((sum, track) => sum + (fixedSize(track) ?? 0), 0) * count;
    }
    const repeated = autoEntry.tracks.map(fixedSize);
    if (repeated.every((size) => size != null)) {
      const repetitionSize = repeated.reduce((sum, size) => sum + Math.max(1, size), 0);
      const room = available - otherSize - gap * (otherCount - 1);
      repetitions = Math.max(1, Math.floor((room + 0.01) / (repetitionSize + gap * repeated.length)));
    }
  }
  const appendNames = group => {
    if (group?.length) (names[tracks.length] ??= []).push(...group);
  };
  for (const [i, entry] of list.entries()) {
    appendNames(list.lineNames?.[i]);
    if (!entry.repeat) {
      tracks.push(entry);
      continue;
    }
    const count = typeof entry.repeat === "number" ? entry.repeat : repetitions;
    for (let index = 0; index < count && tracks.length < MAX_GRID_TRACKS; index++) {
      for (const [j, track] of entry.tracks.entries()) {
        appendNames(entry.tracks.lineNames?.[j]);
        if (entry.repeat === "auto-fit") autoFit.add(tracks.length);
        tracks.push(track);
      }
      appendNames(entry.tracks.lineNames?.[entry.tracks.length]);
    }
  }
  appendNames(list.lineNames?.[list.length]);
  return { tracks, autoFit, names };
}

/**
 * Minimum contribution to an auto track (§6.6/§12.5). A definite preferred
 * size contributes directly. Auto and cyclic sizes can shrink to a specified
 * minimum, or to the box edges on an axis with scrollable overflow.
 */
function minimumContribution(box, minContent, width, vertical, trackMax) {
  const style = box.style;
  if (!style) return minContent;
  const minimum = vertical ? style.minHeight : style.minWidth;
  const scrollable = vertical ? style.overflowScrollY : scrollableInlineOverflow(style);
  const automatic = minimum === "auto" && !scrollable;
  if (automatic && !Number.isFinite(trackMax)) return minContent;
  const preferred = vertical ? style.height : style.width;
  if (Number.isFinite(resolveLength(preferred, NaN)) || intrinsicSize(preferred) || intrinsicSize(minimum)) return minContent;
  // Only an automatic, content-based minimum is capped by the maximum
  // size of the grid area. Specified sizes can exceed that maximum.
  if (automatic) return Math.min(trackMax, minContent);
  const specified = numberOrNull(resolveLength(minimum, vertical ? NaN : width)) ?? 0;
  const start = vertical ? 0 : 1, end = start + 2;
  const margin = marginBox(style, width), padding = paddingBox(style, width), border = borderWidths(style);
  const edges = padding[start] + padding[end] + border[start] + border[end];
  const outer = style.boxSizing === "border-box" ? Math.max(specified, edges) : specified + edges;
  return outer + numberOrZero(margin[start]) + numberOrZero(margin[end]);
}

/** Grow track bases equally, redistributing space when a track reaches its limit (§12.6). */
function maximizeGridTracks(tracks, available) {
  for (let guard = 0; guard <= tracks.length; guard++) {
    const free = available - tracks.reduce((sum, track) => sum + track.base, 0);
    if (free <= 1e-9) break;
    const growable = tracks.filter(track => track.growth != null && track.growth > track.base + 1e-9);
    if (!growable.length) break;
    const share = free / growable.length;
    for (const track of growable) track.base = Math.min(track.growth, track.base + share);
  }
}

function gridSizingTracks(list, collapsed, available) {
  return list.map((track, index) => {
    const min = collapsed[index] ? 0 : resolveBreadth(track.min, available);
    const max = collapsed[index] ? 0 : resolveBreadth(track.max, available);
    return {
      min,
      max,
      base: typeof min === "number" ? min : 0,
      growth: typeof max === "number" ? max : max?.fr != null ? null : Infinity,
    };
  });
}

// Spanning items grow intrinsic tracks up to their growth limits first.
// An empty track still has an infinite limit at this step (§12.5).
function sizeGridSpan(spanned, gap, item, minContent, width, vertical) {
  const intrinsic = spanned.filter(track => typeof track.min !== "number");
  if (!intrinsic.length) return;
  const gaps = gap * (spanned.length - 1);
  const current = spanned.reduce((sum, track) => sum + track.base, gaps);
  const max = spanned.every(track => Number.isFinite(track.max))
    ? spanned.reduce((sum, track) => sum + Math.max(track.max, track.base), gaps) : null;
  const target = intrinsic.every(track => track.min === "auto")
    ? minimumContribution(item.box, minContent, width, vertical, max) : minContent;
  if (target > current) {
    const required = target - current + intrinsic.reduce((sum, track) => sum + track.base, 0);
    maximizeGridTracks(intrinsic, required);
    const extra = required - intrinsic.reduce((sum, track) => sum + track.base, 0);
    if (extra > 0) for (const track of intrinsic) track.base += extra / intrinsic.length;
  }
  // A scrollable item may still grow toward its content size if space permits.
  if (minContent > target) {
    const growing = intrinsic.filter(track => track.max === "auto" || track.max === "max-content");
    const free = minContent - spanned.reduce((sum, track) => sum + track.base, gaps);
    if (free > 0) for (const track of growing) track.growth = updateGrowth(track, track.base + free / growing.length);
  }
}

// Before track sizing, an area spanning only fixed rows is already
// definite. The gaps inside the span are part of its percentage basis.
function gridRowBasis(grid,item) {
  let height = 0, count = 0;
  for (let i = item.row; i < item.row + item.rowSpan; i++) {
    if (grid.rowCollapsed[i]) continue;
    const track = grid.rowTracks[i];
    const min = resolveBreadth(track.min,grid.definiteHeight);
    if (!Number.isFinite(min) || resolveBreadth(track.max,grid.definiteHeight) !== min) return null;
    height += min + (count++ ? grid.rowGap : 0);
  }
  return height;
}

// Aligning a baseline along the physical x axis can widen an intrinsic
// column before any grid area positions are known. Measure in a shared
// local coordinate space, including the margins on both sides.
function measureColumnBaselines(ctx, grid, box, tracks) {
  const containing = ctx.containing;
  let groups;
  for (const item of grid.items) {
    const style = item.box.style;
    const alignment = gridAlignment(box.style,style,false);
    if (alignment !== "baseline" && alignment !== "last baseline") continue;
    const track = tracks[item.column];
    if (item.columnSpan === 1 && Number.isFinite(track.min) && Number.isFinite(track.max)) continue;
    const margin = marginBox(style);
    const left = numberOrZero(margin[3]);
    const height = gridRowBasis(grid,item);
    ctx.containing = {width:0,height};
    const width = maxContentWidth(ctx,item.box);
    item.baselineWidth = left + width + numberOrZero(margin[1]);
    ctx.containing.width = width;
    const placement = {boxStart:ctx.boxes.length,fragmentStart:ctx.fragments.length};
    layoutBlock(ctx,item.box,left,width,0);
    placement.fragmentEnd = ctx.fragments.length;
    collectGridBaseline(groups ??= new Map(),ctx,placement,item,box.style,"x",alignment);
    ctx.boxes.length = placement.boxStart;
    ctx.fragments.length = placement.fragmentStart;
    ctx.containing = containing;
  }
  if (groups) gridBaselineShims(groups);
}

/** Track sizing for columns (§12.3–§12.8, span-1 contributions, simplified spanning). */
function sizeGridColumns(ctx, box, grid, available, gap, definite, intrinsic = "max") {
  const tracks = gridSizingTracks(grid.columnTracks, grid.columnCollapsed, definite ? available : null);
  measureColumnBaselines(ctx, grid, box, tracks);
  const contributions = (item) => {
    const margin = marginBox(item.box.style);
    const margins = numberOrZero(margin[1]) + numberOrZero(margin[3]) + (item.columnBaselineShim ?? 0);
    // A definite max-width caps both intrinsic contributions before track
    // sizing. Auto margins are distributed against the resulting track.
    const style = item.box.style;
    let limit = numberOrNull(style?.maxWidth) ?? Infinity;
    if (limit !== Infinity) {
      const padding = paddingBox(style), border = borderWidths(style);
      const extra = padding[1]+padding[3]+border[1]+border[3];
      limit = atLeastMinWidth(style, style.boxSizing === "border-box" ? Math.max(extra,limit) : limit+extra, extra);
    }
    const ratio = preferredAspectRatio(style);
    if (ratio != null && !item.box.replaced && style.width === "auto") {
      const height = numberOrNull(resolveLength(style.height,gridRowBasis(grid,item) ?? NaN));
      if (height != null) {
        const padding = paddingBox(style), border = borderWidths(style);
        const extra = padding[1]+padding[3]+border[1]+border[3];
        const size = style.boxSizing === "border-box" ? Math.max(extra,height*ratio) : extra+height*ratio;
        const transferred = atLeastMinWidth(style,Math.min(limit,size),extra) + margins;
        return {min:transferred,max:transferred};
      }
    }
    return { min: Math.min(limit,minContentWidth(ctx, item.box)) + margins, max: Math.min(limit,maxContentWidth(ctx, item.box)) + margins };
  };

  // Intrinsic sizes from items spanning one track (§12.5 step 2).
  for (const item of grid.items.filter((candidate) => candidate.columnSpan === 1)) {
    const track = tracks[item.column];
    if (grid.columnCollapsed[item.column]) continue;
    const contribution = contributions(item);
    if (track.min === "min-content") track.base = Math.max(track.base, contribution.min);
    else if (track.min === "auto") {
      const min = item.box.style?.minWidth === "max-content" ? contribution.max : contribution.min;
      track.base = Math.max(track.base, minimumContribution(item.box, min, available, false, track.max));
    } else if (track.min === "max-content") track.base = Math.max(track.base, contribution.max);
    if (track.max === "min-content") track.growth = updateGrowth(track, contribution.min);
    else if (track.max === "max-content" || track.max === "auto") track.growth = updateGrowth(track, contribution.max);
    else if (track.max?.fitContent != null) {
      const limit = resolveLength(track.max.fitContent, available);
      track.growth = updateGrowth(track, Math.min(contribution.max, Math.max(contribution.min, limit)));
    }
  }
  // Items spanning several tracks grow the intrinsic ones they cross (§12.5 step 3, simplified).
  for (const item of grid.items.filter((candidate) => candidate.columnSpan > 1)) {
    const spanned = tracks.slice(item.column, item.column + item.columnSpan);
    if (spanned.some(track => typeof track.min !== "number")) {
      sizeGridSpan(spanned, gap, item, contributions(item).min, available, false);
    }
  }
  for (const track of tracks) {
    if (track.growth === Infinity) track.growth = track.base;
    if (track.growth != null) track.growth = Math.max(track.growth, track.base);
  }

  const visible = tracks.filter((_, index) => !grid.columnCollapsed[index]);
  const gaps = gap * Math.max(0, visible.length - 1);
  const sizes = () => tracks.reduce((sum, track) => sum + track.base, 0) + gaps;

  // Maximize tracks (§12.6): grow bases toward growth limits equally.
  if (definite) {
    maximizeGridTracks(tracks, available - gaps);
  } else if (intrinsic === "max") {
    // Max-content sizing: every track takes its growth limit.
    for (const track of tracks) if (track.growth != null) track.base = track.growth;
  }

  // Expand flexible tracks (§12.7).
  const flexible = tracks.filter((track) => track.max?.fr != null);
  if (flexible.length) {
    let frSize;
    if (definite) {
      const leftover = available - gaps - tracks.filter((track) => track.max?.fr == null)
        .reduce((sum, track) => sum + track.base, 0);
      const inflexible = new Set();
      for (let guard = 0; guard <= flexible.length; guard++) {
        const active = flexible.filter((track) => !inflexible.has(track));
        const factors = Math.max(1, active.reduce((sum, track) => sum + track.max.fr, 0));
        const space = leftover - [...inflexible].reduce((sum, track) => sum + track.base, 0);
        frSize = Math.max(0, space / factors);
        const violators = active.filter((track) => track.base > frSize * track.max.fr);
        if (!violators.length) break;
        for (const track of violators) inflexible.add(track);
      }
    } else if (intrinsic === "min") {
      frSize = 0;
    } else {
      // Indefinite: the fr size that fits every track's max-content contribution (§12.7.2).
      frSize = 0;
      for (const item of grid.items.filter((candidate) => candidate.columnSpan === 1)) {
        const track = tracks[item.column];
        if (track.max?.fr > 0) frSize = Math.max(frSize, contributions(item).max / Math.max(1, track.max.fr));
      }
    }
    for (const track of flexible) track.base = Math.max(track.base, frSize * track.max.fr);
  }

  // Stretch auto tracks into leftover space (§12.8, justify-content: normal).
  if (definite && ["normal", "stretch"].includes((grid.vertical?box.style?.alignContent:box.style?.justifyContent) ?? "normal")) {
    const stretchable = tracks.filter((track, index) => track.max === "auto" && !grid.columnCollapsed[index]);
    const free = available - sizes();
    if (stretchable.length && free > 0) for (const track of stretchable) track.base += free / stretchable.length;
  }
  return tracks.map((track) => track.base);
}

/** An infinite growth limit takes the first contribution, then the largest. */
function updateGrowth(track, value) {
  return track.growth === Infinity ? value : Math.max(track.growth, value);
}

/** Separate the minimum row size from the height of the tallest content. */
function sizeGridRows(grid, gap, available = null, alignment = "normal") {
  const rows = gridSizingTracks(grid.rowTracks, grid.rowCollapsed, available);
  for (const item of grid.items.filter((candidate) => candidate.rowSpan === 1)) {
    const row = rows[item.row];
    const contribution = item.height + (item.baselineShim ?? 0);
    if (Number.isFinite(row.min) && Number.isFinite(row.max)) continue;
    if ((available == null && !Number.isFinite(row.max)) || row.min === "min-content" || row.min === "max-content") {
      row.base = Math.max(row.base, contribution);
    } else if (row.min === "auto") {
      row.base = Math.max(row.base, minimumContribution(item.box, contribution, item.width, true, row.max));
    }
    if (row.max?.fr == null && !Number.isFinite(row.max)) {
      row.growth = updateGrowth(row, contribution);
    }
  }
  for (const item of grid.items.filter((candidate) => candidate.rowSpan > 1)) {
    const spanned = rows.slice(item.row, item.row + item.rowSpan);
    sizeGridSpan(spanned, gap, item, item.height + (item.baselineShim ?? 0), item.width, true);
  }
  let canGrow = false;
  for (const row of rows) {
    if (row.growth === Infinity) row.growth = row.base;
    if (row.growth != null && row.growth > row.base) canGrow = true;
  }
  if (canGrow) maximizeGridTracks(rows, (available ?? Infinity) - gap * Math.max(0, grid.visibleRows - 1));
  // Fractional row tracks consume the definite block-axis space, just as
  // column fr tracks consume inline space. Empty grid items still stretch
  // into those tracks (e.g. a 2x2 game board sized by aspect-ratio).
  const flexible=grid.rowTracks.flatMap((track,index)=>track.max?.fr>0 && !grid.rowCollapsed[index] ? [index] : []);
  if(flexible.length){
    let fraction=0;
    if(available!=null){
      const leftover=available-gap*Math.max(0,grid.visibleRows-1)-rows.reduce((sum,row,index)=>sum+(flexible.includes(index)?0:row.base),0);
      const frozen=new Set();
      for(let guard=0;guard<=flexible.length;guard++){
        const active=flexible.filter(index=>!frozen.has(index));
        const factors=Math.max(1,active.reduce((sum,index)=>sum+grid.rowTracks[index].max.fr,0));
        const space=leftover-[...frozen].reduce((sum,index)=>sum+rows[index].base,0);
        fraction=Math.max(0,space/factors);
        const violators=active.filter(index=>rows[index].base>fraction*grid.rowTracks[index].max.fr);
        if(!violators.length)break;
        for(const index of violators)frozen.add(index);
      }
    }else fraction=Math.max(...flexible.map(index=>rows[index].base/Math.max(1,grid.rowTracks[index].max.fr)));
    for(const index of flexible)rows[index].base=Math.max(rows[index].base,fraction*grid.rowTracks[index].max.fr);
  }
  // Normal grid content alignment stretches auto tracks to fill a definite
  // height, so place-items:center centers inside the entire grid area.
  if (available != null && ["normal", "stretch", undefined].includes(alignment)) {
    const free = available - rows.reduce((sum, row) => sum + row.base, 0) - gap * Math.max(0, grid.visibleRows - 1);
    const stretchy = rows.filter((row, index) => !grid.rowCollapsed[index] && grid.rowTracks[index].max === "auto");
    if (free > 0 && stretchy.length) for (const row of stretchy) row.base += free / stretchy.length;
  }
  return rows.map((row) => row.base);
}

function resolveBreadth(breadth, available) {
  if (typeof breadth === "string" || breadth?.fr != null || breadth?.fitContent != null) return breadth;
  const value = available == null && breadth?.unit ? null : resolveLength(breadth, available);
  return Number.isFinite(value) ? value : "auto";
}

function trackStarts(sizes, collapsed, gap, origin) {
  const starts = [];
  let cursor = origin;
  let placedAny = false;
  sizes.forEach((size, index) => {
    if (!collapsed[index] && placedAny) cursor += gap;
    starts.push(cursor);
    cursor += size;
    if (!collapsed[index]) placedAny = true;
  });
  return starts;
}

function spanSize(sizes, collapsed, gap, start, span) {
  let total = 0;
  let visible = 0;
  for (let index = start; index < start + span; index++) {
    total += sizes[index] ?? 0;
    if (!collapsed[index]) visible++;
  }
  return total + gap * Math.max(0, visible - 1);
}

function gridIntrinsicWidth(ctx, box, kind) {
  const vertical=box.style?.writingMode?.startsWith('vertical');
  const gap = usedGap((vertical?box.style?.rowGap:box.style?.columnGap) ?? 0);
  const grid = gridStructure(ctx, box, null, gap, false, usedGap((vertical?box.style?.columnGap:box.style?.rowGap) ?? 0));
  const columns = sizeGridColumns(ctx, box, grid, 0, gap, false, kind);
  const visible = columns.filter((_, index) => !grid.columnCollapsed[index]);
  return columns.reduce((sum, size) => sum + size, 0) + gap * Math.max(0, visible.length - 1);
}

/** Measure a border-box height when placement does not need the text baseline. */
function measureBlockHeight(ctx, box, width) {
  if (box.replaced) {
    // Replaced content has no in-flow children. Use the same dimensions as
    // final placement without creating a temporary image fragment.
    const style = box.style;
    const padding = paddingBox(style, ctx.containing?.width ?? width);
    const border = borderWidths(style);
    const { height } = box.gridDimensions ?? imageDimensions(box.node, style?.width === "auto" ? width : box.marginBasis ?? ctx.containing?.width ?? width, ctx.containing?.height,
      box.flexAxis==='row' ? Math.max(0,width-padding[1]-padding[3]-border[1]-border[3]) : null);
    return height + padding[0] + padding[2] + border[0] + border[2];
  }
  // A resolved height determines the border box even when the item has
  // children. Use the same percentage basis and min/max order as placement.
  const basis = ctx.containing?.height ?? NaN;
  const style = stretchBox(box, null, basis, ctx.containing?.width ?? width).style;
  const height = numberOrNull(resolveLength(style?.height, basis));
  if (height != null) {
    const cellBlock = box.node.type === "table-cell" && !style.writingMode?.startsWith("vertical");
    const min = cellBlock ? 0 : numberOrNull(resolveLength(style.minHeight, basis)) ?? 0;
    const max = cellBlock ? Infinity : numberOrNull(resolveLength(style.maxHeight, basis)) ?? Infinity;
    const used = Math.max(min, Math.min(height, max));
    const padding = paddingBox(style, ctx.containing?.width ?? width);
    const border = borderWidths(style);
    const edges = padding[0] + padding[2] + border[0] + border[2];
    return style.boxSizing === "border-box" ? Math.max(edges, used) : used + edges;
  }
  return dryLayout(ctx, box, width).height;
}

/** Lays a box out off-screen to learn its height and baseline at a given width. */
function dryLayout(ctx, box, width) {
  const fragments = ctx.fragments;
  const boxes = ctx.boxes;
  ctx.fragments = [];
  ctx.boxes = [];
  const result = layoutBlock(ctx, box, 0, width, 0, false, null, true);
  ctx.fragments = fragments;
  ctx.boxes = boxes;
  return { height: result.height, baselineOffset: result.baseline };
}

function intrinsicSize(value) {
  return value === "min-content" || value === "max-content" || value === "fit-content" || value?.unit === "fit-content";
}

/** Resolves the used border-box width and horizontal margins of a block-level box. */
function resolveHorizontal(ctx, box, containingX, containingWidth, shrink, percentageBasis = containingWidth, forcedHeight = null, stretch=false) {
  const style = box.style;
  const padding = paddingBox(style, percentageBasis);
  const extra = padding[1] + padding[3] + borderWidths(style)[1] + borderWidths(style)[3];
  const borderBox = (value) => style?.boxSizing === "border-box" ? value : value + extra;
  const margin = marginBox(style, percentageBasis);
  box.marginBasis = percentageBasis;
  let marginLeft = numberOrZero(margin[3]);
  let marginRight = numberOrZero(margin[1]);
  const available = Math.max(0, containingWidth - marginLeft - marginRight);
  // Intrinsic measurements and the stretch limit are already border-box
  // quantities. A fit-content() argument uses the authored sizing box.
  const resolveWidth = value => {
    if (value === "stretch") return available;
    if (intrinsicSize(value)) {
      if (value === "min-content") return minContentWidth(ctx,box,true);
      if (value === "max-content") return maxContentWidth(ctx,box,true);
      const limit = value === "fit-content" ? available : borderBox(resolveLength(value.limit,percentageBasis));
      return Math.max(minContentWidth(ctx,box,true), Math.min(limit,maxContentWidth(ctx,box,true)));
    }
    const length = numberOrNull(resolveLength(value,percentageBasis));
    return length == null ? null : borderBox(length);
  };
  const specified = box.replaced ? null : resolveWidth(style?.width);
  const ratio = !box.replaced && specified == null ? preferredAspectRatio(style) : null;
  const ratioHeight = ratio == null ? null : style.height === "stretch" && ctx.containing?.height != null
    ? stretchSize(ctx.containing.height, margin[0], margin[2],
      padding[0]+padding[2]+borderWidths(style)[0]+borderWidths(style)[2], style.boxSizing === "border-box")
    : numberOrNull(resolveLength(style.height, ctx.containing?.height ?? NaN));
  let width;
  if (box.replaced) width = (box.gridDimensions ?? imageDimensions(box.node, percentageBasis, ctx.containing?.height, null, true)).width + extra;
  else if (specified != null) width = specified;
  else if (ratioHeight != null) width = borderBox(ratioHeight * ratio);
  else if (!stretch&&verticalTextBox(box)) width = verticalTextWidth(ctx, box, padding, forcedHeight) + extra;
  else if (shrink) {
    const preferred = maxContentWidth(ctx, box);
    width = Math.min(preferred, available);
    if (shrink === "fit-content" && preferred>available) width = Math.max(width,minContentWidth(ctx,box));
  }
  else width = available;
  const maxWidth = resolveWidth(style?.maxWidth);
  if (maxWidth != null) width = Math.min(width, maxWidth);
  const minWidth = resolveWidth(style?.minWidth);
  if (minWidth != null) width = Math.max(width, minWidth);
  width = Math.max(width, extra);

  const remaining = Math.max(0, containingWidth - width - marginLeft - marginRight);
  if (margin[3] === "auto" && margin[1] === "auto") {
    marginLeft += remaining / 2;
    marginRight += remaining / 2;
  } else if (margin[3] === "auto") {
    marginLeft += remaining;
  } else if (margin[1] === "auto") {
    marginRight += remaining;
  }
  return { x: containingX + marginLeft, width, marginLeft, marginRight };
}

// Anonymous flex/grid items share their parent RenderNode, but measure only
// their own text run. Never reuse the parent's intrinsic width for these boxes.
function sizeOverride(box, horizontal, minimum = false) {
  if (box.anonymous || box.table || box.style?.display === "table-cell") return null;
  // Size containment measures an empty multicol container, including
  // its columns and gaps. An explicit fallback replaces that total.
  const empty = horizontal && box.style?.localKeywords ? columnContribution(box, 0, minimum) : 0;
  return containedSize(box.node, horizontal, empty);
}

// The column width caps the min-content contribution of a single column
// and floors its max-content contribution. With auto width, the minimum
// also includes the column count and gaps.
function columnContribution(box, content, minimum) {
  const style = box.style, columns = style?.localKeywords;
  if (!columns || box.flex || box.grid || box.table || box.replaced || box.anonymous
    || style.writingMode !== "horizontal-tb") return content;
  const count = Number(columns.columnCount) || 1;
  const width = parseFloat(columns.columnWidth);
  if (Number.isFinite(width)) {
    if (minimum) return Math.min(width, content);
    content = Math.max(width, content);
  }
  if (count === 1) return content;
  const gap = style.columnGapNormal ? style.fontSize : usedGap(style.columnGap);
  return content * count + gap * (count - 1);
}

function maxContentWidth(ctx, box, unconstrained = false) {
  const cacheKey = box.anonymous ? box : box.node ?? box;
  const cached = unconstrained ? null : ctx.maxContent.get(cacheKey);
  if (cached != null) return cached;
  const style = box.style;
  const padding = paddingBox(style);
  const extra = padding[1] + padding[3] + borderWidths(style)[1] + borderWidths(style)[3];
  let width;
  const specified = unconstrained ? null : numberOrNull(style?.width);
  if (box.replaced) {
    width = imageDimensions(box.node, Infinity, null, null, true).width + extra;
  } else if (specified != null) {
    width = style.boxSizing === "border-box" ? specified : specified + extra;
  } else if ((width = sizeOverride(box, true)) != null) {
    width += extra;
  } else if (box.math) {
    width = mathContentWidth(mathPaintApi(ctx, lineFragment, resolveLength), box) + extra;
  } else if (box.table) {
    width = tableIntrinsicWidth(ctx, box, "max") + extra;
  } else if (box.grid) {
    width = gridIntrinsicWidth(ctx, box, "max") + extra;
  } else if (verticalTextBox(box)) {
    width = verticalTextWidth(ctx, box, padding) + extra;
  } else if (box.flex === "row") {
    const gap = horizontalFlexGap(style);
    const content = box.children.reduce((sum, child, index) => {
      const margin = marginBox(child.style);
      return sum + (index ? gap : 0) + maxContentWidth(ctx, child) + numberOrZero(margin[1]) + numberOrZero(margin[3]);
    }, 0);
    width = content + extra;
  } else {
    let content = 0;
    for (const child of box.children) {
      if (!isInFlow(child)) continue;
      if (child.kind === "ifc") {
        content = Math.max(content, inlineMaxContentWidth(ctx, child));
      } else {
        const margin = marginBox(child.style);
        content = Math.max(content, maxContentWidth(ctx, child) + numberOrZero(margin[1]) + numberOrZero(margin[3]));
      }
    }
    width = columnContribution(box, content, false) + extra;
  }
  if (unconstrained) return width;
  const maxWidth = numberOrNull(style?.maxWidth);
  if (maxWidth != null) width = Math.min(width, style.boxSizing === "border-box" ? maxWidth : maxWidth + extra);
  width = atLeastMinWidth(style, width, extra);
  ctx.maxContent.set(cacheKey, width);
  return width;
}

function minContentWidth(ctx, box, unconstrained = false) {
  const cacheKey = box.anonymous ? box : box.node ?? box;
  const cached = unconstrained ? null : ctx.minContent.get(cacheKey);
  if (cached != null) return cached;
  const style = box.style;
  const padding = paddingBox(style);
  const extra = padding[1] + padding[3] + borderWidths(style)[1] + borderWidths(style)[3];
  const specified = unconstrained ? null : numberOrNull(style?.width);
  const outer = (child) => {
    const margin = marginBox(child.style);
    return minContentWidth(ctx, child) + numberOrZero(margin[1]) + numberOrZero(margin[3]);
  };
  let width;
  if (!unconstrained && !box.anonymous && box.node?.compressible &&
      (style.width?.unit === "%" || style.width?.unit === "math") && !intrinsicSize(style.minWidth)) {
    // CSS Sizing 3 §5.2.1-2: the field's percentage depends on the very
    // width being measured. Resolve only this contribution against zero,
    // retaining fixed terms, box edges and any transferred minimum.
    const value = resolveLength(style.width, 0);
    const maximum = numberOrNull(resolveLength(style.maxWidth, 0)) ?? Infinity;
    const minimum = numberOrZero(resolveLength(style.minWidth, 0));
    const ratio = preferredAspectRatio(style);
    const transferred = ratio ? numberOrZero(resolveLength(style.minHeight, 0)) * ratio : 0;
    width = Math.max(extra, Math.max(minimum, transferred, Math.min(value, maximum)) +
      (style.boxSizing === "border-box" ? 0 : extra));
  } else if (box.replaced) {
    width = imageDimensions(box.node, Infinity, null, null, true).width + extra;
  } else if (specified != null) {
    width = style.boxSizing === "border-box" ? specified : specified + extra;
  } else if ((width = sizeOverride(box, true, true)) != null) {
    width += extra;
  } else if (box.math) {
    width = mathContentWidth(mathPaintApi(ctx, lineFragment, resolveLength), box) + extra;
  } else if (box.table) {
    width = tableIntrinsicWidth(ctx, box, "min") + extra;
  } else if (box.grid) {
    width = gridIntrinsicWidth(ctx, box, "min") + extra;
  } else if (verticalTextBox(box)) {
    width = verticalTextWidth(ctx, box, padding) + extra;
  } else if (box.flex === "row" && !wrapsFlex(style)) {
    const gap = horizontalFlexGap(style);
    width = box.children.reduce((sum, child, index) => sum + (index ? gap : 0) + outer(child), 0) + extra;
  } else {
    let content = 0;
    for (const child of box.children) {
      if (!isInFlow(child)) continue;
      content = Math.max(content, child.kind === "ifc" ? inlineMinContentWidth(ctx, child) : outer(child));
    }
    width = columnContribution(box, content, true) + extra;
  }
  if (unconstrained) return width;
  width = atLeastMinWidth(style, width, extra);
  ctx.minContent.set(cacheKey, width);
  return width;
}

/** min-width wins over the intrinsic width (and max-width); a percentage is of an unknown width here. */
function atLeastMinWidth(style, width, extra) {
  const minWidth = numberOrNull(style?.minWidth);
  return minWidth == null ? width : Math.max(width, style.boxSizing === "border-box" ? minWidth : minWidth + extra);
}

function verticalMargins(style, width) {
  const margin = marginBox(style, width);
  return { top: numberOrZero(margin[0]), bottom: numberOrZero(margin[2]) };
}

// Margin collapsing. A box collapses with its first/last in-flow child when
// it does not establish a BFC and has no border or padding on that side.

function collapsesThroughTop(box) {
  return !box.bfc && box.kind === "block" && !box.replaced
    && borderWidths(box.style)[0] === 0 && (box.style?.padding ?? ZERO_BOX)[0] === 0
    && box.children.find(isInFlow)?.kind === "block";
}

function selfCollapsing(box) {
  return !box.bfc && box.kind === "block" && !box.replaced
    && borderWidths(box.style).every(value => value === 0)
    && (box.style?.padding ?? ZERO_BOX).every(value => value === 0)
    && (box.style?.height === "auto" || box.style?.height === 0)
    && (numberOrNull(box.style?.minHeight) ?? 0) <= 0
    && box.children.every(child => !isInFlow(child) || selfCollapsing(child));
}

function collapsesThroughBottom(box) {
  return !box.bfc && box.kind === "block" && !box.replaced
    && borderWidths(box.style)[2] === 0 && (box.style?.padding ?? ZERO_BOX)[2] === 0
    && numberOrNull(box.style?.height) == null
    && box.children.findLast(isInFlow)?.kind === "block";
}

function collapsedContentWidth(ctx, box, containingWidth) {
  const placed = resolveHorizontal(ctx, box, 0, containingWidth, Boolean(box.table));
  const padding = paddingBox(box.style, containingWidth), border = borderWidths(box.style);
  return Math.max(1, placed.width - padding[1] - padding[3] - border[1] - border[3]);
}
function topStrut(ctx, box, containingWidth) {
  let result = marginStrut(verticalMargins(box.style, containingWidth).top);
  if (!collapsesThroughTop(box)) return result;
  const width = collapsedContentWidth(ctx, box, containingWidth);
  for (const child of box.children) {
    if (!isInFlow(child)) continue;
    if (child.kind !== "block") break;
    result = combineStruts(result, topStrut(ctx, child, width));
    if (!selfCollapsing(child)) break;
    result = combineStruts(result, bottomStrut(ctx, child, width));
  }
  return result;
}

function bottomStrut(ctx, box, containingWidth) {
  const own = marginStrut(verticalMargins(box.style, containingWidth).bottom);
  return collapsesThroughBottom(box) ? combineStruts(own,
    bottomStrut(ctx, box.children.findLast(isInFlow), collapsedContentWidth(ctx, box, containingWidth))) : own;
}

function isInFlow(child) {
  return child.kind !== "placeholder" && child.kind !== "anchors";
}

function marginStrut(value) {
  return value >= 0 ? { positive: value, negative: 0 } : { positive: 0, negative: value };
}

function combineStruts(left, right) {
  return {
    positive: Math.max(left.positive, right.positive),
    negative: Math.min(left.negative, right.negative),
  };
}

function strutValue(strut) {
  return strut.positive + strut.negative;
}

// ---------------------------------------------------------------------------
// Inline formatting context

function lineAlignment(style, last) {
  const align = style?.textAlign ?? "start";
  if (!last) return align;
  const final = style?.textAlignLast;
  if (!final || final === "auto") return align === "justify" ? "start" : align;
  return final === "match-parent" ? align : final;
}

function textAlignmentOffset(align, free, direction) {
  if (align === "center" || align === "-webkit-center") return free / 2;
  if (align === "start" || align === "end") return (align === "start") === (direction === "rtl") ? free : 0;
  if (align === "right" || align === "-webkit-right") return free;
  return 0;
}

// Vertical paragraphs use the same line breaker as horizontal ones, with
// logical advances and line extents. Floats still require physical exclusion.
function verticalTextBox(box) {
  const mode = box.style?.writingMode;
  if ((mode !== "vertical-lr" && mode !== "vertical-rl") || box.flex || box.grid || box.table || box.math) return false;
  const children = box.children;
  return children?.length === 1 && children[0].kind === "ifc"
    && children[0].items.every(item => item.kind === "text" || item.kind === "break" ||
      item.kind === "open" || item.kind === "close" || item.kind === "atomic" && !isFloat(item.box.style));
}

function autoVerticalInlineSize(ctx, ifc, available) {
  const preferred = inlineMaxContentWidth(ctx, ifc, true);
  const limit = available ?? (ctx.initialContainingBlock.height || Infinity);
  return preferred <= limit ? preferred : Math.max(limit, inlineMinContentWidth(ctx, ifc, true));
}

function verticalTextWidth(ctx, box, padding, forcedHeight = null) {
  const style = box.style;
  const border = borderWidths(style);
  const extra = padding[0] + padding[2] + border[0] + border[2];
  const basis = ctx.containing?.height;
  const definite = forcedHeight ?? numberOrNull(resolveLength(style.height, basis ?? NaN));
  const ifc = box.children[0];
  const inlineSize = definite == null ? autoVerticalInlineSize(ctx, ifc, basis)
    : Math.max(0, definite - (forcedHeight != null || style.boxSizing === "border-box" ? extra : 0));
  // Inline decorations can contribute one box per measured line. Only
  // the positioned pass below may publish those boxes.
  const first = ctx.fragments.length, firstBox = ctx.boxes.length;
  const width = layoutInline(ctx, ifc, 0, inlineSize, 0, null, {}).bottom;
  ctx.fragments.length = first;
  ctx.boxes.length = firstBox;
  return width;
}

function* verticalSegments(ctx, text, style) {
  let offset = 0;
  if (hasUprightText(text, style)) {
    for (const {segment, index} of GRAPHEME_SEGMENTER.segment(text)) {
      if (style?.textOrientation !== "upright" && !UPRIGHT_TEXT.test(segment)) continue;
      if (index > offset) {
        const span = text.slice(offset, index);
        yield {text:span, offset, advance:ctx.measure(span, style), sideways:true};
      }
      yield {text:segment, offset:index, advance:style?.fontSize ?? 16, sideways:false};
      offset = index + segment.length;
    }
  }
  if (offset < text.length) {
    const span = text.slice(offset);
    yield {text:span, offset, advance:ctx.measure(span, style), sideways:true};
  }
}

function layoutVerticalText(ctx, ifc, x, y, width, inlineSize) {
  const first = ctx.fragments.length, firstBox = ctx.boxes.length;
  const pending = [];
  layoutInline(ctx, ifc, 0, inlineSize, 0, null, {width, pending});
  const fromRight = ifc.style.writingMode === "vertical-rl";
  // Rotate the line boxes and the text into the same physical columns.
  const columnX=(offset,size)=>x+(fromRight?width-offset-size:offset);
  for(let i=firstBox;i<ctx.boxes.length;i++){
    const box=ctx.boxes[i];
    ctx.boxes[i]={...box,x:columnX(box.y,box.height),y:y+box.x,width:box.height,height:box.width};
  }
  for (let i = first; i < ctx.fragments.length; i++) {
    const line = ctx.fragments[i];
    const column = columnX(line.y,line.height);
    const runs = [];
    for (const run of line.runs) {
      if (run.type === "atomic") {
        runs.push({...run, x:columnX(run.y,run.height), y:y+run.x, width:run.height, height:run.width});
        continue;
      }
      let cursor = y + run.x;
      for (const {text, offset, advance, sideways} of verticalSegments(ctx, run.text, run.style)) {
        const height = offset + text.length === run.text.length
          ? Math.max(0, y + run.x + run.width - cursor) : advance;
        runs.push({ ...run, text, sourceStart: run.sourceStart + offset,
          start: run.start + offset, end: run.start + offset + text.length,
          x: column, y: cursor, width: line.height, height,
          vertical: true, sideways, textOffset: run.y - line.y });
        cursor += height;
      }
    }
    const anchors=line.anchors?.map(a=>({nodeId:a.nodeId,x:columnX(a.y??line.y,a.height??line.height),
      y:y+a.x,width:a.height??line.height,height:0}));
    const verticalBaseline=ifc.style.textOrientation==='sideways'&&line.baseline!=null
      ?line.height-(line.baseline-line.y):line.height/2;
    ctx.fragments[i] = { ...line, x: column, y: y + line.x, width: line.height, height: line.width, baseline: null, verticalBaseline, runs,
      ...(anchors?{anchors}:{}) };
  }
  // Independent formatting contexts keep their own physical dimensions
  // and writing mode. Lay them out only after converting their origins.
  for (const atom of pending) layoutBlock(ctx, atom.box, columnX(atom.y,atom.height), atom.height, y+atom.x);
}

function verticalAtomic(ctx, ifc, box, width = ctx.containing?.width ?? ctx.initialContainingBlock.width) {
  const atom = measureAtomic(ctx, box, width);
  const fromRight = ifc.style.writingMode === "vertical-rl";
  return {
    width:atom.height, height:atom.width,
    baseline:ifc.style.textOrientation === "sideways" ? atom.width : atom.width / 2,
    marginLeft:atom.marginTop, marginRight:atom.marginBottom,
    marginTop:fromRight ? atom.marginRight : atom.marginLeft,
    marginBottom:fromRight ? atom.marginLeft : atom.marginRight,
  };
}

function layoutInline(ctx, ifc, x, width, y, budget = null, vertical = null) {
  const paragraph = buildParagraph(ctx, ifc, width);
  const atoms = new Map();
  const atomFor = (run) => {
    let atom = atoms.get(run);
    if (!atom) {
      atom = vertical ? verticalAtomic(ctx, ifc, run.box, vertical.width) : measureAtomic(ctx, run.box, width);
      atoms.set(run, atom);
    }
    return atom;
  };
  // Percentage sizes of inline images.
  atomFor.containing = ctx.containing;
  atomFor.vertical = vertical;
  const spec=ifc.style?.textIndent,flags=spec?.unit==='indent'?spec.suffix:'';
  const indent=numberOrZero(resolveLength(flags?spec.length:spec,width));
  const cached=paragraph.lineWidth===width&&paragraph.indent===indent&&paragraph.indentFlags===flags;
  let lines=cached?paragraph.lines:breakLines(ctx,paragraph,width,atomFor,indent,flags);
  // Dry and final placement use the same breaks for text at the same width.
  // Replaced and atomic inlines can depend on the new containing height.
  if (paragraph.textOnly && !cached) {
    paragraph.indent = indent;
    paragraph.indentFlags=flags;
    paragraph.lineWidth = width;
    paragraph.lines = lines;
  }
  // Legacy line clamping applies to a vertical -webkit-box, not ordinary blocks.
  const clamp = budget ? budget.remaining : ifc.style?.webkitBoxOrient === "vertical"
    && ["-webkit-box", "-webkit-inline-box"].includes(ifc.style?.display)
    ? ifc.style.webkitLineClamp : null;
  if (clamp && lines.length > clamp) {
    lines = lines.slice(0, clamp);
    lines[clamp - 1] = { ...lines[clamp - 1], clamped: true };
  }
  if (budget) budget.remaining -= lines.length;
  let cursor = y;
  let baseline = null;
  // Each empty inline is anchored once, on the first line reaching its offset.
  paragraph.anchorsPlaced = new Set();
  // Content of empty inlines alone makes no line, but a zero-height one (CSS 2 §9.4.2): the
  // elements still have their place at its start, which geometry and observers read.
  if (!lines.length && paragraph.emptyInlines?.length) {
    const alignment = lineAlignment(ifc.style, true);
    const at = x + textAlignmentOffset(alignment === "justify" ? "center" : alignment, width, ifc.style?.direction);
    ctx.fragments.push(lineFragment(ifc.node.id, ifc.style, "", [], [], at, y, 0, 0, y,
      paragraph.emptyInlines.flatMap(anchor=>{
        if (!anchor.absolute) return [{nodeId:anchor.nodeId,x:at}];
        setStaticPosition(ctx,anchor.absolute,{x:at,y});
        return [];
      })));
  }
  for (const line of lines) {
    const offset = line.indent;
    const placed = placeLine(ctx, ifc, paragraph, line, ifc.style?.direction === 'rtl' ? x : x + offset,
      width - offset, cursor, atomFor, line.forced || line === lines[lines.length - 1]);
    cursor += placed.height;
    baseline = placed.baseline;
  }
  return { bottom: cursor, baseline };
}

function inlineMaxContentWidth(ctx, ifc, vertical = false) {
  const paragraph = buildParagraph(ctx, ifc);
  const atomFor = (run) => {
    if (vertical) return verticalAtomic(ctx, ifc, run.box);
    const margin = marginBox(run.box.style);
    return {
      width: maxContentWidth(ctx, run.box),
      marginLeft: numberOrZero(margin[3]),
      marginRight: numberOrZero(margin[1]),
    };
  };
  const lines = breakLines(ctx, paragraph, Infinity, atomFor);
  return Math.max(0, ...lines.map((line) => line.width));
}

/** The widest unbreakable piece: the narrowest width without overflow. */
function inlineMinContentWidth(ctx, ifc, vertical = false) {
  const paragraph = buildParagraph(ctx, ifc);
  const atomFor = (run) => {
    if (vertical) return verticalAtomic(ctx, ifc, run.box);
    const margin = marginBox(run.box.style);
    return {
      width: minContentWidth(ctx, run.box),
      marginLeft: numberOrZero(margin[3]),
      marginRight: numberOrZero(margin[1]),
    };
  };
  return Math.max(0, ...paragraph.pieces.map((piece) =>
    rangeWidth(ctx, paragraph, piece.start, piece.end, atomFor)
      - trailingHangWidth(ctx, paragraph, piece.end, atomFor)));
}

/**
 * Converts inline items into one paragraph string plus runs. Collapsible white
 * space is collapsed across element boundaries; atomic inlines become U+FFFC.
 */
function buildParagraph(ctx, ifc, containingWidth = 0) {
  if (ifc.paragraph && (ifc.paragraphWidth === null || ifc.paragraphWidth === containingWidth)) return ifc.paragraph;
  let text = "";
  const runs = [];
  const forced = new Map();
  let breakNodes;
  const stack = [];
  const inlineState = new Map();
  // Inline elements holding nothing that lays out (<span></span>, a custom element awaiting its
  // content): each still has a place in the line, where a zero-width box is anchored for its
  // geometry (getBoundingClientRect, IntersectionObserver), as CSS 2 §9.4.2 gives empty inlines.
  const emptyInlines = [];
  let pendingOpens = [];
  let afterSpace = true;
  let widthDependent = false;
  let textOnly = true;

  const lastCollapsibleRun = () => {
    const run = runs.at(-1);
    return run && run.end > run.start && run.collapsible && text[run.end - 1] === " " ? run : null;
  };
  const trimTrailingSpace = () => {
    const run = lastCollapsibleRun();
    if (run && run.end === text.length) {
      run.end--;
      text = text.slice(0, -1);
    }
  };
  // The baseline shift of the innermost open inline, its ancestors' included.
  const openRaise = () => stack.length ? inlineState.get(stack[stack.length - 1]).raise : 0;
  const openStyle = () => stack.length ? inlineState.get(stack[stack.length - 1]).style : ifc.style;
  const pushRun = (run, value) => {
    run.raise = openRaise() + (run.kind === "image" || run.kind === "atomic" ? baselineShift(run.style, openStyle()) : 0);
    run.index = runs.length;
    run.start = text.length;
    text += value;
    run.end = text.length;
    run.inlines = [...stack];
    run.opens = pendingOpens;
    run.closes = [];
    for (const open of pendingOpens) inlineState.get(open).firstRun = run;
    pendingOpens = [];
    for (const inline of stack) inlineState.get(inline).lastRun = run;
    runs.push(run);
  };

  function forceBreak(node=null) {
    trimTrailingSpace();
    const index=forced.get(text.length)??0;
    if(node){
      breakNodes??=new Map();
      let nodes=breakNodes.get(text.length);
      if(!nodes)breakNodes.set(text.length,nodes=[]);
      nodes[index]=node;
    }
    forced.set(text.length,index+1);
    afterSpace = true;
  }
  function collapseText(item, source, sourceStart=0) {
    let value = source.replace(/[\t\n\f\r ]+/g, " ");
    const skip=afterSpace && value.startsWith(" ");
    if (skip) value=value.slice(1);
    if (value) {
      const run={kind:"text", nodeId:item.node.id, domNode:item.node.domNode, style:item.style, collapsible:true, wrap:item.wrap,sourceStart};
      if(value.length!==source.length||item.offsets)run.collapsedSource={source,skip,base:sourceStart,length:value.length,offsets:item.offsets};
      pushRun(run,value);
      afterSpace = value.endsWith(" ");
    }
  }
  for (const item of ifc.items) {
    if (item.kind === "placeholder") {
      emptyInlines.push({absolute:item.box,offset:text.length});
    } else if (item.kind === "open") {
      const {margin, padding} = item.style ?? {};
      widthDependent ||= typeof margin?.[1] === 'object' || typeof margin?.[3] === 'object'
        || typeof padding?.[1] === 'object' || typeof padding?.[3] === 'object';
      const raise = openRaise() + baselineShift(item.style, openStyle());
      stack.push(item.node);
      inlineState.set(item.node, { style: item.style, firstRun: null, lastRun: null, raise });
      pendingOpens.push(item.node);
    } else if (item.kind === "close") {
      const index = stack.lastIndexOf(item.node);
      if (index >= 0) stack.splice(index, 1);
      pendingOpens = pendingOpens.filter((node) => node !== item.node);
      const state = inlineState.get(item.node);
      if (state && !state.firstRun) emptyInlines.push({ nodeId: item.node.id, offset: text.length, style: state.style, raise: state.raise });
      state?.lastRun?.closes.unshift(item.node);
    } else if (item.kind === "text") {
      let value = String(item.text).replace(/\r\n?/g, "\n");
      if (item.preserve) {
        const pieces = value.split("\n");
        let sourceStart=0;
        pieces.forEach((piece, index) => {
          if (index > 0) forced.set(text.length, (forced.get(text.length) ?? 0) + 1);
          if (piece) {
            const run={ kind: "text", nodeId: item.node.id, domNode: item.node.domNode, style: item.style, collapsible: false, wrap: item.wrap, sourceStart };
            if(item.offsets)run.collapsedSource={base:sourceStart,length:piece.length,offsets:item.offsets};
            pushRun(run,piece);
          }
          sourceStart+=piece.length+1;
        });
        afterSpace = false;
      } else if (item.preserveBreaks) {
        const pieces = value.split("\n");
        let sourceStart=0;
        for (let i=0; i<pieces.length; i++) {
          if (i) forceBreak();
          collapseText(item, pieces[i],sourceStart);
          sourceStart+=pieces[i].length+1;
        }
      } else {
        collapseText(item, value);
      }
    } else if (item.kind === "break") {
      forceBreak(item.node);
    } else if (item.kind === "image" || item.kind === "atomic") {
      textOnly = false;
      pushRun({ kind: item.kind, nodeId: item.node.id, style: item.node.style ?? null, node: item.node, box: item.box, wrap: item.wrap!==false }, "￼");
      afterSpace = false;
    }
  }
  trimTrailingSpace();

  const visibleRuns = runs;
  for (const run of visibleRuns) {
    run.startInset = run.opens.reduce((sum, node) => sum + inlineInsets(inlineState.get(node).style, containingWidth).left, 0);
    run.endInset = run.closes.reduce((sum, node) => sum + inlineInsets(inlineState.get(node).style, containingWidth).right, 0);
  }

  const runAt = new Array(text.length);
  for (const run of visibleRuns) for (let index = run.start; index < run.end; index++) runAt[index] = run;
  const opportunities = new Set();
  let graphemes = null;
  // Printable ASCII consists of single-column, single-code-unit graphemes.
  // Most need only a space scan. Atomic inlines take the Unicode path.
  if (!/[^ -~]/.test(text)) {
    if (visibleRuns.some(run => run.wrap && (run.style?.lineBreak === "anywhere" || run.style?.wordBreak === "break-all"))) {
      for (let i = 1; i < text.length; i++) {
        const run = runAt[i];
        if (!run.wrap || !runAt[i-1].wrap) continue;
        if (text[i-1] === " " || run.style?.lineBreak === "anywhere" && (text[i] !== " " || run.style.whiteSpace === "break-spaces") ||
            run.style?.wordBreak === "break-all" && /[a-z0-9]/i.test(text[i-1]) && /[a-z0-9]/i.test(text[i]))
          opportunities.add(i);
      }
    } else {
      for (let index = text.indexOf(" "); index !== -1; index = text.indexOf(" ", index + 1)) {
        if (runAt[index]?.wrap) opportunities.add(index + 1);
      }
    }
    if (text.includes("-") || text.includes("|")) for (const match of text.matchAll(/[|-]/g)) {
      const i = match.index;
      if (runAt[i].wrap && runAt[i+1]?.wrap &&
          (text[i] === "|" || i > 0 && !/[0-9]/.test(text[i+1]))) opportunities.add(i+1);
    }
  } else {
    graphemes = [...GRAPHEME_SEGMENTER.segment(text)];
    unicodeOpportunities(graphemes,runAt,opportunities);
  }

  const pieces = [];
  let start = 0;
  const pushPiece = (end, forcedCount) => {
    const first=pieces.length;
    pieces.push({ start, end, forced: forcedCount > 0 });
    for (let count = 1; count < forcedCount; count++) pieces.push({ start: end, end, forced: true });
    if(forcedCount&&breakNodes)breakNodes.get(end)?.forEach((node,i)=>{pieces[first+i].breakNode=node;});
    start = end;
  };
  for (let position = 0; position <= text.length; position++) {
    const forcedCount = forced.get(position) ?? 0;
    if (forcedCount > 0) pushPiece(position, forcedCount);
    else if (position > start && (opportunities.has(position) || position === text.length)) pushPiece(position, 0);
  }

  ifc.paragraphWidth = widthDependent ? containingWidth : null;
  ifc.paragraph = { text, runs: visibleRuns, runAt, pieces, inlineState, graphemes, emptyInlines, textOnly };
  return ifc.paragraph;
}

// Unicode segments are ordered by UTF-16 offset. Printable ASCII paragraphs
// use their string offsets directly and do not need a segment table.
function firstGraphemeAt(graphemes, offset) {
  if (!graphemes) return offset;
  let low = 0, high = graphemes.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (graphemes[middle].index < offset) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** CSS Text 3 §5.2/§5.5: breaking inside a word needs overflow-wrap or word-break. */
function mayBreakWithinWords(paragraph, piece) {
  const run = paragraph.runAt[piece.start];
  const style = run?.style;
  // white-space: nowrap / pre never wrap, whatever overflow-wrap says.
  if (!style || run.wrap === false) return false;
  return (style.overflowWrap ?? "normal") !== "normal" || style.wordBreak === "break-all" || style.wordBreak === "break-word";
}

/**
 * text-overflow: ellipsis (CSS Overflow 3 §3): a line wider than a clipping
 * block container loses content from its end, at grapheme boundaries, to make
 * room for "…". Mutates `segments`; returns the ellipsis to append, or null.
 */
function truncateForEllipsis(ctx, style, paragraph, segments, line, width) {
  if (!line.clamped && (style?.textOverflow !== "ellipsis" || style.overflowX !== "clip" || line.width <= width + 0.5)) return null;
  const lastText = [...segments].reverse().find((segment) => segment.run.kind === "text");
  if (!lastText) return null;
  const text = "\u2026";
  const ellipsisWidth = ctx.measure(text, lastText.run.style);
  let budget = width - ellipsisWidth;
  let keep = 0;
  for (; keep < segments.length; keep++) {
    const segment = segments[keep];
    if (segment.width <= budget) {
      budget -= segment.width;
      continue;
    }
    if (segment.run.kind === "text") {
      // The longest grapheme-aligned prefix that fits.
      let end = segment.start;
      let used = 0;
      const graphemes = paragraph.graphemes;
      const limit = firstGraphemeAt(graphemes, segment.end);
      for (let i = firstGraphemeAt(graphemes, segment.start); i < limit; i++) {
        const index = graphemes ? graphemes[i].index : i;
        const graphemeEnd = index + (graphemes ? graphemes[i].segment.length : 1);
        const next = ctx.measure(paragraph.text.slice(segment.start, graphemeEnd), segment.run.style);
        if (next > budget) break;
        end = graphemeEnd;
        used = next;
      }
      if (end > segment.start) {
        segments[keep] = { ...segment, end, width: used };
        keep++;
      }
    }
    break;
  }
  segments.splice(keep);
  const lineWidth = segments.reduce((sum, segment) => sum + segment.width, 0) + ellipsisWidth;
  return { text, width: ellipsisWidth, lineWidth, run: lastText.run, metrics: textMetrics(ctx, lastText.run.style) };
}

// An explicitly empty source with no alternative text falls back to an
// empty inline unless both dimensions (or a ratio) determine its size.
// A missing source and a pending fetch still use normal replaced sizing.
function inlineImageDimensions(node, width, height, widthOnly = false) {
  if (node.emptyImageSource && !node.resource && node.style?.display === "inline" &&
      preferredAspectRatio(node.style) == null &&
      (node.style.width === "auto" || node.style.height === "auto")) return {width:0, height:0};
  return imageDimensions(node, width, height, null, widthOnly);
}

/** Space beside an inline replaced element's content: its margins, borders and padding. */
function inlineImageMargins(node, width = 0) {
  const margin = marginBox(node.style, width);
  const border = borderWidths(node.style);
  const padding = paddingBox(node.style, width);
  return {
    left: numberOrZero(margin[3]) + border[3] + padding[3],
    right: numberOrZero(margin[1]) + border[1] + padding[1],
  };
}

/** The same above and below its content (its margin box sits on the line). */
function inlineImageVerticalInsets(node, width = 0) {
  const margin = marginBox(node.style, width);
  const border = borderWidths(node.style);
  const padding = paddingBox(node.style, width);
  return {
    top: numberOrZero(margin[0]) + border[0] + padding[0],
    bottom: numberOrZero(margin[2]) + border[2] + padding[2],
  };
}

/**
 * How far vertical-align raises a box's baseline above its parent's (CSS 2 §10.8.1), in px:
 * a computed length as it is (negative lowers), and sub and super from the parent's font size
 * as Blink sets them. The other keywords align to the line, not by a shift, and answer 0.
 */
function baselineShift(style, parentStyle) {
  const align = style?.verticalAlign;
  if (typeof align === "number" && Number.isFinite(align)) return align;
  if (align !== "sub" && align !== "super") return 0;
  const parentSize = parentStyle?.fontSize ?? style?.fontSize ?? 16;
  return align === "super" ? parentSize / 3 + 1 : -(parentSize / 5 + 1);
}

/**
 * The top of an inline image relative to the baseline (CSS 2 §10.8.1
 * vertical-align), with the line's text metrics for text-top/text-bottom.
 */
function inlineImageTop(style, height, metrics) {
  switch (style?.verticalAlign) {
    case "text-bottom":
      return metrics.descent - height;
    case "text-top":
      return -metrics.ascent;
    case "middle":
      // Centred on the baseline plus half the x-height (about 0.25em).
      return -(style.fontSize ?? 16) * 0.25 - height / 2;
    default:
      return -height;
  }
}

function inlineInsets(style, width = 0) {
  const margin = marginBox(style, width);
  const padding = paddingBox(style, width);
  const border = borderWidths(style);
  const vertical=style?.writingMode==='vertical-rl'||style?.writingMode==='vertical-lr';
  const start=vertical?0:3,end=vertical?2:1;
  const startMargin=numberOrZero(margin[start]),endMargin=numberOrZero(margin[end]);
  return {
    left: startMargin + border[start] + padding[start],
    right: endMargin + border[end] + padding[end],
    startMargin,endMargin,
  };
}

function rangeWidth(ctx, paragraph, start, end, atomFor) {
  let width = 0;
  if (start >= end) return 0;
  // runAt covers each UTF-16 unit of paragraph text. Visit only the runs
  // intersecting this piece, including any inline boundaries inside it.
  const last = paragraph.runAt[end - 1].index;
  for (let index = paragraph.runAt[start].index; index <= last; index++) {
    const run = paragraph.runs[index];
    if (run.start >= start) width += run.startInset;
    if (run.end <= end) width += run.endInset;
    width += runSliceWidth(ctx, run, Math.max(start, run.start), Math.min(end, run.end), paragraph.text, atomFor);
  }
  return width;
}

function runSliceWidth(ctx, run, start, end, text, atomFor) {
  if (end <= start) return 0;
  if (run.kind === "image") {
    const margins = inlineImageMargins(run.node, atomFor.containing?.width ?? 0);
    const containing = atomFor.containing;
    return inlineImageDimensions(run.node, containing?.width ?? Infinity, containing?.height, true).width + margins.left + margins.right;
  }
  if (run.kind === "atomic") {
    const atom = atomFor(run);
    return atom.width + atom.marginLeft + atom.marginRight;
  }
  const slice = text.slice(start, end);
  const mode = run.style?.writingMode;
  if ((mode === "vertical-lr" || mode === "vertical-rl") && hasUprightText(slice, run.style)) {
    let width = 0;
    for (const segment of verticalSegments(ctx, slice, run.style)) width += segment.advance;
    return width;
  }
  return ctx.measure(slice, run.style);
}

function trailingHangWidth(ctx, paragraph, end, atomFor) {
  const run = paragraph.runAt[end - 1];
  if (!run?.collapsible || paragraph.text[end - 1] !== " ") return 0;
  return runSliceWidth(ctx, run, end - 1, end, paragraph.text, atomFor);
}

function breakLines(ctx, paragraph, availableWidth, atomFor, indent = 0, flags = '') {
  const first=flags.includes('hanging')?0:indent;
  const rest=indent-first,afterBreak=flags.includes('each-line')?first:rest;
  let offset=first,maxWidth=availableWidth-offset;
  const lines = [];
  let line = null;
  const finish = () => {
    if (!line) return;
    let end = line.end;
    while (end > line.start && paragraph.runAt[end - 1]?.collapsible && paragraph.text[end - 1] === " ") end--;
    // Use the same piece-wise sum the break decision used, so a max-content
    // width measured here never wraps when laid out at exactly that width.
    lines.push({ start: line.start, end, width: line.width - (line.hang ?? 0), indent:offset });
    offset=rest;
    maxWidth=availableWidth-offset;
    line = null;
  };

  for (const piece of paragraph.pieces) {
    const width = rangeWidth(ctx, paragraph, piece.start, piece.end, atomFor);
    const hang = trailingHangWidth(ctx, paragraph, piece.end, atomFor);
    if (line && line.width + width - hang > maxWidth + 0.01) finish();
    if (!line && width - hang > maxWidth + 0.01 && piece.end - piece.start > 1 && mayBreakWithinWords(paragraph, piece)) {
      // Emergency break inside an unbreakable piece, one grapheme at a time
      // (only where overflow-wrap or word-break allow it; otherwise it overflows).
      let start = piece.start;
      let used = 0;
      const graphemes = paragraph.graphemes;
      const limit = firstGraphemeAt(graphemes, piece.end);
      for (let i = firstGraphemeAt(graphemes, piece.start); i < limit; i++) {
        const index = graphemes ? graphemes[i].index : i;
        const graphemeEnd = index + (graphemes ? graphemes[i].segment.length : 1);
        const graphemeWidth = rangeWidth(ctx, paragraph, index, graphemeEnd, atomFor);
        if (index > start && used + graphemeWidth > maxWidth + 0.01) {
          line = { start, end: index, width: used, hang: 0 };
          finish();
          start = index;
          used = 0;
        }
        used += graphemeWidth;
      }
      line = { start, end: piece.end, width: used, hang: 0 };
    } else if (line) {
      line.end = piece.end;
      line.width += width;
      line.hang = hang;
    } else {
      line = { start: piece.start, end: piece.end, width, hang };
    }
    if (piece.forced) {
      line ??= { start: piece.end, end: piece.end, width: 0, hang: 0 };
      finish();
      lines[lines.length - 1].forced = true;
      if(piece.breakNode)lines[lines.length-1].breakNode=piece.breakNode;
      offset=afterBreak;
      maxWidth=availableWidth-offset;
    }
  }
  finish();
  return lines;
}

function placeLine(ctx, ifc, paragraph, line, x, width, y, atomFor, finalLine) {
  const style = ifc.style;
  let alignment = lineAlignment(style, finalLine);
  const free = Math.max(0, width - line.width);
  // Expand inter-word opportunities only in the output. Keep break widths
  // and source offsets reusable at another container width.
  const justify = alignment === 'justify' && free > 0 && Number.isFinite(free);
  let spaces = 0;
  const segments = [];
  const last = line.end > line.start ? paragraph.runAt[line.end - 1].index : -1;
  for (let index = paragraph.runAt[line.start]?.index ?? 0; index <= last; index++) {
    const run = paragraph.runs[index];
    let start = Math.max(line.start, run.start);
    const end = Math.min(line.end, run.end);
    if (end <= start) continue;
    if (justify && run.kind === 'text') {
      for (let i = start; i < end && i + 1 < line.end; i++) {
        if (paragraph.text[i] !== ' ' || i === line.start) continue;
        segments.push({run, start, end:i+1, width:runSliceWidth(ctx,run,start,i+1,paragraph.text,atomFor), space:true});
        spaces++;
        start = i + 1;
      }
      if (start === end) continue;
    }
    segments.push({ run, start, end, width: runSliceWidth(ctx, run, start, end, paragraph.text, atomFor) });
  }
  if (spaces) {
    const extra = free / spaces;
    for (const segment of segments) if (segment.space) segment.width += extra;
  } else if (alignment === 'justify') alignment = finalLine ? 'center' : 'start';

  // Vertical metrics: align every item on a shared baseline, including the
  // container's strut.
  const strut = textMetrics(ctx, style);
  let ascent = strut.ascent;
  let descent = strut.descent;
  // Top/bottom alignment uses the final line edges. Keep their margin boxes
  // out of the baseline calculation, then enlarge the line only as needed.
  let topHeight=0,bottomHeight=0;
  for (const segment of segments) {
    const { run } = segment;
    if (run.kind === "image") {
      segment.dimensions = inlineImageDimensions(run.node, width, ctx.containing?.height);
      segment.insets = inlineImageVerticalInsets(run.node, width);
      const outerHeight = segment.dimensions.height + segment.insets.top + segment.insets.bottom;
      if(run.style?.verticalAlign==='top'){
        topHeight=Math.max(topHeight,outerHeight);
        continue;
      }
      if(run.style?.verticalAlign==='bottom'){
        bottomHeight=Math.max(bottomHeight,outerHeight);
        continue;
      }
      segment.imageTop = inlineImageTop(run.node.style, outerHeight, strut) - (run.raise ?? 0);
      ascent = Math.max(ascent, -segment.imageTop);
      descent = Math.max(descent, segment.imageTop + outerHeight);
    } else if (run.kind === "atomic") {
      const atom = atomFor(run);
      const outerHeight=atom.marginTop+atom.height+atom.marginBottom;
      if(isFloat(run.style)||run.style?.verticalAlign==='top'){
        topHeight=Math.max(topHeight,outerHeight);
        continue;
      }
      if(run.style?.verticalAlign==='bottom'){
        bottomHeight=Math.max(bottomHeight,outerHeight);
        continue;
      }
      // A raised (vertical-align) box rises above the baseline by its shift too.
      const atomAscent = (run.style?.verticalAlign === "middle"
        ? -inlineImageTop(run.style, outerHeight, strut)
        : atom.marginTop + (atom.baseline ?? atom.height)) + (run.raise ?? 0);
      segment.atomAscent = atomAscent;
      ascent = Math.max(ascent, atomAscent);
      descent = Math.max(descent, outerHeight - atomAscent);
    } else {
      segment.metrics = textMetrics(ctx, run.style, paragraph.text.slice(segment.start,segment.end));
      ascent = Math.max(ascent, segment.metrics.ascent + (run.raise ?? 0));
      descent = Math.max(descent, segment.metrics.descent - (run.raise ?? 0));
    }
  }
  ascent=Math.max(ascent,bottomHeight-descent);
  const baselineY = y + ascent;
  const lineHeight = Math.max(ascent + descent,topHeight);

  // Horizontal alignment.
  const lineX = x + textAlignmentOffset(alignment, free, style?.direction);

  const ellipsis = truncateForEllipsis(ctx, style, paragraph, segments, line, width);

  let cursor = lineX;
  const edges = new Map();
  const runs = [];
  const atomsToPlace = [];
  // Relatively positioned inline boxes move their contents (CSS 2 §9.4.3);
  // an offset adds to those of the inline boxes around it.
  const containing = ctx.containing;
  const offsets = new Map();
  const offsetOf = (node, style, outer) => {
    if (!offsets.has(node)) {
      const own = relativeOffset(style, containing);
      offsets.set(node, own ? { x: outer.x + own.x, y: outer.y + own.y } : outer);
    }
    return offsets.get(node);
  };
  const runOffset = (run) => {
    let offset = ZERO_OFFSET;
    for (const node of run.inlines) offset = offsetOf(node, paragraph.inlineState.get(node).style, offset);
    return run.kind === "image" ? offsetOf(run.node, run.node.style, offset) : offset;
  };
  // Float boxes are still atomic on this line. Anchor them to the physical
  // edges before applying text alignment to the remaining in-flow content.
  let ordered=segments, afterLeft, firstRight, rightFloatWidth=0;
  if (segments.some(({run})=>run.kind==="atomic" && isFloat(run.style))) {
    const left=[], right=[], content=[];
    for (const segment of segments) {
      const {run}=segment;
      if (run.kind!=="atomic" || !isFloat(run.style)) content.push(segment);
      else if (rightFloat(run.style)) {
        right.push(segment);
        rightFloatWidth+=segment.width;
      } else left.push(segment);
    }
    right.reverse();
    ordered=[...left,...content,...right];
    if (left.length) {
      cursor=x;
      afterLeft=content[0];
    }
    firstRight=right[0];
  }
  // An empty inline's box is its own font's content area on the line's baseline, as a
  // non-empty inline box's is (CSS 2 §10.6.1), raised as its vertical-align says.
  const anchorBox = (anchor) => {
    const metrics = textMetrics(ctx, anchor.style ?? style);
    return { y: baselineY - metrics.contentAscent - (anchor.raise ?? 0), height: metrics.contentHeight };
  };
  // Empty inlines due on this line, each anchored where the line reaches its offset.
  const anchors = [];
  const placed = paragraph.anchorsPlaced ??= new Set();
  const dueAnchors = paragraph.emptyInlines?.filter((anchor) => !placed.has(anchor)
    && Math.min(anchor.offset, paragraph.text.length) <= line.end) ?? [];
  const anchorUpTo = (offset) => {
    for (const anchor of dueAnchors) {
      if (placed.has(anchor) || Math.min(anchor.offset, paragraph.text.length) > offset) continue;
      placed.add(anchor);
      if (anchor.absolute) setStaticPosition(ctx,anchor.absolute,{x:cursor,y});
      else anchors.push({ nodeId: anchor.nodeId, x: cursor, ...anchorBox(anchor) });
    }
  };
  for (const segment of ordered) {
    const { run } = segment;
    if (segment === afterLeft) cursor += lineX - x;
    if (segment === firstRight) cursor = Math.max(cursor, x + width - rightFloatWidth);
    if (dueAnchors.length) anchorUpTo(segment.start);
    if (segment.start === run.start) {
      for (const node of run.opens) {
        const insets = inlineInsets(paragraph.inlineState.get(node).style, width);
        edges.set(node, { ...edges.get(node), left: cursor + insets.startMargin });
        cursor += insets.left;
      }
    }
    const segmentWidth = segment.width;
    const shift = runOffset(run);
    const common = {
      nodeId: run.nodeId,
      text: run.kind === "text" ? paragraph.text.slice(segment.start, segment.end) : "",
      sourceStart:(run.sourceStart??0)+segment.start-run.start,
      start: segment.start - line.start,
      end: segment.end - line.start,
      style: run.style ?? style,
    };
    if (run.collapsedSource) common.collapsedSource=run.collapsedSource;
    if (run.kind === "image") {
      const imageX = cursor + inlineImageMargins(run.node, width).left + shift.x;
      const imageY = shift.y+(run.style?.verticalAlign==='top'?y+segment.insets.top:
        run.style?.verticalAlign==='bottom'?y+lineHeight-segment.insets.bottom-segment.dimensions.height:
        baselineY+segment.imageTop+segment.insets.top);
      // Its background and borders, around the content box.
      if (isDecorated(run.node.style) || run.node.style?.margin?.some(value=>typeof value === "object")) {
        const border = borderWidths(run.node.style);
        const padding = paddingBox(run.node.style, ctx.containing?.width);
        ctx.boxes.push({
          nodeId: run.nodeId,
          x: imageX - padding[3] - border[3],
          y: imageY - padding[0] - border[0],
          width: segment.dimensions.width + padding[1] + padding[3] + border[1] + border[3],
          height: segment.dimensions.height + padding[0] + padding[2] + border[0] + border[2],
          style: { ...run.node.style, margin: marginBox(run.node.style, width), padding },
          inline: true,
        });
      }
      runs.push({
        ...common,
        type: "image",
        x: imageX,
        y: imageY,
        width: segment.dimensions.width,
        height: segment.dimensions.height,
        resource: run.node.resource,
        video: run.node.tagName === "VIDEO",
        audio: run.node.tagName === "AUDIO",
        svg: run.node.svg ?? null,
      });
    } else if (run.kind === "atomic") {
      const atom = atomFor(run);
      const atomY = isFloat(run.style)||run.style?.verticalAlign==='top'?y+atom.marginTop:
        run.style?.verticalAlign==='bottom'?y+lineHeight-atom.marginBottom-atom.height:
        baselineY-segment.atomAscent+atom.marginTop;
      runs.push({ ...common, type: "atomic", x: cursor + shift.x, y: atomY + shift.y, width: segmentWidth, height: atom.height });
      atomsToPlace.push({ box: run.box, x: cursor + atom.marginLeft + shift.x, y: atomY + shift.y, width: atom.width, height: atom.height });
    } else {
      runs.push({
        ...common,
        x: cursor + shift.x,
        y: baselineY - segment.metrics.contentAscent - (run.raise ?? 0) + shift.y,
        width: Math.max(1, segmentWidth),
        height: null,
      });
    }
    for (const node of run.inlines) {
      const edge = edges.get(node) ?? {};
      edge.first ??= cursor;
      edge.last = cursor + segmentWidth;
      edges.set(node, edge);
    }
    cursor += segmentWidth;
    if (segment.end === run.end) {
      for (const node of run.closes) {
        const state = paragraph.inlineState.get(node);
        const insets = inlineInsets(state.style, width);
        cursor += insets.right;
        const edge = edges.get(node) ?? {};
        edge.right = cursor - insets.endMargin;
        edges.set(node, edge);
      }
    }
  }
  if (ellipsis) {
    const end = segments.at(-1)?.end ?? line.start;
    runs.push({
      nodeId: ellipsis.run.nodeId,
      text: ellipsis.text,
      start: end - line.start,
      end: end - line.start,
      style: ellipsis.run.style ?? style,
      x: cursor,
      y: baselineY - ellipsis.metrics.contentAscent,
      width: ellipsis.width,
      height: null,
    });
    cursor += ellipsis.width;
  }

  if (dueAnchors.length) anchorUpTo(line.end);
  // A forced break has a zero inline advance at the end of its own
  // line, even for several consecutive breaks at the same text offset.
  if (line.breakNode) anchors.push({nodeId:line.breakNode.id,x:cursor,...anchorBox(line.breakNode)});

  // Decorated inline boxes (background/border) for this line.
  for (const [node, edge] of edges) {
    const nodeStyle = paragraph.inlineState.get(node)?.style;
    if (edge.first == null || (!isDecorated(nodeStyle) && !nodeStyle?.margin?.some(value=>typeof value === "object")
        && !nodeStyle?.padding?.some(Boolean))) continue;
    const padding = paddingBox(nodeStyle, ctx.containing?.width);
    const border = borderWidths(nodeStyle);
    const metrics = textMetrics(ctx, nodeStyle);
    const left = edge.left ?? edge.first;
    const right = edge.right ?? edge.last;
    const shift = offsets.get(node) ?? ZERO_OFFSET;
    const vertical=style?.writingMode==='vertical-rl'||style?.writingMode==='vertical-lr';
    const before=vertical?(style.writingMode==='vertical-rl'?1:3):0;
    const after=(before+2)%4;
    // Physical sides cut by a line break, in top/right/bottom/left order.
    const cut=(edge.left==null?(vertical?1:8):0)|(edge.right==null?(vertical?4:2):0);
    ctx.boxes.push({
      nodeId: node.id,
      x: left + shift.x,
      y: baselineY - metrics.contentAscent - (paragraph.inlineState.get(node)?.raise ?? 0) - padding[before] - border[before] + shift.y,
      width: right - left,
      height: metrics.contentHeight + padding[before] + padding[after] + border[before] + border[after],
      cut,
      style: { ...nodeStyle, margin: marginBox(nodeStyle, width), padding },
      inline: true,
    });
  }

  ctx.fragments.push(lineFragment(
    ifc.node.id,
    style,
    paragraph.text.slice(line.start, line.end),
    [...new Set(runs.map((run) => run.nodeId))],
    runs,
    lineX,
    y,
    ellipsis?.lineWidth ?? (spaces ? width : line.width),
    lineHeight,
    baselineY,
    anchors,
  ));
  if (atomFor.vertical) {
    for (const atom of atomsToPlace) atomFor.vertical.pending?.push(atom);
  } else {
    for (const atom of atomsToPlace) layoutBlock(ctx, atom.box, atom.x, atom.width, atom.y);
  }
  return { height: lineHeight, baseline: baselineY };
}

function rightFloat(style) {
  const side=style?.float;
  return side==='right' || side==='inline-start' && style.direction==='rtl'
    || side==='inline-end' && style.direction!=='rtl';
}

function isFloat(style) {
  const side=style?.float;
  return side==='left' || side==='right' || side==='inline-start' || side==='inline-end';
}

function measureAtomic(ctx, box, availableWidth) {
  const placed = resolveHorizontal(ctx, box, 0, availableWidth, true);
  const result = dryLayout(ctx, box, placed.width);
  const margin = verticalMargins(box.style, availableWidth);
  return {
    width: placed.width,
    height: result.height,
    baseline: result.baselineOffset,
    marginLeft: placed.marginLeft,
    marginRight: placed.marginRight,
    marginTop: margin.top,
    marginBottom: margin.bottom,
  };
}

function textMetrics(ctx, style, text = null) {
  const font = ctx.metrics(style,text);
  // `line-height: normal` (null) uses the font's own content height.
  const lineHeight = ctx.lineHeight ?? (style ? style.lineHeight ?? font.height : ctx.fallbackLineHeight);
  const halfLeading = (lineHeight - font.height) / 2;
  // Upright vertical lines share a central baseline, including the strut.
  const central = style?.writingMode?.startsWith("vertical") && style.textOrientation !== "sideways";
  const contentAscent = central ? font.height / 2 : font.ascent;
  const ascent = halfLeading + contentAscent;
  return { ascent, descent: lineHeight - ascent, contentAscent, contentHeight: font.height };
}

function isDecorated(style) {
  return Boolean(style && ((style.backgroundColor && style.backgroundColor !== "rgba(0, 0, 0, 0)")
    || style.backgroundImage || (style.outlineWidth > 0 && !["none", "hidden"].includes(style.outlineStyle)) || borderWidths(style).some((width) => width > 0)));
}

function borderWidths(style) {
  return style?.borderWidths ?? ZERO_BOX;
}

// Not frozen: intrinsic sizing lays lines out many times over, and freezing
// every run was the largest single cost of layout. Nothing mutates them.
function lineFragment(styleNodeId, style, text, nodeIds, runs, x, y, width, height, baseline = null, anchors = null) {
  let fragmentHeight = Math.max(height);
  for (let i = 0; i < runs.length; i++) fragmentHeight = Math.max(fragmentHeight, runs[i].height ?? 0);
  return {
    // Zero-width places of empty inline elements on this line ({nodeId, x}), read for geometry only.
    ...(anchors?.length ? { anchors } : {}),
    type: "line",
    baseline,
    text,
    // The line takes its base style from the formatting context; its runs
    // can come from several unrelated elements or contain only anchors.
    styleNodeId,
    nodeIds,
    runs,
    x,
    y,
    width,
    height: fragmentHeight,
    style,
  };
}

// ---------------------------------------------------------------------------
// Shared helpers

const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function cachedMeasure(measureText) {
  const byStyle = new WeakMap();
  const defaultStyle = new Map();
  return (text, style) => {
    if (!text) return 0;
    let cache = style && typeof style === "object" ? byStyle.get(style) : defaultStyle;
    if (!cache) byStyle.set(style, cache = new Map());
    let width = cache.get(text);
    if (width === undefined) cache.set(text, width = measureText(text, style ?? null));
    return width;
  };
}

function cachedMetrics(fontMetrics) {
  const cache = new Map();
  // Computed styles are frozen and shared, so most lookups hit by identity.
  const byStyle = new WeakMap();
  const metricsFor = (style) => {
    const fontSize = style?.fontSize ?? 16;
    const key = `${fontSize}/${style?.fontWeight ?? 400}/${style?.fontStyle ?? "normal"}/${style?.fontStretch ?? 100}/${style?.fontFamily?.join(",")}`;
    let metrics = cache.get(key);
    if (!metrics) {
      metrics = typeof fontMetrics === "function" ? fontMetrics(style ?? null) : null;
      if (!(metrics?.height > 0)) {
        metrics = { ascent: fontSize * DEFAULT_ASCENT, height: fontSize * DEFAULT_CONTENT_HEIGHT };
      }
      cache.set(key, metrics);
    }
    return metrics;
  };
  return (style,text=null) => {
    // Fallback fonts can be taller than the Latin strut. Use the same glyphs
    // measured for this run rather than assuming every character uses "Hg".
    if(text && /[^\x00-\x7f]/.test(text) && typeof fontMetrics==='function') {
      const measured=fontMetrics(style,text);if(measured?.height>0)return measured;
    }
    if (style === null || typeof style !== "object") return metricsFor(style);
    let metrics = byStyle.get(style);
    if (!metrics) byStyle.set(style, metrics = metricsFor(style));
    return metrics;
  };
}

/**
 * An iframe's content box: like other replaced elements, but with no
 * intrinsic size or ratio of its own (its document's frame is drawn into
 * whatever box it gets), so each dimension falls back to 300x150 alone.
 */
function frameDimensions(node, referenceWidth, referenceHeight) {
  const resolve = (cssValue, fallback, reference) => {
    const value = cssValue !== "auto" && cssValue != null ? resolveLength(cssValue, reference ?? NaN) : null;
    return Number.isFinite(value) ? value : fallback;
  };
  const intrinsic=node.resource?.intrinsic;
  let width = resolve(node.style?.width, containedSize(node,true) ?? intrinsic?.width ?? 300, referenceWidth);
  const height = resolve(node.style?.height, containedSize(node,false) ?? intrinsic?.height ?? 150, referenceHeight);
  const maximum = node.style?.maxWidth !== "none" && node.style?.maxWidth != null ? resolveLength(node.style.maxWidth, referenceWidth) : NaN;
  if (Number.isFinite(maximum) && width > maximum) width = maximum;
  return { width: Math.max(0, width), height: Math.max(0, height) };
}

/**
 * An inline <svg>'s size (SVG 2 §8.2): its CSS size, else its width and
 * height attributes, else 100% of its container's width; a missing height
 * follows the viewBox's ratio, or is 150px without one. Where the container
 * is still being measured (an indefinite width) it counts as 300px wide.
 */
function svgDimensions(node, referenceWidth, referenceHeight) {
  const css = (value, reference) => value !== "auto" && value != null ? numberOrNull(resolveLength(value, reference ?? NaN)) : null;
  const overrideWidth = containedSize(node,true), overrideHeight = containedSize(node,false);
  const constrained = overrideWidth != null || overrideHeight != null;
  const ratio = constrained ? null : node.svgRatio ?? null;
  let width = css(node.style?.width, referenceWidth) ?? overrideWidth ?? node.widthAttribute;
  let height = css(node.style?.height, referenceHeight) ?? overrideHeight ?? node.heightAttribute;
  if (width == null && height != null && ratio) width = height * ratio;
  if (width == null) width = !constrained && Number.isFinite(referenceWidth) ? referenceWidth : 300;
  if (height == null) height = ratio ? width / ratio : 150;
  const maximum = node.style?.maxWidth !== "none" && node.style?.maxWidth != null ? numberOrNull(resolveLength(node.style.maxWidth, referenceWidth)) : null;
  if (maximum != null && width > maximum) {
    height = ratio ? maximum / ratio : height;
    width = maximum;
  }
  return { width: Math.max(0, width), height: Math.max(0, height) };
}

/** Percentages in width are of `referenceWidth`, in height of `referenceHeight` (auto if indefinite). */
function imageDimensions(node, referenceWidth, referenceHeight = null, flexWidth = null, widthOnly = false) {
  if (node.tagName === "IFRAME") return frameDimensions(node, referenceWidth, referenceHeight);
  if (node.tagName === "SVG") return svgDimensions(node, referenceWidth, referenceHeight);
  // A canvas's attributes are its intrinsic bitmap dimensions. Its cached
  // paint snapshot can still describe the previous bitmap during layout.
  const canvas = node.tagName === "CANVAS";
  // An HTML image awaiting data has no natural dimensions. Its width
  // and height attributes are CSS hints, not a decoded bitmap size.
  const image = node.tagName === "IMG";
  const resource = canvas ? null : node.resource;
  // The selected image density changes CSS intrinsic dimensions, while
  // the renderer still samples the full decoded bitmap.
  const density = resource?.density || 1;
  // HTML's sizes=auto user-agent rule applies size containment with a
  // 300 × 150 fallback. Decoding must not feed back into source selection.
  const contained=node.autoImageSize;
  const overrideWidth = containedSize(node,true), overrideHeight = containedSize(node,false);
  const intrinsicWidth = overrideWidth ?? (contained ? 300 : (resource?.width ?? (image ? 0 : node.widthAttribute ?? 300)) / density);
  const intrinsicHeight = overrideHeight ?? (contained ? 150 : (resource?.height ?? (image ? 0 : node.heightAttribute ?? 150)) / density);
  const unsizedVideo = node.tagName === "VIDEO" && resource?.hasIntrinsicVideoSize === false;
  const natural = overrideWidth == null && overrideHeight == null && !contained && !unsizedVideo && intrinsicWidth > 0 && intrinsicHeight > 0
    ? intrinsicWidth / intrinsicHeight : null;
  const ratio = image && !node.style?.aspectRatio && natural == null && node.widthAttribute > 0 && node.heightAttribute > 0
    ? node.widthAttribute / node.heightAttribute : preferredAspectRatio(node.style, natural);
  const cssWidth = node.style?.width;
  const cssHeight = node.style?.height;
  let width = cssWidth !== "auto" && cssWidth != null
    ? resolveLength(cssWidth, referenceWidth)
    : null;
  let height = cssHeight !== "auto" && cssHeight != null
    ? resolveLength(cssHeight, referenceHeight ?? NaN)
    : null;
  const minW = node.style?.minWidth, maxW = node.style?.maxWidth;
  const minH = node.style?.minHeight, maxH = node.style?.maxHeight;
  let stretchW,stretchH;
  if (Number.isFinite(referenceWidth) && (cssWidth === 'stretch' || minW === 'stretch' || maxW === 'stretch')) {
    const edges = inlineImageMargins(node,referenceWidth);
    stretchW = Math.max(0,referenceWidth - edges.left - edges.right);
    if (cssWidth === 'stretch') width = stretchW;
  }
  if (Number.isFinite(referenceHeight) && (cssHeight === 'stretch' || minH === 'stretch' || maxH === 'stretch')) {
    const edges = inlineImageVerticalInsets(node,referenceWidth);
    stretchH = Math.max(0,referenceHeight - edges.top - edges.bottom);
    if (cssHeight === 'stretch') height = stretchH;
  }
  if (!Number.isFinite(width)) width = null;
  if (!Number.isFinite(height)) height = null;
  // A flexed main size is definite when deriving the hypothetical cross
  // size from an intrinsic ratio. The cross-axis stretch is applied later.
  if (flexWidth!=null) width=flexWidth;
  const autoWidth = width == null, autoHeight = height == null;
  if (image && !resource && (cssWidth?.unit === '%' || cssHeight?.unit === '%') &&
      (Number.isFinite(cssWidth) || cssWidth?.unit === '%') && (Number.isFinite(cssHeight) || cssHeight?.unit === '%'))
    recordPendingImageSize(node, autoWidth, autoHeight, widthOnly);
  if (autoWidth && autoHeight) [width, height] = [intrinsicWidth, ratio == null ? intrinsicHeight : intrinsicWidth / ratio];
  else if (width == null) width = ratio == null ? intrinsicWidth : height * ratio;
  else if (height == null) height = ratio == null ? intrinsicHeight : width / ratio;
  // A replaced element's min- and max-content widths coincide. The
  // definite opposite axis transfers through its preferred ratio before
  // clamping the specified width, including when that axis is stretched.
  const intrinsic = !autoHeight && ratio != null ? height * ratio : intrinsicWidth;
  if (maxW !== "none" && maxW != null) {
    const maximum = maxW === 'stretch' ? stretchW : intrinsicSize(maxW) ? intrinsic : resolveLength(maxW, referenceWidth);
    if (Number.isFinite(maximum) && width > maximum) {
      width = maximum;
      if (autoHeight && ratio != null) height = width / ratio;
    }
  }
  if (minW !== 'auto' && minW != null) {
    const minimum = minW === 'stretch' ? stretchW : intrinsicSize(minW) ? intrinsic : resolveLength(minW,referenceWidth);
    if (Number.isFinite(minimum) && width < minimum) {
      width = minimum;
      if (autoHeight && ratio != null) height = width / ratio;
    }
  }
  if (minH !== 'auto' || maxH !== 'none') {
    const minHeight = minH === 'stretch' ? stretchH : resolveLength(minH, referenceHeight ?? NaN);
    const maxHeight = maxH === 'stretch' ? stretchH : resolveLength(maxH, referenceHeight ?? NaN);
    if (Number.isFinite(maxHeight) && height > maxHeight) {
      height = maxHeight;
      if (autoWidth && ratio != null) width = height * ratio;
    }
    if (Number.isFinite(minHeight) && height < minHeight) {
      height = minHeight;
      if (autoWidth && ratio != null) width = height * ratio;
    }
  }
  const minimum = image || canvas || node.tagName === "VIDEO" ? 0 : 1;
  return { width: Math.max(minimum, width), height: Math.max(minimum, height) };
}

function positiveInteger(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function positiveNumber(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function finiteNumber(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function numberOrZero(value) {
  return Number.isFinite(value) ? value : 0;
}

function numberOrNull(value) {
  return Number.isFinite(value) ? value : null;
}

// A spacing percentage is inherited as a percentage. Resolve it against
// the font of the run being shaped, including after a font-size change.
export function textSpacing(value, fontSize = 16) {
  if (value == null || value === 'normal') return 0;
  const spacing = resolveLength(value, fontSize);
  return Number.isFinite(spacing) ? spacing : 0;
}

export function resolveLength(value, reference) {
  const resolved = resolveUnclampedLength(value, reference);
  // Sizing math has a nonnegative range; preserve an unknown percentage
  // basis (NaN) while bounding overflow once the used value is available.
  return value?.nonNegative ? Math.min(3.4028234663852886e38, Math.max(0, resolved)) : resolved;
}

function resolveUnclampedLength(value, reference) {
  if (!value || typeof value !== "object") return value;
  if (value.unit === "anchor") return value.fallback == null ? NaN : resolveLength(value.fallback, reference);
  if (value.unit === "%") return reference * value.value / 100;
  if (value.unit === "math" && value.kind === "calc") return value.px + reference * value.percent / 100;
  if (value.unit === "math" && value.kind === "scale") return value.factor * resolveLength(value.value, reference);
  if (value.unit === "math") {
    const values = value.values.map((part) => resolveLength(part, reference));
    if (value.kind === "sum") return values.reduce((sum, part) => sum + part, 0);
    if (value.kind === "min") return Math.min(...values);
    if (value.kind === "max") return Math.max(...values);
    return Math.max(values[0], Math.min(values[1], values[2]));
  }
  return value;
}
