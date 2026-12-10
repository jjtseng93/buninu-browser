export async function workerBroadcastCase(type){
 const name='worker-broadcast-'+type+'-'+Math.random(),channel=new BroadcastChannel(name);
 function workerCode(name,ready=postMessage){
  const available=typeof BroadcastChannel;ready({available});if(available!=='function')return;
  const channel=new BroadcastChannel(name),order=[];let received;
  const shape=[channel instanceof EventTarget,Object.getPrototypeOf(BroadcastChannel)===EventTarget,Object.getPrototypeOf(BroadcastChannel.prototype)===EventTarget.prototype,Object.getPrototypeOf(BroadcastChannel.prototype.postMessage)===Function.prototype,Object.getOwnPropertyDescriptor(BroadcastChannel,'prototype').writable];
  channel.addEventListener('message',e=>{
   received=e;order.push(['first',e instanceof MessageEvent,e instanceof Event,e.isTrusted,e.target===channel,e.currentTarget===channel,e.eventPhase,e.origin===location.origin,e.source===null,e.ports.length,Object.isFrozen(e.ports),Object.getPrototypeOf(e.ports)===Array.prototype,Object.getPrototypeOf(e.data)===Object.prototype,Object.getPrototypeOf(e.data.items)===Array.prototype,e.data.map instanceof Map,e.data.blob instanceof Blob,e.data.buffer instanceof ArrayBuffer]);
   Promise.resolve().then(()=>order.push(['microtask',e.currentTarget===channel,e.eventPhase]));
  });
  channel.onmessage=e=>order.push(['handler',e===received]);
  channel.addEventListener('message',e=>{
   order.push(['last',e===received]);
   setTimeout(()=>{order.push(['after',received.currentTarget===null,received.eventPhase]);channel.postMessage({shape,order});channel.close();},0);
  });
 }
 let worker=null,url=null;
 const readiness=type==='window'?new Promise(resolve=>workerCode(name,resolve)):new Promise((resolve,reject)=>{url=URL.createObjectURL(new Blob(['('+workerCode+')('+JSON.stringify(name)+')'],{type:'text/javascript'}));worker=new Worker(url,{type});worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(e.message);});
 try{
  const ready=await readiness;
  if(ready.available!=='function')return ready;
  const reply=new Promise(resolve=>channel.onmessage=e=>resolve(e.data));
  channel.postMessage({items:[1,2],map:new Map([[1,2]]),blob:new Blob(['x']),buffer:new ArrayBuffer(2)});
  return {ready,reply:await reply};
 }finally{worker?.terminate();if(url)URL.revokeObjectURL(url);channel.close()}
}
