import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function closeCases(){
  const result=[];
  for(const [side,start] of [[1,true],[2,true],[1,false]]){
    const channel=new MessageChannel(),seen=[];
    channel.port2.addEventListener('message',e=>seen.push(e.data));
    if(start)channel.port2.start();
    channel.port1.postMessage('queued');channel['port'+side].close();
    if(!start)channel.port2.start();
    await new Promise(r=>setTimeout(r,30));result.push(seen);
    channel.port1.close();channel.port2.close();
  }
  return result;
}

test('closing a MessagePort cancels its incoming queue but retains messages already sent to its peer',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://message-close.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const probe=${closeCases},result=[await probe()];
      for(const type of ['classic','module']){
        const url=URL.createObjectURL(new Blob(['('+probe+')().then(postMessage);'],{type:'text/javascript'})),worker=new Worker(url,{type});
        try{result.push(await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(e.message);}));}
        finally{worker.terminate();URL.revokeObjectURL(url);}
      }
      return result;
    })()`)).toEqual(Array.from({length:3},()=>[['queued'],[],['queued']]));
  }finally{host.close();}
},20000);

test('closing detaches only that port from the transferable set',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://message-close.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const channel=new MessageChannel(),carrier=new MessageChannel(),buffer=new ArrayBuffer(8);
      channel.port1.close();
      let error;
      try{carrier.port1.postMessage(0,[buffer,channel.port1])}catch(e){error=e.name}
      carrier.port1.postMessage(1,[channel.port2]);
      carrier.port2.close();
      return [error,buffer.byteLength];
    })()`)).toEqual(['DataCloneError',8]);
  }finally{host.close();}
},20000);
