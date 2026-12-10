export function messageExceptionCases(){
 const channel=new MessageChannel(),ops={port:data=>channel.port1.postMessage(data),clone:data=>structuredClone(data)};
 if(typeof document==='object')ops.window=data=>window.postMessage(data,'*');
 if(typeof document==='undefined')ops.worker=data=>postMessage(data);
 const out={};
 for(const [name,operation]of Object.entries(ops)){
  out[name]=[];
  for(const thrown of [null,undefined,37,'author',{},new Error('author'),new DOMException('author','DataCloneError')]){
   let caught=false,same=false,reads=0;
   try{operation({get value(){reads++;throw thrown}})}catch(e){caught=true;same=e===thrown}
   out[name].push([caught,same,reads]);
  }
  let reads=0;const marker=Object.defineProperty({},'message',{get(){reads++;throw 'error message getter'}});
  try{operation({get value(){throw marker}})}catch(e){out[name].push([e===marker,reads])}
 }
 channel.port1.close();channel.port2.close();return out;
}
