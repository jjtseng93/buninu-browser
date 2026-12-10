export async function messagePortCases(){
async function portCases(){
 const result={},channel=new MessageChannel(),port=channel.port2;
 result.shape=[port instanceof EventTarget,Object.getPrototypeOf(MessagePort.prototype)===EventTarget.prototype,Object.prototype.toString.call(port)];
 try{EventTarget.prototype.dispatchEvent.call(port,new Event('borrowed'));result.borrowed=true;}catch(e){result.borrowed=e.name;}
 let count=0;const event=new Event('manual',{cancelable:true});
 port.addEventListener('manual',e=>{count++;result.manual=[e===event,e.target===port,e.currentTarget===port,e.eventPhase,e.composedPath().length];},{once:true});
 port.dispatchEvent(event);port.dispatchEvent(event);result.once=count;
 const order=[];let captured;
 result.received=await new Promise(resolve=>{
  port.addEventListener('message',function(e){captured=e;order.push('first');result.thisValue=this===port;Promise.resolve().then(()=>order.push('microtask'));});
  port.onmessage=e=>order.push('handler');
  port.addEventListener('message',e=>{order.push('last');result.event=[e instanceof Event,typeof MessageEvent==='function'&&e instanceof MessageEvent,e.target===port,e.currentTarget===port,e.eventPhase,e.isTrusted,typeof e.composedPath==='function'?e.composedPath().length:-1,e.data];setTimeout(()=>resolve(true),0);});
  channel.port1.postMessage('value');
 });
 result.order=order;result.after=[captured.currentTarget===null,captured.eventPhase,typeof captured.composedPath==='function'?captured.composedPath().length:-1];
 channel.port1.close();channel.port2.close();
 const source=new MessageChannel(),transport=new MessageChannel();source.port2.start();
 result.queuedTransfer=await new Promise(resolve=>{
  const timer=setTimeout(()=>resolve('timeout'),1500);
  transport.port2.onmessage=e=>{e.data.onmessage=message=>{clearTimeout(timer);e.data.close();resolve(message.data);};};
  source.port1.postMessage('queued-before-transfer');transport.port1.postMessage(source.port2,[source.port2]);
 });
 source.port1.close();source.port2.close();transport.port1.close();transport.port2.close();
 result.interfaces=[Object.hasOwn(MessagePort.prototype,'dispatchEvent'),Object.hasOwn(MessagePort.prototype,'addEventListener'),Object.hasOwn(new MessageChannel(),'port1'),Object.prototype.toString.call(new MessageChannel())];
 class Derived extends MessageChannel{};const derived=new Derived();result.subclass=derived instanceof Derived;derived.port1.close();derived.port2.close();
 result.enable=[];
 for(const attribute of ['onmessage','onmessageerror']){
  const channel=new MessageChannel();let startCalls=0;
  channel.port2.start=()=>startCalls++;
  result.enable.push(await new Promise(resolve=>{
   const timer=setTimeout(()=>resolve(['timeout',startCalls]),1500);
   channel.port2.addEventListener('message',e=>{clearTimeout(timer);resolve([e.data,startCalls]);});
   channel.port2[attribute]=null;channel.port1.postMessage(attribute);
  }));channel.port1.close();channel.port2.close();
 }
 const unstarted=new MessageChannel(),unstartedSeen=[];unstarted.port2.addEventListener('message',e=>unstartedSeen.push(e.data));
 unstarted.port1.postMessage('queued');await new Promise(r=>setTimeout(r,20));result.unstarted=unstartedSeen.length;
 unstarted.port2.start();await new Promise(r=>setTimeout(r,20));result.started=unstartedSeen;unstarted.port1.close();unstarted.port2.close();
 result.close=[];
 for(const side of [1,2]){
  const channel=new MessageChannel(),seen=[];channel.port2.onmessage=e=>seen.push(e.data);
  channel.port1.postMessage('before-close');channel['port'+side].close();await new Promise(r=>setTimeout(r,20));
  result.close.push(seen);channel.port1.close();channel.port2.close();
 }
 const closedSender=new MessageChannel(),closedSeen=[];closedSender.port1.postMessage('before-start');closedSender.port1.close();
 closedSender.port2.onmessage=e=>closedSeen.push(e.data);await new Promise(r=>setTimeout(r,20));result.closedBeforeStart=closedSeen;closedSender.port2.close();
 const detached=new MessageChannel(),carrier=new MessageChannel();let detachedCalls=0;
 detached.port2.addEventListener('local',()=>detachedCalls++);carrier.port1.postMessage(detached.port2,[detached.port2]);
 detached.port2.dispatchEvent(new Event('local'));detached.port2.close();detached.port2.dispatchEvent(new Event('local'));result.detached=detachedCalls;
 detached.port1.close();carrier.port1.close();carrier.port2.close();
 return result;
}
 const out={window:await portCases()};
 for(const type of ['classic','module']){
  const source='('+portCases+')().then(result=>postMessage(result),error=>postMessage({fatal:String(error)}));';
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url,{type});
  try{out[type]=await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(e.message);});}
  finally{worker.terminate();URL.revokeObjectURL(url);}
 }
 const frame=document.createElement('iframe'),ready=new Promise(r=>frame.onload=r);frame.srcdoc='<!doctype html>';document.body.append(frame);await ready;
 const foreign=frame.contentWindow,channel=new foreign.MessageChannel();
 try{
  out.foreign=await new Promise(resolve=>{
   const timer=setTimeout(()=>resolve('timeout'),1500);
   Object.getOwnPropertyDescriptor(MessagePort.prototype,'onmessage').set.call(channel.port2,e=>{
    clearTimeout(timer);resolve([e instanceof foreign.MessageEvent,e.target===channel.port2,e.currentTarget===channel.port2,e.isTrusted,Object.getPrototypeOf(e.ports)===foreign.Array.prototype,e.data]);
   });
   MessagePort.prototype.postMessage.call(channel.port1,'foreign');
  });
  out.foreignGetter=Object.getOwnPropertyDescriptor(MessageChannel.prototype,'port1').get.call(channel)===channel.port1;
 }finally{channel.port1.close();channel.port2.close();frame.remove();}
 return out;
}
