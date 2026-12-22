import {primitive} from './page-atomics.js';
import {markNative} from './native-functions.js';

// Keep reflection separate from the native Wasm slots. The same typed
// object can be imported, re-exported and used in another document.
const descriptors=new WeakMap();
const memoryBuffer=Object.getOwnPropertyDescriptor(WebAssembly.Memory.prototype,'buffer').get;
const byteLength=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get;
const sharedLength=Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype,'byteLength').get;
const tableLength=Object.getOwnPropertyDescriptor(WebAssembly.Table.prototype,'length').get;
const kinds=new Set(['Global','Table','Memory','Tag']);
const tag=WebAssembly.JSTag;
if(tag)descriptors.set(tag,{kind:'Tag',parameters:['externref']});

const types=new Map([['i32',127],['i64',126],['f32',125],['f64',124],
  ['v128',123],['funcref',112],['externref',111],['exnref',105]]);
const canonical=value=>value==='anyfunc'?'funcref':value;
function sequence(values,TypeError){
  if(values==null||typeof values!=='object'&&typeof values!=='function')
    throw new TypeError('Expected a sequence of WebAssembly value types');
  const list=[];
  for(const value of values){
    const type=canonical(`${value}`);
    if(!types.has(type))throw new TypeError('Unknown WebAssembly value type');
    list.push(type);
  }
  return list;
}

// Delegate dictionary order and validation to JSC. Intercept only conversions
// needed for reflection so getters, iterators and valueOf are read once.
export function captureWasmType(kind,args,TypeError){
  const input=args[0];
  if(!kinds.has(kind)||!input||typeof input!=='object'&&typeof input!=='function')return;
  const info={kind};
  args[0]=new Proxy(Object.create(null),{
    get(_,key){
      const value=Reflect.get(input,key);
      switch(key){
        case 'mutable': case 'shared':return info[key]=!!value;
        case 'element': case 'value': case 'address':
          if(value!==undefined)return info[key]=`${value}`;
          break;
        case 'maximum':
          if(value!==undefined){
            if(info.address==='i64'){
              // ToBigInt rejects numbers, including boxed ones.
              const raw=value!==null&&(typeof value==='object'||typeof value==='function')
                ? primitive(value,'number',TypeError) : value;
              if(typeof raw==='number')throw new TypeError('Expected a BigInt');
              return info.maximum=BigInt(raw);
            }
            const number=+value;
            info.maximum=Math.trunc(number);
            return number;
          }
          break;
        case 'parameters':return info.parameters=sequence(value,TypeError);
      }
      return value;
    },
  });
  return info;
}

export function rememberWasmType(value,info){
  if(info&&!descriptors.has(value))descriptors.set(value,info);
}

function leb(n){
  const bytes=[];
  do{const part=n&127;n>>>=7;bytes.push(n?part|128:part)}while(n);
  return bytes;
}

// An import re-exported at the given signature is a genuine host function
// reference. It can go into native funcref tables and retains identity there.
function typedFunction(parameters,results,callback){
  const signature=[1,96,...leb(parameters.length),...parameters.map(t=>types.get(t)),
    ...leb(results.length),...results.map(t=>types.get(t))];
  const bytes=new Uint8Array([0,97,115,109,1,0,0,0,1,...leb(signature.length),...signature,
    2,7,1,1,109,1,102,0,0,7,5,1,1,102,0,0]);
  const module=new WebAssembly.Module(bytes);
  return new WebAssembly.Instance(module,{m:{f:callback}}).exports.f;
}

export function installWasmTypes(page,namespace,prototypes,claim,rethrow){
  const TypeError=page.TypeError,objectPrototype=page.Object.prototype;
  const arrayPrototype=page.Array.prototype,functionPrototype=page.Function.prototype;
  const array=values=>Object.setPrototypeOf(values.slice(),arrayPrototype);
  const funcPrototype=Object.create(functionPrototype);
  prototypes.set('function',funcPrototype);
  const TypedFunction=markNative(function Function(type,fn){
    if(!new.target||type==null||typeof fn!=='function')
      throw new TypeError('Expected a WebAssembly function signature and callback');
    try{
      const parameters=sequence(type.parameters,TypeError),results=sequence(type.results,TypeError);
      const value=typedFunction(parameters,results,fn);
      rememberWasmType(value,{kind:'function',parameters,results});
      claim(value,'function');
      if(new.target!==TypedFunction){
        const proto=new.target.prototype;
        if(proto!==null&&(typeof proto==='object'||typeof proto==='function'))Object.setPrototypeOf(value,proto);
      }
      return value;
    }catch(error){rethrow(error)}
  },'Function');
  Object.setPrototypeOf(TypedFunction,functionPrototype);
  Object.defineProperty(TypedFunction,'prototype',{value:funcPrototype,writable:false});
  Object.defineProperty(funcPrototype,'constructor',{value:TypedFunction,writable:true,configurable:true});
  Object.defineProperty(namespace,'Function',{value:TypedFunction,writable:true,configurable:true});
  for(const kind of [...kinds,'function']){
    const prototype=prototypes.get(kind);
    if(!prototype||Object.hasOwn(prototype,'type'))continue;
    const type={type(){
      const info=descriptors.get(this);
      if(info?.kind!==kind)throw new TypeError('Incompatible WebAssembly receiver');
      let result;
      switch(kind){
        case 'Global':result={mutable:info.mutable,value:canonical(info.value)};break;
        case 'Tag':result={parameters:array(info.parameters)};break;
        case 'function':result={parameters:array(info.parameters),results:array(info.results)};break;
        case 'Memory':{
          const bytes=(info.shared?sharedLength:byteLength).call(memoryBuffer.call(this));
          const pages=bytes/65536;
          result={minimum:info.address==='i64'?BigInt(pages):pages,shared:info.shared};
          break;
        }
        case 'Table':result={minimum:tableLength.call(this),element:canonical(info.element)};break;
      }
      if(info.maximum!==undefined)result.maximum=info.maximum;
      if(info.address!==undefined)result.address=info.address;
      return Object.setPrototypeOf(result,objectPrototype);
    }}.type;
    Object.setPrototypeOf(type,functionPrototype);
    Object.defineProperty(prototype,'type',{value:markNative(type,'type'),enumerable:true,writable:true,configurable:true});
  }
}
