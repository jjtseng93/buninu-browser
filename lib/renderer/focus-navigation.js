import {readingChildren,readingFlow} from './reading-order.js';
import {shadowRootFor,composedContains} from '../happy-dom/shadow-tree.js';
import {isFocusableTarget,tabIndexOf} from './focus-target.js';
import {implicitAnchors} from '../layout/anchor-position.js';
import {openPopovers} from './popovers.js';
import {selectDisplaySize} from '../happy-dom/select-options.js';
import {isMenuItem, menuAsList, menuOwner} from '../happy-dom/menu-elements.js';
import {imageForArea} from '../happy-dom/image-maps.js';

const candidates=new Set(['a','area','input','button','select','textarea','iframe','object','embed','summary','details','audio','video']);

// HTML §6.6. A shadow host and each slot own independent tabindex scopes.
// Only the owner participates in the outer sort. Its ordered contents are
// spliced at that position, including when the owner itself is not a stop.
export function focusNavigation(root,current,{styleOf,visible,radioGroup,focusableScroller,boxOf}) {
  const outer=[], stack=[], groups=new Set();
  let focusedBar, visitedBars, menuStates;
  // The open popover belongs to its invoking control's scope. Do not
  // include the same nodes again at their ordinary DOM position.
  let popovers,invokers;
  for(const popup of openPopovers(root.ownerDocument??root)){
    const invoker=implicitAnchors.get(popup);
    if(!invoker?.isConnected||composedContains(popup,invoker)||!composedContains(root,invoker))continue;
    (popovers??=new Set()).add(popup);
    (invokers??=new Map()).set(invoker,popup);
  }
  let hasFocusGroup=!!root.hasAttribute?.('focusgroup'),count=0;
  function append(node,scope,flow=null) {
    const children=readingChildren(node,styleOf,boxOf,flow);
    if(flow)scope.treeOrder=true;
    for(let i=children.length-1;i>=0;--i){
      const child=children[i];
      if(child.nodeType===1&&!popovers?.has(child))stack.push({node:child,scope,readingItem:!!flow});
    }
  }
  append(root,outer);
  while(stack.length) {
    const item=stack.pop();
    if(item.scroller){
      if(item.count<count&&item.scroller.stop!==current)item.scroller.stop=null;
      continue;
    }
    const {node,scope}=item;
    const shadow=shadowRootFor(node);
    const slot=node.localName==='slot'&&node.getRootNode().host;
    const flow=readingFlow(styleOf(node));
    const popup=invokers?.get(node);
    const owner=shadow||slot||flow||item.readingItem||popup;
    const explicit=node.hasAttribute('tabindex');
    if(node.hasAttribute('focusgroup'))hasFocusGroup=true;
    const index=explicit?tabIndexOf(node):0;
    if (node.tagName === 'SELECT' && selectDisplaySize(node)>1 && styleOf(node)?.baseSelect) {
      // A listbox has one tab stop. Within it arrows move the focus without
      // changing the selection, so preserve that current stop on traversal.
      const options = Array.from(node.options);
      const eligible = item => isFocusableTarget(item,styleOf) && visible(item);
      const stop = options.includes(current) ? current : options.find(item => item.selected && eligible(item)) ?? options.find(eligible);
      if (stop && (index>=0 || stop===current)) {
        scope.push({stop,inner:null,index:index>0 ? index : Infinity});
        count++;
      }
      continue;
    }
    if((shadow||slot)&&index<0){
      if(!composedContains(node,current))continue;
      // A programmatically reached negative scope is not in the ordered
      // list. On leaving it, navigation resumes in the parent's tree order.
      scope.treeOrder=true;
    }
    const inner=owner?[]:scope;
    const menuItem=isMenuItem(node);
    const candidate=explicit||menuItem||candidates.has(node.localName)||node.hasAttribute('contenteditable');
    const generatedSummary=node.localName==='details'&&!Array.from(node.children).some(n=>n.localName==='summary');
    let stop=(index>=0||node===current)&&!shadow?.delegatesFocus&&candidate
      &&(generatedSummary||isFocusableTarget(node,styleOf))&&visible(node.localName==='area'?imageForArea(node):node);
    if (stop && !explicit && menuItem) {
      const owner = menuOwner(node);
      // An intact menubar contributes a single Tab stop. Its other items,
      // and items in a popup, are reached with the menu's arrow keys.
      visitedBars ??= new Set();
      focusedBar ??= isMenuItem(current) ? menuOwner(current) : null;
      stop = menuAsList(owner, menuStates ??= new Map()) ||
        owner?.localName === 'menubar' && (owner === focusedBar ? node === current : !visitedBars.has(owner));
      if (stop) visitedBars.add(owner);
    }
    const scroller=!candidate&&!owner&&focusableScroller(node);
    if(stop&&node.type==='radio'&&node.name){
      const group=radioGroup(node);
      if(groups.has(group[0]))stop=false;
      else{
        const checked=group.find(peer=>peer.checked&&isFocusableTarget(peer,styleOf)&&visible(peer));
        if(checked&&checked!==node)stop=false;
        else groups.add(group[0]);
      }
    }
    if(owner||stop||scroller){
      const entry={stop:stop||scroller?node:null,inner:owner?inner:null,index:index>0?index:Infinity};
      scope.push(entry);
      if(entry.stop)count++;
      // An otherwise non-focusable scroller is a keyboard stop only while
      // it has no tabbable descendants. Keep the current starting point.
      if(scroller)stack.push({scroller:entry,count});
    }
    append(node,inner,flow);
    if(popup){
      invokers.delete(node);
      stack.push({node:popup,scope:inner,readingItem:true});
    }
  }
  const stops=[];
  function enter(scope){
    if(!scope.treeOrder)scope.sort((a,b)=>a.index-b.index);
    for(let i=scope.length-1;i>=0;--i)stack.push(scope[i]);
  }
  enter(outer);
  while(stack.length){
    const {stop,inner}=stack.pop();
    if(stop)stops.push(stop);
    if(inner)enter(inner);
  }
  return {stops,hasFocusGroup,popovers};
}
