import {markNative} from './native-functions.js';

const locations = new WeakMap();

// This snapshot belongs to the document, in nearest-parent-first order.
// Frame handles provide authoritative origins, including inherited and opaque
// origins, independently of page-overwritten parent/top/location properties.
export function installAncestorOrigins(location, page, frame, createList, active) {
  const origins = [];
  for (let ancestor = frame?.parent(); ancestor; ancestor = ancestor.parent())
    origins.push(ancestor.origin());
  const record = {list:createList(origins, {sort:false}), empty:createList([]), active};
  locations.set(location, record);
  const PageTypeError = page.TypeError;
  const get = Object.getOwnPropertyDescriptor({get ancestorOrigins() {
    const state = locations.get(this);
    if (!state) throw new PageTypeError('Illegal invocation');
    return state.active() ? state.list : state.empty;
  }}, 'ancestorOrigins').get;
  Object.setPrototypeOf(get, page.Function.prototype);
  markNative(get);
  Object.defineProperty(location, 'ancestorOrigins', {get, enumerable:true});
}
