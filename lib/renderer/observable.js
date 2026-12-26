import {types} from 'node:util';
import {markNative} from './native-functions.js';
import {uncloneableFacade} from './uncloneable.js';
import {newAbortController,controllerSignal,abortController,signalAborted,signalReason,
  isAbortSignal,addAbortAlgorithm} from './abort-signal-state.js';

// A source has at most one live producer. An AbortSignal belongs to each
// consumer independently, while the Subscriber's signal tracks the producer.
const sources=new WeakMap(),subscribers=new WeakMap();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
const then=Promise.prototype.then;

export function createObservable({targets,abortSignals,report,active}) {
  let intrinsics;
  const fail=message=>{throw new intrinsics.TypeError(message);};
  const requireSource=value=>sources.get(value)??fail('Illegal invocation');
  const requireSubscriber=value=>subscribers.get(value)??fail('Illegal invocation');
  const abortError=()=>new intrinsics.DOMException('The operation was aborted.','AbortError');
  function callback(fn) {
    if(typeof fn!=='function')fail('Expected a callback');
    return fn;
  }
  function dictionary(value) {
    if(value!=null&&!object(value))fail('Expected an object');
    return value;
  }
  function optionsSignal(options) {
    const signal=dictionary(options)?.signal;
    if(signal!==undefined&&!isAbortSignal(signal))fail('Expected an AbortSignal');
    return signal;
  }
  function callbacks(value,inspector=false) {
    if(typeof value==='function')return {next:value};
    const out=Object.create(null);
    if(dictionary(value)!=null){
      for(const key of inspector?['abort','complete','error','next','subscribe']:['complete','error','next']){
        const member=value[key];
        if(member!==undefined)out[key]=callback(member);
      }
    }
    return out;
  }
  function notify(fn,...args) {
    if(!active())return;
    try{fn(...args);}catch(error){report(error);}
  }
  function close(state,reason) {
    if(!state.active)return;
    state.active=false;
    state.source.current=null;
    for(const observer of state.observers)observer.unlink?.();
    abortController(state.controller,reason===undefined?abortError():reason);
    // Teardowns run in reverse order. A new teardown added here runs at once.
    while(state.teardowns.length)notify(state.teardowns.pop());
  }
  function teardown(state,fn) {
    if(state.active)state.teardowns.push(fn);
    else notify(fn);
  }
  function send(state,kind,value) {
    if(!active())return;
    const error=kind==='error';
    if(!state.active){
      if(error)report(value);
      return;
    }
    const terminal=kind!=='next';
    if(terminal)close(state,error?value:undefined);
    const snapshot=state.observers.slice();
    if(terminal)state.observers.length=0;
    for(const {callbacks} of snapshot){
      const fn=callbacks[kind];
      if(fn){
        if(kind==='complete')notify(fn);
        else notify(fn,value);
      }else if(error)report(value);
    }
  }
  const next=(state,value)=>send(state,'next',value);
  const reject=(state,reason)=>send(state,'error',reason);
  const complete=state=>send(state,'complete');

  function subscribe(observable,observer,signal) {
    const source=requireSource(observable);
    if(!active()||!source.active())return;
    const first=!source.current;
    if(first){
      const controller=newAbortController();
      const state={source,controller,signal:abortSignals.expose(controllerSignal(controller)),active:true,
        observers:[],teardowns:[]};
      source.current=state;
    }
    const state=source.current;
    if(signal&&signalAborted(signal)){
      if(!first)return;
      close(state,signalReason(signal));
    }else{
      const entry={callbacks:observer,unlink:null};
      state.observers.push(entry);
      if(signal)entry.unlink=addAbortAlgorithm(signal,()=>{
        const i=state.observers.indexOf(entry);
        if(i<0)return;
        state.observers.splice(i,1);
        if(!state.observers.length)close(state,signalReason(signal));
      });
    }
    if(first){
      const run=source.run;
      try{run(state);}catch(error){reject(state,error);}
    }
  }
  function make(run,prototype=Observable.prototype) {
    const source=uncloneableFacade(Object.create(prototype));
    sources.set(source,{run,active,current:null});
    return source;
  }
  class Subscriber {
    constructor(){fail('Illegal constructor');}
    get active(){return requireSubscriber(this).active;}
    get signal(){return requireSubscriber(this).signal;}
    next(value){
      if(!arguments.length)fail('A value is required');
      next(requireSubscriber(this),value);
    }
    error(value){
      if(!arguments.length)fail('An error is required');
      reject(requireSubscriber(this),value);
    }
    complete(){complete(requireSubscriber(this));}
    addTeardown(fn){teardown(requireSubscriber(this),callback(fn));}
  }

  const Observable=new Proxy(function Observable(subscribeCallback){
    fail("Constructor Observable requires 'new'");
  },{
    construct(target,[fn],newTarget){
      callback(fn);
      const proto=newTarget.prototype;
      return make(state=>{
        const subscriber=uncloneableFacade(Object.create(Subscriber.prototype));
        subscribers.set(subscriber,state);
        fn(subscriber);
      },object(proto)?proto:target.prototype);
    }
  });
  const methods={
    subscribe(observer={},options={}){
      requireSource(this);
      subscribe(this,callbacks(observer),optionsSignal(options));
    },
  };


  const prototype=targets.EventTarget.prototype;
  const add=prototype.addEventListener;
  const whenMethods={
    when(type,options={}){
      targets.checkTarget(this);
      if(!arguments.length||typeof type==='symbol')fail('Expected an event type');
      const name=String(type),capture=!!dictionary(options)?.capture,option=options?.passive;
      const passive=option===undefined?undefined:!!option;
      return make(state=>{
        if(state.active)Reflect.apply(add,this,[name,value=>next(state,value),{capture,passive,signal:state.signal}]);
      });
    }
  };
  function members(target,template){
    for(const key of Reflect.ownKeys(template)){
      if(key==='constructor'||key===Symbol.toStringTag)continue;
      const desc=Object.getOwnPropertyDescriptor(template,key);
      for(const fn of [desc.get,desc.set,desc.value]){
        if(typeof fn!=='function')continue;
        Object.setPrototypeOf(fn,intrinsics.Function.prototype);
        markNative(fn,fn.name);
      }
      Object.defineProperty(target,key,{...desc,enumerable:true});
    }
  }
  return {
    interfaces:{Observable,Subscriber},
    initialize(page){
      const {TypeError,RangeError,Array,Promise,DOMException,Function}=page;
      intrinsics={TypeError,RangeError,Array,Promise,DOMException,Function};
      for(const C of [Observable,Subscriber]){
        Object.setPrototypeOf(C,Function.prototype);
        Object.setPrototypeOf(C.prototype,page.Object.prototype);
        Object.defineProperty(C,'prototype',{writable:false});
        Object.defineProperty(C.prototype,'constructor',{value:C,writable:true,configurable:true});
        Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});
        markNative(C,C.name);
      }
      members(Subscriber.prototype,Subscriber.prototype);
      members(Observable.prototype,methods);
      members(prototype,whenMethods);
    }
  };
}
