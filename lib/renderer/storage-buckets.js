import {installPrivateFiles} from '../file-system/page-api.js';
import {snapshotFileHandle} from '../file-system/handles.js';
import {platformObject} from './interfaces.js';
import {encodingString} from './encoding-string.js';

// Slot records hold host-issued bucket tokens. The renderer cannot select a
// backing directory, an origin or the partition in which a token is valid.
export function installStorageBuckets({global,navigator,origin,createScope,idb,cacheStorage,ports,runTask,worker=false,dedicated=false,service=false}) {
  const {TypeError,DOMException,Promise}=global;
  const arrayPrototype=global.Array.prototype,objectPrototype=global.Object.prototype;
  const typeError=text=>new TypeError(text);
  const scopes=new Map();
  const files=installPrivateFiles({global,origin,dedicated,service,runTask,createScope,transportError:idb.transportError});
  idb.setFileHandles({snapshot:snapshotFileHandle,hydrate:files.hydrate});
  ports?.setFileHydrator(files.hydrate);
  const string=value=>encodingString(value,(_name,message)=>typeError(message));
  function estimate(value){
    Object.setPrototypeOf(value.usageDetails,objectPrototype);
    return Object.setPrototypeOf(value,objectPrototype);
  }
  const operation=(name,template,methods)=>platformObject(name,template,{
    parent:objectPrototype,typeError,promiseAdapter:value=>Promise.resolve(value),promiseOperations:methods,
  });
  let disposed=false;
  function scope(token) {
    if(disposed)throw typeError('Detached storage context');
    if(origin==='null')throw new DOMException('Opaque origin','SecurityError');
    let value=scopes.get(token);
    if(!value){
      value=createScope?.({origin,storage:token?'idb':'buckets',bucket:token,transportError:idb.transportError});
      if(!value)throw new DOMException('Storage unavailable','UnknownError');
      if(token)value.setReceiver(idb.receive);
      scopes.set(token,value);
    }
    return value;
  }
  const send=async message=>scope().rpc(message);
  const factory=token=>idb.createFactory(async message=>scope(token).rpc(message));
  function number(value){
    if(typeof value==='bigint'||typeof value==='symbol')throw typeError('Expected a number');
    const result=Number(value);
    if(!Number.isFinite(result))throw typeError('Expected a finite number');
    return result;
  }
  const bucketMembers={
    get name(){return this.name},
    get indexedDB(){return this.factory??=factory(this.token)},
    get caches(){return this.cache??=cacheStorage.forBucket(this.token)},
    getDirectory(){return files.root(this.token)},
    persisted(){return send({action:'persisted',token:this.token})},
    estimate(){return send({action:'estimate',token:this.token}).then(estimate)},
    durability(){return send({action:'durability',token:this.token})},
    expires(){return send({action:'expires',token:this.token})},
    setExpires(value){return send({action:'setExpires',token:this.token,expires:number(value)})},
  };
  if(!worker)bucketMembers.persist=function persist(){return send({action:'persist',token:this.token})};
  const bucket=operation('StorageBucket',bucketMembers,['getDirectory','persist','persisted','estimate','durability','expires','setExpires']);
  const manager=operation('StorageBucketManager',{
    async open(name,options=undefined){
      if(!arguments.length)throw typeError('Missing bucket name');
      name=string(name);
      if(options!=null && typeof options!=='object' && typeof options!=='function')throw typeError('Invalid bucket options');
      const durability=options?.durability;
      const expires=options?.expires;
      const persisted=Boolean(options?.persisted);
      const quota=options?.quota;
      const token=await send({action:'open',name,persisted,
        durability:durability===undefined?'relaxed':string(durability),
        expires:expires===undefined?undefined:number(expires),
        quota:quota===undefined?undefined:Math.trunc(number(quota))});
      return bucket.create({token,name});
    },
    keys(){return send({action:'keys'}).then(values=>Object.setPrototypeOf(values,arrayPrototype))},
    delete(name){
      if(!arguments.length)throw typeError('Missing bucket name');
      return send({action:'delete',name:string(name)});
    },
  },['open','keys','delete']);
  function originMethod(action){
    if(origin==='null')throw typeError('Storage is unavailable for an opaque origin');
    return send({action});
  }
  const members={
    getDirectory(){return files.root()},
    estimate(){return originMethod('originEstimate').then(estimate)},
    persisted(){return originMethod('originPersisted')},
  };
  if(!worker)members.persist=function persist(){return originMethod('originPersist')};
  const storage=operation('StorageManager',members,Object.keys(members));
  for(const [name,api] of [['storageBuckets',manager],['storage',storage]]){
    const descriptor=Object.getOwnPropertyDescriptor({
      get [name](){
        if(this!==navigator)throw typeError('Illegal invocation');
        return api.instance;
      },
    },name);
    Object.defineProperty(Object.getPrototypeOf(navigator),name,descriptor);
  }
  for(const {Interface} of [bucket,manager,storage]){
    Object.setPrototypeOf(Interface,global.Function.prototype);
    Object.defineProperty(global,Interface.name,{value:Interface,writable:true,configurable:true});
  }
  return {
    getDirectory:files.root,
    flushForHistory:files.flushForHistory,
    dispose(){
      disposed=true;
      files.dispose();
      for(const bound of scopes.values())bound.dispose();
      scopes.clear();
    },
  };
}
