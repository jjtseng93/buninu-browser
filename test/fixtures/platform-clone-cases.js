export async function platformCloneCases(){
 const out={},channel=new MessageChannel(),broadcast=typeof document==='object'?new BroadcastChannel('platform-clone'):null,entries=[['target',new EventTarget()],['event',new Event('x')],['message',new MessageEvent('x')],['signal',new AbortController().signal],['channel',channel]];
 if(typeof document==='object')entries.push(['element',document.createElement('div')],['document',document],['text',document.createTextNode('x')],['attribute',document.createAttribute('x')],['fragment',document.createDocumentFragment()],['select',document.createElement('select')]);
 if(broadcast)entries.push(['broadcast',broadcast]);
 let reads=0;
 const attempt=operation=>{try{operation();return 'accepted';}catch(e){return [e.name,e instanceof DOMException];}};
 for(const [name,value]of entries){
  Object.defineProperty(value,'trap',{enumerable:true,get(){reads++;throw 'expando';}});
  const operations=[data=>structuredClone(data),data=>channel.port2.postMessage(data),...(broadcast?[data=>broadcast.postMessage(data)]:[])];
  const graphs=[value,{nested:value},[value],new Map([[value,1]]),new Set([value])];
  out[name]=operations.map(operation=>graphs.map(graph=>attempt(()=>operation(graph))));
  const prototype=Object.getPrototypeOf(value);Object.setPrototypeOf(value,null);
  out[name].push(attempt(()=>structuredClone(value)));Object.setPrototypeOf(value,prototype);
 }
 out.reads=reads;
 const lookalikes=[Event.prototype,EventTarget.prototype,MessageChannel.prototype];
 if(typeof Node==='function')lookalikes.push(Node.prototype);
 out.lookalikes=lookalikes.map(prototype=>{const value=Object.create(prototype);value.answer=47;return structuredClone(value);});
 const buffer=new ArrayBuffer(3);let before=0,after=0;
 out.atomic=attempt(()=>structuredClone({get first(){before++;return 1},blocked:entries[0][1],get last(){after++;return 2}},{transfer:[buffer]}));
 out.atomicState=[buffer.byteLength,before,after];
 const moved=new MessageChannel();let received;
 const result=new Promise(resolve=>{channel.port1.onmessage=e=>{const port=e.data.port;port.onmessage=m=>{received=m.data;port.close();resolve()}}});
 channel.port2.postMessage({port:moved.port2},[moved.port2]);moved.port1.postMessage(53);
 await result;out.transfer=received;
 moved.port1.close();channel.port1.close();channel.port2.close();broadcast?.close();return out;
}
