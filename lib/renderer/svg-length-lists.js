import {svgListInterface} from './svg-numeric-lists.js';

export function installSvgLengthLists(interfaces,realm,nodeOf,window,lengths,setAttribute,lengthScale,toNumber) {
  const lists=new WeakMap(), pairs=new WeakMap();
  const error=()=>new realm.inputValueIntrinsics.TypeError('Invalid SVG length list invocation');
  const indexError=()=>new realm.inputValueIntrinsics.DOMException('Index outside the list','IndexSizeError');
  const readonly=()=>{throw new realm.inputValueIntrinsics.DOMException('Animated list is read-only','NoModificationAllowedError');};
  const textValue=Object.getOwnPropertyDescriptor(lengths.Interface.prototype,'valueAsString');
  function detach(value) {
    const record=lengths.record(value);
    record.read=record.write=record.scale=undefined;
  }
  function commit(s) {
    s.text=s.items.map(value=>textValue.get.call(value)).join(' ');
    setAttribute.call(s.owner,s.key,s.text);
  }
  function attach(s,value) {
    const record=lengths.record(value);
    let text=textValue.get.call(value);
    record.last=text;
    record.read=()=>{sync(s);return text;};
    record.write=next=>{text=next;record.last=text;commit(s);};
    record.scale=s.scale;
    return value;
  }
  function sync(s) {
    const text=s.node.getAttribute(s.key);
    if(text===s.text)return;
    s.text=text;
    for(const value of s.items)detach(value);
    s.items=[];
    for(const token of (text??'').trim().split(/[\t\r\n ]*,[\t\r\n ]*|[\t\r\n ]+/)){
      if(!token)break;
      const value=lengths.create();
      try{textValue.set.call(value,token);}catch{break;}
      s.items.push(attach(s,value));
    }
  }
  function state(view,writing=false) {
    const slot=lists.get(view);
    if(!slot)throw error();
    if(writing&&slot.animated)readonly();
    sync(slot.s);
    return slot.s;
  }
  function item(view,index) {
    const s=state(view),value=s.items[index];
    if(!value)throw indexError();
    if(!lists.get(view).animated)return value;
    let animated=s.animated.get(value);
    if(!animated){
      animated=lengths.create(()=>textValue.get.call(value),undefined,s.scale);
      s.animated.set(value,animated);
    }
    return animated;
  }
  function insert(view,value,index,mode) {
    const record=lengths.record(value);
    if(!record)throw error();
    const s=state(view,true);
    if(mode==='replace'&&!s.items[index])throw indexError();
    const text=textValue.get.call(value);
    if(record.read){
      value=lengths.create();
      textValue.set.call(value,text);
    }
    if(mode==='initialize'){for(const old of s.items)detach(old);s.items=[];}
    if(mode==='replace')detach(s.items[index]);
    s.items.splice(index,mode==='replace'?1:0,attach(s,value));
    commit(s);
    return value;
  }
  const api=svgListInterface({className:'SVGLengthList',error,indexError,state,item,insert,detach,commit,lists,toNumber});
  class SVGAnimatedLengthList {
    constructor(){throw error();}
    get baseVal(){return pairs.get(this).base;}
    get animVal(){return pairs.get(this).animated;}
  }
  for(const key of ['x','y','dx','dy']){
    const cache=new WeakMap();
    Object.defineProperty(interfaces.SVGTextPositioningElement.prototype,key,{enumerable:true,configurable:true,get(){
      const node=nodeOf(this);
      if(!(node instanceof window.SVGTextPositioningElement))throw error();
      if(!cache.has(node)){
        const s={node,key,owner:this,scale:lengthScale(this,node,key),items:[],animated:new WeakMap()};
        const pair=Object.create(SVGAnimatedLengthList.prototype);
        pairs.set(pair,{base:api.list(s,false),animated:api.list(s,true)});
        cache.set(node,pair);
      }
      return cache.get(node);
    }});
  }
  Object.assign(interfaces,{SVGLengthList:api.Interface,SVGAnimatedLengthList});
}
