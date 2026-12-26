import {finishFileOperation} from '../file-system/sync-transport.js';

// Network and storage belong to the renderer. A nested worker may have
// a creator sleeping in Atomics.wait until these very requests complete.
export function threadRequests({fetchScript,fetchTransport,syncTransport,createIDBScope},origin,send){
  let closed=false,serial=0;
  const pending=new Map(),storage=new Map(),acks=new Map();
  async function handleStorage(request){
    const {scope,kind,id}=request;
    if(kind==='dispose'){storage.get(scope)?.dispose();storage.delete(scope);return}
    if(kind==='event-ack'){
      const promise=acks.get(id);
      acks.delete(id);
      if(request.error)promise?.reject(Error('Worker storage event failed'));
      else promise?.resolve();
      return;
    }
    const reply={op:'idb',type:'idb',kind:'result',scope,id};
    try{
      if(request.origin!==origin||request.firstParty||!createIDBScope)
        throw new DOMException('Storage unavailable','SecurityError');
      let binding=storage.get(scope);
      if(!binding){
        binding=createIDBScope({origin,opaque:request.opaque,storage:request.storage,bucket:request.bucket});
        storage.set(scope,binding);
        binding.setReceiver(event=>{
          const id=++serial,promise=Promise.withResolvers();
          acks.set(id,promise);
          send({op:'idb',type:'idb',kind:'event',id,scope,event});
          return promise.promise;
        });
      }
      const result=await binding.rpc(request.payload);
      if(request.signal)finishFileOperation(request.signal,null,result);
      else send({...reply,result});
    }catch(e){
      if(request.signal)finishFileOperation(request.signal,e.name);
      else send({...reply,error:{name:e.name,message:e.message}});
    }
  }
  async function request({op,id,url,request,kind}){
    try{
      if(op==='script'){
        const ctl=new AbortController();
        pending.set(id,()=>ctl.abort());
        const value=await fetchScript(url,{...request,signal:ctl.signal,lookupBlob:()=>null});
        send({op:'result',id,value});
      }else{
        if(request.redirectPolicy)request.redirectPolicy={redirects:request.redirectPolicy,
          onViolation:value=>send({op:'violation',id,value})};
        const job=fetchTransport(request,progress=>send({op:'progress',progress,id}),kind);
        pending.set(id,()=>job.abort?.());
        const {body,...value}=await job;
        send({op:'head',id,value});
        if(body?.getReader){
          const reader=body.getReader();
          try{while(!closed){const part=await reader.read();if(part.done)break;send({op:'chunk',id,value:part.value})}}
          finally{reader.releaseLock()}
        }else if(body)send({op:'chunk',id,value:body});
        // The body has drained. Forward only the transport's timing record,
        // without teeing or buffering the body in either thread.
        const timing=await job.finished;
        send({op:'end',id,timing});
      }
    }catch(e){send({op:'reject',message:String(e.message),id})}
    finally{pending.delete(id)}
  }
  return {
    receive(data){
      if(closed)return;
      switch(data.op){
        case 'sync-network':
          try{syncTransport({...data.request,opaqueOrigin:origin==='null'},data.signal)}
          catch{Atomics.store(data.signal,0,-1);Atomics.notify(data.signal,0)}
          break;
        case 'abort':pending.get(data.id)?.();break;
        case 'fetch':case 'script':void request(data);break;
        case 'idb':void handleStorage(data);break;
      }
    },
    dispose(){
      closed=true;
      for(const abort of pending.values())abort();
      for(const scope of storage.values())scope.dispose();
      for(const promise of acks.values())promise.resolve();
      pending.clear();storage.clear();acks.clear();
    },
  };
}
