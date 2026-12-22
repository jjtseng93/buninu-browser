import {types} from 'node:util';
import {maxFileBytes} from './locator.js';

// The controller grants one exclusive lease. Keep random block IO local
// and commit a snapshot synchronously at each durability boundary.
export function syncFileInterface(global){
  const {TypeError,DOMException}=global,states=new WeakMap();
  function state(handle,allowClosed=false){
    const s=states.get(handle);
    if(!s)throw new TypeError('Illegal invocation');
    if(!s.data&&!allowClosed)throw new DOMException('Closed file','InvalidStateError');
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
  function resize(s,size){
    if(size>maxFileBytes)throw new DOMException('File too large','QuotaExceededError');
    if(size>s.data.length){
      const next=new Uint8Array(Math.max(size,Math.min(maxFileBytes,s.data.length*2)));
      next.set(s.data.subarray(0,s.size));
      s.data=next;
    }else if(size>s.size)s.data.fill(0,s.size,size);
    s.size=size;
    s.dirty=true;
  }
  function publish(s){
    if(!s.dirty)return;
    try{s.send({op:'flush',token:s.token,data:s.data.subarray(0,s.size)})}
    catch(e){throw new DOMException(e.message,e.name)}
    s.dirty=false;
  }
  class FileSystemSyncAccessHandle{
    constructor(){throw new TypeError('Illegal constructor')}
    get mode(){state(this,true);return 'readwrite'}
    getSize(){return state(this).size}
    truncate(size){
      const end=integer(size),s=state(this);
      resize(s,end);
      s.position=Math.min(s.position,end);
    }
    read(buffer,options={}){
      const at=options?.at,start=at===undefined?undefined:integer(at);
      const target=bytes(buffer),s=state(this),offset=start??s.position;
      const count=Math.max(0,Math.min(target.length,s.size-offset));
      if(count)target.set(s.data.subarray(offset,offset+count));
      s.position=offset+count;
      return count;
    }
    write(buffer,options={}){
      const at=options?.at,start=at===undefined?undefined:integer(at);
      const source=bytes(buffer),s=state(this),offset=start??s.position;
      if(source.length){
        resize(s,Math.max(s.size,offset+source.length));
        s.data.set(source,offset);
      }
      s.position=offset+source.length;
      return source.length;
    }
    flush(){publish(state(this))}
    close(){
      const s=state(this,true);
      if(!s.data)return;
      publish(s);
      try{s.send({op:'discard',token:s.token})}
      catch(e){throw new DOMException(e.message,e.name)}
      s.data=null;
    }
  }
  Object.setPrototypeOf(FileSystemSyncAccessHandle,global.Function.prototype);
  Object.setPrototypeOf(FileSystemSyncAccessHandle.prototype,global.Object.prototype);
  return {FileSystemSyncAccessHandle,create(send,{token,data}){
    const handle=Object.create(FileSystemSyncAccessHandle.prototype);
    states.set(handle,{send,token,data,size:data.length,position:0,dirty:false});
    return handle;
  }};
}
