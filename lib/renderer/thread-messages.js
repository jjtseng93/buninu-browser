import {describeThreadCanvas,discardPortTransfers,remotePortEndpoint,replaceClonedTransfers} from './messaging.js';

const Channel=globalThis.MessageChannel;

// Keep the native transport independent of the author-visible MessagePort
// slot. The latter is replaced whenever packMessage detaches a facade.
// On the first thread crossing, split the local pair. From then on the
// entangled native endpoint follows its owner through subsequent transfers.
function connect(endpoint,port,flush){
  endpoint.threadPort=port;
  endpoint.peer={enqueue:packet=>postThreadMessage(port,packet,flush)};
  port.onmessage=e=>endpoint.enqueue(receiveThreadMessage(e.data.value,flush));
  port.unref();
}

function move(endpoint,transfer,flush){
  let port=endpoint.threadPort;
  if(port){
    port.onmessage=null;
    endpoint.threadPort=null;
    endpoint.peer=null;
  }else{
    const channel=new Channel(),other=channel.port2;
    port=channel.port1;
    if(!endpoint.peer)other.close();
    else if(endpoint.peer.peer===endpoint&&!endpoint.returnQueue){
      connect(endpoint.peer,other,flush);
      endpoint.peer=null;
    }else{
      // A cross-process endpoint belongs to the renderer's IPC connection.
      // Leave only this boundary there. Worker-to-worker traffic never has
      // to run the JS event loop of a former owner.
      endpoint.threadRelay=other;
      endpoint.forward=packet=>postThreadMessage(other,packet,flush);
      other.onmessage=e=>endpoint.peer?.enqueue(receiveThreadMessage(e.data.value,flush));
      other.unref();
    }
  }
  transfer.push(port);
  // Tasks already queued in the old realm precede messages still in the
  // native pipe. Transfer the queue in the very same envelope as the port.
  const queued=endpoint.queue.splice(0).map(packet=>encode(packet,transfer,flush));
  return {port,queued};
}

function encode({data,metadata,ports,canvases,failed},transfer,flush){
  if(failed)return null;
  const payload={data,metadata};
  if(!ports.length&&!canvases?.length)return payload;
  const replacements=new Map();
  const routes=ports.map(endpoint=>{
    const marker={};
    replacements.set(endpoint.native,marker);
    return [marker,move(endpoint,transfer,flush)];
  });
  if(canvases?.length){
    const slots=canvases.map(canvas=>{
      const marker={};
      replacements.set(canvas,marker);
      return [marker,describeThreadCanvas(canvas)];
    });
    payload.metadata={errors:[],...metadata,canvases:slots};
  }
  // Only touch the private clone. Author getters have already run once.
  replaceClonedTransfers(payload,replacements);
  payload.routes=routes;
  return payload;
}

export function postThreadMessage(port,packet,flush){
  const transfer=[];
  try{
    flush?.();
    const value=encode(packet,transfer,flush);
    port.postMessage({op:'packet',value},transfer);
  }catch{
    for(const link of transfer)link.close();
    discardPortTransfers(packet.ports);
    port.postMessage({op:'packet',value:null});
  }
}

export function receiveThreadMessage(value,flush){
  if(!value)return {data:null,ports:[],failed:true};
  const {data,metadata,routes}=value;
  if(!routes?.length)return {data,metadata,ports:[]};
  const replacements=new Map(),ports=[];
  for(const [marker,{port,queued}] of routes){
    const endpoint=remotePortEndpoint();
    connect(endpoint,port,flush);
    for(const earlier of queued)endpoint.enqueue(receiveThreadMessage(earlier,flush));
    replacements.set(marker,endpoint.native);
    ports.push(endpoint);
  }
  const packet=replaceClonedTransfers({data,metadata},replacements);
  return {...packet,ports};
}
