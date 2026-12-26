import {types} from 'node:util';
import {markNative} from './native-functions.js';
import {uncloneableFacade} from './uncloneable.js';
import {newAbortController,controllerSignal,abortController,signalAborted,signalReason,
  isAbortSignal,addAbortAlgorithm,followAbortSignals} from './abort-signal-state.js';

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
    try{abortController(state.controller,reason===undefined?abortError():reason);}
    finally{
      // Teardowns run in reverse order. A new teardown added here runs at once.
      while(state.teardowns.length)notify(state.teardowns.pop());
    }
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
    // The common single-listener path never needs a snapshot allocation.
    if(!terminal&&state.observers.length===1){
      const fn=state.observers[0].callbacks.next;
      if(fn)notify(fn,value);
      return;
    }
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
  function iteratorMethod(value,key) {
    const method=value[key];
    if(method!=null&&typeof method!=='function')fail('Iterator method must be a function');
    return method;
  }
  function iterated(state,input,key) {
    if(!state.active)return;
    const async=key===Symbol.asyncIterator;
    // Re-read the method for each subscription. Merely converting an
    // iterable must not obtain its iterator or advance it.
    let method=iteratorMethod(input,key);
    const fallback=async&&!method;
    if(fallback)method=iteratorMethod(input,Symbol.iterator);
    if(!method)fail('Expected an iterator method');
    const iterator=Reflect.apply(method,input,[]);
    if(!object(iterator))fail('Iterator must return an Object');
    let step;
    try{step=iterator.next;}
    catch(error){
      if(!async)throw error;
      queueMicrotask(()=>reject(state,error));
      return;
    }
    if(!state.active)return;
    let finished=false;
    const unlink=addAbortAlgorithm(state.signal,()=>{
      if(finished)return;
      const check=value=>{if(!object(value))fail('Iterator return() must return an Object');};
      if(async){
        // An async close is an independent operation. Its failure is
        // reported as a rejected promise in the producer's global.
        new intrinsics.Promise((resolve,rejectClose)=>{
          const close=iteratorMethod(iterator,'return');
          if(!close){resolve();return;}
          const result=Reflect.apply(close,iterator,[signalReason(state.signal)]);
          Reflect.apply(then,Promise.resolve(result),[record=>{
            try{check(record);resolve();}catch(error){rejectClose(error);}
          },rejectClose]);
        });
      }else{
        const close=iteratorMethod(iterator,'return');
        if(close)check(Reflect.apply(close,iterator,[]));
      }
    });
    const finish=(error,failed)=>{
      finished=true;
      unlink();
      if(failed)reject(state,error);
      else complete(state);
    };
    const read=record=>{
      if(!object(record))fail('Iterator next() must return an Object');
      if(record.done){finish();return;}
      next(state,record.value);
    };
    function request(){
      if(typeof step!=='function')fail('Iterator next() must be a function');
      return Reflect.apply(step,iterator,[]);
    }
    if(!async){
      try{while(state.active&&!finished)read(request());}
      catch(error){finish(error,true);}
      return;
    }
    async function pull(){
      try{while(state.active&&!finished){
        let promise;
        try{promise=request();}
        catch(error){await undefined;throw error;}
        if(fallback){
          if(!object(promise))fail('Iterator next() must return an Object');
          const done=!!promise.done,value=await promise.value;
          read({done,value});
        }else read(await promise);
      }}catch(error){finish(error,true);}
    }
    pull();
  }
  function convert(value) {
    if(!object(value))fail('Expected an Observable, iterable or Promise');
    if(sources.has(value))return value;
    for(const key of [Symbol.asyncIterator,Symbol.iterator]){
      if(iteratorMethod(value,key))return make(state=>iterated(state,value,key));
    }
    if(!types.isPromise(value))fail('Expected an Observable, iterable or Promise');
    return make(state=>{
      Reflect.apply(then,value,[
        item=>{next(state,item);complete(state);},reason=>reject(state,reason)
      ]);
    });
  }
  function operator(source,setup) {
    requireSource(source);
    return make(state=>setup(state,(observer={},input=source,signal=state.signal)=>{
      subscribe(input,{
        next:observer.next??(value=>next(state,value)),
        error:observer.error??(error=>reject(state,error)),
        complete:observer.complete??(()=>complete(state))
      },signal);
    }));
  }
  function project(source,fn,filter) {
    callback(fn);
    return operator(source,(state,listen)=>{
      let index=0;
      listen({next(value){
        let result;
        try{result=fn(value,index++);}catch(error){reject(state,error);return;}
        if(!filter||result)next(state,filter?value:result);
      }});
    });
  }
  function limit(source,amount,take) {
    if(typeof amount==='bigint'||typeof amount==='symbol')fail('Expected an unsigned integer');
    const n=+amount,count=Number.isFinite(n)?Number(BigInt.asUintN(64,BigInt(Math.trunc(n)))):0;
    return operator(source,(state,listen)=>{
      if(take&&!count){complete(state);return;}
      let remaining=count;
      listen({next(value){
        if(!take){if(remaining)remaining--;else next(state,value);}
        else if(remaining){
          remaining--;
          next(state,value);
          if(!remaining)complete(state);
        }
      }});
    });
  }

  function flatten(source,fn,switching) {
    callback(fn);
    return operator(source,(state,listen)=>{
      const queue=[];
      let index=0,head=0,done=false,inner=null,draining=false;
      function drain(){
        if(draining||!state.active)return;
        draining=true;
        try{
          while(!inner&&head<queue.length&&state.active){
            const value=queue[head];
            queue[head++]=undefined;
            if(head===queue.length){queue.length=head=0;}
            let input;
            try{input=convert(fn(value,index++));}
            catch(error){reject(state,error);return;}
            if(!state.active)return;
            const controller=newAbortController();
            const unlink=addAbortAlgorithm(state.signal,()=>abortController(controller,signalReason(state.signal)));
            inner={controller,unlink};
            listen({complete(){
              unlink();
              inner=null;
              drain();
            }},input,controllerSignal(controller));
          }
          if(!inner&&done)complete(state);
        }finally{draining=false;}
      }
      listen({
        next(value){
          if(switching&&inner){
            const old=inner;
            inner=null;
            old.unlink();
            abortController(old.controller,abortError());
          }
          queue.push(value);
          drain();
        },
        complete(){done=true;drain();}
      });
    });
  }

  // Promise operators own a private subscription. Early answers close it
  // synchronously, before queuing fulfillment reactions on the caller's Promise.
  function consume(source,kind,options,fn,seed,hasSeed=false) {
    return new intrinsics.Promise((resolve,failPromise)=>{
      requireSource(source);
      if(!['toArray','first','last'].includes(kind))callback(fn);
      const signal=optionsSignal(options);
      if(signal&&signalAborted(signal)){failPromise(signalReason(signal));return;}
      const controller=newAbortController();
      let settled=false,index=0,acc=seed;
      const items=kind==='toArray'?[]:null;
      // forEach also has to unsubscribe on visitor exceptions. Its consumer
      // follows a dependent signal, after the original signal's own event.
      const external=signal&&kind==='forEach'?followAbortSignals([signal]):signal;
      const unlink=external?addAbortAlgorithm(external,()=>finish(signalReason(external),true)):null;
      function finish(value,error=false) {
        if(settled)return;
        settled=true;
        unlink?.();
        if(error)failPromise(value);
        abortController(controller,error?value:undefined);
        if(!error)resolve(value);
      }
      subscribe(source,{
        next(value){
          if(settled)return;
          const i=index++;
          try{
            switch(kind){
              case 'first':finish(value);break;
              case 'last':acc=value;break;
              case 'toArray':items.push(value);break;
              case 'reduce':acc=i===0&&!hasSeed?value:fn(acc,value,i);break;
              case 'forEach':fn(value,i);break;
              case 'find':if(fn(value,i))finish(value);break;
              case 'every':if(!fn(value,i))finish(false);break;
              case 'some':if(fn(value,i))finish(true);break;
            }
          }catch(error){finish(error,true);}
        },
        error:reason=>finish(reason,true),
        complete(){
          if(kind==='toArray')finish(Object.setPrototypeOf(items,intrinsics.Array.prototype));
          else if(kind==='every'||kind==='some')finish(kind==='every');
          else if(kind==='reduce'&&!index&&!hasSeed)finish(new intrinsics.TypeError('Reduce of empty Observable with no initial value'),true);
          else if((kind==='first'||kind==='last')&&!index)finish(new intrinsics.RangeError('Observable emitted no values'),true);
          else finish(acc);
        }
      },controllerSignal(controller));
    });
  }

  const methods={
    toArray(options={}){return consume(this,'toArray',options);},
    first(options={}){return consume(this,'first',options);},
    last(options={}){return consume(this,'last',options);},
    forEach(fn,options={}){return consume(this,'forEach',options,fn);},
    find(fn,options={}){return consume(this,'find',options,fn);},
    every(fn,options={}){return consume(this,'every',options,fn);},
    some(fn,options={}){return consume(this,'some',options,fn);},
    reduce(fn,seed=undefined,options={}){return consume(this,'reduce',options,fn,seed,arguments.length>=2);},
    flatMap(fn){return flatten(this,fn,false);},
    switchMap(fn){return flatten(this,fn,true);},
    inspect(inspector={}){
      const handlers=callbacks(inspector,true);
      return operator(this,(state,listen)=>{
        const start=handlers.subscribe;
        start?.();
        const remove=handlers.abort&&addAbortAlgorithm(state.signal,()=>notify(handlers.abort,signalReason(state.signal)));
        function observe(kind,value){
          if(kind!=='next')remove?.();
          const fn=handlers[kind];
          if(fn){
            try{if(kind==='complete')fn();else fn(value);}
            catch(error){remove?.();reject(state,error);return;}
          }
          send(state,kind,value);
        }
        listen({next:v=>observe('next',v),error:e=>observe('error',e),complete:()=>observe('complete')});
      });
    },
    map(fn){return project(this,fn,false);},
    filter(fn){return project(this,fn,true);},
    take(amount){if(!arguments.length)fail('An amount is required');return limit(this,amount,true);},
    drop(amount){if(!arguments.length)fail('An amount is required');return limit(this,amount,false);},
    takeUntil(value){
      const notifier=convert(value);
      return operator(this,(state,listen)=>{
        const stop=()=>complete(state);
        listen({next:stop,error:stop,complete:()=>{}},notifier);
        if(state.active)listen();
      });
    },
    catch(fn){
      callback(fn);
      return operator(this,(state,listen)=>{
        listen({error(reason){
          try{listen({},convert(fn(reason)));}catch(error){reject(state,error);}
        }});
      });
    },
    finally(fn){
      callback(fn);
      return operator(this,(state,listen)=>{
        teardown(state,fn);
        listen();
      });
    },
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
      members(Observable,{from(value){return convert(value);}});
      members(Observable.prototype,methods);
      members(prototype,whenMethods);
    }
  };
}
