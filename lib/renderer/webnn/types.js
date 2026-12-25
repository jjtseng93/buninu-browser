import {types} from 'node:util';

// WebNN tensors use contiguous row-major storage. Descriptors and operator
// outputs are checked without allocating their contents during graph building.
export const storage=Object.freeze({
  float32:Float32Array,float16:Float16Array,int32:Int32Array,uint32:Uint32Array,
  int64:BigInt64Array,uint64:BigUint64Array,int8:Int8Array,uint8:Uint8Array,
});
export const dataTypes=Object.keys(storage);
export const floats=['float32','float16'];
export const maxRank=8;
export const maxBytes=256*1024*1024;
export const elements=shape=>shape.reduce((size,n)=>size*n,1);
export const sameShape=(a,b)=>a.length===b.length && a.every((size,i)=>size===b[i]);
export const compatible=(a,b)=>a.dataType===b.dataType && sameShape(a.shape,b.shape);
export const object=v=>v!==null && (typeof v==='object'||typeof v==='function');
const getter=(proto,key)=>Object.getOwnPropertyDescriptor(proto,key).get;
const typed=Object.getPrototypeOf(Uint8Array.prototype);
const typedName=getter(typed,Symbol.toStringTag);
const slots=[typed,DataView.prototype].map(proto=>['buffer','byteOffset','byteLength'].map(key=>getter(proto,key)));

export function bufferBytes(value,fail,dataType) {
  // Use intrinsic slots, never a page-supplied buffer, length or constructor.
  let bytes;
  try {
    if (types.isAnyArrayBuffer(value)) bytes=new Uint8Array(value);
    else if (ArrayBuffer.isView(value)) {
      const view=types.isDataView(value);
      const name=!view && typedName.call(value);
      if (!dataType || view || name==='Uint8Array' || name===storage[dataType].name ||
          (dataType==='float16' && name==='Uint16Array')) {
        const [buffer,offset,length]=slots[+view];
        bytes=new Uint8Array(buffer.call(value),offset.call(value),length.call(value));
      }
    }
  } catch {}
  if (!bytes) fail('Invalid or detached buffer source');
  return bytes;
}

export function checkDescriptor(dataType,shape,fail) {
  if (!Object.hasOwn(storage,dataType)) fail('Unsupported operand data type');
  if (shape.length>maxRank) fail('Tensor rank exceeds the supported range');
  let bytes=storage[dataType].BYTES_PER_ELEMENT;
  for (const n of shape) {
    if (!Number.isInteger(n) || n<=0 || n>0xffffffff) fail('Invalid dimension');
    bytes*=n;
    if (bytes>maxBytes) fail('Tensor byte length exceeds the supported limit');
  }
  return {dataType,shape,bytes};
}

export function integer(value,fail,signed=false) {
  if (typeof value==='bigint'||typeof value==='symbol') fail('Expected an integer');
  const n=Math.trunc(+value);
  if (!(signed ? n>=-0x80000000 && n<=0x7fffffff : n>=0 && n<=0xffffffff)) fail('Integer outside supported range');
  return n===0?0:n;
}

export function sequence(value,convert,fail,limit=maxRank) {
  if (!object(value)) fail('Expected a sequence');
  const iterator=value[Symbol.iterator];
  if (typeof iterator!=='function') fail('Expected an iterable');
  const items=[];
  for (const item of {[Symbol.iterator]:()=>Reflect.apply(iterator,value,[])}) {
    if (items.length>=limit) fail('Sequence exceeds the supported limit');
    items.push(convert(item));
  }
  return items;
}

export function scalar(value,dataType,fail) {
  const wide=dataType==='int64'||dataType==='uint64';
  if (typeof value==='symbol' || typeof value==='bigint' && !wide) fail('Incompatible scalar');
  if (wide) {
    if (typeof value!=='bigint') {
      const n=+value;
      if (Number.isNaN(n)) return 0n;
      if (n>=2**64) value=1n<<64n;
      else if (n<=-(2**63)) value=-(1n<<63n);
      else value=BigInt(Math.trunc(n));
    }
    const min=dataType==='uint64'?0n:-(1n<<63n),max=min+(1n<<64n)-1n;
    return value<min?min:value>max?max:value;
  }
  const n=+value;
  if (dataType==='float32') return Math.fround(n);
  if (dataType==='float16') return Math.f16round(n);
  const size=2**(8*storage[dataType].BYTES_PER_ELEMENT),min=dataType[0]==='u'?0:-size/2;
  return Math.max(min,Math.min(min+size-1,Math.trunc(n)||0));
}
