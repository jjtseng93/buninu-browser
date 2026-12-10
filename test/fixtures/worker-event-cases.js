export async function workerEventCases(){
  function synthetic(target){
    const out={};
    if(typeof target.dispatchEvent!=='function')return {missing:true};
    const seen=[],event=new Event('probe',{cancelable:true}),controller=new AbortController();
    const ordinary=function(e){seen.push(['ordinary',this===target,e===event,e.target===target,e.currentTarget===target,e.eventPhase,e.isTrusted,e.composedPath().length,e.composedPath()[0]===target]);};
    target.addEventListener('probe',ordinary);target.addEventListener('probe',ordinary);
    target.addEventListener('probe',()=>seen.push(['capture']),true);
    target.addEventListener('probe',()=>seen.push(['once']),{once:true});
    target.addEventListener('probe',()=>seen.push(['aborted']),{signal:controller.signal});controller.abort();
    const cancel=e=>e.preventDefault();target.addEventListener('probe',cancel,{passive:true});
    out.first=target.dispatchEvent(event);out.seen=seen.slice();out.after=[event.target===target,event.currentTarget,event.eventPhase,event.composedPath().length];
    target.removeEventListener('probe',ordinary);target.removeEventListener('probe',cancel);
    const second=[];target.addEventListener('probe',e=>{second.push('stop');e.stopImmediatePropagation();e.preventDefault();});
    target.addEventListener('probe',()=>second.push('late'));
    out.second=target.dispatchEvent(new Event('probe',{cancelable:true}));out.stop=second;
    const callback={handleEvent(e){out.object=[this===callback,e.target===target];}};
    target.addEventListener('object',callback);target.dispatchEvent(new Event('object'));target.removeEventListener('object',callback);
    try{target.dispatchEvent({type:'probe'});out.invalid='accepted';}catch(e){out.invalid=e.name;}
    out.borrowed=EventTarget.prototype.dispatchEvent.call(target,new Event('borrowed'));
    return out;
  }
  function describe(event,target){
    const path=typeof event.composedPath==='function'?event.composedPath():[];
    return [event instanceof Event,typeof MessageEvent==='function'&&event instanceof MessageEvent,event.target===target,event.currentTarget===target,event.eventPhase,event.isTrusted,
      path.length,path[0]===target,Object.getPrototypeOf(path)===Array.prototype,event.origin,event.lastEventId,event.source,
      Object.isFrozen(event.ports),Object.getPrototypeOf(event.ports)===Array.prototype,Object.isFrozen(event)];
  }
  const results=[];
  for(const type of ['classic','module']){
    const source=`const synthetic=${synthetic},describe=${describe};
      const result={shape:[typeof dispatchEvent,typeof MessageEvent,typeof ErrorEvent,self instanceof EventTarget,Object.getPrototypeOf(WorkerGlobalScope.prototype)===EventTarget.prototype],synthetic:synthetic(self)};
      const order=[];let captured;
      addEventListener('message',function(e){captured=e;result.message=describe(e,self);result.receiver=this===self;order.push('first');Promise.resolve().then(()=>order.push('microtask'));});
      onmessage=()=>order.push('handler');
      addEventListener('message',()=>{order.push('last');setTimeout(()=>{result.order=order;result.after=[captured.currentTarget===null,captured.eventPhase,typeof captured.composedPath==='function'?captured.composedPath().length:-1];postMessage({kind:'reply',result});},0);});
      postMessage({kind:'ready'});`;
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url,{type});
    try{
      const outer={shape:[typeof worker.dispatchEvent,worker instanceof EventTarget,Object.getPrototypeOf(Worker.prototype)===EventTarget.prototype],synthetic:synthetic(worker)};
      const result=await new Promise((resolve,reject)=>{
        worker.onerror=e=>reject(e.message);
        worker.onmessage=function(e){
          if(e.data.kind==='ready'){outer.message=describe(e,worker);outer.receiver=this===worker;worker.postMessage('ping');}
          else resolve(e.data.result);
        };
      });results.push({type,outer,inner:result});
    }finally{worker.terminate();URL.revokeObjectURL(url);}
  }
  const ordering={};
  for(const [name,target] of [['window',window],['target',new EventTarget()],['signal',new AbortController().signal],['node',document.createElement('div')]]){
    const seen=[],type='ordering-'+name;
    const bubble=()=>seen.push('bubble'),capture=()=>seen.push('capture');
    target.addEventListener(type,bubble);target.addEventListener(type,capture,true);
    target.dispatchEvent(new Event(type));target.removeEventListener(type,bubble);target.removeEventListener(type,capture,true);
    ordering[name]=seen;
  }
  const passive=new EventTarget();passive.addEventListener('passive',e=>e.preventDefault(),{passive:true});
  const errors=[];
  for(const type of ['classic','module']){
    const source=`const result=[],marker={},seen=[];
      onerror=function(message,filename,line,column,error){seen.push([arguments.length,this===self,error===marker]);return true;};
      result.push(dispatchEvent(new ErrorEvent('error',{message:'synthetic',error:marker,cancelable:true})));
      reportError(marker);
      addEventListener('throws',()=>{throw marker;});addEventListener('throws',()=>result.push('continued'));
      dispatchEvent(new Event('throws'));result.push(seen);
      const shape=[typeof CustomEvent,Object.getPrototypeOf(MessageEvent.prototype)===Event.prototype,Object.getPrototypeOf(ErrorEvent.prototype)===Event.prototype,Object.getPrototypeOf(WorkerGlobalScope)===EventTarget];
      postMessage({result,shape});`;
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url,{type});
    try{errors.push(await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(e.message);}));}
    finally{worker.terminate();URL.revokeObjectURL(url);}
  }
  const forwarding=[];
  for(const type of ['classic','module']){
    const source=`addEventListener('error',e=>postMessage({kind:'local',shape:[e instanceof ErrorEvent,e.target===self,e.currentTarget===self,e.isTrusted,e.cancelable,e.error instanceof Error,e.composedPath()[0]===self]}));
      setTimeout(()=>{throw new Error('worker-forward');},0);`;
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url,{type});
    try{
      const seen=[];
      const result=await new Promise(resolve=>{
        worker.onmessage=e=>seen.push(e.data.shape);
        worker.onerror=function(e){seen.push([arguments.length,this===worker,e instanceof ErrorEvent,e.target===worker,e.currentTarget===worker,e.isTrusted,e.cancelable,e.error===null,e.message.includes('worker-forward'),e.composedPath()[0]===worker]);return false;};
        worker.addEventListener('error',e=>{seen.push(e.defaultPrevented);setTimeout(()=>{seen.push([e.currentTarget===null,e.eventPhase,e.composedPath().length]);resolve(seen);},0);});
      });forwarding.push(result);
    }finally{worker.terminate();URL.revokeObjectURL(url);}
  }
  return {workers:results,ordering,passive:passive.dispatchEvent(new Event('passive',{cancelable:true})),errors,forwarding};
}
