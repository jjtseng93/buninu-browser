import {markNative} from './native-functions.js';

// Creation provenance cannot be recovered from author-controlled prototypes or
// constructors. Keep it private and weak, including for revoked Proxies. SES
// shares literal intrinsics: unregistered literals/functions still fall back
// to the invoking API's realm until their creation is separately instrumented.
const owners = new WeakMap();
const proxyStates = new WeakMap();
const functionTargets = new WeakMap();
const object = value => value !== null && (typeof value === 'object' || typeof value === 'function');
const NativeObject = Object;
const apply = Reflect.apply;

export function creationRealmOf(value) { return object(value) ? owners.get(value) : undefined; }

// GetFunctionRealm follows bound functions and callable Proxies, independently
// of the realm that created the wrapper or its author-mutable prototype.
export function functionRealmOf(value, typeError = message => new TypeError(message)) {
  for (let state; (state = functionTargets.get(value)); value = state.target) {
    if (state.revoked) throw typeError('Cannot perform an operation on a revoked Proxy');
  }
  return creationRealmOf(value);
}
export function registerBoundFunction(value, target) {
  functionTargets.set(value,{target,bound:true});
  return value;
}

// Source attribution follows bound functions and our WindowProxy facades.
// Stop at author-created proxies, whose apply traps can run unrelated code.
export function boundFunctionTarget(value) {
  for (let state; (state = functionTargets.get(value))?.bound;) value = state.target;
  return value;
}

export function createCallbackRealm(report,window=null) {
  const realm = {TypeError:globalThis.TypeError, report,window};
  const register = value => {
    if (object(value) && !owners.has(value)) owners.set(value, realm);
    return value;
  };
  function initialize(page, installBuiltins = false) {
    realm.TypeError = page.TypeError;
    realm.ObjectPrototype = page.Object.prototype;
    if (installBuiltins) installCreationBuiltins(page, register, realm);
  }
  function operation(callback, name, args, convert = value => value, failure = undefined) {
    const owner = creationRealmOf(callback) ?? realm;
    const error = (name, message) => new owner.TypeError(message);
    try {
      let method = callback, receiver;
      if (typeof callback !== 'function') {
        checkProxy(callback, owner);
        method = callback[name];
        receiver = callback;
      }
      if (typeof method !== 'function') throw error('TypeError', 'Callback operation is not callable');
      checkProxy(method, owner);
      return convert(apply(method, receiver, args), error);
    } catch (exception) {
      // Never replace a getter/callback/conversion exception supplied by the
      // author. Only failures detected above are constructed in this realm.
      owner.report(exception);
      return failure;
    }
  }
  return {initialize, register, operation};
}

function checkProxy(value, realm) {
  // Checking only the actual operation's receiver preserves outer Proxy traps
  // that intentionally handle a revoked target without forwarding to it.
  if (proxyStates.get(value)?.revoked) throw new realm.TypeError('Cannot perform an operation on a revoked Proxy');
}

function revoker(nativeRevoke, state) {
  // Do not close over the native {proxy, revoke} result: retaining only the
  // revoker must not retain its revoked proxy through our result record.
  return {revoke() { state.revoked = true; state.target = null; nativeRevoke(); }}.revoke;
}

function installCreationBuiltins(page, register, realm) {
  const BaseProxy = page.Proxy;
  const functionPrototype = page.Function.prototype;
  const expose = fn => { NativeObject.setPrototypeOf(fn, functionPrototype); return register(fn); };
  // Object and its literal prototype are installed together by page-object.

  function validate(target, handler) {
    if (!object(target) || !object(handler)) throw new realm.TypeError('Proxy target and handler must be objects');
  }
  // A bound constructable function has no own "prototype", like Proxy.
  const ProxyConstructor = function Proxy(target, handler) {
    throw new realm.TypeError('Proxy requires new');
  };
  const PageProxy = expose(new BaseProxy(ProxyConstructor.bind(undefined),{
    construct(_target,args){
      // Proxy allocation ignores newTarget.prototype. A construct trap also
      // avoids the ordinary function's implicit this allocation and lookup.
      const [target,handler]=args;
      validate(target,handler);
      // Only callable Proxies need a target record for GetFunctionRealm.
      const proxy=new BaseProxy(target,handler);
      if(typeof target==='function')functionTargets.set(proxy,{target});
      return register(proxy);
    },
  }));
  NativeObject.defineProperty(PageProxy, 'name', {value:'Proxy', configurable:true});
  const revocable = {revocable(target, handler) {
    validate(target, handler);
    const native = BaseProxy.revocable(target, handler), state = {revoked:false,target:typeof target==='function'?target:null};
    proxyStates.set(native.proxy, state);
    if(typeof target==='function')functionTargets.set(native.proxy,state);
    const revoke = revoker(native.revoke, state);
    return register(NativeObject.setPrototypeOf({proxy:register(native.proxy),
      revoke:markNative(expose(revoke),'')},realm.ObjectPrototype));
  }}.revocable;
  NativeObject.defineProperty(PageProxy, 'revocable', {value:expose(revocable), writable:true, configurable:true});
  page.Proxy = PageProxy;
}
