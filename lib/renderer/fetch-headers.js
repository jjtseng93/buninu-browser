import {isForbiddenRequestHeader,isHeaderValue,isHTTPToken,isSafelistedHeader,normalizeHeaderValue} from '../network/http-values.js';
import {xhrByteString} from './xhr-request.js';

// Keep Bun's native header list for Request/Response interop. Guards are
// tied to the list (including borrowed methods from a different Window).
const NativeHeaders=globalThis.Headers;
const native=NativeHeaders.prototype;
const guards=new WeakMap();
const iterators=new WeakMap();
const lists=new WeakMap();
export const immutableHeaders=new WeakSet();

export function fetchHeaders(intrinsics){
  let arrayPrototype=Array.prototype,objectPrototype=Object.prototype;
  const error=message=>new (intrinsics().TypeError)(message);
  function check(headers){
    try {native.has.call(headers,'accept');}
    catch {throw error('Illegal invocation');}
  }
  function nameOf(value) {
    const name=xhrByteString(value,error);
    if(!isHTTPToken(name))throw error('Invalid HTTP header name');
    return name.toLowerCase();
  }
  function change(headers,operation,key,raw){
    const name=nameOf(key);
    const value=operation==='delete'?'':normalizeHeaderValue(xhrByteString(raw,error));
    if(!isHeaderValue(value))throw error('Invalid HTTP header value');
    if(immutableHeaders.has(headers))throw error('Headers are immutable');
    const guard=guards.get(headers);
    if(guard==='request'&&isForbiddenRequestHeader(name,value))return;
    if(guard==='response'&&(name==='set-cookie'||name==='set-cookie2'))return;
    if(guard==='request-no-cors'){
      if(operation==='delete'){
        if(!['accept','accept-language','content-language','content-type','range'].includes(name))return;
      }else{
        const old=operation==='append'?native.get.call(headers,name):null;
        if(!isSafelistedHeader([name,old===null?value:old+', '+value]))return;
      }
    }
    native[operation].call(headers,name,value);
    if(guard==='request-no-cors')native.delete.call(headers,'range');
    const live=lists.get(headers);
    if(live)live.entries=null;
  }
  // HeadersInit is a Web IDL sequence of pairs or a record. Test the
  // iterator once, and never use a page's hasOwnProperty or constructor.
  function fill(headers,init) {
    if(init===undefined)return;
    if(init===null||typeof init!=='object'&&typeof init!=='function')throw error('Expected HeadersInit');
    const method=init[Symbol.iterator];
    if(method==null){
      for(const key of Reflect.ownKeys(init)){
        if(!Object.getOwnPropertyDescriptor(init,key)?.enumerable)continue;
        const name=xhrByteString(key,error);
        change(headers,'append',name,init[key]);
      }
      return;
    }
    if(typeof method!=='function')throw error('Expected an iterator');
    for(const pair of {[Symbol.iterator]:()=>Reflect.apply(method,init,[])}){
      if(pair===null||typeof pair!=='object'&&typeof pair!=='function')throw error('Expected a header pair');
      const next=pair[Symbol.iterator];
      if(typeof next!=='function')throw error('Expected a header pair');
      const fields=[];
      for(const item of {[Symbol.iterator]:()=>Reflect.apply(next,pair,[])})fields.push(xhrByteString(item,error));
      if(fields.length!==2)throw error('Expected two values per header');
      change(headers,'append',fields[0],fields[1]);
    }
  }
  function list(init,guard) {
    const headers=new NativeHeaders();
    if(guard)guards.set(headers,guard);
    fill(headers,init);
    return headers;
  }
  function Headers(init=undefined) {
    if(!new.target)throw error("Headers requires 'new'");
    const prototype=new.target.prototype;
    return Object.setPrototypeOf(list(init),prototype!==null&&(typeof prototype==='object'||typeof prototype==='function')?prototype:Headers.prototype);
  }
  const array=value=>Object.setPrototypeOf(value,arrayPrototype);
  const result=(value,done)=>Object.setPrototypeOf({value,done},objectPrototype);
  function cursor(headers,kind){
    check(headers);
    let live=lists.get(headers);
    if(!live)lists.set(headers,live={entries:null});
    return {headers,kind,index:0,live};
  }
  function take(state){
    const {headers,live}=state;
    if(!live.entries){
      // Bun puts Set-Cookie at the end. Sort without combining its values.
      live.entries=Array.from(native.entries.call(headers));
      if(native.has.call(headers,'set-cookie'))live.entries.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
    }
    return live.entries[state.index++];
  }
  const iteratorPrototype={
    next(){
      const state=iterators.get(this);
      if(!state)throw error('Illegal invocation');
      const pair=take(state);
      if(!pair)return result(undefined,true);
      return result(state.kind===2?array([pair[0],pair[1]]):pair[state.kind],false);
    },
  };
  Object.defineProperty(iteratorPrototype,Symbol.toStringTag,{value:'Headers Iterator',configurable:true});
  function iterator(headers,kind){
    const item=Object.create(iteratorPrototype);
    iterators.set(item,cursor(headers,kind));
    return item;
  }
  const methods={
    get(key){check(this);if(!arguments.length)throw error('Missing header name');return native.get.call(this,nameOf(key));},
    has(key){check(this);if(!arguments.length)throw error('Missing header name');return native.has.call(this,nameOf(key));},
    getSetCookie(){check(this);return array(native.getSetCookie.call(this));},
    append(key,value){check(this);if(arguments.length<2)throw error('Missing header value');change(this,'append',key,value);},
    set(key,value){check(this);if(arguments.length<2)throw error('Missing header value');change(this,'set',key,value);},
    delete(key){check(this);if(!arguments.length)throw error('Missing header name');change(this,'delete',key);},
    entries(){return iterator(this,2);},
    keys(){return iterator(this,0);},
    values(){return iterator(this,1);},
    forEach(fn,thisArg=undefined){
      const state=cursor(this,2);
      if(typeof fn!=='function')throw error('Expected a callback');
      let pair;
      while((pair=take(state)))Reflect.apply(fn,thisArg,[pair[1],pair[0],this]);
    },
  };
  Object.defineProperties(Headers.prototype,Object.getOwnPropertyDescriptors(methods));
  Object.defineProperty(Headers.prototype,Symbol.iterator,{value:methods.entries,writable:true,configurable:true});
  Object.defineProperty(Headers.prototype,Symbol.toStringTag,{value:'Headers',configurable:true});
  Object.defineProperty(Headers,'prototype',{writable:false});
  return {Headers,list,
    guard(headers,kind){guards.set(headers,kind);},
    expose(headers){
      return Object.getPrototypeOf(headers)===Headers.prototype?headers:Object.setPrototypeOf(headers,Headers.prototype);
    },
    initialize(scope){
      arrayPrototype=scope.Array.prototype;
      objectPrototype=scope.Object.prototype;
      Object.setPrototypeOf(Headers.prototype,objectPrototype);
      const sample=Reflect.apply(arrayPrototype.values,[],[]);
      Object.setPrototypeOf(iteratorPrototype,Object.getPrototypeOf(Object.getPrototypeOf(sample)));
    },
  };
}
