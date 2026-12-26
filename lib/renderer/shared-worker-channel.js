import {createPortTransport} from './port-transport.js';

const readBlob=Blob.prototype.arrayBuffer;
const blobType=Object.getOwnPropertyDescriptor(Blob.prototype,'type').get;
const queue=globalThis.queueMicrotask;

// Private IPC on the sandboxed side. Window clients can only request a
// connection. The separate worker renderer alone accepts a startup command.
export function createSharedWorkerChannel(send, workerOnly, start) {
  const peers=new Map();
  let next=1, generation=0, runtime=null;
  function transmit(message) {
    try{send({type:'shared-worker',generation,...message});return true}
    catch{return false}
  }
  function link(id,error,credentialless=false) {
    let pending=workerOnly?null:[];
    const port=createPortTransport((slot,bytes)=>{
      const packet={op:'packet',id,slot,bytes,credentialless};
      if(!pending)return transmit(packet);
      pending.push(packet);
      return true;
    },workerOnly?-1:1);
    const connection={
      endpoint:port.endpoint, receive:port.receive, error,
      open(request) {
        if(!peers.has(id))return;
        if(!transmit({op:'connect',id,request,credentialless}))return connection.fail();
        for(const message of pending)transmit(message);
        pending=null;
      },
      fail(){
        if(!peers.has(id))return;
        connection.close(false);
        error?.('Failed to load shared worker');
      },
      close(notify=true) {
        if(!peers.delete(id))return;
        if(!workerOnly && notify && !pending)transmit({op:'detach',id,credentialless});
        pending=null;
        port.close();
      },
    };
    peers.set(id,connection);
    return connection;
  }
  return {
    reset(epoch) {
      for(const connection of peers.values())connection.close(false);
      generation=epoch;
    },
    connect(request,blob,error,violation) {
      const connection=link(next++,error,request.credentialless===true);
      connection.violation=violation;
      if(blob) {
        // Hold the immutable bytes even when the creator immediately revokes
        // the object URL. Never invoke an author-supplied arrayBuffer method.
        const type=blobType.call(blob);
        readBlob.call(blob).then(bytes=>connection.open({...request,blob:{bytes,type}}),connection.fail);
      }else queue(()=>connection.open(request));
      return connection;
    },
    handle({op,id,slot,bytes,request,message,packet,client,generation:epoch}) {
      if(epoch!==generation)return;
      const peer=peers.get(id);
      if(op==='packet')return peer?.receive(slot,bytes);
      if(op==='detach'){
        runtime?.disconnectClient?.(id);
        return peer?.close(false);
      }
      if(!workerOnly){
        if(op==='failed')peer?.fail();
        if(op==='error')peer?.error(message);
        if(op==='violation')peer?.violation?.(message);
        return;
      }
      if(op==='start' && !runtime){
        try {
          runtime=start(request,{
            service:packet=>transmit({op:'service',packet}),
            error:message=>transmit({op:'error',message}),
            violation:message=>transmit({op:'violation',message}),
            failed:()=>transmit({op:'failed'}),
            closed:()=>transmit({op:'closed'}),
          });
        }catch{transmit({op:'failed'})}
      }else if(op==='connect' && !peer && runtime){
        const {endpoint}=link(id);
        if(runtime.connectClient)runtime.connectClient(client,endpoint);
        else runtime.post({ports:[endpoint]});
      }else if(op==='service'){
        runtime?.control?.(packet);
      }
    },
  };
}
