import {bidiStrongBoundaries as boundaries} from './bidi-strong-data.js';
import {slotAssignedNodes} from '../renderer/slot-assignment.js';

const autoDocuments=new WeakSet();
export const documentUsesAutoDirection=document=>autoDocuments.has(document);
const html='http://www.w3.org/1999/xhtml';
const isHTML=(node,name)=>node?.namespaceURI===html&&node.localName===name;
const autoInputTypes=new Set(['hidden','text','search','tel','url','email','password','submit','reset','button']);
const excluded=new Set(['bdi','script','style','textarea']);
export function directionState(element){
  if(element.namespaceURI!==html)return '';
  const value=(element.getAttributeNS(null,'dir')??'').toLowerCase();
  return value==='ltr'||value==='rtl'||value==='auto'?value:'';
}
export function hasAutoDirection(element){return directionState(element)==='auto'||isHTML(element,'bdi')&&!directionState(element);}

export function firstStrongDirection(text){
  for(const char of text){
    const cp=char.codePointAt(0);
    if(cp<128){if(cp>=65&&cp<=90||cp>=97&&cp<=122)return 'ltr';continue;}
    let lo=0,hi=boundaries.length;
    while(lo+1<hi){const mid=(lo+hi)>>>1;if((boundaries[mid]>>>2)<=cp)lo=mid;else hi=mid;}
    const type=boundaries[lo]&3;
    if(type)return type===1?'ltr':'rtl';
  }
  return null;
}

function excludedFromAuto(element){return element.namespaceURI===html&&(excluded.has(element.localName)||directionState(element)!=='');}
function containedDirection(root,excludeRoot){
  if(excludeRoot&&excludedFromAuto(root))return null;
  // Traverse DOM text, not rendered/flattened children. A shadow slot has its
  // own explicit rule below, and nested bdi/dir regions do not affect a parent.
  const stack=[];
  const append=node=>{for(let i=node.childNodes.length-1;i>=0;i--)stack.push(node.childNodes[i]);};
  append(root);
  while(stack.length){
    const node=stack.pop();
    if(node.nodeType===3){const result=firstStrongDirection(node.data);if(result)return result;}
    else if(node.nodeType===1){
      if(excludedFromAuto(node))continue;
      if(isHTML(node,'slot')){const host=node.getRootNode().host;if(host)return elementDirectionality(host);}
      append(node);
    }
  }
  return null;
}
function autoDirection(element){
  if(isHTML(element,'textarea')||isHTML(element,'input')&&autoInputTypes.has(element.type))
    return firstStrongDirection(element.value);
  if(isHTML(element,'slot')&&element.getRootNode().host){
    const assigned=slotAssignedNodes(element);
    if(assigned.length){
      for(const node of assigned){const result=node.nodeType===3?firstStrongDirection(node.data):containedDirection(node,true);if(result)return result;}
      return null;
    }
  }
  return containedDirection(element,false);
}

// HTML directionality is independent of the CSS direction property. No DOM
// mutation or style/layout query is needed to answer a selector or dirname.
export function elementDirectionality(element){
  for(let node=element;node;node=node.parentElement??node.parentNode?.host){
    const state=directionState(node);
    if(state==='ltr'||state==='rtl')return state;
    if(state==='auto'||isHTML(node,'bdi')){
      if(node.ownerDocument)autoDocuments.add(node.ownerDocument);
      return autoDirection(node)??'ltr';
    }
    if(isHTML(node,'input')&&node.type==='tel')return 'ltr';
  }
  return 'ltr';
}
