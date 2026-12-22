import {handles} from './handles.js';

const schedule=setTimeout;
export function fileObserverInterface({global,origin,runTask,attach,rpc,localArray}){
  const {TypeError,Promise,DOMException}=global,proto=global.Object.prototype;
  const states=new WeakMap(),watches=new Map();
  let serial=0;

  function stateOf(observer){
    const state=states.get(observer);
    if(!state)throw new TypeError('Illegal invocation');
    return state;
  }
  function file(handle){
    const s=handles.get(handle);
    if(!s)throw new TypeError('Expected a file system handle');
    if(s.bucket&&typeof s.bucket==='object')s.bucket.check();
    if(s.origin!==origin)throw new DOMException('Different origin','SecurityError');
    return s;
  }
  function forget(watch,notify){
    if(!watches.delete(watch.id))return;
    watch.state.roots.delete(watch.key);
    if(notify)rpc(watch.bucket,{op:'unobserve',id:watch.id}).catch(()=>{});
  }
  const keyOf=s=>JSON.stringify([s.bucket,s.kind,s.path]);
  class FileSystemObserver{
    constructor(callback){
      if(typeof callback!=='function')throw new TypeError('Expected an observer callback');
      states.set(this,{observer:this,callback,roots:new Map(),pending:[]});
    }
    observe(handle,options={}){
      try{
        const state=stateOf(this),s=file(handle),recursive=Boolean(options?.recursive);
        const {bucket,path,kind}=s,key=keyOf(s),id=++serial;
        const old=state.roots.get(key);
        if(old)forget(old,true);
        const watch={state,bucket,key,id,path,root:handle};
        const ready=rpc(bucket,{op:'observe',id,path,kind,recursive});
        state.roots.set(key,watch);
        watches.set(id,watch);
        return Promise.resolve(ready).catch(error=>{forget(watch,false);throw error});
      }catch(error){return Promise.reject(error)}
    }
    unobserve(handle){
      const watch=stateOf(this).roots.get(keyOf(file(handle)));
      if(watch)forget(watch,true);
    }
    disconnect(){
      const state=stateOf(this);
      for(const watch of state.roots.values())forget(watch,true);
    }
  }
  Object.setPrototypeOf(FileSystemObserver,global.Function.prototype);
  Object.setPrototypeOf(FileSystemObserver.prototype,proto);

  function dispatch(state){
    const pending=state.pending.splice(0),records=[];
    for(const {watch,event} of pending){
      if(!watches.has(watch.id))continue;
      const {type,path,kind,from}=event;
      const relative=value=>localArray(value===watch.path?[]:value.slice(watch.path?watch.path.length+1:0).split('/'));
      const changedHandle=type==='disappeared'?null:attach({},{path,kind,origin,bucket:watch.bucket});
      records.push(Object.setPrototypeOf({
        type,root:watch.root,changedHandle,relativePathComponents:relative(path),
        relativePathMovedFrom:from===null?null:relative(from),
      },proto));
      if(event.stopped)forget(watch,false);
    }
    if(records.length)Reflect.apply(state.callback,undefined,[localArray(records),state.observer]);
  }
  return {
    FileSystemObserver,
    receive(bucket,event){
      const watch=watches.get(event.id);
      if(!watch||watch.bucket!==bucket)return;
      const {state}=watch;
      if(!state.pending.length)schedule(()=>runTask(()=>dispatch(state)),0);
      state.pending.push({watch,event});
    },
    revoke(bucket){
      for(const watch of watches.values())if(watch.bucket===bucket)forget(watch,false);
    },
    dispose(){watches.clear()},
  };
}
