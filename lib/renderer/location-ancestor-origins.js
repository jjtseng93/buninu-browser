import {markNative} from './native-functions.js';

const locations = new WeakMap();
const restricted = new WeakSet();

// A cross-origin Window exposes a write-only Location. Its brand remains
// recognizable to borrowed Location accessors, which must still deny reads.
export function restrictedLocation(deny,navigate,readHref=null){
  const replace=url=>navigate(url,true);
  markNative(replace);
  const location=Object.create(null);
  Object.defineProperties(location,{
    href:{set:value=>navigate(value,false),configurable:true},
    replace:{value:replace,configurable:true},
  });
  const proxy=new Proxy(location,{
    get(target,key){
      if(key==='replace')return replace;
      if(key==='href'&&readHref)return readHref();
      if(key==='then'||key===Symbol.toStringTag||key===Symbol.hasInstance||key===Symbol.isConcatSpreadable)return undefined;
      return deny();
    },
    set(target,key,value){
      if(key!=='href')return deny();
      navigate(value,false);return true;
    },
    defineProperty:deny,deleteProperty:deny,setPrototypeOf:deny,preventExtensions:deny,
  });
  restricted.add(proxy);
  return proxy;
}

// This snapshot belongs to the document, in nearest-parent-first order.
// Frame handles provide authoritative origins, including inherited and opaque
// origins, independently of page-overwritten parent/top/location properties.
export function installAncestorOrigins(location, page, frame, createList, active) {
  const origins = [];
  for (let ancestor = frame?.parent(); ancestor; ancestor = ancestor.parent())
    origins.push(ancestor.origin());
  const record = {list:createList(origins, {sort:false}), empty:createList([]), active};
  locations.set(location, record);
  const PageTypeError = page.TypeError,PageDOMException=page.DOMException;
  const get = Object.getOwnPropertyDescriptor({get ancestorOrigins() {
    const state = locations.get(this);
    if(restricted.has(this))throw new PageDOMException('Blocked access to a cross-origin Location','SecurityError');
    if (!state) throw new PageTypeError('Illegal invocation');
    return state.active() ? state.list : state.empty;
  }}, 'ancestorOrigins').get;
  Object.setPrototypeOf(get, page.Function.prototype);
  markNative(get);
  Object.defineProperty(location, 'ancestorOrigins', {get, enumerable:true});
}
