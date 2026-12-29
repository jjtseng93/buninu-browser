import Node from '../../vendor/happy-dom/packages/happy-dom/src/nodes/node/Node.ts';
import Document from '../../vendor/happy-dom/packages/happy-dom/src/nodes/document/Document.ts';
import Range from '../../vendor/happy-dom/packages/happy-dom/src/range/Range.ts';
import Selection from '../../vendor/happy-dom/packages/happy-dom/src/selection/Selection.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {indexPoint, insertedChildPoints, rangeSubtreeAttached, removedChildPoints} from './range-points.js';

// The vendored DOM has no live-range mutation registry. Keep weak references
// only: a retained range must follow normalization, but must never keep its
// page or detached tree alive merely because it once had a boundary set.
const ranges = new Set(), registered = new WeakSet();
const cleanup = new FinalizationRegistry(ref => ranges.delete(ref));
function track(range) {
  observeRangeChanges();
  indexPoint(range[S.start]);
  indexPoint(range[S.end]);
  if (!registered.has(range)) {
    const ref = new WeakRef(range);
    registered.add(range); ranges.add(ref); cleanup.register(range, ref);
  }
  return range;
}
for (const name of ['setStart', 'setEnd', 'selectNode', 'selectNodeContents', 'collapse',
  'insertNode', 'extractContents', 'deleteContents', 'surroundContents']) {
  const method = Range.prototype[name];
  Range.prototype[name] = function(...args) {
    const result = method.apply(this, args);
    track(this);
    return result;
  };
}
const cloneRange = Range.prototype.cloneRange;
Range.prototype.cloneRange = function() { return track(cloneRange.call(this)); };
const getRangeAt = Selection.prototype.getRangeAt;
Selection.prototype.getRangeAt = function(index) { return track(getRangeAt.call(this, index)); };
const selections = new Set(), knownSelections = new WeakSet();
const selectionCleanup = new FinalizationRegistry(ref => selections.delete(ref));
const getSelection = Document.prototype.getSelection;
Document.prototype.getSelection = function() {
  const selection = getSelection.call(this);
  if (!knownSelections.has(selection)) {
    const ref = new WeakRef(selection);
    knownSelections.add(selection); selections.add(ref); selectionCleanup.register(selection, ref);
  }
  return selection;
};

// Keep the ordinary parser path untouched until a range or selection exists.
const activeSelections = new WeakMap();
let observingRemovals = false, normalizingRemoval = null;
export function observeSelectionRemoval(document,selection,changed) {
  activeSelections.set(document,{selection,changed});
  observeRangeChanges();
}
function observeRangeChanges() {
  if (observingRemovals) return;
  observingRemovals=true;
  const append=Node.prototype[S.appendChild], insert=Node.prototype[S.insertBefore];
  Node.prototype[S.appendChild]=function(node,skipValidation) {
    const result=append.call(this,node,skipValidation);
    rangeSubtreeAttached(result);
    return result;
  };
  Node.prototype[S.insertBefore]=function(node,before,skipValidation) {
    const result=insert.call(this,node,before,skipValidation);
    if (before && result!==(before[S.proxy]??before) && result[S.nodeType]!==11)
      insertedChildPoints(result);
    return result;
  };
  const remove=Node.prototype[S.removeChild];
  Node.prototype[S.removeChild]=function(node) {
    const target=node?.[S.proxy]??node, parent=this[S.proxy]??this;
    if (target===normalizingRemoval || target?.[S.parentNode]!==parent)
      return remove.call(this,node);
    const entry=target[S.isConnected] && activeSelections.get(target[S.ownerDocument]);
    if (!entry || !entry.selection.rangeCount) {
      removedChildPoints(parent,target);
      return remove.call(this,node);
    }
    const range=track(getRangeAt.call(entry.selection,0));
    const start=range[S.start],end=range[S.end];
    const startNode=start.node,startOffset=start.offset,endNode=end.node,endOffset=end.offset;
    let detach=false;
    for (const point of [start,end]) {
      let shadow=false;
      for (let current=point.node;current;) {
        if (current===target) {
          // A retained JS Range inside a removed shadow tree stays there.
          // Only its association with this document's selection is lost.
          if (shadow) detach=true;
          break;
        }
        if (current===parent) break;
        if (current[S.parentNode]) current=current[S.parentNode];
        else {current=current[S.nodeType]===11?current.host:null;shadow=true;}
      }
    }
    removedChildPoints(parent,target);
    const adjusted=start.node!==startNode || start.offset!==startOffset || end.node!==endNode || end.offset!==endOffset;
    const result=remove.call(this,node);
    if (detach && entry.selection.rangeCount && getRangeAt.call(entry.selection,0)===range)
      entry.selection.removeAllRanges();
    if (adjusted || detach) entry.changed();
    return result;
  };
}
export function stopObservingSelection(document) {
  activeSelections.delete(document);
}

function liveBoundaries() {
  // Selection constructs ranges internally without calling their setters.
  // Read its current range here, including during a synchronous selectionchange
  // callback; getRangeAt also tracks old selection ranges retained by callers.
  for (const ref of selections) {
    const selection = ref.deref();
    if (!selection) { selections.delete(ref); continue; }
    if (selection.rangeCount) track(getRangeAt.call(selection, 0));
  }
  const points = new Set();
  for (const ref of ranges) {
    const range = ref.deref();
    if (!range) { ranges.delete(ref); continue; }
    // Do not use public offsets/setters: their lazy clamping and range collapse
    // would lose the original boundary before its node has been relocated.
    points.add(range[S.start]); points.add(range[S.end]);
  }
  return points;
}

// Atomic moves run the DOM range steps without disconnecting the subtree.
// Reuse the weak registry, including selection ranges, without invoking public
// setters (which would collapse the range between its two boundary updates).
export function preRemoveRangeBoundaries(node) {
  const points = liveBoundaries(), parent = node[S.parentNode];
  const index = parent[S.nodeArray].indexOf(node);
  for (const point of points) {
    let descendant = false;
    for (let current = point.node; current; current = current[S.parentNode]) {
      if (current === node) { descendant = true; break; }
    }
    if (descendant) { point.node = parent; point.offset = index; indexPoint(point); }
    else if (point.node === parent && point.offset > index) point.offset--;
  }
  return points;
}

export function insertRangeBoundaries(points, parent, index) {
  for (const point of points) if (point.node === parent && point.offset > index) point.offset++;
}

const exclusiveText = node => node?.[S.nodeType] === 3;

// DOM's normalize algorithm merges only exclusive Text descendants. CDATA,
// comments, processing instructions, shadow trees and template contents stay
// separate. Use an explicit traversal stack so deep trees do not recurse.
Node.prototype.normalize = function() {
  if (!(this instanceof Node)) throw new TypeError('Illegal invocation');
  const root = this[S.proxy] ?? this, points = liveBoundaries();
  const stack = [{parent: root, index: 0}];
  const removeText = (parent, node) => {
    const index = parent[S.nodeArray].indexOf(node);
    if (index < 0) return;
    for (const point of points) {
      if (point.node === node) { point.node = parent; point.offset = index; }
      else if (point.node === parent && point.offset > index) point.offset--;
    }
    // These boundary points were already relocated above.
    const previous=normalizingRemoval;
    normalizingRemoval=node;
    try { parent[S.removeChild](node); } finally { normalizingRemoval=previous; }
  };
  while (stack.length) {
    const frame = stack[stack.length - 1], children = frame.parent[S.nodeArray];
    const node = children[frame.index];
    if (!node) { stack.pop(); continue; }
    if (!exclusiveText(node)) {
      frame.index++;
      if (node[S.nodeArray].length) stack.push({parent: node, index: 0});
      continue;
    }
    let length = node[S.data].length;
    if (!length) { removeText(frame.parent, node); continue; }
    const following = [], data = [];
    for (let i = frame.index + 1; exclusiveText(children[i]); i++) {
      following.push(children[i]); data.push(children[i][S.data]);
    }
    // One replace-data operation, even for a singleton/non-changing Text.
    // Keep the native text setter's stylesheet/textarea invalidation hooks.
    node.appendData(data.join(''));
    for (let i = 0; i < following.length; i++) {
      const sibling = following[i], index = frame.index + i + 1;
      for (const point of points) {
        if (point.node === sibling) { point.node = node; point.offset += length; }
        else if (point.node === frame.parent && point.offset === index) {
          point.node = node; point.offset = length;
        }
      }
      length += sibling[S.data].length;
    }
    for (const sibling of following) removeText(frame.parent, sibling);
    frame.index++;
  }
  for (const point of points) indexPoint(point);
};
