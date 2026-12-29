import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {assignedSlot} from '../renderer/slot-assignment.js';

// One immutable dispatch snapshot feeds both propagation and composedPath.
// Public DOM properties are never used for parent/host links or closed flags.
const paths=new WeakMap();
// Command and toggle sources constrain propagation without exposing a
// relatedTarget. When a source addresses its own host, still dispatch in
// that host's tree, stopping where both retarget to the next outer host.
export const eventSources=new WeakMap();
export function eventTreeRoot(node) {
  while(node?.[S.parentNode])node=node[S.parentNode];
  return node;
}
function shadowIncludes(root,node) {
  for(let scope=eventTreeRoot(node);scope;scope=eventTreeRoot(scope[S.host])) {
    if(scope===root)return true;
    if(!scope[S.host])break;
  }
  return false;
}
export function retargetEventNode(node,against) {
  let root=eventTreeRoot(node);
  while(root?.[S.host] && !shadowIncludes(root,against)) {
    node=root[S.host];root=eventTreeRoot(node);
  }
  return node;
}
function nextTarget(node,event,originRoot) {
  // Only slottables whose parent actually owns a root need assignment work.
  if(node?.[S.parentNode]?.[S.shadowRoot]) {
    const slot=assignedSlot(node);
    if(slot)return {node:slot,slotClosed:eventTreeRoot(slot)?.[S.mode]==='closed',slotted:true};
  }
  if(node?.[S.parentNode])return {node:node[S.parentNode],slotClosed:false};
  if(node?.[S.host])return {node:!event[S.composed]&&node===originRoot?null:node[S.host],slotClosed:false};
  if(node?.[S.nodeType]===9&&event[S.type]!=='load')return {node:node[S.window]??null,slotClosed:false};
  return {node:null,slotClosed:false};
}
export function buildEventPath(target,event) {
  const entries=[],related=event.relatedTarget??null,originRoot=eventTreeRoot(target);
  const relatedInShadow=related&&eventTreeRoot(related)?.[S.host];
  const initialRelated=relatedInShadow?retargetEventNode(related,target):related;
  const source=event[S.composed]&&originRoot?.[S.host]&&
    (eventSources.get(event)??(event[S.type]==='submit'?event.submitter:null));
  if(target===initialRelated && target!==related)return entries;
  let node=target,adjustedTarget=target,slotClosed=false,first=true,crossedScope=false;
  const seen=new Set();
  while(node&&!seen.has(node)) {
    seen.add(node);
    const adjustedRelated=relatedInShadow&&crossedScope?retargetEventNode(related,node):initialRelated;
    let atTarget=first;
    // A parent in the original tree has the same root as the target.
    // Avoid two full walks to that root at every step of a deep DOM path.
    if(!first&&crossedScope) {
      // Non-node platform parent links (e.g. IndexedDB) retain their target.
      const ancestor=!node[S.nodeType] || shadowIncludes(eventTreeRoot(adjustedTarget),node);
      if(!ancestor) {
        if(node===adjustedRelated || source&&node===retargetEventNode(source,node))break;
        adjustedTarget=node;atTarget=true;
      }
    }
    entries.push({node,atTarget,target:adjustedTarget,related:adjustedRelated,
      rootClosed:node[S.nodeType]===11&&!!node[S.host]&&node[S.mode]==='closed',slotClosed});
    const parent=node[S.parentNode];
    if(parent&&!parent[S.shadowRoot]){
      node=parent;slotClosed=false;first=false;continue;
    }
    const next=nextTarget(node,event,originRoot);
    if(next.slotted||node[S.host])crossedScope=true;
    if(next.slotted)entries.slotted=true;
    ({node,slotClosed}=next);first=false;
  }
  return entries;
}
export function beginEventPath(event,target) {
  const entries=buildEventPath(target,event);paths.set(event,entries);return entries;
}
export const currentEventPath=event=>paths.get(event);
export const clearEventPath=event=>paths.delete(event);
// The engine's Event API is also used to inspect parent links outside dispatch.
// Page bindings use exposedEventPath, which is empty outside a live dispatch.
export function nativeEventPath(event) {
  const entries=paths.get(event)??(event[S.target]?buildEventPath(event[S.target],event):[]);
  return entries.map(entry=>entry.node);
}
export function exposedEventPath(event) {
  const entries=paths.get(event),current=event[S.currentTarget];
  if(!entries?.length||!current)return [];
  let index=entries.length-1,hidden=0;
  for(;index>=0;index--) {
    const entry=entries[index];
    if(entry.rootClosed)hidden++;
    if(entry.node===current)break;
    if(entry.slotClosed)hidden--;
  }
  if(index<0)return [];
  const before=[],after=[];
  let level=hidden,max=hidden;
  for(let i=index-1;i>=0;i--) {
    const entry=entries[i];
    if(entry.rootClosed)level++;
    if(level<=max)before.push(entry.node);
    if(entry.slotClosed){level--;max=Math.min(max,level);}
  }
  level=hidden;max=hidden;
  for(let i=index+1;i<entries.length;i++) {
    const entry=entries[i];
    if(entry.slotClosed)level++;
    if(level<=max)after.push(entry.node);
    if(entry.rootClosed){level--;max=Math.min(max,level);}
  }
  return before.reverse().concat([current],after);
}
