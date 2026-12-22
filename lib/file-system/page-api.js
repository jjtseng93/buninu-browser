import {encodingString} from '../renderer/encoding-string.js';
import {basename,childPath,containsPath,parentPath,validName} from './locator.js';
import {fileObserverInterface} from './observer.js';
import {syncFileInterface} from './sync.js';
import {fileSource,fileWriterInterface} from './writable.js';

import {handles,rememberFileHandle} from './handles.js';

export function installPrivateFiles({global,origin,createScope,transportError,dedicated,service,runTask}){
  const {File,Promise,TypeError,DOMException}=global;
  const objectPrototype=global.Object.prototype,arrayPrototype=global.Array.prototype;
  const fail=message=>new TypeError(message);
  const string=value=>encodingString(value,(_,message)=>fail(message)).toWellFormed();
  const localArray=values=>Object.setPrototypeOf(values,arrayPrototype);
  const writer=fileWriterInterface(global);
  const endpoints=new Map();
  let disposed=false;
  function component(value){
    const name=string(value);
    if(!validName(name))throw fail('Invalid file name');
    return name;
  }
  function rpc(bucket,message){
    if(origin==='null')throw new DOMException('Opaque origin','SecurityError');
    if(disposed)throw new DOMException('Detached file system','InvalidStateError');
    const grant=bucket&&typeof bucket==='object'?bucket:null;
    grant?.check();
    let endpoint=endpoints.get(bucket);
    if(!endpoint){
      endpoint=createScope?.({origin,storage:'files',firstParty:!!grant,bucket:grant?undefined:bucket??undefined,transportError});
      if(!endpoint)throw new DOMException('Storage unavailable','UnknownError');
      endpoint.setReceiver(event=>event.token?sync?.watch(event):observer?.receive(bucket,event));
      endpoints.set(bucket,endpoint);
      grant?.register({dispose(){
        endpoints.delete(bucket);
        observer?.revoke(bucket);
        endpoint.dispose();
      }});
    }
    return endpoint.rpc(message);
  }
  function check(value,kind){
    const state=handles.get(value);
    if(!state||kind&&state.kind!==kind)throw fail('Expected a file system handle');
    return state;
  }
  function operation(receiver,kind,callback){
    try{return Promise.resolve(callback(check(receiver,kind)))}
    catch(cause){return Promise.reject(cause)}
  }
  function lookup(a,b){
    return a.origin===b.origin&&a.bucket===b.bucket;
  }
  // Keep a same-agent removal/move locked until its RPC settles, even
  // when the controller has already deleted the old directory entry.
  const changing=new Set();
  async function mutate(s,options,paths){
    const change={bucket:s.bucket,paths};
    changing.add(change);
    try{return await s.send(options)}
    finally{changing.delete(change)}
  }
  function acquire(s,options){
    for(const change of changing){
      if(change.bucket===s.bucket&&change.paths.some(path=>containsPath(path,s.path)))
        throw new DOMException('Entry is being moved or removed','NoModificationAllowedError');
    }
    return s.send(options);
  }
  function attach(target,{kind,path,bucket,origin:owner}){
    if(owner!==origin)throw new DOMException('Handle belongs to another origin','DataCloneError');
    Object.setPrototypeOf(target,(kind==='directory'?FileSystemDirectoryHandle:FileSystemFileHandle).prototype);
    rememberFileHandle(target,{kind,path,bucket,origin,
      send(options){return rpc(bucket,{kind,path:this.path,...options})},
      create(kind,path){return attach({},{kind,path,bucket,origin})},
    });
    return target;
  }
  class FileSystemHandle{
    constructor(){throw fail('Illegal constructor')}
    get name(){return basename(check(this).path)}
    get kind(){return check(this).kind}
    isSameEntry(other){
      return operation(this,null,a=>{
        const b=check(other);
        return lookup(a,b)&&a.kind===b.kind&&a.path===b.path;
      });
    }
    getUniqueId(){return operation(this,null,s=>s.send({op:'id'}))}
    remove(options={}){
      return operation(this,null,s=>mutate(s,{op:'remove',recursive:Boolean(options?.recursive)},[s.path]));
    }
    queryPermission(options={}){return permission(this,options)}
    requestPermission(options={}){return permission(this,options)}
  }
  function permission(handle,options){
    return operation(handle,null,()=>{
      const mode=options?.mode??'read';
      if(mode!=='read'&&mode!=='readwrite')throw fail('Invalid permission mode');
      return 'granted';
    });
  }
  function child(dir,kind,args){
    return operation(dir,'directory',async s=>{
      if(args.length<1)throw fail('Missing name');
      const name=component(args[0]),create=Boolean(args[1]?.create);
      const path=await s.send({op:'child',name,childKind:kind,create});
      return s.create(kind,path);
    });
  }
  function iterate(dir,mode){
    const state=check(dir,'directory');
    let entries,index=0;
    const iterator={
      next(){
        entries??=Promise.resolve(state.send({op:'list'}));
        return entries.then(rows=>{
          let value;
          const done=index>=rows.length;
          if(!done){
            const {kind,path}=rows[index++],name=basename(path);
            if(mode==='keys')value=name;
            else{
              const handle=state.create(kind,path);
              value=mode==='values'?handle:localArray([name,handle]);
            }
          }
          return Object.setPrototypeOf({value,done},objectPrototype);
        });
      },
      [Symbol.asyncIterator](){return this},
    };
    return Object.setPrototypeOf(iterator,objectPrototype);
  }
  function move(handle,kind,args){
    return operation(handle,kind,async s=>{
      if(!args.length)throw fail('Missing destination');
      let [destination,name]=args,directory=parentPath(s.path);
      if(handles.has(destination)||args.length>1){
        const parent=check(destination,'directory');
        if(!lookup(s,parent))throw new DOMException('Different file system','InvalidModificationError');
        directory=parent.path;
        name=name===undefined?basename(s.path):component(name);
      }else name=component(destination);
      if(!s.path)throw new DOMException('Cannot move the root','InvalidModificationError');
      s.path=await mutate(s,{op:'move',directory,name},[s.path,childPath(directory,name)]);
    });
  }
  class FileSystemDirectoryHandle extends FileSystemHandle{
    move(destination,name=undefined){return move(this,'directory',arguments)}
    getFileHandle(name,options={}){return child(this,'file',arguments)}
    getDirectoryHandle(name,options={}){return child(this,'directory',arguments)}
    removeEntry(name,options={}){
      return operation(this,'directory',s=>{
        if(!arguments.length)throw fail('Missing name');
        const entry=component(name);
        return mutate(s,{op:'remove',name:entry,recursive:Boolean(options?.recursive)},[childPath(s.path,entry)]);
      });
    }
    resolve(descendant){
      return operation(this,'directory',s=>{
        const other=check(descendant);
        if(!lookup(s,other)||!containsPath(s.path,other.path))return null;
        return localArray(s.path===other.path?[]:other.path.slice(s.path?s.path.length+1:0).split('/'));
      });
    }
    keys(){return iterate(this,'keys')}
    values(){return iterate(this,'values')}
    entries(){return iterate(this,'entries')}
  }
  Object.defineProperty(FileSystemDirectoryHandle.prototype,Symbol.asyncIterator,{
    value:FileSystemDirectoryHandle.prototype.entries,writable:true,configurable:true,
  });
  class FileSystemFileHandle extends FileSystemHandle{
    getFile(){
      return operation(this,'file',async s=>{
        const path=s.path,{id,modified,data}=await s.send({op:'read'});
        return fileSource(new File([data],basename(path),{lastModified:modified}),
          async()=>await s.send({op:'id',path})===id);
      });
    }
    createWritable(options={}){
      return operation(this,'file',async s=>{
        const keep=Boolean(options?.keepExistingData),mode=string(options?.mode??'siloed');
        if(mode!=='siloed'&&mode!=='exclusive')throw fail('Invalid file lock mode');
        const lease=await acquire(s,{op:'writer',keep,mode});
        return writer.create(message=>s.send(message),lease,mode);
      });
    }
    move(destination,name=undefined){return move(this,'file',arguments)}
  }
  Object.setPrototypeOf(FileSystemHandle,global.Function.prototype);
  Object.setPrototypeOf(FileSystemHandle.prototype,objectPrototype);
  const interfaces=[FileSystemHandle,FileSystemDirectoryHandle,FileSystemFileHandle,writer.FileSystemWritableFileStream];
  const observer=service?null:fileObserverInterface({global,origin,runTask,attach,rpc,localArray});
  if(observer)interfaces.push(observer.FileSystemObserver);
  const sync=dedicated?syncFileInterface(global):null;
  if(sync){
    interfaces.push(sync.FileSystemSyncAccessHandle);
    Object.defineProperty(FileSystemFileHandle.prototype,'createSyncAccessHandle',{
      configurable:true,writable:true,value:function createSyncAccessHandle(options={}){
        return operation(this,'file',async s=>{
          const value=options?.mode,mode=value===undefined?'readwrite':string(value);
          if(!['readwrite','read-only','readwrite-unsafe'].includes(mode))throw fail('Unsupported access mode');
          const lease=await acquire(s,{op:'access',mode});
          return sync.create(endpoints.get(s.bucket).syncFiles,lease,mode);
        });
      },
    });
  }
  for(const ctor of interfaces){
    const name=ctor.name,proto=ctor.prototype;
    for(const prop of Object.getOwnPropertyNames(proto))
      if(prop!=='constructor')Object.defineProperty(proto,prop,{enumerable:true});
    Object.defineProperty(proto,Symbol.toStringTag,{value:name,configurable:true});
    Object.defineProperty(global,name,{value:ctor,writable:true,configurable:true});
  }
  return {
    async root(bucket=null){
      try{await rpc(bucket,{op:'id',kind:'directory',path:''})}
      catch(error){
        if(bucket&&error.name==='UnknownError')throw new DOMException('Storage bucket unavailable','InvalidStateError');
        throw error;
      }
      return attach({},{kind:'directory',path:'',bucket,origin});
    },
    hydrate:attach,
    flushForHistory(){sync?.flushForHistory()},
    dispose(){
      disposed=true;
      observer?.dispose();
      for(const endpoint of endpoints.values())endpoint.dispose();
      endpoints.clear();
    },
  };
}
