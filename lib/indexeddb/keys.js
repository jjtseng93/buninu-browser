import {types} from 'node:util';
import {Buffer} from 'node:buffer';

// IndexedDB keys ordered as Number < Date < String < Binary < Array.
// Store these bytes as SQLite BLOBs: binary collation then implements both
// IndexedDB key comparison and cursor/range bounds without a JS SQL collation.
// This is our storage format, not Chromium's on-disk format. Ordering was
// checked against Blink's BSD-licensed modules/indexeddb/idb_key.cc::Compare.
const NUMBER=16, DATE=32, STRING=48, BINARY=64, ARRAY=80;
const dateTime=Date.prototype.getTime;
const arrayBufferLength=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get;
const sharedBufferLength=Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype,'byteLength').get;
const typed=Object.getPrototypeOf(Uint8Array.prototype);
const viewGetters=Object.fromEntries(['buffer','byteOffset','byteLength'].map(name=>[name,
  [Object.getOwnPropertyDescriptor(typed,name).get,Object.getOwnPropertyDescriptor(DataView.prototype,name).get]]));
const invalid=()=>new DOMException('The value is not a valid IndexedDB key.','DataError');

export function encodeIDBKey(value,error=invalid) {
  const bytes=[],active=new Set(),stack=[{value}],numberBytes=new Uint8Array(8),view=new DataView(numberBytes.buffer);
  const escaped=byte=>{bytes.push(byte);if(byte===0)bytes.push(255);};
  while(stack.length) {
    const task=stack.pop();
    if(task.array) {
      if(task.index===task.length){active.delete(task.array);bytes.push(0);continue;}
      const i=task.index++;
      // Holes are invalid even if Array.prototype supplies an indexed value.
      if(!Object.hasOwn(task.array,i))throw error();
      const value=task.array[i];
      stack.push(task,{value});continue;
    }
    const value=task.value;
    if(types.isProxy(value))throw error();
    if(typeof value==='number'||types.isDate(value)) {
      const isDate=typeof value!=='number',n=isDate?dateTime.call(value):value;
      if(Number.isNaN(n))throw error();
      bytes.push(isDate?DATE:NUMBER);
      view.setFloat64(0,n===0?0:n,false);
      const negative=numberBytes[0]&128;
      for(let i=0;i<8;i++)bytes.push(negative?numberBytes[i]^255:numberBytes[i]^(i===0?128:0));
    } else if(typeof value==='string') {
      bytes.push(STRING);
      // UTF-8 would sort surrogate pairs differently from WebIDL DOMString.
      for(let i=0;i<value.length;i++){const c=value.charCodeAt(i);escaped(c>>>8);escaped(c&255);}
      bytes.push(0,0);
    } else if(Array.isArray(value)) {
      if(active.has(value))throw error();
      active.add(value);bytes.push(ARRAY);
      stack.push({array:value,index:0,length:value.length});
    } else if(types.isAnyArrayBuffer(value)||ArrayBuffer.isView(value)) {
      let data,shared;
      try {
        if(types.isAnyArrayBuffer(value)){
          shared=types.isSharedArrayBuffer(value);
          data=new Uint8Array(value,0,(shared?sharedBufferLength:arrayBufferLength).call(value));
        }
        else {
          const index=types.isDataView(value)?1:0;
          const buffer=viewGetters.buffer[index].call(value);
          shared=types.isSharedArrayBuffer(buffer);
          data=new Uint8Array(buffer,viewGetters.byteOffset[index].call(value),viewGetters.byteLength[index].call(value));
        }
      } catch {throw error();}
      bytes.push(BINARY);
      for(let i=0;i<data.length;i++)escaped(shared?Atomics.load(data,i):data[i]);
      bytes.push(0,0);
    } else throw error();
  }
  return Uint8Array.from(bytes);
}

export function compareIDBKeys(a,b,error=invalid) {
  // Left-to-right conversion matters: throwing getters retain their exception.
  const left=encodeIDBKey(a,error),right=encodeIDBKey(b,error);
  return Math.sign(Buffer.compare(left,right));
}

export function decodeIDBKey(input) {
  const bytes=new Uint8Array(input.buffer,input.byteOffset,input.byteLength),arrays=[];
  let offset=0,root,hasRoot=false;
  const fail=()=>{throw new Error('Invalid stored IndexedDB key');};
  const escaped=()=>{
    const result=[];
    while(offset<bytes.length){
      const byte=bytes[offset++];
      if(byte){result.push(byte);continue;}
      if(offset===bytes.length)fail();
      const next=bytes[offset++];if(next===0)return result;
      if(next!==255)fail();result.push(0);
    }
    fail();
  };
  const add=value=>{
    if(arrays.length)arrays.at(-1).push(value);
    else {if(hasRoot)fail();root=value;hasRoot=true;}
  };
  while(offset<bytes.length){
    const type=bytes[offset++];
    if(type===0){if(!arrays.length)fail();arrays.pop();continue;}
    if(type===ARRAY){const array=[];add(array);arrays.push(array);continue;}
    let value;
    if(type===NUMBER||type===DATE){
      if(offset+8>bytes.length)fail();
      const data=bytes.slice(offset,offset+8);offset+=8;
      const positive=data[0]&128;
      for(let i=0;i<8;i++)data[i]^=positive?(i===0?128:0):255;
      value=new DataView(data.buffer).getFloat64(0,false);
      if(Number.isNaN(value))fail();
      if(type===DATE){value=new Date(value);if(Number.isNaN(dateTime.call(value)))fail();}
    }else if(type===STRING){
      const data=escaped();if(data.length%2)fail();value='';
      for(let i=0;i<data.length;i+=2)value+=String.fromCharCode(data[i]*256+data[i+1]);
    }else if(type===BINARY)value=Uint8Array.from(escaped()).buffer;
    else fail();
    add(value);
  }
  if(arrays.length||!hasRoot)fail();
  return root;
}
