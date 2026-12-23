import {serialize,deserialize} from 'bun:jsc';
import {moduleSource} from './wasm-source.js';
import {describeThreadCanvas,discardPortTransfers,remotePortEndpoint,replaceClonedTransfers} from './messaging.js';

// A channel belongs to exactly one worker connection. Port 0 is the
// original pair. Each end may export additional ports in its own half of
// the number space. No port number has meaning on another connection.
// Only the renderer decodes message graphs. Process IPC routes bytes.
export function createPortTransport(send, side, directReceiver=null) {
  let next=side, closed=false;
  const imported=new Map(), exported=new Map();
  // A port sent back over the connection it came from can recover its
  // original local peer. Leaving it routed through the remote process
  // would serialize messages across an unrelated agent cluster forever.
  const remoteIds=new WeakMap(), returning=new Set(), draining=new Map();
  function control(id,op){
    const packet={op};
    return send(id,directReceiver?packet:serialize(packet));
  }
  function recover(id) {
    const endpoint=exported.get(id);
    exported.delete(id);
    endpoint.forward=null;
    endpoint.returnQueue=[];
    draining.set(id,endpoint);
    // Messages that already left this process must arrive before new
    // local sends. The ordered pipe delimits those in-flight packets.
    if(!control(id,'drain')){
      draining.delete(id);
      endpoint.finishReturn();
    }
    return endpoint;
  }

  function incoming(id) {
    const endpoint=remotePortEndpoint(packet=>write(id,packet));
    imported.set(id,endpoint);
    if(id!==0)remoteIds.set(endpoint,id);
    return endpoint;
  }

  function write(id,{data,metadata,ports,canvases,failed}) {
    if(closed){discardPortTransfers(ports);return;}
    const markers=ports.map(()=>({})), ids=ports.map(port=>{
      const old=remoteIds.get(port);
      if(old!==undefined && imported.get(old)===port)return old;
      const id=next;next+=side;return id;
    });
    let bytes;
    try {
      // packMessage has already read the author's graph once and detached
      // buffers. Repair aliases only on that private clone. Deserializing
      // the markers together with data preserves cycles and Map/Set keys.
      if(!directReceiver&&metadata?.nativeModules){
        metadata={...metadata,modules:metadata.nativeModules.map(([marker,module])=>[marker,moduleSource(module)]),nativeModules:null};
      }
      const payload={data,metadata};
      if(ports.length||canvases?.length){
        const replacements=new Map(ports.map((p,i)=>[p.native,markers[i]]));
        if(directReceiver&&canvases?.length){
          // Canvas slots are private native ports, not MessageEvent.ports.
          // Replace only the already-cloned graph, preserving all aliases.
          const transfers=canvases.map(canvas=>{
            const marker={};
            replacements.set(canvas,marker);
            return [marker,describeThreadCanvas(canvas)];
          });
          payload.metadata={errors:[],...metadata,canvases:transfers};
        }
        replaceClonedTransfers(payload,replacements);
      }
      // Native Worker channels clone the graph themselves and retain
      // SharedArrayBuffer / WebAssembly.Memory. Process IPC uses bytes.
      if(!failed)bytes=directReceiver?{...payload,markers,ids}:serialize({...payload,markers,ids});
    }catch{}
    if(!bytes || !send(id,bytes,!!metadata?.modules)){
      discardPortTransfers(ports);
      if(!bytes)send(id,null);
      return;
    }
    // Announce the new slots before forwarding anything already queued.
    for(let i=0;i<ports.length;i++){
      const endpoint=ports[i], slot=ids[i];
      if(slot*side>0)exported.set(slot,endpoint);
      else returning.add(slot);
      endpoint.forward=packet=>write(slot,packet);
    }
    for(const endpoint of ports)for(const packet of endpoint.queue.splice(0))endpoint.forward(packet);
  }

  return {
    endpoint:directReceiver?null:incoming(0),
    post:packet=>write(0,packet),
    receive(id,bytes,allowModules=false){
      if(closed)return;
      const prior=draining.get(id);
      const target=id===0&&directReceiver?{enqueue:directReceiver}:prior ?? imported.get(id) ?? exported.get(id)?.peer;
      if(!target)return;
      let packet;
      try {
        const wire=directReceiver?bytes:deserialize(bytes);
        if(wire.op==='drain' && returning.delete(id)){
          imported.delete(id);
          target.forward=null;
          discardPortTransfers([target]);
          control(id,'drained');
          return;
        }
        if(wire.op==='drained' && prior){
          draining.delete(id);
          prior.finishReturn();
          return;
        }
        const {data,metadata,markers,ids}=wire;
        if(!Array.isArray(ids) || !Array.isArray(markers) || markers.length!==ids.length ||
          new Set(ids).size!==ids.length || ids.some(n=>!Number.isSafeInteger(n)||n===0||
            (n*side>0?!exported.has(n):imported.has(n))))
          throw new TypeError('Invalid port transfer');
        const ports=ids.map(slot=>slot*side>0?recover(slot):incoming(slot));
        const replacements=new Map(markers.map((marker,i)=>[marker,ports[i].native]));
        const payload={data,metadata};
        if(ports.length)replaceClonedTransfers(payload,replacements);
        packet={...payload,ports,allowModules};
      }catch{packet={failed:true,data:null,ports:[]};}
      target.enqueue(packet,!!prior);
    },
    close(){
      if(closed)return;
      closed=true;
      for(const endpoint of imported.values())endpoint.peer=null;
      for(const endpoint of exported.values())endpoint.forward=null;
      discardPortTransfers(exported.values());
      for(const endpoint of draining.values())endpoint.finishReturn();
      draining.clear();returning.clear();
      imported.clear();
      exported.clear();
    },
  };
}
