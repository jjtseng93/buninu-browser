import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('Date prototypes are document-owned and mutable without changing native time semantics',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://date.test/',source:'<!doctype html><input type=date value=1970-01-01>'});
    expect(await host.call('evaluate',`(()=>{
      const original=Date.prototype.getTime;
      const before=new Date(4);before.valueOf=()=>99;
      const copied=new Date(before);
      Date.prototype.marker=11;Date.now.marker=12;
      const shape=[Date.name,Date.length,Object.isExtensible(Date),Object.getPrototypeOf(Date)===Function.prototype,
        Object.getPrototypeOf(Date.prototype)===Object.prototype,new Date(0).constructor===Date,
        Object.getPrototypeOf(Date.now)===Function.prototype,Object.getPrototypeOf(original)===Function.prototype];
      Date.prototype.getTime=function(){return 7};
      const overridden=new Date(0).getTime();Date.prototype.getTime=original;
      class D extends Date{}const d=new D(2);
      let reads=0;const target=new Proxy(function(){},{get(t,k,r){if(k==='prototype'){reads++;return null}return Reflect.get(t,k,r)}});
      const fallback=Reflect.construct(Date,[3],target);
      let converted=false;const called=Date({toString(){converted=true;throw Error()}});
      return [shape,[copied.getTime(),new Date(0).marker,Date.now.marker,overridden],
        [d.getTime(),d instanceof D,d instanceof Date],
        [fallback.getTime(),Object.getPrototypeOf(fallback)===Date.prototype,reads],
        [typeof called,converted,new Date(0).toISOString(),Math.abs(new Date().getTime()-Date.now())<100],
        [Object.getOwnPropertyDescriptor(Date.prototype,Symbol.toPrimitive).writable,Object.getOwnPropertyDescriptor(Date.prototype,'getTime').writable]];
    })()`)).toEqual([
      ['Date',7,true,true,true,true,true,true],[4,11,12,7],[2,true,true],[3,true,1],
      ['string',false,'1970-01-01T00:00:00.000Z',true],[false,true],
    ]);
    expect(await host.call('evaluate',`(()=>{
      const date=new Date(4),cloned=structuredClone({date,alias:date});
      const input=document.querySelector('input').valueAsDate;
      return [Object.getPrototypeOf(cloned.date)===Date.prototype,cloned.date.getTime(),cloned.date===cloned.alias,
        Object.getPrototypeOf(input)===Date.prototype,input.getTime()];
    })()`)).toEqual([true,4,true,true,0]);
    await host.call('loadDocument',{url:'https://date.test/second',source:'<!doctype html>'});
    expect(await host.call('evaluate','[typeof Date.prototype.marker,typeof Date.now.marker,new Date(0).getTime()]'))
      .toEqual(['undefined','undefined',0]);
  } finally {host.close();}
},20000);
