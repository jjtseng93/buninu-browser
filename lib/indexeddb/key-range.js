import {Buffer} from 'node:buffer';
import {encodeIDBKey,decodeIDBKey} from './keys.js';

const records=new WeakMap();

// Per-realm interface. Encoded bounds remain private and immutable even when
// callers mutate their input keys or the arrays returned by lower/upper.
export function createIDBKeyRange({global=()=>globalThis,expose=value=>value}={}) {
  const typeError=()=>new (global().TypeError)('Illegal invocation or missing argument');
  const dataError=()=>new (global().DOMException)('The value is not a valid IndexedDB key range.','DataError');
  const encode=value=>encodeIDBKey(value,dataError);
  const get=value=>{const record=records.get(value);if(!record)throw typeError();return record;};
  const create=(lower,upper,lowerOpen,upperOpen)=>{
    const range=Object.create(IDBKeyRange.prototype);
    records.set(range,{lower,upper,lowerOpen,upperOpen});return range;
  };
  // A class would throw a host-realm TypeError before entering its body when
  // called without new. Both illegal forms must use this interface's realm.
  function IDBKeyRange(){throw typeError();}
  Object.assign(IDBKeyRange,{
    only(value){
      if(!arguments.length)throw typeError();const key=encode(value);return create(key,key,false,false);
    },
    lowerBound(value,open=false){
      if(!arguments.length)throw typeError();return create(encode(value),null,Boolean(open),true);
    },
    upperBound(value,open=false){
      if(!arguments.length)throw typeError();return create(null,encode(value),true,Boolean(open));
    },
    bound(lower,upper,lowerOpen=false,upperOpen=false){
      if(arguments.length<2)throw typeError();
      const a=encode(lower),b=encode(upper),order=Buffer.compare(a,b);
      if(order>0||(order===0&&(lowerOpen||upperOpen)))throw dataError();
      return create(a,b,Boolean(lowerOpen),Boolean(upperOpen));
    }
  });
  Object.defineProperties(IDBKeyRange.prototype,Object.getOwnPropertyDescriptors({
    get lower(){const key=get(this).lower;return key===null?undefined:expose(decodeIDBKey(key));},
    get upper(){const key=get(this).upper;return key===null?undefined:expose(decodeIDBKey(key));},
    get lowerOpen(){return get(this).lowerOpen;},
    get upperOpen(){return get(this).upperOpen;},
    includes(value){
      const range=get(this);if(!arguments.length)throw typeError();const key=encode(value);
      if(range.lower!==null){const order=Buffer.compare(key,range.lower);if(order<0||(order===0&&range.lowerOpen))return false;}
      if(range.upper!==null){const order=Buffer.compare(key,range.upper);if(order>0||(order===0&&range.upperOpen))return false;}
      return true;
    }
  }));
  Object.defineProperty(IDBKeyRange,'prototype',{writable:false});
  Object.defineProperty(IDBKeyRange.prototype,Symbol.toStringTag,{value:'IDBKeyRange',configurable:true});
  return {IDBKeyRange,isRange:value=>records.has(value),
    // For the request layer, never give page code references to stored bounds.
    toRange(value){
      if(value==null)return null;
      const record=records.get(value);
      if(record)return {...record,lower:record.lower?.slice()??null,upper:record.upper?.slice()??null};
      const key=encode(value);return {lower:key,upper:key.slice(),lowerOpen:false,upperOpen:false};
    },
  };
}
