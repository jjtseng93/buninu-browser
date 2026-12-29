// Document-scoped WebMCP. A handle denotes one registration, never a name,
// and can only be exercised by an eligible document in the same frame tree.
// No native tools, filesystem or embedder callbacks are exposed here.
import {observeForms,formInvocation,invalidParameters} from './model-forms.js';
import {encodingString} from './encoding-string.js';
import {addAbortAlgorithm,isAbortSignal,signalAborted,signalReason,abortController,controllerSignal} from './abort-signal-state.js';
import {trustworthyHttpUrl} from '../network/referrer-policy.js';
import {delegatedFeatureAllowed} from './feature-policy.js';
import {markNativeUncloneable} from './uncloneable.js';

const validName=name=>/^[A-Za-z0-9_.-]{1,128}$/.test(name);
const documents=new WeakMap(),contexts=new WeakMap(),tools=new WeakMap();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
const trusted=(value,exception)=>{
  let url;
  try{url=new URL(value);}catch{}
  if(!url||!trustworthyHttpUrl(url))throw exception('SecurityError');
  return url.origin;
};
function* members(owner){
  const root=owner.frame?.top();
  if(!root){yield owner;return;}
  const walk=[root],seen=new Set();
  while(walk.length){
    const frame=walk.pop();
    if(seen.has(frame))continue;
    seen.add(frame);
    const entry=documents.get(frame)?.();
    if(entry?.active())yield entry;
    const children=frame.children?.()??[];
    for(let i=children.length-1;i>=0;i--)walk.push(children[i]);
  }
}
function allowed(owner,caller){
  return owner===caller||owner.origin!=='null'&&caller.origin!=='null'&&owner.origin===caller.origin;
}
function exposed(registration,caller){
  return allowed(registration.owner,caller)||registration.origins.has(caller.origin);
}
function notify(registration){
  for(const other of members(registration.owner)){
    if(other.allowed()&&exposed(registration,other))other.notify();
  }
}
function remove(registration){
  const {owner,name}=registration;
  if(owner.entries.get(name)!==registration)return;
  owner.entries.delete(name);
  registration.unfollow?.();
  notify(registration);
}

export function createModelContext({document,Document,frame,origin,eventTargets,Event,DOMException,
  global,proxyFor,unwrap,alive,typeError,abortSignals,enqueue,realm,SubmitEvent,scriptEvent}){
  const token={},inactive=new WeakMap(),names=new WeakMap();
  const exception=name=>new DOMException('Tool operation failed',name);
  const forms=formInvocation({realm,SubmitEvent,exception,typeError,scriptEvent});
  const fail=message=>{throw typeError(message);};
  const string=value=>encodingString(value,(_name,message)=>typeError(message));
  function origins(values){
    if(values===undefined)return new Set();
    if(!object(values)||typeof values[Symbol.iterator]!=='function')fail('Expected an origin sequence');
    return new Set(Array.from(values,value=>trusted(string(value).toWellFormed(),exception)));
  }
  function stringify(value){
    if(!object(value))fail('Expected an object');
    let result;
    try{result=JSON.stringify(value);}catch{fail('Value is not JSON serializable');}
    if(result===undefined)fail('Value is not JSON serializable');
    return result;
  }
  const schema=value=>value===undefined?null:stringify(value);
  function parse(serialized){
    if(serialized===null)return null;
    const data=JSON.parse(serialized);
    const work=[data],page=global();
    while(work.length){
      const entry=work.pop();
      if(!object(entry))continue;
      for(const property of Object.keys(entry))work.push(entry[property]);
      Object.setPrototypeOf(entry,Array.isArray(entry)?page.Array.prototype:page.Object.prototype);
    }
    return data;
  }
  function toolEvent(name){
    return {[name]:class extends Event{
      constructor(type,init=undefined){
        if(!arguments.length)fail('An event type is required');
        super(type,init);
        Object.setPrototypeOf(this,new.target.prototype);
        names.set(this,init?.toolName===undefined?'':string(init.toolName));
      }
      get toolName(){return names.get(this)??fail('Illegal invocation');}
    }}[name];
  }
  const ToolActivatedEvent=toolEvent('ToolActivatedEvent'),ToolCancelEvent=toolEvent('ToolCancelEvent');
  function get(self){
    if(!contexts.has(self))fail('Illegal invocation');
    const current=contexts.get(self);
    if(!current?.active())throw exception('InvalidStateError');
    if(!current.allowed())throw exception('NotAllowedError');
    return current;
  }
  function signalFor(options){
    const signal=options?.signal;
    if(signal!==undefined){
      if(!isAbortSignal(signal))fail('Expected an AbortSignal');
      if(signalAborted(signal))throw signalReason(signal);
    }
    return signal;
  }
  const snapshots=new WeakMap();
  function snapshot(self){return snapshots.get(self)??fail('Illegal invocation');}
  class Tool {
    constructor(key=undefined){if(key!==token)fail('Illegal constructor');}
    get name(){return snapshot(this).name;}
    get title(){return snapshot(this).title;}
    get description(){return snapshot(this).description;}
    get inputSchema(){return snapshot(this).input;}
    get outputSchema(){return snapshot(this).output;}
    get annotations(){return snapshot(this).annotations;}
    get origin(){return snapshot(this).owner.origin;}
    get window(){
      const record=snapshot(this);
      return record.owner.active()?record.source:null;
    }
  }
  function descriptor(tool,caller){
    const {name,title,description,input,output,annotations,owner}=tool;
    const source=owner===caller?global():proxyFor(owner.frame);
    const info=new Tool(token);
    snapshots.set(info,{owner,name,title,description,input:parse(input),output:parse(output),
      annotations:parse(annotations),source});
    tools.set(info,tool);
    markNativeUncloneable(info);
    return info;
  }
  class ModelContext extends eventTargets.EventTarget {
    constructor(key=undefined){if(key!==token)fail('Illegal constructor');super();}
    async registerTool(tool,options=undefined){
      const owner=get(this);
      const name=tool?.name,description=tool?.description,execute=tool?.execute;
      if(name===undefined||description===undefined||typeof execute!=='function')fail('Missing tool members');
      const key=string(name);
      owner.forms.sync();
      if(!validName(key)||owner.entries.has(key))throw exception('InvalidStateError');
      const raw=tool.annotations;
      const annotations=raw==null?null:JSON.stringify({readOnlyHint:!!raw.readOnlyHint,
        untrustedContentHint:!!raw.untrustedContentHint,consequentialHint:!!raw.consequentialHint,debugging:!!raw.debugging});
      const item={owner,name:key,description:string(description),title:tool.title===undefined?'':string(tool.title).toWellFormed(),
        execute,annotations,input:schema(tool.inputSchema),output:schema(tool.outputSchema)};
      const signal=signalFor(options);
      item.origins=origins(options?.exposedTo);
      // Author getters and toJSON may detach the document, claim this name
      // recursively or abort. Revalidate before publishing the registration.
      get(this);
      owner.forms.sync();
      if(owner.entries.has(key))throw exception('InvalidStateError');
      if(signal&&signalAborted(signal))throw signalReason(signal);
      owner.entries.set(key,item);
      if(signal)item.unfollow=addAbortAlgorithm(signal,()=>remove(item));
      await Promise.resolve();
      if(signal&&signalAborted(signal))throw signalReason(signal);
      if(!owner.active())throw exception('InvalidStateError');
      if(owner.entries.get(key)===item)notify(item);
    }
    async getTools(options=undefined){
      const caller=get(this),from=origins(options?.fromOrigins),found=[];
      get(this);
      for(const owner of members(caller)){
        if(!owner.allowed()||!allowed(owner,caller)&&!from.has(owner.origin))continue;
        owner.forms.sync();
        for(const registration of owner.entries.values()){
          if(exposed(registration,caller))found.push(registration);
        }
      }
      found.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
      return Object.setPrototypeOf(found.map(tool=>descriptor(tool,caller)),global().Array.prototype);
    }
    async executeTool(tool,input=undefined,options=undefined){
      const caller=get(this);
      if(caller.origin==='null')throw exception('NotSupportedError');
      const registration=tools.get(tool)??fail('Expected a registered tool');
      const content=input===undefined?'{}':stringify(input);
      const signal=signalFor(options);
      const {owner,name}=registration;
      get(this);
      if(!owner.active()||caller.frame?.top()!==owner.frame?.top())throw exception('InvalidStateError');
      if(!owner.allowed()||!exposed(registration,caller))throw exception('NotAllowedError');
      owner.forms.sync();
      if(owner.entries.get(name)!==registration)throw exception('NotFoundError');
      return new Promise((resolve,reject)=>execute({owner,caller,registration,content,signal,resolve,reject}));
    }
  }
  for(const type of ['toolchange','toolactivated','toolcancel'])eventTargets.defineHandler(ModelContext.prototype,type);

  function execute({owner,caller,registration,content,signal,resolve,reject}){
    const controller=owner.controller();
    const {name}=registration;
    let settled=false,unfollow;
    function complete(callback,value){
      if(settled)return;
      settled=true;
      owner.jobs.delete(cancel);
      caller.jobs.delete(cancel);
      unfollow?.();
      callback(value);
    }
    function cancel(){
      if(settled)return;
      complete(reject,signal&&signalAborted(signal)?signalReason(signal):exception('AbortError'));
      if(registration.form)owner.cancel(controller);
      // Queue the target side separately. Never expose the caller's abort
      // reason to another document, or reuse a signal across executions.
      owner.enqueue(()=>{
        if(!owner.active())return;
        if(!registration.form)owner.cancel(controller);
        if(owner.active())owner.event('toolcancel',name);
      });
    }
    owner.jobs.add(cancel);
    caller.jobs.add(cancel);
    if(signal)unfollow=addAbortAlgorithm(signal,cancel);
    const failed=error=>complete(reject,exception(error===invalidParameters?'DataError':'OperationError'));
    function start(){
      if(!owner.active()||!caller.active()){cancel();return;}
      if(!owner.allowed()||!caller.allowed()){complete(reject,exception('NotAllowedError'));return;}
      const promise=owner.invoke(registration,content,controller,cancel);
      Promise.resolve(promise).then(result=>{
        if(!owner.active()||!caller.active()){cancel();return;}
        complete(resolve,result);
      },failed);
      if(!registration.form&&owner.active())owner.event('toolactivated',name);
    }
    owner.enqueue(start);
  }

  const interfaces={ModelContext,Tool,ToolActivatedEvent,ToolCancelEvent};
  for(const [name,ctor] of Object.entries(interfaces)){
    Object.defineProperty(ctor.prototype,Symbol.toStringTag,{configurable:true,value:name});
    for(const key of Object.getOwnPropertyNames(ctor.prototype))
      if(key!=='constructor')Object.defineProperty(ctor.prototype,key,{enumerable:true});
  }
  let current;
  function initialize(){
    const instance=new ModelContext(token);
    const record={frame,origin,instance,entries:new Map(),jobs:new Set(),enqueue,
      active:()=>alive()&&(!frame||documents.get(frame)===ensure),
      allowed:()=>delegatedFeatureAllowed(frame,'tools'),
      notify:()=>eventTargets.dispatchTrusted(instance,new Event('toolchange')),
      event(type,toolName){
        const C=type==='toolactivated'?ToolActivatedEvent:ToolCancelEvent;
        eventTargets.dispatchTrusted(instance,new C(type,{toolName}));
      },
      controller:()=>new abortSignals.interfaces.AbortController(),
      cancel:controller=>abortController(controller,exception('AbortError')),
      async invoke(registration,content,controller,cancel){
        const input=parse(content);
        if(registration.form)return forms.run(registration,input,controllerSignal(controller),cancel);
        if(!object(input))fail('Expected an object');
        const options=Object.setPrototypeOf({signal:controllerSignal(controller)},global().Object.prototype);
        const result=await Reflect.apply(registration.execute,undefined,[input,options]);
        if(typeof result==='string')return result;
        return JSON.stringify(result)??'';
      },
    };
    contexts.set(instance,record);
    record.forms=observeForms(record,realm,validName,()=>notify({owner:record,origins:new Set()}));
    return record;
  }
  const ensure=()=>current??=initialize();
  ensure.observing=()=>!!current;
  if(frame&&alive()){
    documents.set(frame,ensure);
    // A same-origin ancestor can already be listening for toolchange when
    // an iframe is created, before the child itself uses modelContext.
    const top=frame.top();
    if(frame!==top&&documents.get(top)?.observing())ensure();
  }
  Object.defineProperty(Document.prototype,'modelContext',{enumerable:true,configurable:true,get(){
    const node=unwrap(this);
    if(node?.nodeType!==9)fail('Illegal invocation');
    if(node===document){
      const record=ensure();
      if(!record.discovered&&record.active()&&record.allowed()){
        record.discovered=true;
        for(const member of members(record))if(member!==record)member.forms.sync();
      }
      return record.instance;
    }
    if(!inactive.has(node)){
      const instance=new ModelContext(token);
      contexts.set(instance,null);
      inactive.set(node,instance);
    }
    return inactive.get(node);
  }});
  return {interfaces,submitting:forms.submitting,dispose(){
    if(frame&&documents.get(frame)===ensure)documents.delete(frame);
    if(!current)return;
    current.forms.dispose();
    for(const cancel of current.jobs)cancel();
    for(const tool of current.entries.values())remove(tool);
  }};
}
