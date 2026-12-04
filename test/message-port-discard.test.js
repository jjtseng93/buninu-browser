import {test,expect} from 'bun:test';
import {createPorts,discardPortTransfers} from '../lib/renderer/messaging.js';
function realm(){
 const tasks=[];
 const ports=createPorts({DOMException,makeEvent:(data,ports)=>({type:'message',data,ports}),queueTask:task=>tasks.push(task),call:(fn,self,args)=>Reflect.apply(fn,self,args)});
 return {ports,drain(){while(tasks.length)tasks.shift()();}};
}

test('discarding an in-transit port disentangles its peer and drains nested transfers',()=>{
 const r=realm(),a=new r.ports.MessageChannel(),b=new r.ports.MessageChannel();
 const [aEnd]=r.ports.take([a.port2]);
 a.port1.postMessage('queued',[b.port2]);
 const bEnd=aEnd.queue[0].ports[0],aPeer=aEnd.peer,bPeer=bEnd.peer;
 expect(aEnd.owner).toBeNull();expect(aEnd.queue.length).toBe(1);
 discardPortTransfers([aEnd]);
 for(const endpoint of [aEnd,bEnd]){expect(endpoint.closed).toBe(true);expect(endpoint.peer).toBeNull();expect(endpoint.queue).toEqual([]);}
 expect(aPeer.peer).toBeNull();expect(bPeer.peer).toBeNull();
 a.port1.postMessage('dropped');b.port1.postMessage('dropped');
 expect(aEnd.queue).toEqual([]);expect(bEnd.queue).toEqual([]);
});

test('discard cleanup cannot revoke an endpoint already adopted by the receiver',()=>{
 const sender=realm(),receiver=realm(),channel=new sender.ports.MessageChannel();
 const [endpoint]=sender.ports.take([channel.port2]),received=receiver.ports.adopt(endpoint),seen=[];
 discardPortTransfers([endpoint]);
 received.onmessage=e=>seen.push(e.data);channel.port1.postMessage('kept');receiver.drain();
 expect(seen).toEqual(['kept']);expect(endpoint.closed).toBe(false);
});

test('worker-style disposal closes owned endpoints while preserving transferred ownership',()=>{
 const worker=realm(),page=realm();
 const local=new worker.ports.MessageChannel(),external=new page.ports.MessageChannel();
 const [moved]=page.ports.take([external.port2]);worker.ports.adopt(moved);
 const [forwarded]=worker.ports.take([moved.facade]);
 const [localPeer]=worker.ports.take([local.port2]);
 const owner=localPeer.peer;
 worker.ports.dispose(true);
 expect(owner.closed).toBe(true);expect(owner.peer).toBeNull();expect(localPeer.peer).toBeNull();
 const returned=page.ports.adopt(forwarded),seen=[];
 external.port1.onmessage=e=>seen.push(e.data);returned.postMessage('survived');page.drain();
 expect(seen).toEqual(['survived']);
});

test('sending through a closed port discards the new message transfer instead of leaking its peer',()=>{
 const r=realm(),closed=new r.ports.MessageChannel(),transfer=new r.ports.MessageChannel();
 const [peer]=r.ports.take([transfer.port1]);
 closed.port1.close();closed.port1.postMessage('discard',[transfer.port2]);
 expect(peer.peer).toBeNull();expect(peer.queue).toEqual([]);
});
