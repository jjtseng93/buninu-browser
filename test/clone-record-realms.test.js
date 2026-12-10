import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('ordinary cloned graphs use captured API-realm prototypes, including across frames and after global replacement',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://clone-record.test/',source:'<!doctype html><body>'});
  expect(await host.call('evaluate',`new Promise(resolve=>{
   const frame=document.createElement('iframe');frame.onload=()=>{
    const other=frame.contentWindow,localObject=Object,localArray=Array,foreignObject=other.Object,foreignArray=other.Array;
    const input={items:[{answer:73}]};input.self=input;input.alias=input.items[0];
    try{
     window.Object=window.Array=other.Object=other.Array=function Poisoned(){throw 'author constructor'};
     const local=structuredClone(input),foreign=other.structuredClone(input);
     resolve([localObject.getPrototypeOf(local)===localObject.prototype,localObject.getPrototypeOf(local.items)===localArray.prototype,
      localObject.getPrototypeOf(local.items[0])===localObject.prototype,local.self===local,local.alias===local.items[0],
      localObject.getPrototypeOf(foreign)===foreignObject.prototype,localObject.getPrototypeOf(foreign.items)===foreignArray.prototype,
      localObject.getPrototypeOf(foreign.items[0])===foreignObject.prototype,foreign.self===foreign,foreign.alias===foreign.items[0]]);
    }finally{window.Object=localObject;window.Array=localArray;other.Object=foreignObject;other.Array=foreignArray;frame.remove();}
   };frame.srcdoc='<body>';document.body.append(frame);
  })`)).toEqual(Array(10).fill(true));
 }finally{host.close();}
},20000);
