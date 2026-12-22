import {isNativeBlob,readBlobResource} from '../renderer/blob.js';
import {encodingString} from '../renderer/encoding-string.js';
import {maxFileBytes} from './locator.js';
import {types} from 'node:util';

const utf8=new TextEncoder();
const writer=WritableStream.prototype.getWriter;
const write=WritableStreamDefaultWriter.prototype.write,release=WritableStreamDefaultWriter.prototype.releaseLock;
const streams=new WeakMap(),sources=new WeakMap();

// getFile() snapshots have a backing OPFS entry. A replaced or deleted
// source cannot supply bytes to a new writable, even at the same path.
export function fileSource(file,check){
  sources.set(file,check);
  return file;
}

export function fileWriterInterface(global){
  const {WritableStream,TypeError,DOMException,Promise,QuotaExceededError}=global;
  const error=message=>new TypeError(message);
  const string=value=>encodingString(value,(_,message)=>error(message));
  function integer(value){
    if(typeof value==='bigint'||typeof value==='symbol')throw error('Expected an unsigned integer');
    const number=Math.trunc(Number(value));
    if(!Number.isSafeInteger(number)||number<0)throw error('Invalid file offset');
    return number;
  }
  function enqueue(receiver,chunk){
    if(!streams.has(receiver))return Promise.reject(error('Illegal invocation'));
    let lock;
    try{
      lock=writer.call(receiver);
      return Promise.resolve(write.call(lock,chunk));
    }catch{return Promise.reject(error('Stream is locked'))}
    finally{if(lock)release.call(lock)}
  }
  class FileSystemWritableFileStream extends WritableStream{
    constructor(){throw error('Illegal constructor')}
    get mode(){
      if(!streams.has(this))throw error('Illegal invocation');
      return streams.get(this);
    }
    write(data){return enqueue(this,data)}
    seek(position){return enqueue(this,{type:'seek',position})}
    truncate(size){return enqueue(this,{type:'truncate',size})}
  }
  const proto=FileSystemWritableFileStream.prototype;
  for(const name of ['mode','write','seek','truncate'])Object.defineProperty(proto,name,{enumerable:true});
  Object.defineProperty(proto,Symbol.toStringTag,{value:'FileSystemWritableFileStream',configurable:true});

  function create(rpc,{token,data},mode){
    // Only close publishes a replacement. The controller owns the writer
    // lease, including release on endpoint teardown or a failed commit.
    let buffer=data??new Uint8Array(),length=buffer.length,position=0;
    function ensure(size){
      if(size>maxFileBytes)throw QuotaExceededError?new QuotaExceededError('File too large'):
        new DOMException('File too large','QuotaExceededError');
      if(size>buffer.length){
        const next=new Uint8Array(Math.max(size,Math.min(maxFileBytes,buffer.length*2)));
        next.set(buffer.subarray(0,length));
        buffer=next;
      }
      if(size>length)buffer.fill(0,length,size);
    }
    function required(value,name){
      if(value===undefined)throw new DOMException('Missing '+name,'SyntaxError');
      if(value===null)throw error('Invalid '+name);
      return value;
    }
    const binary=value=>ArrayBuffer.isView(value)||types.isArrayBuffer(value)||isNativeBlob(value);
    async function apply(chunk){
      let start=position;
      if(chunk===null||chunk===undefined)throw error('Missing write data');
      if(typeof chunk==='object'&&!binary(chunk)){
        const {data,position:at,size,type}=chunk;
        if(type==='truncate'){
          const end=integer(required(size,'size'));
          ensure(end);length=end;position=Math.min(position,end);return;
        }
        if(type==='seek'){position=integer(required(at,'position'));return}
        if(type!=='write')throw error('Invalid write command');
        if(at!=null)start=integer(at);
        chunk=required(data,'data');
      }
      let bytes;
      if(isNativeBlob(chunk)){
        const check=sources.get(chunk);
        if(check&&!await check())throw new DOMException('File no longer exists','NotFoundError');
        bytes=(await readBlobResource(chunk)).body;
      }
      else if(ArrayBuffer.isView(chunk))bytes=new Uint8Array(chunk.buffer,chunk.byteOffset,chunk.byteLength);
      else if(types.isArrayBuffer(chunk))bytes=new Uint8Array(chunk);
      else bytes=utf8.encode(string(chunk));
      if(!bytes.length)return;
      const end=start+bytes.length;
      ensure(end);buffer.set(bytes,start);position=end;length=Math.max(length,end);
    }
    const discard=()=>rpc({op:'discard',token});
    const instance=new WritableStream({
      async write(chunk){
        try{await apply(chunk)}
        catch(failure){try{await discard()}catch{}throw failure}
      },
      close(){return rpc({op:'commit',token,data:buffer.slice(0,length)})},
      abort:discard,
    });
    Object.setPrototypeOf(instance,proto);
    streams.set(instance,mode);
    return instance;
  }
  return {FileSystemWritableFileStream,create};
}
