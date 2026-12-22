import {containsPath,parentPath} from './locator.js';

function matches(watch,path){
  if(watch.path===path)return true;
  return watch.kind==='directory'&&path!==''&&
    (watch.recursive?containsPath(watch.path,path):parentPath(path)===watch.path);
}

function deliver(emit,event){
  // An observer's lifetime must never affect a committed file operation.
  try{emit(event).catch(()=>{})}catch{}
}

// One registry per OPFS store. Project moves into the observation's scope
// here so a renderer gets no paths belonging to another owner or watch.
export class FileChanges{
  #watches=new Set();
  #writers;
  constructor(writers){this.#writers=writers}
  watched(owner,path){
    for(const watch of this.#watches)if(owner===watch.owner&&matches(watch,path))return true;
    return false;
  }
  #updateWriters(watch){
    for(const lease of this.#writers){
      if(!lease.interest||watch.owner!==lease.owner||!matches(watch,lease.path))continue;
      const watched=this.watched(lease.owner,lease.path);
      if(watched===lease.watched)continue;
      lease.watched=watched;
      lease.interest(watched);
    }
  }
  bind(owner,emit){
    const watches=new Map();
    const forget=watch=>{
      watches.delete(watch.id);
      this.#watches.delete(watch);
      this.#updateWriters(watch);
    };
    return {
      observe:({id,path,kind,recursive})=>{
        if(!emit||!Number.isSafeInteger(id)||watches.has(id))throw new TypeError('Invalid observation');
        const watch={owner,emit,id,path,kind,recursive:!!recursive,forget};
        watches.set(id,watch);
        this.#watches.add(watch);
        this.#updateWriters(watch);
      },
      unobserve(id){
        const watch=watches.get(id);
        if(watch)forget(watch);
      },
      close(){for(const watch of watches.values())forget(watch)},
      interest:(token,watched)=>deliver(emit,{token,watched}),
    };
  }
  notify(owner,type,path,kind,from=null){
    for(const watch of this.#watches){
      if(watch.owner!==owner)continue;
      const before=from!==null&&matches(watch,from);
      const after=matches(watch,path);
      const removed=type==='disappeared'&&containsPath(path,watch.path)||
        from!==null&&containsPath(from,watch.path);
      if(!before&&!after&&!removed)continue;
      const change=removed?'disappeared':from===null?type:before&&after?'moved':before?'disappeared':'appeared';
      const target=removed?watch.path:after?path:from;
      const stopped=target===watch.path&&change==='disappeared';
      deliver(watch.emit,{id:watch.id,type:change,path:target,kind,stopped,
        from:change==='moved'?from:null});
      if(stopped)watch.forget(watch);
    }
  }
}
