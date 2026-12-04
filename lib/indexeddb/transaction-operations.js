// Host-only operation and scope authorization, shared by both queue policies.
const stores=new Set(['get','put','putValue','seekStore','scan','count','delete','indexes']);
const schema=new Set(['setVersion','createStore','renameStore','deleteStore','createIndex','createValueIndex','renameIndex','deleteIndex']);
const writes=new Set(['put','putValue','delete']);
export const storageOperations=new Set([...stores,...schema,'scanIndex','countIndex','seekIndex']);
export function authorizeIDBOperation(store,entry,operation,args){
 if(schema.has(operation)){
  if(entry.mode!=='versionchange')throw new DOMException('Schema change outside upgrade','InvalidStateError');
  return;
 }
 if(entry.mode==='versionchange')return;
 if(stores.has(operation)&&!entry.scope.has(args[0]))throw new DOMException('Object store is outside transaction scope','NotFoundError');
 if(operation==='scanIndex'||operation==='countIndex'||operation==='seekIndex'){
  let found=false;
  for(const storeId of entry.scope)if(store.indexes(storeId).some(index=>index.id===args[0])){found=true;break;}
  if(!found)throw new DOMException('Index is outside transaction scope','NotFoundError');
 }
 // Physical SQL mode may belong to a disjoint writer. Never use it as the
 // authority for a logical readonly transaction's write permission.
 if(entry.mode==='readonly'&&writes.has(operation))throw new Error('Read-only backing-store transaction');
}
