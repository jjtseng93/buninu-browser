// Browser objects are created in the receiving realm. Authority and numeric
// routing IDs stay in slots, never in an author-visible field.
function define(Interface,Parent,tag) {
  Object.setPrototypeOf(Interface,Parent);
  Object.setPrototypeOf(Interface.prototype,Parent.prototype);
  Object.defineProperty(Interface,'prototype',{writable:false});
  Object.defineProperty(Interface.prototype,Symbol.toStringTag,{value:tag,configurable:true});
}
function getters(proto,fields,slot){
  for(const key of fields)Object.defineProperty(proto,key,{configurable:true,enumerable:true,
    get(){return slot(this)[key]}});
}
function method(proto,fn){
  Object.defineProperty(proto,fn.name,{value:fn,writable:true,configurable:true,enumerable:true});
}

export function serviceWorkerInterfaces({targets,global,cookieBase,cookieRequest,expose,post,update:doUpdate,unregister:doUnregister}) {
  const TypeError=global.TypeError;
  const fail=()=>{throw new TypeError('Illegal invocation')};
  const workers=new WeakMap(),registrations=new WeakMap();
  const workerSlot=value=>workers.get(value)??fail(),registrationSlot=value=>registrations.get(value)??fail();
  function ServiceWorker(){throw new TypeError('Illegal constructor')}
  function ServiceWorkerRegistration(){throw new TypeError('Illegal constructor')}
  define(ServiceWorker,targets.EventTarget,'ServiceWorker');
  define(ServiceWorkerRegistration,targets.EventTarget,'ServiceWorkerRegistration');
  targets.defineHandler(ServiceWorker.prototype,'statechange',workerSlot);
  targets.defineHandler(ServiceWorker.prototype,'error',workerSlot);
  targets.defineHandler(ServiceWorkerRegistration.prototype,'updatefound',registrationSlot);
  getters(ServiceWorker.prototype,['state','scriptURL'],workerSlot);
  getters(ServiceWorkerRegistration.prototype,['installing','waiting','active','scope','updateViaCache'],registrationSlot);
  method(ServiceWorker.prototype,function postMessage(message,options=undefined){
    const state=workerSlot(this);
    if(!arguments.length)throw new TypeError('A message is required');
    if(state.state==='redundant')throw new global.DOMException('The service worker is redundant','InvalidStateError');
    post(state,message,options);
  });
  method(ServiceWorkerRegistration.prototype,function update(){return doUpdate(registrationSlot(this))});
  method(ServiceWorkerRegistration.prototype,function unregister(){return doUnregister(registrationSlot(this))});
  const managers=new WeakMap(),managerRecords=new WeakMap();
  function CookieStoreManager(){throw new TypeError('Illegal constructor')}
  define(CookieStoreManager,global.Object,'CookieStoreManager');
  Object.setPrototypeOf(CookieStoreManager,Object.getPrototypeOf(global.Object));
  Object.defineProperty(ServiceWorkerRegistration.prototype,'cookies',{configurable:true,enumerable:true,get(){
    const state=registrationSlot(this);
    if(!managers.has(this)){
      const manager=Object.create(CookieStoreManager.prototype);
      managers.set(this,manager);
      managerRecords.set(manager,state);
    }
    return managers.get(this);
  }});
  Object.defineProperty(Object.getOwnPropertyDescriptor(ServiceWorkerRegistration.prototype,'cookies').get,'name',{value:'get cookies'});
  function manage(receiver,action,entries){
    const state=managerRecords.get(receiver);
    if(!state)return global.Promise.reject(new TypeError('Illegal invocation'));
    try{
      let rows;
      if(action!=='getSubscriptions'){
        if(!entries||typeof entries[Symbol.iterator]!=='function')throw new TypeError('Expected subscriptions');
        rows=[];
        for(const item of entries){
          if(item!=null&&typeof item!=='object'&&typeof item!=='function')throw new TypeError('Expected subscription options');
          const inputName=item?.name,inputURL=item?.url;
          if(typeof inputName==='symbol'||typeof inputURL==='symbol')throw new TypeError('Invalid subscription');
          const name=inputName===undefined?undefined:String(inputName).toWellFormed();
          let url=state.scope;
          if(inputURL!==undefined){
            const value=String(inputURL).toWellFormed();
            try{url=new URL(value,cookieBase()).href;}catch{throw new TypeError('Invalid subscription URL');}
          }
          if(!url.startsWith(state.scope))throw new TypeError('Outside registration scope');
          rows.push({url,name});
        }
      }
      return cookieRequest({action,entries:rows,scope:state.scope,registrationId:state.registrationId}).then(result=>
        action==='getSubscriptions'?expose(result):undefined);
    }catch(error){return global.Promise.reject(error);}
  }
  method(CookieStoreManager.prototype,function subscribe(entries){return manage(this,'subscribe',entries)});
  method(CookieStoreManager.prototype,function unsubscribe(entries){return manage(this,'unsubscribe',entries)});
  method(CookieStoreManager.prototype,function getSubscriptions(){return manage(this,'getSubscriptions')});
  const create=(Interface,slots,state)=>{
    const target=Reflect.construct(targets.EventTarget,[],Interface);
    slots.set(target,state);
    return target;
  };
  return {
    ServiceWorker,ServiceWorkerRegistration,CookieStoreManager,registrationSlot,workerSlot,
    worker:state=>create(ServiceWorker,workers,state),
    registration:state=>create(ServiceWorkerRegistration,registrations,state),
  };
}

export function installServiceWorkerContainer({channel,global,navigator,realm,targets,ports,href,base,nested,runTask,trustedTypes,contentPolicy}) {
  const {Event,TypeError,DOMException,Promise}=global;
  const records=new Map(),workers=new Map(),requests=new Map();
  let controller=null,next=1,ready,resolveReady,denied=false,connection;
  const api=serviceWorkerInterfaces({targets,global,cookieBase:base,
    cookieRequest:options=>rpc('cookies',options),expose:rows=>realm.exposeClonedData(rows),
    post:(state,data,options)=>connection.post(state.id,ports.packMessage(data,options)),
    update:record=>rpc('update',{scope:record.scope}).then(adopt),
    unregister:record=>rpc('unregister',{scope:record.scope}),
  });
  function rpc(method,options) {
    return new Promise((resolve,reject)=>{
      const id=next++;
      if(denied||!connection.request({op:'rpc',id,method,options}))
        return reject(new DOMException('Unavailable registration context','SecurityError'));
      requests.set(id,{resolve,reject});
    });
  }
  function worker(info,changed) {
    if(!info)return null;
    let target=workers.get(info.id);
    if(!target){
      target=api.worker({...info});
      workers.set(info.id,target);
    }else{
      const data=api.workerSlot(target);
      if(data.state!==info.state){data.state=info.state;changed.push(target)}
    }
    return target;
  }
  function adopt(record,initial=false) {
    if(!record)return undefined;
    let reg=records.get(record.scope);
    if(!reg){
      reg=api.registration({scope:record.scope,registrationId:record.registrationId});
      records.set(record.scope,reg);
    }
    const state=api.registrationSlot(reg),changed=[];
    state.updateViaCache=record.updateViaCache;
    for(const key of ['installing','waiting','active'])state[key]=worker(record[key],changed);
    if(initial)controller=state.active;
    for(const target of changed)targets.dispatchTaskEvent(target,new Event('statechange'));
    if(state.active && href.startsWith(record.scope) && resolveReady){
      resolveReady(reg);
      resolveReady=null;
    }
    return reg;
  }
  function ServiceWorkerContainer(){throw new TypeError('Illegal constructor')}
  define(ServiceWorkerContainer,targets.EventTarget,'ServiceWorkerContainer');
  const container=Reflect.construct(targets.EventTarget,[],ServiceWorkerContainer);
  const check=self=>{if(self!==container)throw new TypeError('Illegal invocation')};
  const proto=ServiceWorkerContainer.prototype;
  for(const type of ['controllerchange','message','messageerror'])targets.defineHandler(proto,type,check);
  Object.defineProperties(proto,{
    controller:{configurable:true,enumerable:true,get(){check(this);return controller}},
    ready:{configurable:true,enumerable:true,get(){check(this);return ready}},
  });
  ready=new Promise(resolve=>{resolveReady=resolve});
  method(proto,function startMessages(){check(this)});
  const resolveURL=(value,url)=>{
    try{const target=new URL(String(value),url);target.hash='';return target.href}
    catch{throw new TypeError('Invalid service worker URL')}
  };
  method(proto,function register(scriptURL,options=undefined){
    try{
      check(this);
      if(!arguments.length)throw new TypeError('Missing service worker script URL');
      if(trustedTypes)scriptURL=trustedTypes.convert('TrustedScriptURL',scriptURL,'ServiceWorkerContainer register');
      const target=new URL(resolveURL(scriptURL,base()));
      if(contentPolicy?.fetchPolicy(target,'serviceworker')===false)
        throw new DOMException('Service worker blocked by worker-src','SecurityError');
      scriptURL=target.href;
      const rawScope=options?.scope;
      const scope=rawScope===undefined?resolveURL('./',scriptURL):resolveURL(rawScope,base());
      const type=String(options?.type??'classic'),updateViaCache=String(options?.updateViaCache??'imports');
      return rpc('register',{scriptURL,scope,type,updateViaCache}).then(adopt);
    }catch(error){return Promise.reject(error)}
  });
  method(proto,function getRegistration(clientURL=''){
    try{check(this);return rpc('get',{url:resolveURL(clientURL,base())}).then(adopt)}
    catch(error){return Promise.reject(error)}
  });
  method(proto,function getRegistrations(){
    try{check(this);return rpc('list').then(list=>Object.freeze(Object.setPrototypeOf(list.map(r=>adopt(r)),global.Array.prototype)))}
    catch(error){return Promise.reject(error)}
  });
  Object.defineProperty(Object.getPrototypeOf(navigator),'serviceWorker',{enumerable:true,configurable:true,
    get(){
      if(this!==navigator)throw new TypeError('Illegal invocation');
      return container;
    }});
  for(const Interface of [ServiceWorkerContainer,api.ServiceWorker,api.ServiceWorkerRegistration,api.CookieStoreManager])
    Object.defineProperty(global,Interface.name,{value:Interface,writable:true,configurable:true});
  connection=channel.open({href,nested,
    control:packet=>runTask(()=>{
      if(packet.op==='denied'){
        denied=true;
        for(const item of requests.values())item.reject(new DOMException('Registration denied','SecurityError'));
        requests.clear();
      }else if(packet.op==='result'){
        const item=requests.get(packet.id);
        if(!item)return;
        requests.delete(packet.id);
        const {error}=packet;
        if(error)item.reject(error.name==='TypeError'?new TypeError(error.message):new DOMException(error.message,error.name));
        else item.resolve(packet.result);
      }else if(packet.op==='state'){
        const reg=adopt(packet.record,packet.initial);
        if(packet.updateFound)targets.dispatchTaskEvent(reg,new Event('updatefound'));
        if(packet.removed)records.delete(packet.record.scope);
      }else if(packet.op==='controller'){
        controller=worker(packet.worker,[]);
        targets.dispatchTaskEvent(container,new Event('controllerchange'));
      }else if(packet.op==='retired'){
        const target=workers.get(packet.worker.id);
        if(!target)return;
        workers.delete(packet.worker.id);
        api.workerSlot(target).state='redundant';
        targets.dispatchTaskEvent(target,new Event('statechange'));
      }
    }),
    message:(id,packet)=>runTask(()=>{
      const source=workers.get(id);
      if(!source)return;
      packet=ports.receive(packet);
      const data=realm.exposeClonedData?.(packet.data)??packet.data;
      targets.dispatchTaskEvent(container,realm.messageEvent(packet.failed?'messageerror':'message',
        {data,ports:packet.ports.map(ports.adopt),origin:new URL(href).origin,source}));
    }),
  });
  if(connection.initial)adopt(connection.initial,true);
  const dispose=()=>{connection.close();requests.clear()};
  // A nested client's initial control message may still be in flight.
  // The controller checks the actual client and partition on each request.
  dispose.fetchClient=()=>controller||nested?connection.client:undefined;
  return dispose;
}
