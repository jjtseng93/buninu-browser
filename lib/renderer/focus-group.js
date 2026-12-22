import {composedParentElement,renderedChildren} from '../happy-dom/shadow-tree.js';
import {isFocusableTarget} from './focus-target.js';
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
  return !node.hasAttribute('tabindex') || node.tabIndex>=0;
}

function items(config, target, styleOf) {
  const list=[];
  const pending=Array.from(renderedChildren(config.owner)).reverse();
  while(pending.length) {
    const item=pending.pop();
    if (item.nodeType!==1 || inTopLayer(item)) continue;
    const subgroup=group(item);
    if (subgroup?.behavior==='none') continue;
    if (item===target || traversalItem(item) && isFocusableTarget(item,styleOf)) list.push(item);
    if (subgroup) continue;
    const children=renderedChildren(item);
    for(let i=children.length-1;i>=0;--i)pending.push(children[i]);
  }
  return list;
}

// Convert the physical direction into the group's logical axes. Negative
// tabindex items are valid departure points but not navigation targets.
export function focusGroupInput(target,event,styleOf) {
  if (!target?.localName || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  const key=event.key;
  const endpoint=key==='Home'||key==='End';
  if (!endpoint && !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key)) return false;
  const config=ownerOf(target);
  if(!config || consumesDirection(target) || config.behavior==='grid')return false;
  const style=styleOf(config.owner), writing=style?.writingMode || 'horizontal-tb';
  const horizontal=key==='ArrowRight'||key==='ArrowLeft';
  const inline=horizontal===(writing==='horizontal-tb');
  if (!endpoint && !(inline?config.inline:config.block))return false;
  const reverse=inline ? (style?.direction==='rtl')!==(writing==='sideways-lr') : writing.endsWith('-rl');
  const step=(key==='ArrowRight'||key==='ArrowDown')!==reverse?1:-1;
  const nodes=items(config,target,styleOf), index=nodes.indexOf(target);
  if(index<0)return false;
  let next=endpoint?(key==='Home'?0:nodes.length-1):index+step;
  if(config.wrap)next=(next+nodes.length)%nodes.length;
  const item=nodes[next];
  if(!item || item===target)return false;
  item.focus();
  if(config.memory)memory.set(config.owner,new WeakRef(item));
  return true;
}

// Tab visits one entry point per uninterrupted segment. A nested group,
// an opted-out subtree, or a control which uses the arrow keys has its own
// tab stop. Return the representative for the current item as well, so
// Tab from a non-entry item exits its segment in either direction.
export function groupTabStops(stops,target) {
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
