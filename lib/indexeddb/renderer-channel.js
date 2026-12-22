// Renderer transport imports no SQLite, filesystem, or host authority code.
export function createIDBRendererChannel(send,syncFiles=null){
 const scopes=new Map();let next=0,closed=false;
 function createScope({opaque=false,origin,storage,bucket,transportError,credentialless=false,firstParty=false}={}){
  if(closed)throw new DOMException('IndexedDB channel closed','InvalidStateError');
  const scope=crypto.randomUUID(),pending=new Map();let receive=null,disposed=false;
  const entry={
   syncFiles:storage==='files'&&syncFiles?payload=>{
    if(disposed)throw new DOMException('File scope closed','InvalidStateError');
    return syncFiles({scope,origin,storage,bucket,payload,credentialless});
   }:null,
   rpc(payload){
    if(disposed)return Promise.reject(new DOMException('IndexedDB scope closed','AbortError'));
    const id=++next;
    return new Promise((resolve,reject)=>{
     pending.set(id,{resolve,reject});
     try{send({type:'idb',kind:'request',scope,id,opaque,origin,storage,bucket,payload,credentialless,firstParty});}catch(error){pending.delete(id);reject(error);}
    });
   },
   setReceiver(callback){receive=callback;},
   async handle(message){
    if(disposed)return;
    if(message.kind==='result'){
     const item=pending.get(message.id);if(!item)return;pending.delete(message.id);
     if(message.error){
       const {name,message:text}=message.error;
       item.reject(transportError ? transportError(name,text) : name==='TypeError'?new TypeError(text):new DOMException(text,name));
     }else item.resolve(message.result);
    }else if(message.kind==='event'){
     let error=false;try{if(!receive)throw Error('Receiver missing');await receive(message.event);}catch{error=true;}
     if(!disposed)send({type:'idb',kind:'event-ack',scope,id:message.id,error,credentialless,firstParty});
    }
   },
   dispose(){
    if(disposed)return;disposed=true;scopes.delete(scope);
    for(const item of pending.values())item.reject(new DOMException('IndexedDB scope closed','AbortError'));pending.clear();
    try{send({type:'idb',kind:'dispose',scope,credentialless,firstParty});}catch{}
   },
  };
  scopes.set(scope,entry);return entry;
 }
 return {createScope,handle(message){if(message?.type!=='idb')return false;void scopes.get(message.scope)?.handle(message);return true;},close(){if(closed)return;closed=true;for(const entry of scopes.values())entry.dispose();}};
}
