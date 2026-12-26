import {registrableDomain} from '../network/public-suffix.js';
import {activationLink,hyperlinkURL} from './link-activation.js';

const NativeURL=globalThis.URL;
const urlOrigin=Object.getOwnPropertyDescriptor(NativeURL.prototype,'origin').get;
const slots=new WeakMap(),opaqueKeys=new WeakMap(),eventOrigins=new WeakMap();

// HTML §7.1.1. A tuple is its canonical serialization. Opaque identities
// belong to individual origins, never to the shared serialization "null".
export function opaqueOriginKey(owner){
  if(!owner)return Symbol();
  let key=opaqueKeys.get(owner);
  if(!key){key=Symbol();opaqueKeys.set(owner,key);}
  return key;
}

// Only the channel which delivered a MessageEvent can vouch for its
// origin. Never infer one from author-overridable origin or source fields.
export function rememberMessageOrigin(event,origin,key){
  if(origin)eventOrigins.set(event,origin==='null'?key??Symbol():origin);
  return event;
}

function sameSite(a,b){
  if(a===b)return true;
  if(typeof a!=='string'||typeof b!=='string')return false;
  const left=new NativeURL(a),right=new NativeURL(b);
  return left.protocol===right.protocol&&
    (registrableDomain(left.hostname)??left.hostname)===(registrableDomain(right.hostname)??right.hostname);
}
const parsed=origin=>origin==='null'?Symbol():origin;

export function createOriginInterface({global,origin,typeError,windowOrigin,unwrap}){
  const lookup=value=>{
    const key=slots.get(value);
    if(!key)throw typeError('Expected an Origin');
    return key;
  };
  function extract(value){
    if(typeof value==='string'){
      try{return parsed(new NativeURL(value).origin);}catch{return;}
    }
    if(slots.has(value))return slots.get(value);
    if(eventOrigins.has(value))return eventOrigins.get(value);
    if(value===global())return origin==='null'?opaqueOriginKey(value):origin;
    if(!value||typeof value!=='object')return;
    const accessible=windowOrigin?.(value);
    if(accessible)return accessible;
    const element=unwrap?.(value);
    if(element?.nodeType===1&&activationLink(element,false)){
      const url=hyperlinkURL(element);
      if(url)return parsed(url.origin);
      return;
    }
    // Native URL brand check rejects plain objects, proxies and Location.
    try{return parsed(urlOrigin.call(value));}catch{}
  }
  class Origin {
    constructor(){slots.set(this,Symbol());}
    static from(value){
      const key=extract(value);
      if(!key)throw typeError('The value has no extractable origin');
      const result=Object.create(Origin.prototype);
      slots.set(result,key);
      return result;
    }
    get opaque(){return typeof lookup(this)!=='string';}
    isSameOrigin(other){return lookup(this)===lookup(other);}
    isSameSite(other){return sameSite(lookup(this),lookup(other));}
  }
  Object.defineProperty(Origin,'from',{enumerable:true});
  for(const key of ['opaque','isSameOrigin','isSameSite'])
    Object.defineProperty(Origin.prototype,key,{enumerable:true});
  Object.defineProperty(Origin.prototype,Symbol.toStringTag,{value:'Origin',configurable:true});
  return Origin;
}
