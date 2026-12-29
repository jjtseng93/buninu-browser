import { sameLayoutInput } from "../render-tree/index.js";
import {stackingContext, transformableBox} from '../style/will-change.js';

// These properties change raster output, not box/text metrics. Inline
// decoration boxes still need the guard below. Keep this list small.
const PAINT_PROPERTIES = new Set([
  "opacity", "backgroundColor", "boxShadow",
  "backgroundSize", "backgroundSizeValues", "backgroundPosition", "backgroundRepeat", "backgroundOrigin", "backgroundClip",
  "backgroundPositionX", "backgroundPositionY", "backgroundPositionXValues", "backgroundPositionYValues", "backgroundAttachment",
  "transformOrigin", "objectFit", "objectPosition",
]);

// Bun.deepEquals compares array entries, skipping properties attached to
// the array itself. Grid lines also name the boundaries of a repeat group.
// Those names affect placement as well as CSSOM's used track list.
function sameGridNames(before,after){
  if(before===after)return true;
  if(!before||!after||!Bun.deepEquals(before.lineNames,after.lineNames))return false;
  for(let i=0;i<before.length;i++){
    if(before[i].tracks&&!sameGridNames(before[i].tracks,after[i].tracks))return false;
  }
  return true;
}

/** Retain immutable geometry when paint changes preserve layout records. */
export function repaintLayout(layout, previous, next, observePaint = null) {
  // Collect candidates during structural comparison so identical branches
  // stay skipped when only a few descendants change paint.
  const styleChanges = [];
  if (!sameLayoutInput(previous.root, next.root, { ignoreStyles: true, ignoreSvgPaint: true, styleChanges })) return null;
  const changes = new Map();
  const contexts = new Map();
  // Text runs and their owning box often share a computed style. Compare
  // each immutable before/after pair once per repaint, but keep context and
  // decoration checks per node and record updates per owner.
  const comparedStyles = new Map();
  let layerNodes;
  for (let i = 0; i < styleChanges.length; i += 2) {
    const oldNode = styleChanges[i], node = styleChanges[i + 1];
    const id = node.id;
    const before = oldNode.style, after = node.style;
    if (!before || !after) return null;
    // Opacity can create/remove a stacking context without changing metrics.
    // Its layer ownership must still be rebuilt; changes within an existing
    // context (including one from transform/z-index) retain the fast path.
    if (node.type !== 'text' && node.type !== 'line-break'
      && stackingContext(oldNode) !== stackingContext(node)) {
      // Ordinary inline fragments do not own a block-layout paint layer.
      // Their parent style can still change, without creating a text layer.
      if (!layerNodes) {
        layerNodes = new Set();
        for (const record of layout.boxes) if (!record.inline) layerNodes.add(record.nodeId);
      }
      if (layerNodes.has(id)) {
        // A relative/absolute box already owns a layer even at opacity 1.
        // Its opacity can change context ownership without adding/removing
        // layers or touching containing blocks and geometric coordinates.
        if (node.type === 'root' || !['relative', 'absolute'].includes(before.position) || before.position !== after.position
          // Layout can blockify inline flex/grid items. Without those flags,
          // their transform could appear to stop creating a context here.
          || !transformableBox(node)
          || (before.opacity < 1) === (after.opacity < 1)) return null;
        contexts.set(id, stackingContext(node));
      }
    }
    const cached = comparedStyles.get(before);
    let paint;
    if (cached?.after === after) paint = cached.paint;
    else {
      paint = {};
      // Preserve the old enumerable-key union order without a Set or spreads.
      const keys = Object.keys(before);
      const afterKeys = Object.keys(after);
      for (let i = 0; i < afterKeys.length; i++) {
        const key = afterKeys[i];
        if (!Object.prototype.propertyIsEnumerable.call(before, key)) keys.push(key);
      }
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (Bun.deepEquals(before[key], after[key])) {
          if ((key==='gridTemplateRows'||key==='gridTemplateColumns')&&!sameGridNames(before[key],after[key]))return null;
          continue;
        }
        if (key === "transform") {
          // Layout applies the separate x/y offsets. The display list resolves
          // the affine matrix against the retained box and transform origin.
          const a = before[key], b = after[key];
          if (!a || !b || !Bun.deepEquals(a.x, b.x) || !Bun.deepEquals(a.y, b.y)
            || Object.keys(a).some(k => !["x", "y", "scaleX", "scaleY", "affine", "operations"].includes(k))
            || Object.keys(b).some(k => !["x", "y", "scaleX", "scaleY", "affine", "operations"].includes(k))) return null;
        } else if (key === "visibility") {
          // Hidden content keeps its boxes and line breaks. Display-list
          // effects use the new tree to rebuild paint, hits and visible-child
          // overrides. Keep tables conservative: collapse can change metrics
          // there. Keep collapse itself out of the paint-only path too.
          if (!["visible", "hidden"].includes(before[key]) || !["visible", "hidden"].includes(after[key])
            || tableDisplay(before.display) || tableDisplay(after.display)) return null;
        } else if (!PAINT_PROPERTIES.has(key)) return null;
        paint[key] = after[key];
      }
      comparedStyles.set(before, {after, paint});
    }
    if (Object.keys(paint).length) {
      // Layout only emits inline/replaced decoration boxes when a background
      // or border is present. Adding/removing one requires those boxes to be
      // regenerated, even though the text/image metrics have not changed.
      if ((node.type === "inline" || node.type === "image")
        && hasDecoration(before) !== hasDecoration(after)) return null;
      changes.set(id, { before, after, paint, adjusted: null });
    }
  }
  const layers = contexts.size ? repaintLayerContexts(layout, previous, next, contexts) : null;
  if (contexts.size && !layers) return null;
  let svgChanged = false;
  const restyle = record => {
    // Different boxes can share one computed style. Use the record's owner
    // so a change on one box cannot affect its siblings' paint or hits.
    const change = changes.get(record.styleNodeId ?? record.nodeId);
    let style = record.style;
    if (change && style) {
      if (style === change.before) style = change.after;
      else {
        // Resolved padding, margins and other layout-time adjustments
        // belong to this record. Overlay only the changed paint properties.
        const adjusted = change.adjusted ??= new Map();
        let replacement = adjusted.get(style);
        if (!replacement) {
          replacement = Object.freeze({ ...style, ...change.paint });
          adjusted.set(style, replacement);
        }
        style = replacement;
      }
    }
    // Boxes, runs and anonymous line fragments can share one computed style.
    // Keep that identity: background-clip:text finds its gradient by style.
    // Inline SVG is a replaced element: paths and paints do not change its
    // outer geometry. The comparison above still checks intrinsic sizes and
    // ratio, while the painter clips the new payload to this retained box.
    let updated = style && style !== record.style ? { ...record, style } : null;
    if (record.type === "image" && record.svg) {
      const svg = next.nodesById.get(record.nodeId)?.svg;
      if (svg && svg !== record.svg) {
        (updated ??= { ...record }).svg = svg;
        svgChanged = true;
      }
    }
    const layer = layers?.get(record.layer);
    if (layer && layer !== record.layer) (updated ??= { ...record }).layer = layer;
    return updated ? Object.freeze(updated) : record;
  };
  const result = Object.freeze({ ...layout, generation: next.generation,
    boxes: mapChanged(layout.boxes, restyle),
    fragments: mapChanged(layout.fragments, fragment => {
      const updated = restyle(fragment);
      const runs = fragment.runs && mapChanged(fragment.runs, restyle);
      return runs === fragment.runs ? updated : Object.freeze({ ...updated, runs });
    }),
  });
  // Reusing effect groups also reuses text hit data and SVG paint payloads.
  // Forward just the changes that leave those records intact.
  if (observePaint && !svgChanged && !layers && result.fragments === layout.fragments && changes.size) {
    // Whitespace without a fragment can share its parent’s style but owns
    // no independent compositing group.
    for (const id of changes.keys()) if (next.nodesById.get(id)?.type === 'text') changes.delete(id);
    if (changes.size) observePaint(changes);
  }
  return result;
}

/** Change only existing positioned layers' context flags and ancestry. */
function repaintLayerContexts(layout, previous, tree, contexts) {
  const layers = new Set(), owners = new Map();
  for (const record of [...layout.boxes, ...layout.fragments]) {
    for (let layer = record.layer; layer && !layers.has(layer); layer = layer.parent) layers.add(layer);
  }
  let root;
  for (const layer of layers) {
    if (layer.nodeId == null) {
      if (root || layer.parent || !layer.context) return null;
      root = layer;
    } else {
      if (owners.has(layer.nodeId)) return null;
      owners.set(layer.nodeId, layer);
    }
  }
  if (!root || [...contexts.keys()].some(id => !owners.has(id)
    || owners.get(id).context !== stackingContext(previous.nodesById.get(id)))) return null;
  const parents = new Map();
  const visit = node => {
    for (const child of node.children) {
      parents.set(child.id, node.id);
      visit(child);
    }
  };
  visit(tree.root);
  const parentContext = (layer, changed) => {
    for (let id = parents.get(layer.nodeId); id !== undefined; id = parents.get(id)) {
      const ancestor = owners.get(id);
      if (ancestor && (changed ? contexts.get(id) ?? ancestor.context : ancestor.context)) return ancestor;
    }
    return root;
  };
  // Do not guess at anonymous or unusual box-tree ownership. Only reuse
  // geometry when render ancestry exactly explains the existing layer graph.
  for (const layer of owners.values()) if (parentContext(layer, false) !== layer.parent) return null;
  const updated = new Map([[root, root]]);
  const remap = layer => {
    if (updated.has(layer)) return updated.get(layer);
    const parent = remap(parentContext(layer, true));
    const context = contexts.get(layer.nodeId) ?? layer.context;
    const next = parent === layer.parent && context === layer.context ? layer
      : Object.freeze({ ...layer, parent, context });
    updated.set(layer, next);
    return next;
  };
  for (const layer of owners.values()) remap(layer);
  return updated;
}

function tableDisplay(display) {
  return display === "inline-table" || display?.startsWith("table");
}

// Keep in sync with the inline decoration predicate in text-layout.js.
function hasDecoration(style) {
  return Boolean((style.backgroundColor && style.backgroundColor !== "rgba(0, 0, 0, 0)")
    || style.backgroundImage || style.borderWidths?.some(width => width > 0));
}

/** Copy immutable arrays only when a record actually changed. */
function mapChanged(records, update) {
  let changed = null;
  for (let index = 0; index < records.length; index++) {
    const record = records[index], next = update(record);
    if (next === record) continue;
    changed ??= records.slice();
    changed[index] = next;
  }
  return changed ? Object.freeze(changed) : records;
}
