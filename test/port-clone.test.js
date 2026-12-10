import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {portCloneCases} from './fixtures/port-clone-cases.js';
import expected from './fixtures/port-clone-results.json';

test('MessagePort cloning, transfer identities, queues and finalization order match Chromium in all environments',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://port-clone.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(async()=>{
   const run=${portCloneCases},out={window:await run()};
   for(const type of ['classic','module']){
    const url=URL.createObjectURL(new Blob(['('+run+')().then(postMessage);'],{type:'text/javascript'})),worker=new Worker(url,{type});
    try{out[type]=await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(e.message)})}
    finally{worker.terminate();URL.revokeObjectURL(url)}
   }
   return out;
  })()`)).toEqual(expected);
 }finally{host.close();}
},20000);

test('borrowed structuredClone creates ports in its defining Window and keeps old event targets independent',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://port-clone.test/',source:'<!doctype html><body>'});
  expect(await host.call('evaluate',`new Promise(resolve=>{
   const frame=document.createElement('iframe');frame.onload=async()=>{
    const other=frame.contentWindow,channel=new MessageChannel(),old=channel.port2,events=[];
    old.onmessage=e=>events.push(['old',e.data]);
    const moved=other.structuredClone(old,{transfer:[old]});
    const shape=[moved!==old,Object.getPrototypeOf(moved)===other.MessagePort.prototype,moved instanceof other.EventTarget];
    const ready=new Promise(done=>moved.onmessage=e=>{events.push(['new',e.data]);done()});channel.port1.postMessage(83);await ready;
    old.dispatchEvent(new MessageEvent('message',{data:89}));
    const returned=structuredClone(moved,{transfer:[moved]});shape.push(returned!==moved,Object.getPrototypeOf(returned)===MessagePort.prototype);
    returned.close();channel.port1.close();frame.remove();resolve({shape,events});
   };frame.srcdoc='<body>';document.body.append(frame);
  })`)).toEqual({shape:[true,true,true,true,true],events:[['new',83],['old',89]]});
 }finally{host.close();}
},20000);
