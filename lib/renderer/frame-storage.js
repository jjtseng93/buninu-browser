// A document-lifetime Web Storage profile for isolated iframe renderers.
// Only the controller supplies the partition and the committed origin. A
// renderer can publish changes to its own origin, never select a peer.
export function frameStorageProfile(node){
  const profiles=node.top.frameProfiles??=new Map();
  const key=JSON.stringify([!!node.ephemeral,node.partition]);
  let origins=profiles.get(key);
  if(!origins)profiles.set(key,origins=new Map());
  return {
    snapshot(origin){
      let area=origins.get(origin);
      if(!area)origins.set(origin,area={local:new Map(),session:new Map(),listeners:new Set()});
      return {origin,local:[...area.local],session:[...area.session]};
    },
    subscribe(origin,listener){
      const listeners=origins.get(origin).listeners;
      listeners.add(listener);
      return ()=>listeners.delete(listener);
    },
    update(origin,changes,sender){
      const area=origins.get(origin);
      if(!area||!Array.isArray(changes))return;
      const batch=[];
      for(const change of changes){
        if(!Array.isArray(change))continue;
        const [kind,name,value]=change;
        if(kind!=='local'&&kind!=='session')continue;
        if(name===null&&value===null)area[kind].clear();
        else if(typeof name!=='string')continue;
        else if(value===null)area[kind].delete(name);
        else if(typeof value==='string')area[kind].set(name,value);
        else continue;
        batch.push([kind,name,value]);
      }
      if(batch.length)for(const listener of area.listeners)if(listener!==sender)listener(batch);
    },
  };
}
