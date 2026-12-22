import {serialize,deserialize} from 'bun:jsc';
import {discardPortTransfers,remotePortEndpoint,replaceClonedTransfers} from './messaging.js';

// A channel belongs to exactly one worker connection. Port 0 is the
// original pair. Each end may export additional ports in its own half of
// the number space. No port number has meaning on another connection.
// Only the renderer decodes message graphs. Process IPC routes bytes.
export function createPortTransport(send, side, directReceiver=null) {
  let next=side, closed=false;
  const imported=new Map(), exported=new Map();

  function incoming(id) {
    const endpoint=remotePortEndpoint(packet=>write(id,packet));
    imported.set(id,endpoint);
    return endpoint;
  }

  function write(id,{data,metadata,ports,failed}) {
    if(closed){discardPortTransfers(ports);return;}
    const markers=ports.map(()=>({})), ids=ports.map(()=>{const id=next;next+=side;return id});
    let bytes;
    try {
      // packMessage has already read the author's graph once and detached
      // buffers. Repair aliases only on that private clone. Deserializing
      // the markers together with data preserves cycles and Map/Set keys.
      const payload={data,metadata};
      if(ports.length)
        replaceClonedTransfers(payload,new Map(ports.map((p,i)=>[p.native,markers[i]])));
      // Native Worker channels clone the graph themselves and retain
      // SharedArrayBuffer / WebAssembly.Memory. Process IPC uses bytes.
      if(!failed)bytes=directReceiver?{...payload,markers,ids}:serialize({...payload,markers,ids});
    }catch{}
    if(!bytes || !send(id,bytes)){
      discardPortTransfers(ports);
      if(!bytes)send(id,null);
      return;
    }
    // Announce the new slots before forwarding anything already queued.
    for(let i=0;i<ports.length;i++){
      const endpoint=ports[i], slot=ids[i];
      exported.set(slot,endpoint);
      endpoint.forward=packet=>write(slot,packet);
    }
    for(const endpoint of ports)for(const packet of endpoint.queue.splice(0))endpoint.forward(packet);
  }

  return {
    endpoint:directReceiver?null:incoming(0),
    post:packet=>write(0,packet),
    receive(id,bytes){
      if(closed)return;
      const target=id===0&&directReceiver?{enqueue:directReceiver}:imported.get(id) ?? exported.get(id)?.peer;
      if(!target || target.closed)return;
      let packet;
      try {
        const {data,metadata,markers,ids}=directReceiver?bytes:deserialize(bytes);
        if(!Array.isArray(ids) || !Array.isArray(markers) || markers.length!==ids.length ||
          new Set(ids).size!==ids.length || ids.some(n=>!Number.isSafeInteger(n)||n*side>=0||imported.has(n)))
          throw new TypeError('Invalid port transfer');
        const ports=ids.map(incoming);
        const replacements=new Map(markers.map((marker,i)=>[marker,ports[i].native]));
        const payload={data,metadata};
        if(ports.length)replaceClonedTransfers(payload,replacements);
        packet={...payload,ports};
      }catch{packet={failed:true,data:null,ports:[]};}
      target.enqueue(packet);
    },
    close(){
      if(closed)return;
      closed=true;
      for(const endpoint of imported.values())endpoint.peer=null;
      for(const endpoint of exported.values())endpoint.forward=null;
      discardPortTransfers(exported.values());
      imported.clear();
      exported.clear();
    },
  };
}
