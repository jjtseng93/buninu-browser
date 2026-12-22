// Owned by the browser controller. A permission decision is scoped to a
// requesting origin and its top-level origin in this browser session.
const supported=new Set(['storage-access','persistent-storage']);
export function createPermissionStore(){
  const decisions=new Map();
  const key=(origin,top)=>JSON.stringify([origin,top]);
  return {
    snapshot(origin,top){
      if(!origin||origin==='null'||!top||top==='null')return {};
      return {...decisions.get(key(origin,top))};
    },
    set(origin,top,name,state){
      if(!supported.has(name)||!['granted','denied','prompt'].includes(state))
        throw new TypeError('Unsupported permission or state');
      for(const value of [origin,top]){
        const parsed=new URL(value);
        if(parsed.origin!==value||!['https:','http:'].includes(parsed.protocol))throw new TypeError('Expected an HTTP origin');
      }
      const id=key(origin,top),entry=decisions.get(id)??{};
      if(state==='prompt')delete entry[name];
      else entry[name]=state;
      if(Object.keys(entry).length)decisions.set(id,entry);
      else decisions.delete(id);
    },
    reset(){decisions.clear()},
  };
}
