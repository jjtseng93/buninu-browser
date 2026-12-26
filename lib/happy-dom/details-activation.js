import HTMLDetailsElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-details-element/HTMLDetailsElement.ts';

import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// Happy DOM toggles during bubbling through <details>. That misses stopped
// clicks and runs before ancestors can cancel the summary's default action.
delete HTMLDetailsElement.prototype.dispatchEvent;

const invalidators = new WeakMap(),notifications=new WeakMap(),commandSources=new WeakMap();
const initialChanges=new WeakMap(),pendingDocuments=new WeakSet();
const prototype=HTMLDetailsElement.prototype,base=Object.getPrototypeOf(prototype);
Object.defineProperty(prototype,'name',{configurable:true,enumerable:true,
  get(){return this.getAttributeNS(null,'name')??'';},
  set(value){this.setAttributeNS(null,'name',String(value));}
});

export function observeDetailsChanges(document,queue,deferInitial=false) {
  notifications.set(document,queue);
  if(!deferInitial)flushParsedDetails(document);
  return ()=>notifications.delete(document);
}

export function flushParsedDetails(document) {
  const queue=notifications.get(document);
  // The inert tree is parsed before the scripting environment is created.
  // Only visit documents in which open actually changed during parsing.
  if(pendingDocuments.delete(document))for(const element of document.getElementsByTagName('details')){
    if(!initialChanges.has(element))continue;
    const initial=initialChanges.get(element);
    initialChanges.delete(element);
    queue(element,element.open,null,initial);
  }
}

// Grouping is based on the light tree, including detached fragments. A
// newly opened element wins, while a newly inserted or renamed one yields.
function enforceGroup(element,opening) {
  const name=element.name;
  if(!name||!element.open)return;
  let root=element;
  while(root[S.parentNode])root=root[S.parentNode];
  const conflicts=node=>node!==element&&node instanceof HTMLDetailsElement&&node.open&&node.name===name;
  if(!opening&&conflicts(root)){element.open=false;return;}
  if(opening&&conflicts(root))root.open=false;
  for(const other of root.querySelectorAll('details[open]')){
    if(!conflicts(other))continue;
    if(!opening){element.open=false;break;}
    other.open=false;
  }
}

prototype[S.connectedToNode]=function(){
  base[S.connectedToNode].call(this);
  if(this.open)enforceGroup(this,false);
};
for(const hook of [S.onSetAttribute,S.onRemoveAttribute]){
  prototype[hook]=function(attribute,previous){
    // Skip Happy DOM's synchronous toggle dispatch. An open value change
    // is not a state change unless the attribute's presence also changes.
    base[hook].call(this,attribute,previous);
    if(!attribute||attribute[S.namespaceURI]!==null)return;
    const key=attribute[S.localName];
    if(key==='name'){if(this.open)enforceGroup(this,false);return;}
    if(key!=='open'||hook===S.onSetAttribute&&previous)return;
    const open=hook===S.onSetAttribute;
    const queue=notifications.get(this.ownerDocument);
    if(queue){
      const previous=initialChanges.get(this)??!open;
      initialChanges.delete(this);
      queue(this,open,commandSources.get(this)??null,previous);
    }
    else{
      if(!initialChanges.has(this))initialChanges.set(this,!open);
      pendingDocuments.add(this.ownerDocument);
    }
    if(open)enforceGroup(this,true);
  };
}

export function observeDetailsActivation(document, invalidate) {
  invalidators.set(document, invalidate);
}

export function toggleDisclosure(details,source=null) {
  // Native activation bypasses page bindings. Mark layout pending before
  // writing open so geometry reads see the state before the queued event.
  if (details.isConnected) invalidators.get(details.ownerDocument)?.();
  if(source)commandSources.set(details,source);
  try{details.open = !details.open;}
  finally{if(source)commandSources.delete(details);}
}

export function hidesDetailsContent(parent,child) {
  if(parent.localName!=='details'||!(parent instanceof HTMLDetailsElement)||parent.open)return false;
  if(child.localName!=='summary')return true;
  for(const element of parent.children)if(element.tagName==='SUMMARY')return child!==element;
  return true;
}

export function activateSummary(summary) {
  const details = summary.parentElement;
  if (!(details instanceof HTMLDetailsElement)) return;
  for (const child of details.children) {
    if (child.tagName !== 'SUMMARY') continue;
    if (child === summary) toggleDisclosure(details);
    return;
  }
}
