import {createCookieStore} from './cookie-store.js';
import {rememberMessageOrigin} from './origin.js';
import {serviceWorkerInterfaces} from './service-worker-api.js';

// Author-visible clients and lifetime events belong only to this worker.
// Do not pass renderer endpoints, control packets or promises to script.
export function installServiceWorkerGlobal({scope,scopeInterface,GlobalScope,targets,Event,DOMException,
  options,scriptURL,queue,ports,expose,send,origin,network}) {
  const {TypeError,Promise:LocalPromise}=scope;
  const invalid=()=>{throw new TypeError('Illegal invocation')};
  const closed=()=>new DOMException('The event is no longer active','InvalidStateError');
  const clients=new Map(),slots=new WeakMap(),lifetimes=new WeakMap(),messages=new WeakMap();
  const Client=scopeInterface('Client'),WindowClient=scopeInterface('WindowClient',Client);
  const Clients=scopeInterface('Clients');
  const clientManager=Object.create(Clients.prototype);
  function properties(proto,keys,slot){
    for(const key of keys){
      const getter=function(){return slot(this)[key]};
      Object.defineProperty(getter,'name',{value:'get '+key});
      Object.defineProperty(proto,key,{enumerable:true,configurable:true,get:getter});
    }
  }
  function method(proto,fn) {
    Object.defineProperty(proto,fn.name,{configurable:true,writable:true,enumerable:true,value:fn});
  }
  const slot=self=>slots.get(self)??invalid();
  properties(Client.prototype,['id','url','frameType','type'],slot);
  properties(WindowClient.prototype,['visibilityState','focused','ancestorOrigins'],slot);
  method(Client.prototype,function postMessage(message,transfer=undefined){
    const state=slot(this);
    if(!arguments.length)throw new TypeError('A message is required');
    state.endpoint.peer?.enqueue(ports.packMessage(message,transfer));
  });
  method(Clients.prototype,function get(id){
    if(this!==clientManager)return LocalPromise.reject(new TypeError('Illegal invocation'));
    return LocalPromise.resolve(clients.get(String(id)));
  });
  method(Clients.prototype,function matchAll(init=undefined){
    if(this!==clientManager)return LocalPromise.reject(new TypeError('Illegal invocation'));
    const type=init?.type??'window',all=!!init?.includeUncontrolled;
    const values=[...clients.values()].filter(c=>(type==='window'||type==='all')&&(all||slot(c).controlled));
    return LocalPromise.resolve(Object.freeze(Object.setPrototypeOf(values,scope.Array.prototype)));
  });
  method(Clients.prototype,function claim(){
    if(this!==clientManager)return LocalPromise.reject(new TypeError('Illegal invocation'));
    if(record.active!==worker)return LocalPromise.reject(new DOMException('The worker is not active','InvalidStateError'));
    send({event:'claim'});
    return LocalPromise.resolve();
  });
  function ExtendableEvent(type,init=undefined){
    if(!new.target || !arguments.length)throw new TypeError('An event type is required');
    const event=new Event(type,init);
    Object.setPrototypeOf(event,new.target.prototype);
    lifetimes.set(event,{dispatching:false,pending:0,failed:false});
    return event;
  }
  function ExtendableMessageEvent(type,init=undefined){
    if(!new.target || !arguments.length)throw new TypeError('An event type is required');
    const event=Reflect.construct(ExtendableEvent,[type,init],new.target);
    messages.set(event,{data:init?.data??null,lastEventId:String(init?.lastEventId??''),origin:String(init?.origin??''),
      ports:Object.freeze(Object.setPrototypeOf([...(init?.ports??[])],scope.Array.prototype)),source:init?.source??null});
    return event;
  }
  function eventInterface(Interface,Parent){
    Object.setPrototypeOf(Interface,Parent);
    Object.setPrototypeOf(Interface.prototype,Parent.prototype);
    Object.defineProperty(Interface,'prototype',{writable:false});
    Object.defineProperty(Interface.prototype,Symbol.toStringTag,{value:Interface.name,configurable:true});
    Object.defineProperty(scope,Interface.name,{value:Interface,writable:true,configurable:true});
  }
  eventInterface(ExtendableEvent,Event);
  eventInterface(ExtendableMessageEvent,ExtendableEvent);
  properties(ExtendableMessageEvent.prototype,['data','origin','source','ports','lastEventId'],self=>messages.get(self)??invalid());
  const fetches=new WeakMap();
  const fetchRecord=self=>fetches.get(self)??invalid();
  function FetchEvent(type,init){
    if(!new.target || !network.isRequest(init?.request))throw new TypeError('A Request is required');
    const event=Reflect.construct(ExtendableEvent,[type,init],new.target);
    fetches.set(event,{request:init.request,clientId:String(init.clientId??''),
      resultingClientId:String(init.resultingClientId??''),replacesClientId:String(init.replacesClientId??''),
      preloadResponse:LocalPromise.resolve(init.preloadResponse),handled:LocalPromise.resolve(init.handled)});
    return event;
  }
  eventInterface(FetchEvent,ExtendableEvent);
  properties(FetchEvent.prototype,['request','clientId','resultingClientId','replacesClientId','preloadResponse','handled'],fetchRecord);
  const stop=Event.prototype.stopImmediatePropagation;
  method(FetchEvent.prototype,function respondWith(response){
    const record=fetchRecord(this);
    if(!arguments.length)throw new TypeError('A response is required');
    if(!lifetimes.get(this).dispatching||record.response)throw closed();
    stop.call(this);
    record.response=Promise.resolve(response);
    waitUntil.call(this,record.response);
  });
  function check(state){
    if(!state.dispatching && !state.pending && state.finish){
      const finish=state.finish;
      state.finish=null;
      finish(!state.failed);
    }
  }
  method(ExtendableEvent.prototype,function waitUntil(promise){
    const state=lifetimes.get(this)??invalid();
    if(!arguments.length)throw new TypeError('A promise is required');
    if(!state.dispatching && !state.pending)throw closed();
    state.pending++;
    Promise.resolve(promise).then(undefined,()=>{state.failed=true}).then(()=>{state.pending--;check(state)});
  });
  const waitUntil=ExtendableEvent.prototype.waitUntil;
  function dispatch(event,finish) {
    const state=lifetimes.get(event);
    state.dispatching=true;
    state.finish=finish;
    try{
      if(targets.dispatchTaskEventResult(scope,event).threw)state.failed=true;
    }finally{
      state.dispatching=false;
      check(state);
    }
  }
  const changes=new WeakMap();
  function ExtendableCookieChangeEvent(type,init=undefined){
    if(!new.target||!arguments.length)throw new TypeError('An event type is required');
    const event=Reflect.construct(ExtendableEvent,[type,init],new.target);
    const list=input=>{
      const rows=[];
      if(input!==undefined){
        if(!input||typeof input[Symbol.iterator]!=='function')throw new TypeError('Expected a cookie sequence');
        for(const value of input){
          if(value!=null&&typeof value!=='object'&&typeof value!=='function')throw new TypeError('Expected a cookie');
          const item={};
          for(const key of ['name','value']){
            const text=value?.[key];
            if(typeof text==='symbol')throw new TypeError('Invalid cookie');
            if(text!==undefined)item[key]=String(text).toWellFormed();
          }
          rows.push(item);
        }
      }
      return Object.freeze(expose(rows));
    };
    changes.set(event,{changed:list(init?.changed),deleted:list(init?.deleted)});
    return event;
  }
  eventInterface(ExtendableCookieChangeEvent,ExtendableEvent);
  properties(ExtendableCookieChangeEvent.prototype,['changed','deleted'],self=>changes.get(self)??invalid());
  const cookieRequests=new Map();
  let nextCookieRequest=1;
  function cookieRequest(options){
    return new LocalPromise((resolve,reject)=>{
      const id=nextCookieRequest++;
      cookieRequests.set(id,{resolve,reject});
      send({event:'cookies',...options,id});
    });
  }
  const {cookieStore,CookieStore}=createCookieStore({targets,fail:msg=>new TypeError(msg),DOMException,
    Promise:LocalPromise,url:()=>scriptURL,worker:true,expose,
    read:url=>cookieRequest({action:'read',url}),write:assignment=>cookieRequest({action:'write',assignment})});
  const api=serviceWorkerInterfaces({targets,global:scope,cookieRequest,cookieBase:()=>scriptURL,expose,
    post:(_state,data,transfer)=>{
      const packet=ports.packMessage(data,transfer);
      queue(()=>deliver(worker,packet));
    },
    unregister:()=>{
      send({event:'unregister'});
      return LocalPromise.resolve(true);
    },
    update:()=>LocalPromise.reject(new DOMException('Cannot update during installation','InvalidStateError')),
  });
  const status={scriptURL,state:'installing'},worker=api.worker(status);
  const record={scope:options.scope,updateViaCache:options.updateViaCache,installing:worker,waiting:null,active:null};
  const registration=api.registration(record);
  Object.setPrototypeOf(api.CookieStoreManager,scope.Function.prototype);
  for(const Interface of [CookieStore,api.CookieStoreManager,api.ServiceWorker,api.ServiceWorkerRegistration])
    Object.defineProperty(scope,Interface.name,{value:Interface,writable:true,configurable:true});
  const attributes={clients:clientManager,registration,serviceWorker:worker};
  properties(scope,['cookieStore'],self=>self==null||self===scope?{cookieStore}:invalid());
  targets.defineHandler(scope,'cookiechange',self=>{if(self!==scope)invalid()});
  const handler=Object.getOwnPropertyDescriptor(scope,'oncookiechange');
  // Web IDL substitutes the relevant global when a global accessor is
  // invoked without a receiver. Preserve the brand check for other values.
  Object.defineProperty(scope,'oncookiechange',Object.getOwnPropertyDescriptor({
    get oncookiechange(){return handler.get.call(this??scope);},
    set oncookiechange(value){handler.set.call(this??scope,value);},
  },'oncookiechange'));
  properties(GlobalScope.prototype,Object.keys(attributes),self=>self===scope?attributes:invalid());
  method(GlobalScope.prototype,function skipWaiting(){
    if(this!=null && this!==scope)return LocalPromise.reject(new TypeError('Illegal invocation'));
    send({event:'skip'});
    return LocalPromise.resolve();
  });
  function deliver(source,packet) {
    packet=ports.receive(packet);
    const data=expose(packet.data),adopted=packet.ports.map(ports.adopt);
    const event=new ExtendableMessageEvent(packet.failed?'messageerror':'message',{source,origin,data,ports:adopted});
    dispatch(rememberMessageOrigin(event,origin));
  }
  async function fetchRequest(packet){
    const {id}=packet;
    let resolve,reject;
    try{
      const request=network.serviceRequest(packet.request);
      const handled=new LocalPromise((yes,no)=>{resolve=yes;reject=no});
      handled.catch(()=>{});
      const event=new FetchEvent('fetch',{request,clientId:packet.clientId,
        resultingClientId:packet.resultingClientId,handled,cancelable:true});
      dispatch(event);
      const pending=fetches.get(event).response;
      if(!pending){
        if(event.defaultPrevented)throw new TypeError('Fetch was canceled');
        resolve();
        send({event:'response',id,fallback:true});
        return;
      }
      const response=await pending;
      const info=network.responseMetadata(response);
      if(info.type==='error'||info.type==='opaque'||info.type==='opaqueredirect'||
          (info.type==='cors'&&packet.request.mode==='same-origin'))throw new TypeError('Invalid fetch response');
      const body=network.snapshotResponse(response);
      resolve();
      send({event:'response',id,data:await body});
    }catch{
      reject?.(new TypeError('Service worker response failed'));
      send({event:'response',id,error:true});
    }
  }
  return {
    connectClient(info,endpoint){
      const client=Object.create(WindowClient.prototype),id=String(info.id);
      slots.set(client,{id,endpoint,url:info.url,type:'window',frameType:info.nested?'nested':'top-level',
        controlled:info.controlled,focused:!info.nested,visibilityState:'visible',
        ancestorOrigins:Object.freeze(Object.setPrototypeOf(info.nested?[origin]:[],scope.Array.prototype))});
      clients.set(id,client);
      endpoint.forward=packet=>queue(()=>deliver(client,packet));
    },
    disconnectClient(id){clients.delete(String(id))},
    control(packet){
      if(packet.event==='cookie-result'){
        const pending=cookieRequests.get(packet.id);
        if(!pending)return;
        cookieRequests.delete(packet.id);
        queue(()=>{
          if(packet.error)pending.reject(packet.error==='TypeError'?new TypeError('Cookie operation failed'):
            new DOMException('Inactive service worker',packet.error));
          else pending.resolve(packet.result);
        });
      }else if(packet.event==='cookiechange'){
        queue(()=>dispatch(new ExtendableCookieChangeEvent('cookiechange',packet)));
      }else if(packet.event==='fetch'){
        queue(()=>{void fetchRequest(packet)});
      }else if(packet.event==='controlled'){
        const c=clients.get(String(packet.client));
        if(c)slot(c).controlled=packet.value;
      }else if(packet.event==='install'){
        queue(()=>dispatch(new ExtendableEvent('install'),ok=>{
          status.state=ok?'installed':'redundant';
          record.installing=null;
          if(ok)record.waiting=worker;
          send({event:'installed',ok});
        }));
      }else if(packet.event==='activate'){
        queue(()=>{
          status.state='activating';
          record.waiting=null;
          record.active=worker;
          dispatch(new ExtendableEvent('activate'),()=>{
            status.state='activated';
            send({event:'activated'});
          });
        });
      }
    },
  };
}
