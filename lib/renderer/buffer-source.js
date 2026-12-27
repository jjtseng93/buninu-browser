import {types} from 'node:util';

const getter=(proto,key)=>Object.getOwnPropertyDescriptor(proto,key).get;
const typed=Object.getPrototypeOf(Uint8Array.prototype);
const typedName=getter(typed,Symbol.toStringTag);
const slots=[typed,DataView.prototype].map(proto=>['buffer','byteOffset','byteLength'].map(key=>getter(proto,key)));

export function bufferSourceBytes(value,fail,typedArray) {
  // Use intrinsic slots, never a page-supplied buffer, length or constructor.
  let bytes;
  try {
    if (types.isAnyArrayBuffer(value)) bytes=new Uint8Array(value);
    else if (ArrayBuffer.isView(value)) {
      const view=types.isDataView(value);
      const name=!view && typedName.call(value);
      if (!typedArray || view || name==='Uint8Array' || name===typedArray ||
          (typedArray==='Float16Array' && name==='Uint16Array')) {
        const [buffer,offset,length]=slots[+view];
        bytes=new Uint8Array(buffer.call(value),offset.call(value),length.call(value));
      }
    }
  } catch {}
  if (!bytes) fail('Invalid or detached buffer source');
  return bytes;
}
