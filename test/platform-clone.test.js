import {test,expect} from 'bun:test';
import {types} from 'node:util';
import {RendererHost} from '../lib/renderer/host.js';
import {uncloneableBase,uncloneableFacadeMarker} from '../lib/renderer/uncloneable.js';
import {platformCloneCases} from './fixtures/platform-clone-cases.js';
import expected from './fixtures/platform-clone-results.json';

for(const environment of ['window','classic','module'])test(`platform objects reject structured cloning before expandos in ${environment}`,async()=>{
  const host=new RendererHost({timeout:15000});
  try{
    await host.call('loadDocument',{url:'https://platform-clone.test/',source:'<!doctype html>'});
    const code=environment==='window'?`(${platformCloneCases})()`:`new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(new Blob([${JSON.stringify(`(${platformCloneCases})().then(postMessage);`)}],{type:'text/javascript'}));
      const worker=new Worker(url,{type:${JSON.stringify(environment)}});
      const close=()=>{worker.terminate();URL.revokeObjectURL(url)};
      worker.onmessage=e=>{close();resolve(e.data)};worker.onerror=e=>{close();reject(e.message)};
    })`;
    expect(await host.call('evaluate',code)).toEqual(expected[environment]);
  }finally{host.close();}
},20000);

test('AbortController rejects cloning before reading expandos and keeps its native signal',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://platform-clone.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const controller=new AbortController(), signal=controller.signal;
      let reads=0, error;
      Object.defineProperty(controller,'trap',{enumerable:true,get(){reads++}});
      try {structuredClone({controller})} catch(e){error=e.name}
      controller.abort('done');
      return [error,reads,signal.reason];
    })()`)).toEqual(['DataCloneError',0,'done']);
  } finally {host.close()}
});

test('fallback facade receives binding and author private fields without changing property behavior',()=>{
  for(const unsupported of [null,()=>{},()=>{throw new Error('unsupported')}]){
    class Binding extends uncloneableBase(uncloneableFacadeMarker(unsupported)) {
      #value=59;
      read(){return this.#value;}
    }
    class Author extends Binding {#own=61;readOwn(){return this.#own;}}
    const value=new Author();let reads=0;
    Object.defineProperty(value,'trap',{enumerable:true,get(){reads++;throw 'expando'}});
    expect(types.isProxy(value)).toBe(true);
    expect(value instanceof Author).toBe(true);expect(value.read()).toBe(59);expect(value.readOwn()).toBe(61);
    expect(()=>structuredClone({value})).toThrow(DOMException);expect(reads).toBe(0);
    const read=value.read,readOwn=value.readOwn;
    Object.setPrototypeOf(value,null);
    expect(read.call(value)).toBe(59);expect(readOwn.call(value)).toBe(61);
    expect(()=>structuredClone(value)).toThrow(DOMException);expect(reads).toBe(0);
  }
});

test('foreign platform brands reject in another Window while event and custom-element identities remain usable',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://platform-clone.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const frame=document.createElement('iframe');frame.onload=()=>{
        const foreign=frame.contentWindow,result=[];
        for(const value of [new foreign.Event('x'),new foreign.EventTarget(),foreign.document.body,new foreign.MessageChannel()]){
          try{structuredClone(value);result.push('accepted')}catch(e){result.push(e.name)}
        }
        class ElementWithField extends HTMLElement {#value=71;read(){return this.#value}}
        customElements.define('clone-element-field',ElementWithField);
        const element=document.createElement('clone-element-field');document.body.append(element);
        result.push(element.read(),element===document.querySelector('clone-element-field'));
        const target=new EventTarget(),event=new Event('x');
        target.addEventListener('x',e=>result.push(e===event,e.target===target));target.dispatchEvent(event);
        frame.remove();resolve(result);
      };frame.srcdoc='<body>';document.body.append(frame);
    })`)).toEqual(['DataCloneError','DataCloneError','DataCloneError','DataCloneError',71,true,true,true]);
  }finally{host.close();}
},20000);
