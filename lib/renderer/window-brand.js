// Only engine-created globals and Window facades carry this Web IDL brand.
// Author proxies around them remain ordinary objects for interface conversion.
const windows = new WeakMap();
const proxies = new WeakMap();

export function registerFrameWindow(proxy,current){
  windows.set(proxy,proxy);
  proxies.set(proxy,current);
  return proxy;
}

// Resolve again when a borrowed operation is invoked, even if the calling
// script has not read a property on the WindowProxy since the last navigation.
export function activeWindow(value){return proxies.get(value)?.()??value}

export function registerWindow(value,target=value) {
  windows.set(value,target);
  return value;
}

export function isWindow(value) {
  return windows.has(value);
}

// Resolve only aliases created by the engine, such as the indexed frames view.
// An author's Proxy does not acquire the underlying Window's Web IDL brand.
export function windowTarget(value) {return windows.get(activeWindow(value));}
