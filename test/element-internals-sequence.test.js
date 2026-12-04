import {test, expect} from 'bun:test';
import {runInNewContext} from 'node:vm';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {createElementInternalsInterface} from '../lib/renderer/element-internals.js';

const natives = new WeakMap();
function fixture() {
  const {window, document} = parseHTMLDocument('<!doctype html><body></body>');
  const wrappers = new WeakMap();
  const realm = {wrap(node) {
    if (node == null) return null;
    if (!wrappers.has(node)) {const wrapper = {}; wrappers.set(node, wrapper); natives.set(wrapper, node);}
    return wrappers.get(node);
  }};
  const intrinsics = runInNewContext('({Object,Array,Function,TypeError,DOMException:class DOMException extends Error {constructor(message,name){super(message);this.name=name;}}})');
  const changes = [];
  const api = createElementInternalsInterface({realm,nodeOf:value=>natives.get(value),
    definitionOf:()=>({state:'custom',autonomous:true}),shadowRootOf:()=>null,
    ariaChanged:(_node,key)=>changes.push(key)});
  api.initialize(intrinsics);Object.assign(intrinsics,api.globals);
  const host=document.createElement('x-sequence'),target=document.createElement('span');
  document.body.append(host,target);
  const internals=api.attachInternals.call(realm.wrap(host)),value=realm.wrap(target);
  return {internals,value,changes,intrinsics,close:()=>window.happyDOM.close()};
}
function caught(fn) {let result={threw:false};try{fn();}catch(error){result={threw:true,error};}return result;}

test('ARIA sequence conversion failure does not read return and keeps the previous value',()=>{
  const a=fixture(),b=fixture();
  try {
    a.internals.ariaLabelledByElements=[a.value];
    const previous=a.internals.ariaLabelledByElements,changed=a.changes.length;
    const setter=Object.getOwnPropertyDescriptor(b.intrinsics.ElementInternals.prototype,'ariaLabelledByElements').set;
    let nextReads=0,returnReads=0,index=0;
    const iterable={[Symbol.iterator](){return {
      get next(){nextReads++;return ()=>({done:false,value:index++===0?a.value:{}});},
      get return(){returnReads++;throw 'return must not be observed';}
    };}};
    const failure=caught(()=>setter.call(a.internals,iterable));
    expect(failure.threw).toBeTrue();
    expect(Object.getPrototypeOf(failure.error)).toBe(b.intrinsics.TypeError.prototype);
    expect(returnReads).toBe(0);expect(nextReads).toBe(1);
    expect(a.internals.ariaLabelledByElements).toBe(previous);expect(a.changes.length).toBe(changed);
  } finally {a.close();b.close();}
});

test('ARIA sequence conversion leaves a generator suspended after an invalid element',()=>{
  const a=fixture();try {
    let closed=false;
    function* values(){try{yield a.value;yield {};yield a.value;}finally{closed=true;}}
    const iterator=values(),failure=caught(()=>{a.internals.ariaControlsElements=iterator;});
    expect(failure.threw).toBeTrue();expect(Object.getPrototypeOf(failure.error)).toBe(a.intrinsics.TypeError.prototype);
    expect(closed).toBeFalse();expect(iterator.next()).toEqual({done:false,value:a.value});
    expect(closed).toBeFalse();expect(iterator.next()).toEqual({done:true,value:undefined});expect(closed).toBeTrue();
    expect(a.internals.ariaControlsElements).toBeNull();
  }finally{a.close();}
});

test('ARIA sequence preserves author exceptions from every iterator stage without closing',()=>{
  const a=fixture();try {
    a.internals.ariaDescribedByElements=[a.value];const previous=a.internals.ariaDescribedByElements;
    for(const stage of ['iterator-get','iterator-call','next-get','next-call','done-get','value-get']) {
      const sentinel=stage==='next-call'?0:stage==='value-get'?null:{stage};let returnReads=0;
      const step={get done(){if(stage==='done-get')throw sentinel;return false;},get value(){if(stage==='value-get')throw sentinel;return a.value;}};
      const iterator={get next(){if(stage==='next-get')throw sentinel;return ()=>{if(stage==='next-call')throw sentinel;return step;};},get return(){returnReads++;throw 'unexpected close';}};
      const iterable={get [Symbol.iterator](){if(stage==='iterator-get')throw sentinel;return ()=>{if(stage==='iterator-call')throw sentinel;return iterator;};}};
      const failure=caught(()=>{a.internals.ariaDescribedByElements=iterable;});
      expect(failure.threw).toBeTrue();expect(failure.error).toBe(sentinel);expect(returnReads).toBe(0);
      expect(a.internals.ariaDescribedByElements).toBe(previous);
    }
  }finally{a.close();}
});

test('ARIA sequence success snapshots elements and checks receiver before author getters',()=>{
  const a=fixture();try {
    const setter=Object.getOwnPropertyDescriptor(a.intrinsics.ElementInternals.prototype,'ariaOwnsElements').set;
    let iteratorReads=0,nextReads=0,returnReads=0,index=0;
    const iterable={get [Symbol.iterator](){iteratorReads++;return ()=>({get next(){nextReads++;return ()=>index++?{done:true}:{done:false,value:a.value};},get return(){returnReads++;throw 'unexpected close';}});}};
    const bad=caught(()=>setter.call({},iterable));expect(bad.threw).toBeTrue();expect(Object.getPrototypeOf(bad.error)).toBe(a.intrinsics.TypeError.prototype);
    expect(iteratorReads).toBe(0);setter.call(a.internals,iterable);
    expect([iteratorReads,nextReads,returnReads]).toEqual([1,1,0]);
    const snapshot=a.internals.ariaOwnsElements;expect([...snapshot]).toEqual([a.value]);expect(Object.isFrozen(snapshot)).toBeTrue();
    expect(a.internals.ariaOwnsElements).toBe(snapshot);
  }finally{a.close();}
});
