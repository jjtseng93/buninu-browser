import {createPortTransport} from './port-transport.js';

// Each (document, worker) pair has its own set of transferable port slots.
// Renderer generations and client IDs keep stale replies out of new pages.
export function createServiceWorkerChannel(send) {
  const clients=new Map();
  let generation=0,next=1,controller=null;
  return {
    reset(epoch,record){
      for(const client of clients.values())client.close(false);
      generation=epoch;
      controller=record;
    },
    handle(message){
      if(message.generation===generation)clients.get(message.client)?.handle(message);
    },
    open({href,nested,control,message,credentialless=false,initialController=null}){
      const client=next++,links=new Map();
      function transmit(packet){
        if(!clients.has(client))return false;
        try{send({type:'service-worker',generation,client,...packet});return true}catch{return false}
      }
      function port(worker){
        let transport=links.get(worker);
        if(!transport){
          transport=createPortTransport((slot,bytes)=>transmit({op:'packet',worker,slot,bytes}),1);
          transport.endpoint.forward=packet=>message(worker,packet);
          links.set(worker,transport);
        }
        return transport;
      }
      const connection={
        client,initial:nested?initialController:credentialless?null:controller,
        request:transmit,
        post(worker,packet){port(worker).endpoint.peer?.enqueue(packet)},
        handle(packet){
          if(packet.op==='packet')return port(packet.worker).receive(packet.slot,packet.bytes);
          if(packet.op==='retired'){
            links.get(packet.worker.id)?.close();
            links.delete(packet.worker.id);
          }
          control(packet);
        },
        close(notify=true){
          if(notify)transmit({op:'close'});
          clients.delete(client);
          for(const entry of links.values())entry.close();
          links.clear();
        },
      };
      clients.set(client,connection);
      if(!transmit({op:'open',href,nested,credentialless}))control({op:'denied'});
      return connection;
    },
  };
}
