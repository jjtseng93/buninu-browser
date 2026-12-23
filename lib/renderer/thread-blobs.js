import {receiveMessageOnPort} from 'node:worker_threads';
import {isNativeBlob} from './blob.js';

const Channel=globalThis.MessageChannel;

// URL.createObjectURL, revokeObjectURL and Worker() capture are synchronous.
// Consult the renderer's live store, without mirroring its blobs to every
// thread. Only the requesting thread waits, on an engine-private reply port.
export function threadBlobScope(send){
  function request(method,value){
    const {port1,port2}=new Channel();
    const signal=new Int32Array(new SharedArrayBuffer(4));
    try{
      send({op:'blob',method,value,signal,port:port2},[port2]);
      if(Atomics.wait(signal,0,0,30000)==='timed-out')
        throw new DOMException('Blob URL operation timed out','TimeoutError');
      const reply=receiveMessageOnPort(port1)?.message;
      if(!reply||reply.error)throw new TypeError('Blob URL operation failed');
      return reply.value;
    }finally{port1.close()}
  }
  return {
    create(blob){
      if(!isNativeBlob(blob))throw new TypeError('URL.createObjectURL requires a Blob');
      return request('create',blob);
    },
    lookup:url=>request('lookup',String(url)),
    revoke:url=>request('revoke',String(url)),
    // The renderer also releases the scope on forced termination.
    dispose(){},
  };
}

export function handleThreadBlob(scope,{method,value,signal,port}){
  try{
    let result;
    if(method==='create')result=scope.create(value);
    else if(method==='revoke')scope.revoke(value);
    else if(method==='lookup'){
      const entry=scope.lookup(value);
      // Never pass MediaSource objects or opaque origin tokens over the wire.
      result=entry?.kind==='blob'?{kind:'blob',blob:entry.blob}:null;
    }
    port.postMessage({value:result});
  }catch{port.postMessage({error:true})}
  finally{
    port.close();
    Atomics.store(signal,0,1);
    Atomics.notify(signal,0);
  }
}
