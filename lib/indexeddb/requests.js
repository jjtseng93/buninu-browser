// A realm supplies its existing EventTarget/handler implementation. Controllers
// are private to the IndexedDB adapter; only request objects reach page code.
const slots=new WeakMap();
export function createIDBRequests({EventTarget,Event,defineHandler,setParent=()=>{},dispatch=(target,event)=>target.dispatchEvent(event),global=()=>globalThis}){
  const typeError=()=>new (global().TypeError)('Illegal constructor or invocation');
  const invalid=()=>new (global().DOMException)('The request is still pending','InvalidStateError');
  const get=request=>{const state=slots.get(request);if(!state)throw typeError();return state;};
  function IDBRequest(){throw typeError();}
  IDBRequest.prototype=Object.create(EventTarget.prototype,{constructor:{value:IDBRequest,writable:true,configurable:true}});
  function IDBOpenDBRequest(){throw typeError();}
  IDBOpenDBRequest.prototype=Object.create(IDBRequest.prototype,{constructor:{value:IDBOpenDBRequest,writable:true,configurable:true}});
  Object.setPrototypeOf(IDBRequest,EventTarget);Object.setPrototypeOf(IDBOpenDBRequest,IDBRequest);
  for(const name of ['result','error','source','transaction','readyState']){
    Object.defineProperty(IDBRequest.prototype,name,{
      get(){
        const state=get(this);
        if((name==='result'||name==='error')&&state.readyState==='pending')throw invalid();
        if(name==='result'&&state.read){
          // A storage operation can succeed even if its serialized value is
          // unavailable in this realm. Only reading the result can throw.
          state.result=state.read();
          state.read=null;
        }
        return state[name];
      },enumerable:true,configurable:true,
    });
  }
  const checkOpen=request=>{if(!get(request).open)throw typeError();};
  for(const type of ['success','error'])defineHandler(IDBRequest.prototype,type,get);
  for(const type of ['blocked','upgradeneeded'])defineHandler(IDBOpenDBRequest.prototype,type,checkOpen);
  for(const C of [IDBRequest,IDBOpenDBRequest]){
    Object.defineProperty(C,'prototype',{writable:false});
    Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});
  }
  function create({open=false,source=null,transaction=null}={}){
    const request=Reflect.construct(EventTarget,[],open?IDBOpenDBRequest:IDBRequest);
    if(!open)setParent(request,transaction);
    const state={open,readyState:'pending',source,transaction,result:undefined,error:null};slots.set(request,state);
    const fire=(type,options)=>{
      const event=new Event(type,options);
      const outcome=dispatch(request,event);
      return {...(typeof outcome==='boolean'?{canceled:!outcome}:outcome),event};
    };
    return Object.freeze({
      request,
      setTransaction(value){if(!open)setParent(request,value);state.transaction=value;},
      pending(){state.readyState='pending';state.result=undefined;state.read=null;state.error=null;},
      // Upgrade adapters set the result before upgradeneeded; transaction is
      // cleared only after versionchange finishes, not before that event.
      setResult(result){state.readyState='done';state.result=result;state.read=null;state.error=null;},
      succeed(result,read=null){state.readyState='done';state.result=result;state.read=read;state.error=null;return fire('success',{bubbles:false,cancelable:false});},
      fail(error){state.readyState='done';state.result=undefined;state.read=null;state.error=error;return fire('error',{bubbles:true,cancelable:true});},
      dispatch(event){const outcome=dispatch(request,event);return {...(typeof outcome==='boolean'?{canceled:!outcome}:outcome),event};},
    });
  }
  return {IDBRequest,IDBOpenDBRequest,create};
}
