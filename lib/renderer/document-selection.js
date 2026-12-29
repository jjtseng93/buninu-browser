import {bindingNumber,INTERFACES} from './bindings.js';
import {isContentEditable} from './editable-state.js';
import {transformText} from '../style/text-transform.js';
import {transformedOffset} from '../layout/text-offsets.js';
import {observeSelectionRemoval,stopObservingSelection} from '../happy-dom/node-normalize.js';
import NodeUtility from '../../vendor/happy-dom/packages/happy-dom/src/nodes/node/NodeUtility.ts';

// Keep engine nodes/ranges behind the same DOM wrappers as the rest of the realm.
const selections = new WeakMap();
const directionlessRanges=new WeakSet();

// A Selection exposes rendered text. Its underlying live Range still uses
// the original text and UTF-16 offsets, including within expanded letters.
function selectedText({native,realm}){
  if(!native.rangeCount||native.isCollapsed)return '';
  const {startContainer:a,endContainer:b,startOffset:start,endOffset:end}=native.getRangeAt(0);
  const text=node=>node.nodeType===3||node.nodeType===4;
  const first=text(a)?a:a.childNodes[start]??NodeUtility.nextDescendantNode(a);
  const after=text(b)?NodeUtility.nextDescendantNode(b):b.childNodes[end]??NodeUtility.nextDescendantNode(b);
  const {hooks}=realm;
  if(!hooks?.computedStyle)return native.toString();
  hooks.prepareStyleRead?.();
  let output='',parent,style;
  for(let node=first;node&&node!==after;node=NodeUtility.following(node)){
    if(!text(node))continue;
    if(parent!==node.parentElement){
      parent=node.parentElement;
      style=parent&&hooks.computedStyle(parent,false);
    }
    const record={};
    const value=transformText(node.data,style?.textTransform,node,
      ['pre','pre-wrap','break-spaces'].includes(style?.whiteSpace),record);
    output+=value.slice(node===a?transformedOffset(record.offsets,start):0,
      node===b?transformedOffset(record.offsets,end):value.length);
  }
  return output;
}

let words;
export function wordAt(text,offset) {
  if (!text) return [0,0];
  words??=new Intl.Segmenter(undefined,{granularity:'word'});
  const part=words.segment(text).containing(Math.min(offset,text.length-1));
  return [part.index,part.index+part.segment.length];
}

// A click selects a unit without choosing a drag direction. Remember the
// actual range, so the next script-created or dragged range is unaffected.
export function selectTextUnit(selection,point,count,styleOf) {
  if (count===2) {
    const [from,to]=wordAt(point.node.data,point.offset);
    selection.setBaseAndExtent(point.node,from,point.node,to);
  } else {
    let block=point.node.parentElement;
    while (block?.parentElement && ['inline','contents'].includes(styleOf(block)?.display)) block=block.parentElement;
    if (!block) return;
    selection.selectAllChildren(block);
  }
  if (selection.rangeCount) directionlessRanges.add(selection.getRangeAt(0));
}
const selectionNotifications = new WeakMap();

export function clearDocumentSelection(document) {
  const notify = selectionNotifications.get(document);
  if (!notify) return;
  const selection = document.defaultView.getSelection();
  if (selection.rangeCount) {
    selection.removeAllRanges();
    notify();
  }
}

export function selectionInterface(window, realm, nodeOf, changed) {
  selectionNotifications.set(window.document, changed);
  function state(receiver) {
    const value = selections.get(receiver);
    if (!value) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    // Scripts retain the original live range. Moving either endpoint to a
    // different document or fragment breaks only its selection association.
    if (value.native.rangeCount && (!belongs(value,value.native.anchorNode)||!belongs(value,value.native.focusNode))) {
      value.native.removeAllRanges();
      value.changed();
    }
    return value;
  }
  function mutate(record, name, args) {
    record.native[name](...args);
    record.changed();
    if (!record.native.rangeCount || name==='deleteFromDocument') return;
    const focus=record.native.focusNode;
    let host=focus.nodeType===1 ? focus : focus.parentElement;
    if (!host || !isContentEditable(host)) return;
    while (host.parentElement && isContentEditable(host.parentElement)) host=host.parentElement;
    if (record.document.activeElement!==host && host.contains(record.native.anchorNode))
      INTERFACES.HTMLElement.prototype.focus.call(record.realm.wrap(host));
  }
  function checkArgs(count,required) {
    if (count<required) throw new realm.inputValueIntrinsics.TypeError('Missing Selection argument');
  }
  function nodeArgument(value) {
    const node=nodeOf(value);
    if (!node) throw new realm.inputValueIntrinsics.TypeError('Expected a Node');
    return node;
  }
  function rangeArgument(value) {
    try { return realm.unwrapRange(value); }
    catch { throw new realm.inputValueIntrinsics.TypeError('Expected a Range'); }
  }
  const indexOf=value=>bindingNumber(value,realm,'offset')>>>0;
  function belongs(record,node) {
    return node===record.document || node.ownerDocument===record.document && node.isConnected;
  }
  function fail(name) { throw new realm.inputValueIntrinsics.DOMException('Invalid selection boundary',name); }
  function validate(node,offset) {
    if (node.nodeType===10) fail('InvalidNodeTypeError');
    if (offset>NodeUtility.getNodeLength(node)) fail('IndexSizeError');
  }
  // Selection API checks a detached node after validating collapse(), but
  // first in extend(). Convert arguments before either set of checks.
  function collapse(record,args) {
    checkArgs(args.length,1);
    const node=args[0]==null ? null : nodeArgument(args[0]);
    const offset=indexOf(args[1]);
    if (node) {
      validate(node,offset);
      if (!belongs(record,node)) return;
    }
    mutate(record,'collapse',[node,offset]);
  }
  class Selection {
    constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
    toString() { return selectedText(state(this)); }
    get direction() {
      const {native}=state(this);
      if (native.isCollapsed) return 'none';
      const range=native.getRangeAt(0);
      if (directionlessRanges.has(range)) return 'none';
      return range.startContainer===native.anchorNode && range.startOffset===native.anchorOffset?'forward':'backward';
    }
    getRangeAt(index) {
      const record = state(this);
      checkArgs(arguments.length,1);
      if (indexOf(index)!==0 || !record.native.rangeCount) fail('IndexSizeError');
      return record.realm.wrapRange(record.native.getRangeAt(0));
    }
    collapse(node, offset = 0) { collapse(state(this),arguments); }
    setPosition(node, offset = 0) { collapse(state(this),arguments); }
    extend(node, offset = 0) {
      const record=state(this),selection=record.native;
      node=nodeArgument(node);offset=indexOf(offset);
      if (!belongs(record,node)) return;
      if (!selection.rangeCount) fail('InvalidStateError');
      validate(node,offset);
      if (selection.anchorNode.getRootNode()!==node.getRootNode()) mutate(record,'collapse',[node,offset]);
      else mutate(record,'setBaseAndExtent',[selection.anchorNode,selection.anchorOffset,node,offset]);
    }
    setBaseAndExtent(anchor, anchorOffset, focus, focusOffset) {
      const record=state(this);
      checkArgs(arguments.length,4);
      anchor=nodeArgument(anchor);anchorOffset=indexOf(anchorOffset);
      focus=nodeArgument(focus);focusOffset=indexOf(focusOffset);
      validate(anchor,anchorOffset);validate(focus,focusOffset);
      if (!belongs(record,anchor)||!belongs(record,focus)) return;
      mutate(record,"setBaseAndExtent",[anchor,anchorOffset,focus,focusOffset]);
    }
    selectAllChildren(node) {
      const record=state(this);
      node=nodeArgument(node);
      validate(node,0);
      if (belongs(record,node)) mutate(record,"selectAllChildren",[node]);
    }
    containsNode(node, partial = false) { return state(this).native.containsNode(nodeArgument(node), !!partial); }
    addRange(range) {
      const record = state(this);
      const native=rangeArgument(range);
      if (record.native.rangeCount || native.startContainer.getRootNode()!==record.document ||
          native.endContainer.getRootNode()!==record.document) return;
      mutate(record, "addRange", [native]);
    }
    removeRange(range) {
      const record = state(this);
      const native=rangeArgument(range);
      if (!record.native.rangeCount || record.native.getRangeAt(0)!==native) fail('NotFoundError');
      mutate(record,"removeRange",[native]);
    }
  }
  const proto = Selection.prototype;
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (name !== "constructor") Object.defineProperty(proto, name, {enumerable:true});
  }
  for (const name of ["removeAllRanges", "empty", "collapseToStart", "collapseToEnd", "deleteFromDocument"]) {
    Object.defineProperty(proto, name, {enumerable:true, writable:true, configurable:true,
      value: { [name]() {
        const record=state(this);
        if(!record.native.rangeCount) {
          if (name==='collapseToStart'||name==='collapseToEnd') fail('InvalidStateError');
          return;
        }
        mutate(record,name,[]);
      } }[name]});
  }
  for (const key of ["anchorOffset","focusOffset","isCollapsed","rangeCount","type","anchorNode","focusNode",
    "baseNode","extentNode","baseOffset","extentOffset"]) {
    Object.defineProperty(proto, key, {enumerable:true, configurable:true, get() {
      const record = state(this), value = record.native[key];
      return key.endsWith("Node") ? record.realm.wrap(value) : value;
    }});
  }
  Object.defineProperty(proto, Symbol.toStringTag, {value:"Selection", configurable:true});
  return {Selection, dispose() {
    selectionNotifications.delete(window.document);
    stopObservingSelection(window.document);
  }, create() {
    const selection = Object.create(proto),native=window.getSelection();
    observeSelectionRemoval(window.document,native,changed);
    selections.set(selection, {native,document:window.document,realm,changed});
    return selection;
  }};
}
