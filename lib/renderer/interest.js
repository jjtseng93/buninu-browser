import {activeElement,clearCache} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {interestHoverObservers,interestSources,interestTargets} from '../happy-dom/interest-state.js';
import {ariaAssociatedElements} from '../happy-dom/aria-element-references.js';
import {resolveReference} from '../happy-dom/shadow-reference-target.js';
import {composedParentElement} from '../happy-dom/shadow-tree.js';
import {actuallyDisabled} from '../happy-dom/form-disabled.js';
import {isMenuItem,menuOwner,submenuList} from '../happy-dom/menu-elements.js';
import {isPopoverOpen} from './popovers.js';

const html='http://www.w3.org/1999/xhtml',svg='http://www.w3.org/2000/svg';
const schedule=globalThis.setTimeout,cancel=globalThis.clearTimeout;

function targetFor(source){
  if(!source?.isConnected||source.nodeType!==1)return null;
  if(!source.hasAttributeNS(null,'interestfor'))
    return source.localName==='menuitem'&&!actuallyDisabled(source) ? submenuList(source) : null;
  const ns=source.namespaceURI,tag=source.localName;
  if(ns===html&&(tag==='button'||isMenuItem(source))){
    if(actuallyDisabled(source))return null;
  }else if(ns===html&&(tag==='a'||tag==='area')||ns===svg&&tag==='a'){
    if(!source.hasAttributeNS(null,'href')&&!(ns===svg&&source.hasAttributeNS('http://www.w3.org/1999/xlink','href')))return null;
  }else return null;
  const target=resolveReference(ariaAssociatedElements(source,'interestfor',true));
  return target?.isConnected&&target.ownerDocument===source.ownerDocument?target:null;
}

// A pending gain snapshots both ends of the relationship. Retargeting an
// attribute during the delay must never deliver it to a different element.
export function installInterest({document,styleOf,fire,touch,task,popovers}){
  const records=new Map();
  let hovered=new Set(),focused=null,restoring=false;
  function update(source,target,gain){
    if(gain){
      interestSources.set(source,target);
      interestTargets.set(target,source);
    }else{
      interestSources.delete(source);
      interestTargets.delete(target);
    }
    source[clearCache]();
    target[clearCache]();
    touch(source,[':interest-source']);
    touch(target,[':interest-target']);
  }
  function forget(record){
    const {source,target}=record;
    if(record.timer)cancel(record.timer);
    records.delete(source);
    if(record.active)update(source,target,false);
  }
  function lose(record,hide=true,cancelable=true){
    if(!record||!record.active||record.firing)return false;
    const {source,target}=record;
    record.firing=true;
    const accepted=fire(target,'loseinterest',source,cancelable);
    record.firing=false;
    if(!accepted||records.get(source)!==record)return false;
    forget(record);
    if(hide&&record.opened&&isPopoverOpen(target))popovers.invoke(target,source,'hide');
    return true;
  }
  function gain(record){
    const {source,target}=record;
    const previous=interestTargets.get(target);
    if(previous&&!lose(records.get(previous)))return forget(record);
    if(targetFor(source)!==target||!fire(target,'interest',source)||
        targetFor(source)!==target||records.get(source)!==record){
      if(records.get(source)===record)forget(record);
      return;
    }
    record.active=true;
    // Escape dismisses in reverse order of activation, independent of
    // document order and any delays that may have reordered acquisition.
    records.delete(source);
    records.set(source,record);
    update(source,target,true);
    if((target.hasAttribute('popover')||target.localName==='menulist')&&!isPopoverOpen(target)){
      popovers.invoke(target,source,'show');
      record.opened=isPopoverOpen(target);
    }
  }
  function delay(record,start){
    const style=styleOf(record.source),value=start?style?.interestDelayStart:style?.interestDelayEnd;
    const inBar=start&&isMenuItem(record.source)&&menuOwner(record.source)?.localName==='menubar';
    const ms=value&&value!=='normal'?parseFloat(value)*1000:start?inBar?0:250:150;
    record.timer=schedule(()=>task(()=>{
      record.timer=null;
      if(records.get(record.source)!==record)return;
      if(targetFor(record.source)!==record.target)return forget(record);
      if(start)gain(record);
      else lose(record);
    }),Math.min(ms,2147483647));
  }
  function enter(source){
    if(records.has(source))return;
    const target=targetFor(source);
    if(!target)return;
    if(isMenuItem(source)){
      const owner=menuOwner(source);
      if(owner?.localName==='menubar'&&!owner.querySelector('menuitem:open')&&
          styleOf(source)?.interestDelayStart==='normal')return;
    }
    const record={source,target,active:false,firing:false,timer:null};
    records.set(source,record);
    delay(record,true);
  }
  function reconcile(){
    if(!records.size)return;
    // Entering a target or one of its descendants keeps the source active.
    // Follow upstream relationships as well, even across nested popovers.
    const held=new Set(hovered);
    if(focused)held.add(focused);
    for(const node of held){
      const parent=composedParentElement(node),upstream=interestTargets.get(node);
      if(parent)held.add(parent);
      if(upstream)held.add(upstream);
    }
    for(const record of records.values()){
      const {source,target,active,timer}=record;
      const keep=held.has(source)||active&&held.has(target);
      if(keep){
        if(active&&timer){cancel(timer);record.timer=null;}
      }else if(!active)forget(record);
      else if(!timer)delay(record,false);
    }
  }
  function hover(next){
    const previous=hovered;
    hovered=next;
    reconcile();
    for(const node of next)if(!previous.has(node))enter(node);
  }
  function focus(){
    const next=document[activeElement];
    if(next===focused)return;
    focused=next;
    reconcile();
    if(!restoring)for(let node=focused;node;node=composedParentElement(node))enter(node);
  }
  interestHoverObservers.set(document,hover);
  document.addEventListener('focusin',focus,true);
  document.addEventListener('focusout',focus,true);
  return {
    dismiss(){
      let dismissed=false;
      for(const record of [...records.values()].reverse()){
        const wasOpen=record.opened&&isPopoverOpen(record.target);
        if(lose(record,true,false)&&wasOpen&&!isPopoverOpen(record.target))dismissed=true;
      }
      return dismissed;
    },
    changed(){
      if(!records.size)return;
      for(const record of records.values())if(targetFor(record.source)!==record.target)forget(record);
    },
    hiding(target,changed){
      const source=interestTargets.get(target);
      const record=source&&records.get(source);
      if(!record)return;
      if(changed||targetFor(source)!==target)forget(record);
      else lose(record,false);
    },
    restore(callback){
      restoring=true;
      try{callback();}finally{restoring=false;}
    },
    dispose(){
      interestHoverObservers.delete(document);
      document.removeEventListener('focusin',focus,true);
      document.removeEventListener('focusout',focus,true);
      for(const record of records.values())forget(record);
    },
  };
}
