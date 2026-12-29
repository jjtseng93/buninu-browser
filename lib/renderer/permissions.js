import {platformObject} from './interfaces.js';
import {permissionName} from './permission-descriptor.js';

// Permission checks use the owning realm's state. The controller is the
// sole source of overrides. Status objects remain live while referenced.
export function permissionObjects({targets,Event,typeError,promiseAdapter,source,runTask}){
  const statuses=new Set();
  const read=name=>source?.permission(name)??'prompt';
  const status=platformObject('PermissionStatus',{
    get name(){return this.name},
    get state(){return this.state},
  },{
    parent:targets.EventTarget.prototype,typeError,
    base(prototype){
      const Target=function(){};
      Target.prototype=prototype;
      return Reflect.construct(targets.EventTarget,[],Target);
    },
  });
  Object.setPrototypeOf(status.Interface,targets.EventTarget);
  targets.defineHandler(status.prototype,'change');
  const api=platformObject('Permissions',{
    query(name){
      const slots={name,state:read(name)};
      const value=status.create(slots);
      if(source&&(name==='persistent-storage'||name==='storage-access'||name==='camera'||name==='microphone')){
        if(statuses.size>=128)for(const record of statuses)if(!record.ref.deref())statuses.delete(record);
        // A change listener keeps its PermissionStatus alive, even after
        // the query's promise and the author's local variable go away.
        const record={slots,ref:new WeakRef(value),active:null};
        targets.observeListeners(value,['change'],listening=>{record.active=listening?value:null});
        statuses.add(record);
      }
      return Promise.resolve(value);
    },
  },{typeError,promiseAdapter,promiseOperations:['query'],operationArguments:{
    query:args=>[permissionName(args[0],typeError)],
  }});
  const unsubscribe=source?.subscribePermissions(()=>{
    for(const record of [...statuses]){
      const value=record.ref.deref();
      if(!value){statuses.delete(record);continue}
      const state=read(record.slots.name);
      if(state===record.slots.state)continue;
      record.slots.state=state;
      runTask(()=>targets.dispatchTaskEvent(value,new Event('change')));
    }
  });
  return {
    instance:api.instance,
    interfaces:{Permissions:api.Interface,PermissionStatus:status.Interface},
    dispose(){unsubscribe?.();statuses.clear()},
  };
}
