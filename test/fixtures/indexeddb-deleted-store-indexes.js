export async function exerciseDeletedStoreIndexes(mode) {
  const name='deleted-store-indexes-'+crypto.randomUUID();
  const read=request=>new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  const errorName=fn=>{try{fn();return 'no-error';}catch(error){return error.name;}};
  const initial=indexedDB.open(name,1);
  initial.onupgradeneeded=()=>{
    initial.result.createObjectStore('keep');
    if(mode!=='created-abort'){
      const store=initial.result.createObjectStore('s');
      store.createIndex('a','a');store.createIndex('b','b');
      store.put({a:'original',b:2},1);
    }
  };
  (await read(initial)).close();
  let oldStore,oldIndex,temporary,replacement,replacementIndex,phaseError;
  const values={},upgrade=indexedDB.open(name,2);
  const snapshot=()=>({
    oldNames:[...oldStore.indexNames],replacementNames:[...replacement.indexNames],
    oldError:errorName(()=>oldIndex.get('original')),
    temporaryError:errorName(()=>temporary.get(1)),
    replacementError:errorName(()=>replacementIndex.get(1)),
  });
  upgrade.onupgradeneeded=()=>{
    try{
      const db=upgrade.result,tx=upgrade.transaction;
      oldStore=mode==='created-abort'?db.createObjectStore('s'):tx.objectStore('s');
      if(mode==='created-abort'){
        oldStore.createIndex('a','a');oldStore.createIndex('b','b');
      }
      oldIndex=oldStore.index('a');oldStore.deleteIndex('a');
      temporary=oldStore.createIndex('temporary','temporary');
      values.before=[...oldStore.indexNames];
      db.deleteObjectStore('s');
      values.deleted={names:[...oldStore.indexNames],oldError:errorName(()=>oldIndex.get(1)),temporaryError:errorName(()=>temporary.get(1))};
      replacement=db.createObjectStore('s');replacementIndex=replacement.createIndex('replacement','value');
      replacement.put({value:'new'},7);
      values.distinct=oldStore!==replacement&&oldIndex!==replacementIndex;
      tx.addEventListener(mode==='existing-commit'?'complete':'abort',()=>{values.event=snapshot();});
      if(mode!=='existing-commit'){
        tx.abort();values.immediate=snapshot();values.schema=[...db.objectStoreNames];
      }
    }catch(error){phaseError=error;upgrade.transaction.abort();}
  };
  let upgraded;
  try{upgraded=await read(upgrade);values.open='success';}
  catch(error){if(phaseError)throw phaseError;values.open=error.name;}
  finally{upgraded?.close();}
  const reopened=await read(indexedDB.open(name));
  try{
    values.version=reopened.version;values.reopenedSchema=[...reopened.objectStoreNames];
    if(mode!=='created-abort'){
      const tx=reopened.transaction('s'),store=tx.objectStore('s');
      values.reopenedIndexes=[...store.indexNames];values.data=await read(store.getAll());
    }
    return values;
  }finally{reopened.close();await read(indexedDB.deleteDatabase(name));}
}

const invalid='InvalidStateError',inactive='TransactionInactiveError';
export function expectedDeletedStoreIndexes(mode) {
  const abort=mode!=='existing-commit',existing=mode!=='created-abort';
  const snapshot={oldNames:abort&&existing?['a','b']:[],replacementNames:abort?[]:['replacement'],
    oldError:abort&&existing?inactive:invalid,temporaryError:invalid,replacementError:abort?invalid:inactive};
  return {
    before:['b','temporary'],deleted:{names:[],oldError:invalid,temporaryError:invalid},distinct:true,
    event:snapshot,...(abort?{immediate:snapshot,schema:existing?['keep','s']:['keep']}:{}),
    open:abort?'AbortError':'success',version:abort?1:2,reopenedSchema:existing?['keep','s']:['keep'],
    ...(existing?{reopenedIndexes:abort?['a','b']:['replacement'],data:abort?[{a:'original',b:2}]:[{value:'new'}]}:{}),
  };
}
