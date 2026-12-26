// The renderer owns the socket handles. Each native thread can refer only
// to its own local IDs, even if its creator is blocked in Atomics.wait().
export function socketRelay(transport,opaque,reply){
  const sockets=new Map();
  return {
    receive({op,id,url,protocols,data,code,reason,stream}){
      if(op==='ws-open'){
        if(sockets.has(id))return;
        const entry={closing:false};
        sockets.set(id,entry);
        const event=value=>{
          if(sockets.get(id)!==entry)return;
          if(value.event==='close')sockets.delete(id);
          reply({op:'ws-event',id,value});
        };
        try{entry.handle=transport.open(url,protocols,event,opaque,false,stream)}
        catch{
          event({event:'error'});
          event({event:'close',code:1006});
        }
        return;
      }
      const entry=sockets.get(id);
      if(!entry||entry.closing)return;
      if(op==='ws-send')transport.send(entry.handle,data);
      if(op==='ws-resume')transport.resume?.(entry.handle);
      if(op==='ws-close'){
        entry.closing=true;
        transport.close(entry.handle,code,reason);
      }
    },
    dispose(){
      for(const entry of sockets.values())if(!entry.closing)transport.close(entry.handle,1001,'');
      sockets.clear();
    },
  };
}

export function threadSockets(send){
  const listeners=new Map();
  let serial=0;
  return {
    transport:{
      open(url,protocols,listener,opaque,transient,stream){
        const id=++serial;
        listeners.set(id,listener);
        send({op:'ws-open',id,url,protocols,stream});
        return id;
      },
      resume:id=>send({op:'ws-resume',id}),
      send:(id,data)=>send({op:'ws-send',id,data}),
      close:(id,code,reason)=>send({op:'ws-close',id,code,reason}),
    },
    receive({id,value}){
      const listener=listeners.get(id);
      if(value.event==='close')listeners.delete(id);
      listener?.(value);
    },
  };
}
