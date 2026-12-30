import {readingChildren} from './reading-order.js';
import {parseCSSComponentValues,decodeCssString} from '../style/css-value-tokens.js';
import {composedParentElement} from '../happy-dom/shadow-tree.js';
import {isFocusableTarget,tabIndexOf} from './focus-target.js';
import {isContentEditable} from './editable-state.js';
import {isPopoverOpen} from './popovers.js';
import {activeModal} from './modal-dialogs.js';

// Focusgroup behavior tokens supply default axes and wrapping. Modifiers
// may occur before or after the behavior. "none" is a subtree opt-out.
const defaults = new Map([
  ['toolbar',['inline',false]], ['tablist',['inline',true]],
  ['radiogroup',['both',true]], ['listbox',['block',false]],
  ['menu',['block',true]], ['menubar',['inline',true]],
  ['feed',['block',false]], ['grid',['both',false]],
]);
const supported = new Set([...defaults.keys(),'none','inline','block','wrap','nowrap','nomemory',
  'itemcontrols','noitemcontrols','manual','rowwrap','colwrap','flow','rowflow','colflow']);
export const supportsFocusToken = token=>supported.has(token.toLowerCase());
const memory = new WeakMap();

function group(node) {
  const raw = node.getAttribute('focusgroup');
  if (raw === null) return null;
  const tokens = raw.toLowerCase().split(/[\t\n\f\r ]+/);
  if (tokens.includes('none')) return {behavior:'none'};
  const behavior = tokens.find(token=>defaults.has(token));
  if (!behavior) return null;
  const [axis,wrap] = defaults.get(behavior);
  const specified = tokens.includes('inline') || tokens.includes('block');
  return {
    owner:node, behavior, tokens,
    inline:specified ? tokens.includes('inline') : axis!=='block',
    block:specified ? tokens.includes('block') : axis!=='inline',
    wrap:!tokens.includes('nowrap') && (wrap || tokens.includes('wrap')),
    memory:!tokens.includes('nomemory'),
  };
}

function inTopLayer(node) {
  return isPopoverOpen(node) || (node.localName==='dialog' && activeModal(node.ownerDocument)===node);
}

function ownerOf(item) {
  if (group(item)?.behavior==='none' || inTopLayer(item)) return null;
  for (let node=composedParentElement(item); node; node=composedParentElement(node)) {
    const config = group(node);
    if (config) return config.behavior==='none' ? null : config;
    if (inTopLayer(node)) break;
  }
  return null;
}

function consumesDirection(item) {
  if (item.localName==='input')
    return !['button','submit','checkbox','reset','image','file','color'].includes(item.type);
  return item.localName==='select' || item.localName==='textarea' || isContentEditable(item);
}

function traversalItem(node) {
  return !node.hasAttribute('tabindex') || tabIndexOf(node)>=0;
}

function items(config, target, styleOf, boxOf) {
  const list=[];
  const pending=Array.from(readingChildren(config.owner,styleOf,boxOf)).reverse();
  while(pending.length) {
    const item=pending.pop();
    if (item.nodeType!==1 || inTopLayer(item)) continue;
    const subgroup=group(item);
    if (subgroup?.behavior==='none') continue;
    if (item===target || traversalItem(item) && isFocusableTarget(item,styleOf)) list.push(item);
    if (subgroup) continue;
    const children=readingChildren(item,styleOf,boxOf);
    for(let i=children.length-1;i>=0;--i)pending.push(children[i]);
  }
  return list;
}

// A spanning cell can be entered on any of its lines, but navigation
// always starts from its top left slot. Compare ranges rather than walking
// empty slots. Flow advances to the next line and wrap stays on this one.
function gridDestination(grid,config,target,inline,step,styleOf) {
  const start=grid?.cells.find(cell=>cell.element===target);
  if(!start)return null;
  const {tokens}=config, axis=inline?'row':'col';
  const wrap=tokens.includes('wrap') || tokens.includes(axis+'wrap');
  const flow=tokens.includes('flow') || tokens.includes(axis+'flow');
  const canCycle=!tokens.includes('nowrap') && wrap!==flow;
  const line=inline?'row':'column', slot=inline?'column':'row';
  const lineSpan=inline?'rowspan':'colspan', slotSpan=inline?'colspan':'rowspan';
  const length=inline?grid.columns:grid.rows, lines=inline?grid.rows:grid.columns;
  const forward=step>0;
  const edge=forward ? start[slot]+start[slotSpan] : start[slot]-1;
  let best=null, distance=Infinity;
  for(const cell of grid.cells) {
    if(!cell.element || cell.element===target)continue;
    const first=cell[line], last=first+cell[lineSpan]-1;
    const pos=forward ? cell[slot] : cell[slot]+cell[slotSpan]-1;
    const same=first<=start[line] && start[line]<=last;
    let delta=(pos-edge)*step;
    if(!same || delta<0) {
      if(!canCycle || !same && !flow)continue;
      let jump=1;
      if(flow) {
        if(forward)jump=start[line]<first ? first-start[line] : start[line]<last ? 1 : lines-start[line]+first;
        else jump=start[line]>last ? start[line]-last : first<start[line] ? 1 : start[line]+lines-last;
      }
      delta+=jump*length;
    }
    const item=cell.element;
    if(delta<distance && traversalItem(item) && isFocusableTarget(item,styleOf) && ownerOf(item)?.owner===config.owner){
      best=item;
      distance=delta;
    }
  }
  return best;
}

const arrowNavigation = new Map([['ArrowLeft','navLeft'],['ArrowRight','navRight'],
  ['ArrowUp','navUp'],['ArrowDown','navDown']]);

// An explicit direction wins over automatic focusgroup navigation. Keep
// editing, selection, and a control's own arrow-key behavior intact.
function directionalFocus(target,value,context) {
  const [hash,dest]=parseCSSComponentValues(value).tokens;
  let handle=context;
  if (dest?.kind==='string') {
    const name=decodeCssString(dest.source);
    if (name==='_parent') handle=context.parent()??context;
    else if (name==='_root') handle=context.top();
    else if (context.name()!==name) {
      const origin=context.origin();
      const find=node=>{
        if (origin==='null'||node.origin()!==origin) return null;
        if (node.name()===name) return node;
        for (const child of node.children()) {
          const match=find(child);
          if (match) return match;
        }
        return null;
      };
      handle=find(context.top());
    }
  } else if (dest?.value==='root') handle=context.top();
  if (!handle || handle!==context && (context.origin()==='null'||handle.origin()!==context.origin())) return false;
  return handle.focusDirection?.(hash.value,handle===context ? target.getRootNode() : null) ?? false;
}

// Convert the physical direction into the group's logical axes. Negative
// tabindex items are valid departure points but not automatic navigation targets.
export function focusGroupInput(target,event,styleOf,gridOf,boxOf,context) {
  if (!target?.localName || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  const key=event.key;
  const endpoint=key==='Home'||key==='End';
  const field=arrowNavigation.get(key);
  if (!endpoint && !field) return false;
  if (field && context) {
    const value=styleOf(target)?.localKeywords?.[field];
    if (value && value!=='auto' && !consumesDirection(target) && directionalFocus(target,value,context)) return true;
  }
  const config=ownerOf(target);
  if(!config || consumesDirection(target))return false;
  const grid=config.behavior==='grid' && gridOf(config.owner);
  if(config.behavior==='grid' && (!grid || endpoint))return false;
  const style=styleOf(config.owner), writing=style?.writingMode || 'horizontal-tb';
  const horizontal=key==='ArrowRight'||key==='ArrowLeft';
  const inline=horizontal===(writing==='horizontal-tb');
  if (!endpoint && !(inline?config.inline:config.block))return false;
  const reverse=inline ? (style?.direction==='rtl')!==(writing==='sideways-lr') : writing.endsWith('-rl');
  const step=(key==='ArrowRight'||key==='ArrowDown')!==reverse?1:-1;
  let item;
  if(grid)item=gridDestination(grid,config,target,inline,step,styleOf);
  else {
    const nodes=items(config,target,styleOf,boxOf), index=nodes.indexOf(target);
    if(index<0)return false;
    let next=endpoint?(key==='Home'?0:nodes.length-1):index+step;
    if(config.wrap)next=(next+nodes.length)%nodes.length;
    item=nodes[next];
  }
  if(!item || item===target)return false;
  item.focus();
  if(config.memory)memory.set(config.owner,new WeakRef(item));
  return true;
}

// Tab visits one entry point per uninterrupted segment. A nested group,
// an opted-out subtree, or a control which uses the arrow keys has its own
// tab stop. Return the representative for the current item as well, so
// Tab from a non-entry item exits its segment in either direction.
export function groupTabStops(stops,target,popovers) {
  // An invoked popover must not split the invoking focusgroup into two
  // independent tab stops. Collapse each layer and keep their interleaving.
  if(popovers?.size){
    const layers=new Map(),kept=new Set();
    for(const node of stops){
      let owner=node;
      while(owner&&!popovers.has(owner))owner=composedParentElement(owner);
      if(!layers.has(owner))layers.set(owner,[]);
      layers.get(owner).push(node);
    }
    let current=target;
    for(const layer of layers.values()){
      const selected=groupTabStops(layer,target);
      for(const node of selected.stops)kept.add(node);
      if(selected.current!==target)current=selected.current;
    }
    return {stops:stops.filter(node=>kept.has(node)),current};
  }
  const result=[];
  let current=target, segment=[], config=null;
  function flush() {
    if(!segment.length)return;
    const remembered=config.memory && memory.get(config.owner)?.deref();
    const entry=(remembered && segment.includes(remembered) && traversalItem(remembered) ? remembered : null)
      ?? segment.find(item=>item.hasAttribute('focusgroupstart') && traversalItem(item))
      ?? segment.find(traversalItem);
    if (segment.includes(target)) {
      if(config.memory && traversalItem(target))memory.set(config.owner,new WeakRef(target));
      current=entry ?? target;
    }
    if(entry)result.push(entry);
    else if(segment.includes(target))result.push(target);
    segment=[];
  }
  for(const node of stops) {
    const next=ownerOf(node);
    if(!next || next.owner!==config?.owner || consumesDirection(node))flush();
    config=next;
    if(!next || consumesDirection(node))result.push(node);
    else segment.push(node);
  }
  flush();
  return {stops:result,current};
}
