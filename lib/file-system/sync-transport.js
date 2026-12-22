import {maxFileBytes} from './locator.js';

// The waiting agent only shares this reply slot with a trusted transport.
// File contents never travel via an author-visible SharedArrayBuffer.
const errors=['UnknownError','QuotaExceededError','InvalidStateError','NotFoundError','SecurityError','NoModificationAllowedError'];
export function syncFileRequest(send,request){
  const size=request.payload.op==='readRange'?Math.min(maxFileBytes,request.payload.length):0;
  const signal=new Int32Array(new SharedArrayBuffer(8+size),0,2);
  send({...request,signal});
  if(Atomics.wait(signal,0,0,30000)==='timed-out')
    throw new DOMException('File operation timed out','TimeoutError');
  const result=Atomics.load(signal,0);
  if(result<0)throw new DOMException('File operation failed',errors[-result-1]);
  return size?new Uint8Array(signal.buffer,8,signal[1]):signal[1];
}

export function finishFileOperation(signal,error,result){
  try{
    if(result instanceof Uint8Array){
      new Uint8Array(signal.buffer,8).set(result);
      signal[1]=result.byteLength;
    }else if(typeof result==='number')signal[1]=result;
  }catch{error='UnknownError'}
  Atomics.store(signal,0,error?-Math.max(1,errors.indexOf(error)+1):1);
  Atomics.notify(signal,0);
}
