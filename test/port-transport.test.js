import {test,expect} from 'bun:test';
import {createTestPorts} from './fixtures/message-port-test-realm.js';
import {createPortTransport} from '../lib/renderer/port-transport.js';

function pair() {
  const jobs=[];
  const queue=job=>jobs.push(job);
  const a=createTestPorts(queue),b=createTestPorts(queue);
  const left=createPortTransport((id,bytes)=>queue(()=>right.receive(id,bytes)),1);
  const right=createPortTransport((id,bytes)=>queue(()=>left.receive(id,bytes)),-1);
  return {
    a,b,x:a.adopt(left.endpoint),y:b.adopt(right.endpoint),
    drain(){while(jobs.length)jobs.shift()()},
    unlink(){left.close();right.close()},
    close(){left.close();right.close();a.dispose(true);b.dispose(true)},
  };
}

test('remote ports preserve the full graph, detachment and queued transfers in both directions',()=>{
  const {a,b,x,y,drain,close}=pair();
  try {
    const {port1,port2}=new a.MessageChannel();
    const bytes=new Uint8Array([9,5]);
    expect(()=>x.postMessage('self',[bytes.buffer,x])).toThrow(DOMException);
    expect(bytes.byteLength).toBe(2);
    const graph={port:port1,map:new Map([[port1,bytes]]),bytes};
    graph.self=graph;
    const values=[];
    port2.postMessage('queued before transfer');
    x.postMessage(graph,[port1,bytes.buffer]);
    expect(bytes.byteLength).toBe(0);
    port2.postMessage('queued after transfer');
    drain();
    let received;
    y.onmessage=e=>{received=e;};
    drain();
    const port=received.ports[0],value=received.data;
    expect(port).toBeInstanceOf(b.MessagePort);
    expect(value.self===value && port===value.port && value.map.get(port)===value.bytes).toBe(true);
    expect([...value.bytes]).toEqual([9,5]);
    port.onmessage=e=>values.push(e.data);
    port2.onmessage=e=>values.push(e.data);
    port.postMessage('reply');
    drain();
    expect(values).toEqual(['queued before transfer','queued after transfer','reply']);
    x.onmessage=e=>{e.ports[0].onmessage=e=>values.push(e.data)};
    y.postMessage('return',[port]);
    port2.postMessage(42);
    drain();
    expect(values.at(-1)).toBe(42);
  }finally{close()}
});

test('remote port queues are capability-local and tolerate close before delivery',()=>{
  const {x,y,drain,close}=pair();
  try {
    const seen=[];
    y.onmessage=e=>seen.push(e.data);
    x.postMessage(1);drain();
    x.postMessage(2);y.close();drain();
    x.postMessage(3);drain();
    expect(seen).toEqual([1]);
  }finally{close()}
});

test('a returned port drains earlier IPC packets before local messages and survives closing the relay',()=>{
  const {a,x,y,drain,unlink,close}=pair();
  try{
    const {port1,port2}=new a.MessageChannel(),received=[];
    let bounced;
    y.onmessage=event=>{
      y.postMessage({port:event.data},[event.data]);
      port1.postMessage('in flight');
    };
    x.onmessage=event=>{
      bounced=event.data.port;
      expect(bounced).toBe(event.ports[0]);
      bounced.onmessage=e=>received.push(e.data);
      port1.postMessage('local');
    };
    port1.postMessage('queued');
    x.postMessage(port2,[port2]);
    drain();
    expect(received).toEqual(['queued','in flight','local']);
    unlink();
    port1.postMessage('after detach');
    port1.onmessage=e=>received.push(e.data);
    bounced.postMessage('reply');
    drain();
    expect(received).toEqual(['queued','in flight','local','after detach','reply']);
  }finally{close()}
});
