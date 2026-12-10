import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {messageExceptionCases} from './fixtures/message-exception-cases.js';
import expected from './fixtures/message-exception-results.json';

test('Window, MessagePort and Worker postMessage preserve author exceptions without consulting their properties',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://message-exception.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(async()=>{
   const run=${messageExceptionCases},out={window:run()};
   for(const type of ['classic','module']){
    const url=URL.createObjectURL(new Blob(['postMessage(('+run+')());'],{type:'text/javascript'})),worker=new Worker(url,{type});
    try{out[type]=await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(e.message)})}
    finally{worker.terminate();URL.revokeObjectURL(url)}
   }
   return out;
  })()`)).toEqual(expected);
 }finally{host.close();}
},20000);
