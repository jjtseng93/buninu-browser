// Cross-process BroadcastChannel. Only the controller selects the renderer's
// origin and storage partition. Payloads remain opaque until a receiving
// renderer deserializes them.
const partitions=new WeakMap();
export function broadcastClient(partition,url,send) {
  const origin=new URL(url).origin;
  const subscriptions=new Map();
  let channels=partitions.get(partition);
  if(!channels)partitions.set(partition,channels=new Map());
  function unsubscribe(key,peers){
    peers.delete(send);
    if(!peers.size)channels.delete(key);
    subscriptions.delete(key);
  }
  return {
    handle({op,name,origin:requested,bytes}){
      if(origin==='null'||requested!==origin||typeof name!=='string'||name.length>65536)return;
      const key=JSON.stringify([origin,name]);
      let peers=subscriptions.get(key);
      if(op==='open'){
        if(peers||subscriptions.size>=1024)return;
        peers=channels.get(key);
        if(!peers)channels.set(key,peers=new Set());
        peers.add(send);
        subscriptions.set(key,peers);
      }else if(peers){
        if(op==='close')unsubscribe(key,peers);
        else if(op==='post'&&(bytes===null||bytes instanceof ArrayBuffer&&bytes.byteLength<=64*1024*1024)){
          for(const receiver of peers)if(receiver!==send)receiver({origin,name,bytes});
        }
      }
    },
    dispose(){
      for(const [key,peers] of subscriptions)unsubscribe(key,peers);
    },
  };
}
