import {renderedChildren,shadowRootFor,composedContains} from '../happy-dom/shadow-tree.js';
import {isFocusableTarget} from './focus-target.js';

const candidates=new Set(['a','area','input','button','select','textarea','iframe','object','embed','summary','audio','video']);

// HTML §6.6. A shadow host and each slot own independent tabindex scopes.
// Only the owner participates in the outer sort. Its ordered contents are
// spliced at that position, including when the owner itself is not a stop.
export function focusNavigation(root,current,{styleOf,visible,radioGroup,focusableScroller}) {
  const outer=[], stack=[], groups=new Set();
  let hasFocusGroup=!!root.hasAttribute?.('focusgroup'),count=0;
  function append(node,scope) {
    const children=renderedChildren(node);
    for(let i=children.length-1;i>=0;--i){
      const child=children[i];
      if(child.nodeType===1)stack.push({node:child,scope});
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
    const owner=shadow||slot;
    const explicit=node.hasAttribute('tabindex');
    if(node.hasAttribute('focusgroup'))hasFocusGroup=true;
    const index=explicit?node.tabIndex:0;
    if(owner&&index<0){
      if(!composedContains(node,current))continue;
      // A programmatically reached negative scope is not in the ordered
      // list. On leaving it, navigation resumes in the parent's tree order.
      scope.treeOrder=true;
    }
    const inner=owner?[]:scope;
    const candidate=explicit||candidates.has(node.localName)||node.hasAttribute('contenteditable');
    let stop=(index>=0||node===current)&&!shadow?.delegatesFocus&&candidate
      &&isFocusableTarget(node,styleOf)&&visible(node);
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
    append(node,inner);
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
  return {stops,hasFocusGroup};
}
