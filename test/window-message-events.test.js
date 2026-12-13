import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {windowMessageCases} from './fixtures/window-message-cases.js';

test('posted Window messages are trusted tasks with callback checkpoints, including across frames',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://window-message.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${windowMessageCases})()`)).toEqual(Array.from({length:2},()=>[
      ['first',true,true,true,true,2,true,true,true],['microtask',true,2],['handler'],['last'],['after',true,0,0],
    ]));
  }finally{host.close();}
},20000);

test('posted Window messages ignore public dispatch overrides while author dispatch remains synchronous and untrusted',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://window-message.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const result=[],dispatch=window.dispatchEvent;
      window.dispatchEvent=()=>{throw 'public dispatch';};
      try{
        const receive=new Promise(resolve=>window.addEventListener('message',e=>{result.push(e.isTrusted,e.target===window);resolve();},{once:true}));
        window.postMessage('native','*');await receive;
        const event=new MessageEvent('synthetic',{data:1});let microtask=false;
        addEventListener('synthetic',e=>{result.push(e.isTrusted);Promise.resolve().then(()=>microtask=true);},{once:true});
        addEventListener('synthetic',()=>result.push(microtask),{once:true});
        dispatch(event);result.push(microtask);await Promise.resolve();result.push(microtask);
        return result;
      }finally{window.dispatchEvent=dispatch;}
    })()`)).toEqual([true,true,false,false,false,true]);
  }finally{host.close();}
},20000);

test('Window messages take one queued turn alongside MessagePort deliveries', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://window-message.test/',source:'<!doctype html>'});
    const result = await host.call('evaluate', `(async () => {
      const order = [], channel = new MessageChannel();
      await new Promise(resolve => {
        let count = 0;
        const record = event => {
          order.push(event.data);
          queueMicrotask(() => {
            order.push('micro:' + event.data);
            if (++count === 4) resolve();
          });
        };
        addEventListener('message', record);
        channel.port1.onmessage = record;
        postMessage('a', '*');
        channel.port2.postMessage('p');
        postMessage('b', '*');
        channel.port2.postMessage('q');
        order.push('sync');
      });
      channel.port1.close();
      channel.port2.close();
      return order;
    })()`);
    expect(result).toEqual(['sync','a','micro:a','p','micro:p','b','micro:b','q','micro:q']);
  } finally { await host.close(); }
}, 20000);
