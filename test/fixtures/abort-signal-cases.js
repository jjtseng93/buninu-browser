export async function abortSignalCases() {
  const out={},controller=new AbortController(),signal=controller.signal;
  out.shape=[Object.getPrototypeOf(AbortController)===Function.prototype,
    Object.getPrototypeOf(AbortSignal)===EventTarget,
    Object.getPrototypeOf(AbortSignal.prototype)===EventTarget.prototype,
    signal instanceof EventTarget,signal instanceof AbortSignal,
    Object.getPrototypeOf(controller)===AbortController.prototype,
    Object.getPrototypeOf(signal)===AbortSignal.prototype];
  const events=[];
  signal.addEventListener('abort',function(event){events.push([event instanceof Event,
    Object.getPrototypeOf(event)===Event.prototype,event.target===signal,event.currentTarget===signal,
    this===signal,event.bubbles,event.cancelable,event.composed,event.isTrusted,signal.aborted]);});
  const manual=new Event('abort');
  try{out.dispatch=[signal.dispatchEvent(manual),signal.aborted];}catch(e){out.dispatch=['error',e.name];}
  const sentinel={};controller.abort(sentinel);controller.abort('later');
  out.abort=[signal.aborted,signal.reason===sentinel,events];
  try{signal.throwIfAborted();}catch(e){out.throwIdentity=e===sentinel;}
  const noReason=AbortSignal.abort();
  out.defaultReason=[noReason.reason.name,noReason.reason instanceof DOMException,Object.getPrototypeOf(noReason.reason)===DOMException.prototype];
  let called=false;const c=new AbortController();
  c.signal.addEventListener('abort',e=>e.stopImmediatePropagation());
  const any=AbortSignal.any([c.signal]);any.addEventListener('abort',()=>called=true);c.abort(sentinel);
  out.any=[any.aborted,any.reason===sentinel,called,any instanceof EventTarget];
  const borrowed=new AbortController();
  try{out.borrowedAdd=EventTarget.prototype.addEventListener.call(borrowed.signal,'abort',()=>{})===undefined;}
  catch(e){out.borrowedAdd=e.name;}
  const timer=AbortSignal.timeout(0);
  out.timeoutBefore=timer.aborted;
  await new Promise(resolve=>timer.addEventListener('abort',resolve,{once:true}));
  out.timeout=[timer.aborted,timer.reason.name,timer.reason instanceof DOMException];
  const invalid=[];
  for(const action of [()=>new AbortSignal(),()=>AbortController(),()=>AbortSignal.abort.call(null),
    ()=>AbortSignal.any(),()=>AbortSignal.any([{}]),()=>AbortSignal.timeout(-1),
    ()=>AbortSignal.prototype.throwIfAborted.call({})]){
    try{action();invalid.push('ok');}catch(e){invalid.push([e.name,e instanceof TypeError]);}
  }
  out.invalid=invalid;

  out.descriptors=['aborted','reason','onabort'].map(key=>{
    const d=Object.getOwnPropertyDescriptor(AbortSignal.prototype,key);
    return [d.enumerable,d.configurable,typeof d.get,typeof d.set,Object.getPrototypeOf(d.get)===Function.prototype];
  });
  out.methods=[AbortController.length,AbortSignal.length,AbortSignal.abort.length,AbortSignal.any.length,AbortSignal.timeout.length,
    AbortController.prototype.abort.length,AbortSignal.prototype.throwIfAborted.length];
  class Derived extends AbortController {}
  const derived=new Derived();out.subclass=[derived instanceof Derived,derived instanceof AbortController,derived.signal instanceof AbortSignal];
  const requestController=new AbortController(),request=new Request(location.href,{signal:requestController.signal}),copy=request.clone();
  requestController.abort(sentinel);
  out.request=[request.signal===request.signal,request.signal!==requestController.signal,copy.signal!==request.signal,
    request.signal instanceof AbortSignal,request.signal instanceof EventTarget,copy.signal.reason===sentinel];
  const guarded=new EventTarget(),guard=new AbortController(),order=[];
  guard.signal.addEventListener('abort',()=>{guarded.dispatchEvent(new Event('x'));order.push('abort');});
  guarded.addEventListener('x',()=>order.push('listener'),{signal:guard.signal});
  guard.abort();out.removalOrder=order;
  const source=new AbortController(),dependent=AbortSignal.any(new Set([source.signal]));
  const dependentOrder=[];
  source.signal.addEventListener('abort',()=>dependentOrder.push(['source',dependent.aborted]));
  dependent.addEventListener('abort',()=>dependentOrder.push(['dependent',source.signal.aborted]));
  source.abort(sentinel);out.dependentOrder=dependentOrder;
  let closed=false;
  function* invalidSignals(){try{yield {};yield source.signal;}finally{closed=true;}}
  try{AbortSignal.any(invalidSignals());}catch(e){out.sequenceFailure=[e.name,closed];}
  const table=[];
  for(const value of [undefined,NaN,Infinity,-1,-0.1,0.1,1n,Symbol(),2**64]) {
    try{const s=AbortSignal.timeout(value);table.push(['ok',s.aborted]);}catch(e){table.push([e.name,e instanceof TypeError]);}
  }
  out.timeoutConversion=table;
  const manualController=new AbortController(),manualSignal=manualController.signal;
  let count=0;manualSignal.onabort=()=>{count++;return false;};
  const cancelable=new Event('abort',{cancelable:true});
  out.handler=[manualSignal.dispatchEvent(cancelable),cancelable.defaultPrevented,manualSignal.aborted,count];
  const frame=document.createElement('iframe'),ready=new Promise(r=>frame.onload=r);
  frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;
  const foreign=frame.contentWindow,foreignController=new foreign.AbortController();
  const getter=Object.getOwnPropertyDescriptor(AbortController.prototype,'signal').get;
  out.realm=[AbortController!==foreign.AbortController,AbortSignal!==foreign.AbortSignal,
    Object.getPrototypeOf(getter.call(foreignController))===foreign.AbortSignal.prototype];
  let got;EventTarget.prototype.addEventListener.call(foreignController.signal,'abort',e=>got=e);
  const foreignEvent=new foreign.Event('abort');
  EventTarget.prototype.dispatchEvent.call(foreignController.signal,foreignEvent);
  out.crossEvent=[got===foreignEvent,got.target===foreignController.signal,got instanceof foreign.Event];
  frame.remove();

  return out;
}
