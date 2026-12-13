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

test('postMessage selects iterable transfers before options and rejects invalid lists before cloning', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://transfer.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate', `(() => {
      const channel = new MessageChannel(), port = channel.port1;
      const a = new ArrayBuffer(3), b = new ArrayBuffer(2), c = new ArrayBuffer(1);
      const order = [];
      port.postMessage(a, new Set([a]));
      port.postMessage(b, {*[Symbol.iterator]() { yield b; }, get transfer() { throw Error('dictionary'); }});
      port.postMessage(c, {transfer: new Set([c])});
      for (const option of [false, {transfer:null}, {transfer:{length:0}}, {[Symbol.iterator]:42}, {transfer:[0]}]) {
        try { port.postMessage({get data() { order.push('cloned'); }}, option); }
        catch (e) { order.push(e instanceof TypeError); }
      }
      port.close(); channel.port2.close();
      return [a.byteLength,b.byteLength,c.byteLength,order];
    })()`)).toEqual([0,0,0,[true,true,true,true,true]]);
  } finally { await host.close(); }
},20000);

test('workers transfer buffers in both directions with iterable postMessage lists', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://transfer.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate', `(async () => {
      const url = URL.createObjectURL(new Blob([
        'onmessage = e => { const b = e.data; postMessage(b, new Set([b])); postMessage(b.byteLength); };'
      ], {type:'text/javascript'}));
      const worker = new Worker(url), buffer = new Uint8Array([23]).buffer;
      try {
        const result = await new Promise((resolve, reject) => {
          let value;
          worker.onmessage = e => {
            if (typeof e.data === 'number') resolve([buffer.byteLength,value,e.data]);
            else value = new Uint8Array(e.data)[0];
          };
          worker.onerror = e => reject(e.message);
          worker.postMessage(buffer, new Set([buffer]));
        });
        return result;
      } finally { worker.terminate(); URL.revokeObjectURL(url); }
    })()`)).toEqual([0,23,0]);
  } finally { await host.close(); }
},20000);
