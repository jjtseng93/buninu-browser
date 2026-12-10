import {encodingString} from './encoding-string.js';
import {markNative} from './native-functions.js';
import {uncloneableFacade} from './uncloneable.js';
import {keyboardCodes} from './keyboard-codes.js';

const keyboards=new WeakMap(),navigators=new WeakMap(),maps=new WeakMap(),iterators=new WeakMap();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
const policyOrigin=value=>{try{return new URL(value).origin;}catch{return null;}};

// keyboard-map's default allowlist is self; every embedding boundary must
// delegate the feature. Read engine-owned frame handles, never author-replaced
// window.parent, navigator or frameElement accessors.
export function keyboardLayoutAllowed(frame) {
  const seen=new Set();
  const headerAllows=(owner,origin)=>{
    const header=owner?.permissionsPolicy?.()??'';
    const match=header.match(/(?:^|,)\s*keyboard-map\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/);
    if(!match||match[1]==='*')return true;
    const values=match[1].slice(1,-1).match(/"[^"\\]*"|[^\s]+/g)??[];
    return values.some(value=>value==='self'&&origin!=='null'&&origin===owner.origin()
      ||value.startsWith('"')&&policyOrigin(value.slice(1,-1))===origin&&origin!=='null');
  };
  if(frame&&!headerAllows(frame,frame.origin()))return false;
  while(frame?.parent?.()) {
    if(seen.has(frame))return false;seen.add(frame);
    const parent=frame.parent(),element=frame.container?.(),origin=frame.origin();
    if(!headerAllows(parent,origin))return false;
    const same=origin!=='null'&&origin===parent.origin();
    const directive=element?.getAttribute('allow')?.split(';').map(x=>x.trim().split(/\s+/))
      .find(parts=>parts[0]==='keyboard-map');
    if(!directive){if(!same)return false;}
    else {
      const values=directive.length===1?["'src'"]:directive.slice(1);
      let src=parent.origin();
      try {if(!element.hasAttribute('srcdoc'))src=new URL(element.getAttribute('src')||'about:blank',parent.url()).origin;}catch{}
      if(src==='null'&&(!element.getAttribute('src')||element.getAttribute('src')==='about:blank'))src=parent.origin();
      if(values.includes("'none'")||!values.some(value=>value==='*'||value==="'self'"&&same||value==="'src'"&&origin===src||origin!=='null'&&policyOrigin(value)===origin))return false;
    }
    frame=parent;
  }
  return true;
}

// The headless shell has no native layout source or OS shortcut handler. Its
// layout is empty and CDP input already reaches the page. Embedders may supply
// real layout data and observe lock registrations without adding native code
// to this Web IDL implementation.
export function createKeyboard({queueTask,isAlive=()=>true,isTopLevel=()=>true,
  layoutAllowed=()=>true,readLayout=()=>[],lockChanged=()=>{}}) {
  let intrinsics,disposed=false,pendingLayout=null,pendingLock=null,reserved=null;
  const getters=[],lockRequests=new Set();
  const error=(name,message)=>name==='TypeError'?new intrinsics.TypeError(message):new intrinsics.DOMException(message,name);
  const string=value=>encodingString(value,error);
  const check=(table,self)=>{const value=table.get(self);if(!value)throw error('TypeError','Illegal invocation');return value;};
  const active=()=>!disposed&&isAlive();
  const checkActive=fail=>{if(!active())throw fail('InvalidStateError','Current frame is detached.');};
  const pageObject=values=>Object.assign(Object.create(intrinsics.ObjectPrototype),values);
  const pageArray=values=>Object.setPrototypeOf(values,intrinsics.ArrayPrototype);
  function deferred() {
    let resolve,reject;
    const promise=new intrinsics.Promise((yes,no)=>{resolve=yes;reject=no;});
    return {promise,resolve,reject};
  }
  function sequence(value) {
    if(value===undefined)return [];
    if(!object(value))throw error('TypeError','The provided value cannot be converted to a sequence.');
    const method=value[Symbol.iterator];
    if(typeof method!=='function')throw error('TypeError','The provided value cannot be converted to a sequence.');
    const iterator=Reflect.apply(method,value,[]);
    if(!object(iterator))throw error('TypeError','Iterator must return an object');
    const next=iterator.next;
    if(typeof next!=='function')throw error('TypeError','Iterator next must be callable');
    const values=[];
    while(true) {
      const step=Reflect.apply(next,iterator,[]);
      if(!object(step))throw error('TypeError','Iterator result must be an object');
      if(step.done)return values;
      const value=step.value;
      try {values.push(string(value));}
      catch(e) {
        // An abrupt element conversion closes the iterator, while preserving
        // the original author exception even if return() also throws.
        try {const close=iterator.return;if(typeof close==='function')Reflect.apply(close,iterator,[]);}catch{}
        throw e;
      }
    }
  }
  const state={
    rejected(e){const p=deferred();p.reject(e);return p.promise;},
    layout(fail) {
      checkActive(fail);
      if(pendingLayout)return pendingLayout.promise;
      const request=pendingLayout=deferred();
      queueTask(()=>{
        if(pendingLayout!==request)return;
        pendingLayout=null;
        try {
          checkActive(fail);
          if(!layoutAllowed())throw fail('SecurityError','getLayoutMap() must be called from a top-level browsing context or allowed by the permission policy.');
          const value=uncloneableFacade(Object.create(KeyboardLayoutMap.prototype));
          maps.set(value,{data:new Map(readLayout()),owner:state});
          request.resolve(value);
        }catch(e){request.reject(e);}
      });
      return request.promise;
    },
    lock(codes,fail) {
      checkActive(fail);
      if(!isTopLevel())throw fail('InvalidStateError','lock() must be called from a primary top-level browsing context.');
      const request=deferred();pendingLock=request;lockRequests.add(request);
      queueTask(()=>{
        if(!lockRequests.delete(request))return;
        if(pendingLock!==request){request.reject(fail('AbortError','This request has been superseded by a subsequent lock() method call.'));return;}
        pendingLock=null;
        try {
          checkActive(fail);
          if(codes.some(code=>!keyboardCodes.has(code))) {
            reserved=null;lockChanged(null);
            throw fail('InvalidAccessError','No valid key codes passed into lock().');
          }
          reserved=new Set(codes);lockChanged(new Set(reserved));request.resolve();
        }catch(e){request.reject(e);}
      });
      return request.promise;
    },
    unlock() {
      if(!active()||!isTopLevel())return;
      // Serialize unlock after preceding lock requests. Unlock does not
      // supersede or reject a lock promise already returned to the page.
      queueTask(()=>{reserved=null;lockChanged(null);});
    },
    iterator(data,kind) {
      const value=uncloneableFacade(Object.create(iteratorPrototype));
      iterators.set(value,{entries:[...data],index:0,kind,owner:state});return value;
    },
    result(record) {
      const pair=record.entries[record.index++];
      return pageObject({value:pair?(record.kind==='keys'?pair[0]:record.kind==='values'?pair[1]:pageArray([...pair])):undefined,done:!pair});
    },
  };
  function Keyboard(){throw error('TypeError','Illegal constructor');}
  function KeyboardLayoutMap(){throw error('TypeError','Illegal constructor');}
  const members={
    getLayoutMap() {
      const owner=keyboards.get(this);
      try {if(!owner)throw error('TypeError','Illegal invocation');return owner.layout(error);}
      catch(e){return(owner??state).rejected(e);}
    },
    lock(keyCodes=undefined) {
      const owner=keyboards.get(this);
      try {if(!owner)throw error('TypeError','Illegal invocation');return owner.lock(sequence(keyCodes),error);}
      catch(e){return(owner??state).rejected(e);}
    },
    unlock(){check(keyboards,this).unlock();},
  };
  const mapMembers={
    get size(){return check(maps,this).data.size;},
    entries(){const own=check(maps,this);return own.owner.iterator(own.data,'entries');},
    forEach(callback) {
      const own=check(maps,this);
      if(typeof callback!=='function')throw error('TypeError','The callback must be a function');
      for(const [key,value]of own.data)Reflect.apply(callback,arguments[1],[value,key,this]);
    },
    get(key){const own=check(maps,this);if(!arguments.length)throw error('TypeError','Not enough arguments');return own.data.get(string(key));},
    has(key){const own=check(maps,this);if(!arguments.length)throw error('TypeError','Not enough arguments');return own.data.has(string(key));},
    keys(){const own=check(maps,this);return own.owner.iterator(own.data,'keys');},
    values(){const own=check(maps,this);return own.owner.iterator(own.data,'values');},
  };
  const iteratorPrototype={next(){const own=check(iterators,this);return own.owner.result(own);}};
  Object.defineProperty(iteratorPrototype,Symbol.toStringTag,{value:'KeyboardLayoutMap Iterator',configurable:true});
  for(const [C,source]of [[Keyboard,members],[KeyboardLayoutMap,mapMembers]]) {
    // Web IDL places constructor after the declared members.
    delete C.prototype.constructor;
    Object.defineProperties(C.prototype,Object.getOwnPropertyDescriptors(source));
    Object.defineProperty(C.prototype,'constructor',{value:C,writable:true,configurable:true});
    Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});
    Object.defineProperty(C,'prototype',{writable:false});
  }
  Object.defineProperty(KeyboardLayoutMap.prototype,Symbol.iterator,{value:mapMembers.entries,writable:true,configurable:true});
  const keyboard=uncloneableFacade(Object.create(Keyboard.prototype));keyboards.set(keyboard,state);
  return {
    interfaces:{Keyboard,KeyboardLayoutMap},
    attachNavigator(navigator) {
      navigators.set(navigator,keyboard);
      const get=Object.getOwnPropertyDescriptor({get keyboard(){return check(navigators,this);}},'keyboard').get;
      Object.defineProperty(Object.getPrototypeOf(navigator),'keyboard',{get,enumerable:true,configurable:true});getters.push(get);
    },
    initialize(page) {
      intrinsics={TypeError:page.TypeError,DOMException:page.DOMException,Promise:page.Promise,
        ObjectPrototype:page.Object.prototype,ArrayPrototype:page.Array.prototype};
      for(const C of [Keyboard,KeyboardLayoutMap]) {
        Object.setPrototypeOf(C,page.Function.prototype);Object.setPrototypeOf(C.prototype,page.Object.prototype);markNative(C,C.name);
      }
      Object.setPrototypeOf(iteratorPrototype,Object.getPrototypeOf(new page.Map().entries()));
      for(const prototype of [Keyboard.prototype,KeyboardLayoutMap.prototype,iteratorPrototype])for(const key of Reflect.ownKeys(prototype)) {
        const d=Object.getOwnPropertyDescriptor(prototype,key);
        for(const fn of [d.get,d.value])if(typeof fn==='function'){Object.setPrototypeOf(fn,page.Function.prototype);markNative(fn,fn.name);}
      }
      for(const get of getters){Object.setPrototypeOf(get,page.Function.prototype);markNative(get,'get keyboard');}
    },
    dispose() {
      if(disposed)return;
      disposed=true;reserved=null;lockChanged(null);
      if(pendingLayout){pendingLayout.reject(error('InvalidStateError','Current frame is detached.'));pendingLayout=null;}
      for(const request of lockRequests)request.reject(error('InvalidStateError','Current frame is detached.'));
      lockRequests.clear();pendingLock=null;
    },
  };
}
