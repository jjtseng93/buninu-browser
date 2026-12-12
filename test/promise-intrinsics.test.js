import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('Promise has a document constructor chain, mutable statics and native executor timing',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://promises.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const shape=[Object.getPrototypeOf(Promise)===Function.prototype,Promise.constructor===Function,
        Object.getPrototypeOf(Promise.prototype)===Object.prototype];
      const statics=['resolve','reject','all','allSettled','any','race','withResolvers','try'].map(key=>{
        const d=Object.getOwnPropertyDescriptor(Promise,key);return [d.writable,d.enumerable,d.configurable];
      });
      const log=[],C=new Proxy(function(){},{get(t,k,r){if(k==='prototype'){log.push('prototype');return null}return Reflect.get(t,k,r)}});
      try{Reflect.construct(Promise,[null],C)}catch(e){log.push(e.name)}
      const invalid=log.splice(0);
      const p=Reflect.construct(Promise,[r=>{log.push('executor');r(7)}],C);
      let immediate=false,resolverRealms;
      const value=new Promise(function(resolve,reject){'use strict';immediate=true;resolverRealms=[this===undefined,
        Object.getPrototypeOf(resolve)===Function.prototype,Object.getPrototypeOf(reject)===Function.prototype];resolve(8)});
      class P extends Promise{}const sub=P.resolve(9),next=sub.then(x=>x+1);
      const marker={};const thrown=new Promise(()=>{throw marker});
      Promise.probe=1;
      return [shape,statics,invalid,log,[Object.getPrototypeOf(p)===Promise.prototype,await p],
        [immediate,resolverRealms,await value],[sub instanceof P,next instanceof P,await next],await thrown.catch(e=>e===marker)];
    })()`)).toEqual([
      [true,true,true],Array.from({length:8},()=>[true,false,true]),['TypeError'],['prototype','executor'],[true,7],
      [true,[true,true,true],8],[true,true,10],true,
    ]);
    await host.call('loadDocument',{url:'https://promises.test/next',source:'<!doctype html>'});
    expect(await host.call('evaluate','typeof Promise.probe')).toBe('undefined');
  } finally {host.close();}
},20000);

test('withResolvers exposes native callbacks in the document and preserves custom constructor callbacks',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://promises.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const capability=Promise.withResolvers();
      capability.resolve(7);
      const shape=[Object.getPrototypeOf(capability)===Object.prototype,
        Object.getPrototypeOf(capability.promise)===Promise.prototype,
        Object.getPrototypeOf(capability.resolve)===Function.prototype,Object.getPrototypeOf(capability.reject)===Function.prototype];
      const resolve=()=>{},reject=()=>{},parent={};Object.setPrototypeOf(resolve,parent);
      function C(executor){executor(resolve,reject)}
      const custom=Promise.withResolvers.call(C);
      return [shape,await capability.promise,[custom.promise instanceof C,custom.resolve===resolve,custom.reject===reject,
        Object.getPrototypeOf(resolve)===parent,Object.getPrototypeOf(custom)===Object.prototype]];
    })()`)).toEqual([[true,true,true,true],7,[true,true,true,true,true]]);
  } finally {host.close();}
},20000);

test('Promise allocation stays local across reentrant construction and changing newTarget prototypes',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://promises.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const a={},b={};
      let reads=0,nested;
      const target=new Proxy(function(){},{get(t,k,r){
        if(k==='prototype')return ++reads===1?a:b;
        return Reflect.get(t,k,r);
      }});
      const outer=Reflect.construct(Promise,[resolve=>{
        nested=Reflect.construct(Promise,[r=>r()],target);
        resolve();
      }],target);
      const plain=Promise.resolve(1);
      return [reads,Object.getPrototypeOf(outer)===a,Object.getPrototypeOf(nested)===b,
        Object.getPrototypeOf(plain)===Promise.prototype,Object.getPrototypeOf(plain.then())===Promise.prototype];
    })()`)).toEqual([2,true,true,true,true]);
  } finally {host.close();}
});

test('static settlement preserves promise identity, thenable jobs and borrowed constructors',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://promises.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const events=[],marker={};
      const p=Promise.resolve(1);
      Object.defineProperty(p,'constructor',{get(){events.push('constructor');return Promise}});
      const same=Promise.resolve(p)===p;
      const thenable={
        get constructor(){throw marker},
        get then(){events.push('get');return r=>{events.push('call');r(2)}}
      };
      const adopted=Promise.resolve(thenable);
      events.push('sync');
      const rejected=Promise.reject(thenable).catch(e=>e===thenable);
      const other=Promise.resolve(3);
      Object.defineProperty(other,'constructor',{get(){throw marker}});
      let threw=false;
      try{Promise.resolve(other)}catch(e){threw=e===marker}
      class P extends Promise{}
      const sub=P.reject(marker);
      const reason=sub.catch(e=>e===marker);
      return [same,threw,sub instanceof P,await adopted,await rejected,await reason,events];
    })()`)).toEqual([true,true,true,2,true,true,['constructor','get','sync','call']]);
  } finally {host.close();}
},20000);
