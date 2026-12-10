import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {messagePortCases} from './fixtures/message-port-cases.js';
import expected from './fixtures/message-port-results.json' with {type:'json'};

test('MessagePort events, transfer queues, start/close and cross-frame interfaces match Chromium',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://port-events.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${messagePortCases})()`)).toEqual(expected);
  }finally{host.close();}
},20000);

test('native MessagePort delivery ignores public dispatch overrides and supports listener cancellation options',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://port-events.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const channel=new MessageChannel(),port=channel.port2,controller=new AbortController(),seen=[];
      port.dispatchEvent=()=>{throw 'public dispatch';};
      port.addEventListener('message',()=>seen.push('aborted'),{signal:controller.signal});controller.abort();
      port.addEventListener('message',()=>seen.push('once'),{once:true});
      const received=new Promise(resolve=>{port.onmessage=e=>{seen.push([e.data,e.isTrusted,e.target===port]);if(e.data===2)resolve();};});
      port.start=()=>{throw 'public start';};port.onmessageerror=null;
      channel.port1.postMessage(1);channel.port1.postMessage(2);await received;
      const event=new Event('passive',{cancelable:true});port.addEventListener('passive',e=>e.preventDefault(),{passive:true});
      seen.push(EventTarget.prototype.dispatchEvent.call(port,event));
      channel.port1.close();channel.port2.close();return seen;
    })()`)).toEqual(['once',[1,true,true],[2,true,true],true]);
  }finally{host.close();}
},20000);
