import {types} from 'node:util';
import {maxFileBytes} from './locator.js';

// Keep exclusive default-bucket IO local until a durability boundary.
// Concurrent writers and quota-limited writes use controller-side ranges.
export function syncFileInterface(global){
  const {TypeError,DOMException,QuotaExceededError}=global,states=new WeakMap();
  const interests=new Map(),dirty=new Set();
  function state(handle,allowClosed=false){
    const s=states.get(handle);
    if(!s)throw new TypeError('Illegal invocation');
    if(s.closed&&!allowClosed)throw new DOMException('Closed file','InvalidStateError');
    return s;
  }
  function integer(value){
    let n;
    try{n=Math.trunc(+value)}catch{throw new TypeError('Invalid offset')}
    if(!Number.isSafeInteger(n)||n<0)throw new TypeError('Invalid offset');
    return n;
  }
  function bytes(value){
    try{
      if(ArrayBuffer.isView(value))return new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
      if(types.isAnyArrayBuffer(value))return new Uint8Array(value);
    }catch{}
    throw new TypeError('Expected a buffer');
  }
  function writable(s){
    if(s.mode==='read-only')throw new DOMException('Read-only file','NoModificationAllowedError');
  }
  function quota(){
    throw QuotaExceededError?new QuotaExceededError('File too large'):new DOMException('File too large','QuotaExceededError');
  }
  function rpc(s,op,params){
    try{return s.send({op,token:s.token,...params})}
    catch(e){
      if(e.name==='QuotaExceededError')quota();
      throw new DOMException(e.message,e.name);
    }
  }
  function resize(s,size){
    if(size>maxFileBytes)quota();
    if(size>s.data.length){
      const next=new Uint8Array(Math.max(size,Math.min(maxFileBytes,s.data.length*2)));
      next.set(s.data.subarray(0,s.size));
      s.data=next;
    }else if(size>s.size)s.data.fill(0,s.size,size);
    s.size=size;
    dirty.add(s);
  }
  function publish(s){
    if(!dirty.has(s))return;
    rpc(s,'flush',{data:s.data.subarray(0,s.size)});
    dirty.delete(s);
  }
  class FileSystemSyncAccessHandle{
    constructor(){throw new TypeError('Illegal constructor')}
    get mode(){return state(this,true).mode}
    getSize(){
      const s=state(this);
      return s.direct?rpc(s,'size'):s.size;
    }
    truncate(size){
      const end=integer(size),s=state(this);
      writable(s);
      if(s.direct)rpc(s,'truncate',{offset:end});
      else{
        resize(s,end);
        if(s.interest.watched)publish(s);
      }
      s.position=Math.min(s.position,end);
    }
    read(buffer,options={}){
      const at=options?.at,start=at===undefined?undefined:integer(at);
      const target=bytes(buffer),s=state(this),offset=start??s.position;
      const part=s.direct&&target.length?rpc(s,'readRange',{offset,length:target.length}):null;
      const count=s.direct?part?.length??0:Math.max(0,Math.min(target.length,s.size-offset));
      if(count)target.set(part??s.data.subarray(offset,offset+count));
      s.position=offset+count;
      return count;
    }
    write(buffer,options={}){
      const at=options?.at,start=at===undefined?undefined:integer(at);
      const source=bytes(buffer),s=state(this),offset=start??s.position;
      writable(s);
      if(source.length){
        if(offset+source.length>maxFileBytes)quota();
        if(s.direct)rpc(s,'writeRange',{offset,data:source.slice()});
        else{
          resize(s,Math.max(s.size,offset+source.length));
          s.data.set(source,offset);
          if(s.interest.watched)publish(s);
        }
      }
      s.position=offset+source.length;
      return source.length;
    }
    flush(){
      const s=state(this);
      writable(s);
      publish(s);
    }
    close(){
      const s=state(this,true);
      if(s.closed)return;
      publish(s);
      rpc(s,'discard');
      interests.delete(s.token);
      s.data=null;
      s.closed=true;
    }
  }
  Object.setPrototypeOf(FileSystemSyncAccessHandle,global.Function.prototype);
  Object.setPrototypeOf(FileSystemSyncAccessHandle.prototype,global.Object.prototype);
  return {
    FileSystemSyncAccessHandle,
    flushForHistory(){for(const s of dirty)publish(s)},
    watch({token,watched}){
      const interest=interests.get(token);
      if(interest)interest.watched=watched;
    },
    create(send,{token,data,direct,watched},mode){
      const handle=Object.create(FileSystemSyncAccessHandle.prototype),interest={watched};
      if(!direct&&mode==='readwrite')interests.set(token,interest);
      states.set(handle,{send,token,data,direct,mode,interest,size:data?.length??0,position:0,closed:false});
      return handle;
    },
  };
}
