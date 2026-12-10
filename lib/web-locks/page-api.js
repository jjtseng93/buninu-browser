import {encodingString} from '../renderer/encoding-string.js';
import {creationRealmOf} from '../renderer/callback-realm.js';
import {markNative} from '../renderer/native-functions.js';

const managers=new WeakMap(), locks=new WeakMap(), navigators=new WeakMap(), realms=new WeakMap();
const nativeThen=Promise.prototype.then, nativeResolve=Promise.resolve.bind(Promise);
const apply=Reflect.apply;
const aborted=Object.getOwnPropertyDescriptor(AbortSignal.prototype,'aborted').get;
const reason=Object.getOwnPropertyDescriptor(AbortSignal.prototype,'reason').get;
const follow=AbortSignal.any.bind(AbortSignal);
const add=EventTarget.prototype.addEventListener, remove=EventTarget.prototype.removeEventListener;
const then=(promise,fulfilled,rejected)=>apply(nativeThen,promise,[fulfilled,rejected]);

export function createWebLocks({origin,createScope,isAlive=()=>true,queueTask}) {
  let intrinsics,scope=null,disposed=false,next=0;
  const pending=new Map(),navigatorGetters=[];
  const error=(name,message)=>name==='TypeError' ? new intrinsics.TypeError(message) : new intrinsics.DOMException(message,name);
  const string=value=>encodingString(value,error);
  const alive=()=>!disposed && isAlive();
  const snapshot=value=>{
    const record=values=>Object.assign(Object.create(intrinsics.ObjectPrototype),values);
    const list=values=>Object.setPrototypeOf(values.map(record),intrinsics.ArrayPrototype);
    return record({held:list(value.held),pending:list(value.pending)});
  };
  function rpc(payload) {
    scope ??= createScope?.({origin:origin(),storage:'locks'});
    if (!scope) return Promise.reject(error('UnknownError','Web Locks transport unavailable'));
    scope.setReceiver(receive);
    return scope.rpc(payload);
  }
  function settle(record,failed,value) {
    if (!pending.delete(record.id)) return;
    record.unwatch?.();
    if (failed) record.reject(value);else record.resolve(value);
  }
  function release(record,failed,value) {
    if (!pending.has(record.id)) return;
    then(rpc({action:'release',request:record.id}),()=>settle(record,failed,value),e=>settle(record,true,record.error(e.name,e.message)));
  }
  function receive(event) {
    // Acknowledge transport receipt immediately. The callback's returned
    // promise controls the lock lifetime, never the IPC acknowledgement.
    queueTask(()=>{
      const record=pending.get(event.request);
      if (!record || !alive()) return;
      if (event.type==='stolen') {
        settle(record,true,record.error('AbortError','The lock was stolen'));
        return;
      }
      if (event.type!=='grant' || record.started) return;
      record.started=true;record.unwatch?.();
      const maker=realms.get(creationRealmOf(record.callback)?.ObjectPrototype) ?? record.maker;
      const lock=event.available ? maker.lock(event.name,event.mode) : null;
      try {
        const value=apply(record.callback,undefined,[lock]);
        then(nativeResolve(value),result=>release(record,false,result),e=>release(record,true,e));
      } catch (e) {release(record,true,e);}
    });
  }
  function checkActive(fail) {
    if (!alive()) throw fail('InvalidStateError','The document or worker is no longer active');
    if (origin()==='null') throw fail('SecurityError','Opaque origins cannot access Web Locks');
  }
  const state={
    promise(executor){return new intrinsics.Promise(executor);},
    request(args,fail,maker) {
      return state.promise((resolve,reject)=>{
        let record;
        try {
          checkActive(fail);
          const {name,mode,ifAvailable,steal,signal,callback}=args;
          if (name.startsWith('-') || steal && (ifAvailable || mode==='shared') || signal && (ifAvailable || steal))
            throw fail('NotSupportedError','Unsupported lock options or reserved name');
          if (signal && apply(aborted,signal,[])) {reject(apply(reason,signal,[]));return;}
          const id=++next;record={id,callback,resolve,reject,started:false,error:fail,maker};
          pending.set(id,record);
          if (signal) {
            // A private dependent signal follows the abort algorithm even if
            // an author listener stops propagation or dispatches a fake event.
            const watcher=follow([signal]);
            const abort=()=>{
              if (record.started || !pending.has(id)) return;
              settle(record,true,apply(reason,watcher,[]));
              then(rpc({action:'abort',request:id}),()=>{},()=>{});
            };
            apply(add,watcher,['abort',abort]);
            record.unwatch=()=>apply(remove,watcher,['abort',abort]);
          }
          then(rpc({action:'request',request:id,name,mode,ifAvailable,steal}),()=>{},e=>settle(record,true,fail(e.name,e.message)));
        } catch (e) {if (record) settle(record,true,e);else reject(e);}
      });
    },
    query(fail) {
      return state.promise((resolve,reject)=>{
        try {checkActive(fail);then(rpc({action:'query'}),value=>resolve(snapshot(value)),e=>reject(fail(e.name,e.message)));}
        catch(e){reject(e);}
      });
    },
    lock(name,mode){const value=Object.create(Lock.prototype);locks.set(value,{name,mode});return value;},
  };
  function LockManager(){throw error('TypeError','Illegal constructor');}
  function Lock(){throw error('TypeError','Illegal constructor');}
  const member={
    request(name,options) {
      const receiver=managers.get(this),owner=receiver??state;
      try {
        if (!receiver) throw error('TypeError','Illegal invocation');
        if (arguments.length<2) throw error('TypeError','Not enough arguments');
        name=string(name);
        let callback,mode='exclusive',ifAvailable=false,steal=false,signal;
        if (arguments.length<3) callback=options;
        else {
          if (options!=null && typeof options!=='object' && typeof options!=='function')
            throw error('TypeError','Lock options must be a dictionary');
          ifAvailable=Boolean(options?.ifAvailable);
          const modeValue=options?.mode;
          if (modeValue!==undefined) {mode=string(modeValue);if (!['exclusive','shared'].includes(mode)) throw error('TypeError','Invalid lock mode');}
          signal=options?.signal;
          if (signal!==undefined) {try {apply(aborted,signal,[]);}catch {throw error('TypeError','Expected an AbortSignal');}}
          steal=Boolean(options?.steal);callback=arguments[2];
        }
        if (typeof callback!=='function') throw error('TypeError','Expected a callback');
        return receiver.request({name,mode,ifAvailable,steal,signal,callback},error,state);
      } catch(e) {return owner.promise((_,reject)=>reject(e));}
    },
    query() {
      const receiver=managers.get(this);
      if (!receiver) return state.promise((_,reject)=>reject(error('TypeError','Illegal invocation')));
      return receiver.query(error);
    },
  };
  for (const [name,value] of Object.entries(member)) Object.defineProperty(LockManager.prototype,name,{value,writable:true,enumerable:true,configurable:true});
  for (const key of ['name','mode']) {
    const getter=Object.getOwnPropertyDescriptor({get [key](){
      const value=locks.get(this);if (!value) throw error('TypeError','Illegal invocation');return value[key];
    }},key).get;
    Object.defineProperty(Lock.prototype,key,{get:getter,enumerable:true,configurable:true});
  }
  for (const C of [LockManager,Lock]) {
    Object.defineProperty(C,'prototype',{writable:false});
    Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});
  }
  const manager=Object.create(LockManager.prototype);managers.set(manager,state);
  return {
    interfaces:{LockManager,Lock},
    attachNavigator(navigator) {
      navigators.set(navigator,manager);
      const get=Object.getOwnPropertyDescriptor({get locks(){
        const value=navigators.get(this);if (!value) throw error('TypeError','Illegal invocation');return value;
      }},'locks').get;
      Object.defineProperty(Object.getPrototypeOf(navigator),'locks',{get,enumerable:true,configurable:true});
      navigatorGetters.push(get);
    },
    initialize(page) {
      intrinsics={Promise:page.Promise,TypeError:page.TypeError,DOMException:page.DOMException,
        ObjectPrototype:page.Object.prototype,ArrayPrototype:page.Array.prototype};
      realms.set(intrinsics.ObjectPrototype,state);
      for (const get of navigatorGetters) {Object.setPrototypeOf(get,page.Function.prototype);markNative(get,'get locks');}
      for (const C of [LockManager,Lock]) {
        Object.setPrototypeOf(C,page.Function.prototype);Object.setPrototypeOf(C.prototype,page.Object.prototype);
        markNative(C,C.name);
        for (const key of Reflect.ownKeys(C.prototype)) {
          const d=Object.getOwnPropertyDescriptor(C.prototype,key);
          for (const fn of [d.get,d.value]) if (typeof fn==='function') {Object.setPrototypeOf(fn,page.Function.prototype);markNative(fn,fn.name);}
        }
      }
    },
    dispose() {
      if (disposed) return;
      disposed=true;
      for (const record of pending.values()) {record.unwatch?.();}
      pending.clear();scope?.dispose();
    },
  };
}
