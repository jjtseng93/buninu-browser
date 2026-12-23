import {callRenderer,answerThread} from './thread-call.js';
import {isNativeBlob} from './blob.js';

// URL.createObjectURL, revokeObjectURL and Worker() capture are synchronous.
// Consult the renderer's live store, without mirroring its blobs to every
// thread. Only the requesting thread waits, on an engine-private reply port.
export function threadBlobScope(send){
  const request=(method,value)=>callRenderer(send,{op:'blob',method,value});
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

export function handleThreadBlob(scope,request){
  answerThread(request,()=>{
    const {method,value}=request;
    if(method==='create')return scope.create(value);
    if(method==='revoke')return scope.revoke(value);
    if(method==='lookup'){
      const entry=scope.lookup(value);
      // Never pass MediaSource objects or opaque origin tokens over the wire.
      return entry?.kind==='blob'?{kind:'blob',blob:entry.blob}:null;
    }
  });
}
