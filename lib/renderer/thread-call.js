import {receiveMessageOnPort} from 'node:worker_threads';

const Channel=globalThis.MessageChannel;

// Only a dedicated worker can wait here. Every call has its own private
// response port, so even a late reply cannot be mistaken for the next one.
export function callRenderer(send,request){
  const {port1,port2}=new Channel();
  const signal=new Int32Array(new SharedArrayBuffer(4));
  try{
    send({...request,signal,port:port2},[port2]);
    if(Atomics.wait(signal,0,0,30000)==='timed-out')
      throw new DOMException('Worker operation timed out','TimeoutError');
    const reply=receiveMessageOnPort(port1)?.message;
    if(!reply||reply.error)throw new TypeError('Worker operation failed');
    return reply.value;
  }finally{port1.close()}
}

export function answerThread({signal,port},callback){
  try{port.postMessage({value:callback()})}
  catch{port.postMessage({error:true})}
  finally{
    port.close();
    Atomics.store(signal,0,1);
    Atomics.notify(signal,0);
  }
}
