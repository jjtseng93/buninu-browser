import {platformObject} from './interfaces.js';
import {localStorageAccessAllowed} from './storage-policy.js';

const members=['BroadcastChannel','SharedWorker','all','caches','cookies','createObjectURL',
  'estimate','getDirectory','indexedDB','localStorage','locks','revokeObjectURL','sessionStorage'];

// A grant concerns a particular (origin, top-level origin) pair. It must
// never redirect existing factories or the ordinary window storage bindings.
export function installStorageAccess({global,origin,secure,frame,hooks,idb,getDirectory}){
  const {TypeError,DOMException,Promise}=global;
  const source=hooks.permissions;
  const partitioned=source?.partitioned()===true;
  const error=(name,text)=>new DOMException(text,name);
  const scopes=new Set();
  let disposed=false,epoch=0,fileGrant;
  const granted=()=>{
    const state=source?.permission('storage-access');
    return state==='granted'||!partitioned&&state!=='denied';
  };
  const retire=()=>{
    epoch++;
    fileGrant=null;
    for(const scope of scopes)scope.dispose();
    scopes.clear();
  };
  const unsubscribe=source?.subscribePermissions(()=>{if(!granted())retire()});
  function check(record,key){
    if(!record.requested.has('all')&&!record.requested.has(key))
      throw error('InvalidStateError','This type of storage was not requested');
    if(disposed||record.epoch!==epoch||!granted())
      throw error('SecurityError','Storage access has been revoked');
  }
  function factory(record){
    let endpoint;
    return idb.createFactory(async message=>{
      check(record,'indexedDB');
      if(!endpoint){
        endpoint=hooks.createIDBScope?.({origin,storage:'idb',firstParty:true,transportError:idb.transportError});
        if(!endpoint)throw error('UnknownError','IndexedDB is unavailable');
        endpoint.setReceiver(idb.receive);
        scopes.add(endpoint);
      }
      return endpoint.rpc(message);
    });
  }
  const handle=platformObject('StorageAccessHandle',{
    getDirectory(){
      check(this,'getDirectory');
      if(!getDirectory)throw error('SecurityError','File storage is unavailable');
      // Never serialize the unpartitioned route into a file locator. Every
      // derived handle must keep checking the original permission epoch.
      fileGrant??={epoch,check:()=>check(this,'getDirectory'),register:scope=>scopes.add(scope)};
      return getDirectory(fileGrant);
    },
    get indexedDB(){
      check(this,'indexedDB');
      return this.factory??=factory(this);
    },
  },{parent:global.Object.prototype,typeError:text=>new TypeError(text),
    promiseOperations:['getDirectory'],promiseAdapter:value=>Promise.resolve(value)});
  Object.setPrototypeOf(handle.Interface,global.Function.prototype);
  Object.defineProperty(global,'StorageAccessHandle',{value:handle.Interface,writable:true,configurable:true});

  return {
    request(types,active){
      const requested=new Set();
      if(types!==undefined){
        if(types!==null&&typeof types!=='object'&&typeof types!=='function')throw new TypeError('Expected a dictionary');
        // Web IDL evaluates dictionary members once, in lexicographic order.
        for(const name of members)if(types?.[name])requested.add(name);
        if(!requested.size)throw error('InvalidStateError','At least one storage type must be requested');
      }
      if(disposed||!active())throw error('InvalidStateError','Document is not fully active');
      if(!secure||origin==='null'||hooks.credentialless||hooks.storageSandboxAllowed?.()===false||
          source?.storageAccessAllowed()===false||!localStorageAccessAllowed(frame)||!granted())
        throw error('NotAllowedError','Storage access is not allowed');
      return types===undefined?undefined:handle.create({requested,epoch});
    },
    dispose(){disposed=true;unsubscribe?.();retire()},
  };
}
