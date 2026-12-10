import {test,expect} from 'bun:test';
import {createPorts} from '../lib/renderer/messaging.js';
import {RendererHost} from '../lib/renderer/host.js';

function realm(){
  const tasks=[];
  const ports=createPorts({DOMException,makeEvent:(data,ports)=>({type:'message',data,ports}),queueTask:task=>tasks.push(task),call:Reflect.apply});
  return {ports,drain(){while(tasks.length)tasks.shift()();}};
}

test('queued deliveries move with a started port and survive old-owner tasks and disposal',()=>{
  const sender=realm(),receiver=realm(),channel=new sender.ports.MessageChannel(),seen=[];
  channel.port2.onmessage=()=>seen.push('old');
  channel.port1.postMessage(1);channel.port1.postMessage(2);
  const [endpoint]=sender.ports.take([channel.port2]);
  sender.drain();
  const moved=receiver.ports.adopt(endpoint);moved.onmessage=e=>seen.push(e.data);
  const [sendEnd]=sender.ports.take([channel.port1]);receiver.ports.adopt(sendEnd);
  sender.ports.dispose(true);receiver.drain();
  expect(seen).toEqual([1,2]);
});

test('returning a transferred port to the same owner cannot revive obsolete delivery tasks',()=>{
  const original=realm(),middle=realm(),channel=new original.ports.MessageChannel(),seen=[];
  channel.port2.start();channel.port1.postMessage('pending');
  const [endpoint]=original.ports.take([channel.port2]),other=middle.ports.adopt(endpoint);other.start();
  const [returned]=middle.ports.take([other]),port=original.ports.adopt(returned);port.onmessage=e=>seen.push(e.data);
  channel.port1.postMessage('later');middle.drain();original.drain();
  expect(seen).toEqual(['pending','later']);
});

async function queuedTransfer(){
  const source=new MessageChannel(),transport=new MessageChannel();source.port2.start();
  let receivedPort;
  try{return await new Promise(resolve=>{
    const timeout=setTimeout(()=>resolve('timeout'),1500);
    transport.port2.onmessage=e=>{
      receivedPort=e.data;receivedPort.onmessage=e=>{clearTimeout(timeout);resolve(e.data);};
    };
    source.port1.postMessage('queued-before-transfer');transport.port1.postMessage(source.port2,[source.port2]);
  });}finally{source.port1.close();source.port2.close();transport.port1.close();transport.port2.close();receivedPort?.close();}
}

test('Chromium queued-before-transfer behavior holds in Window, classic and module workers',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://message-queue.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const probe=${queuedTransfer},result=[await probe()];
      for(const type of ['classic','module']){
        const url=URL.createObjectURL(new Blob(['('+probe+')().then(postMessage);'],{type:'text/javascript'})),worker=new Worker(url,{type});
        try{result.push(await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(e.message);}));}
        finally{worker.terminate();URL.revokeObjectURL(url);}
      }
      return result;
    })()`)).toEqual(Array(3).fill('queued-before-transfer'));
  }finally{host.close();}
},20000);
