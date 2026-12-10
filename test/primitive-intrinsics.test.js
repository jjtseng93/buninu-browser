import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('Symbol and BigInt have mutable document prototypes and native property flags',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://primitives.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const shape=[BigInt,Symbol].map(C=>[C.name,C.length,Object.isExtensible(C),Object.isExtensible(C.prototype),
        Object.getPrototypeOf(C)===Function.prototype,Object.getPrototypeOf(C.prototype)===Object.prototype,C.prototype.constructor===C]);
      Object.prototype.marker=7;
      const inherited=[Object(1n).marker,Object(Symbol()).marker];delete Object.prototype.marker;
      BigInt.prototype.probe=function(){return String(this.valueOf()+1n)};
      Symbol.prototype.probe=function(){return this.description};
      const extended=[(1n).probe(),Symbol('x').probe()];
      const big=BigInt.prototype.toString,sym=Symbol.prototype.toString;
      BigInt.prototype.toString=function(){return 'big'};Symbol.prototype.toString=function(){return 'sym'};
      const overridden=[(1n).toString(),Symbol().toString()];
      BigInt.prototype.toString=big;Symbol.prototype.toString=sym;
      const constants=['iterator','species','toPrimitive','toStringTag','match'].map(key=>{
        const d=Object.getOwnPropertyDescriptor(Symbol,key);return [d.writable,d.enumerable,d.configurable];
      });
      const noNew=[BigInt,Symbol].map(C=>{try{new C()}catch(e){return e instanceof TypeError}});
      return [shape,inherited,extended,overridden,constants,noNew,
        [String(BigInt('0xff')),String(BigInt.asIntN(4,15n)),Symbol.keyFor(Symbol.for('registry')),Symbol().description===undefined]];
    })()`)).toEqual([
      [['BigInt',1,true,true,true,true,true],['Symbol',0,true,true,true,true,true]],
      [7,7],['2','x'],['big','sym'],Array.from({length:5},()=>[false,false,false]),[true,true],['255','-1','registry',true],
    ]);
    await host.call('loadDocument',{url:'https://primitives.test/next',source:'<!doctype html>'});
    expect(await host.call('evaluate','[typeof BigInt.prototype.probe,typeof Symbol.prototype.probe]')).toEqual(['undefined','undefined']);
  } finally {host.close();}
},20000);

test('boxed primitive construction and structured cloning keep the receiving prototypes and native values',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://primitives.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const prototypes=[BigInt.prototype,Number.prototype,String.prototype,Boolean.prototype];
      const clones=[1n,7,'s',true].map((value,index)=>{
        const boxed=Object(value),copy=structuredClone({boxed,alias:boxed});
        return [Object.getPrototypeOf(boxed)===prototypes[index],Object.getPrototypeOf(copy.boxed)===prototypes[index],
          copy.boxed===copy.alias,String(copy.boxed.valueOf())];
      });
      const sym=Symbol('x'),boxed=Object(sym);
      return [clones,[Object.getPrototypeOf(sym)===Symbol.prototype,Object.getPrototypeOf(boxed)===Symbol.prototype,
        boxed.valueOf()===sym,boxed instanceof Symbol,Object(boxed)===boxed],Object.getPrototypeOf(1n)===BigInt.prototype];
    })()`)).toEqual([
      ['1','7','s','true'].map(value=>[true,true,true,value]),[true,true,true,true,true],true,
    ]);
  } finally {host.close();}
},20000);

test('documents retain shared well-known symbols and registry keys with separate public functions',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://primitives.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);
      frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;
      const other=frame.contentWindow;
      return [Symbol.iterator===other.Symbol.iterator,Symbol.for('shared')===other.Symbol.for('shared'),
        Symbol.for!==other.Symbol.for,Symbol.prototype!==other.Symbol.prototype,BigInt.prototype!==other.BigInt.prototype];
    })()`)).toEqual([true,true,true,true,true]);
  } finally {host.close();}
},20000);
