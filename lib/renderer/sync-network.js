import {waitWithWebAudio} from './web-audio-demand.js';

// Private reply buffer for the waiting agent and the renderer's existing
// dialog worker. Grow only after the trusted controller supplies a result.
const headerBytes=12;
const hostPerformance=globalThis.performance;
const encode=new TextEncoder(),decode=new TextDecoder();

export function finishSyncNetwork(signal,metadata,bytes){
  let status=-1;
  try{
    const json=encode.encode(JSON.stringify(metadata));
    const bodySize=bytes?.byteLength??0;
    signal.buffer.grow(headerBytes+json.byteLength+bodySize);
    const data=new Uint8Array(signal.buffer,headerBytes);
    data.set(json);
    if(bodySize)data.set(bytes,json.byteLength);
    signal[1]=json.byteLength;
    signal[2]=bodySize;
    status=1;
  }finally{
    Atomics.store(signal,0,status);
    Atomics.notify(signal,0);
  }
}

export function syncNetwork(transport,request,{contentPolicy,lookupBlob,opaqueOrigin=false,recordResource}={}){
  if(!transport)throw new TypeError('No synchronous transport');
  const target=new URL(request.url);
  target.hash='';
  const kind=request.script?'script':'xmlhttprequest';
  const policy=contentPolicy?.fetchPolicy(target,kind);
  if(policy===false)throw new TypeError('Blocked by Content Security Policy');
  let localBlob;
  if(target.protocol==='blob:'){
    const stored=lookupBlob?.(target.href);
    if(stored?.kind!=='blob'||request.method!=='GET')throw new TypeError('Unknown blob');
    localBlob=stored.blob;
  }
  const signal=new Int32Array(new SharedArrayBuffer(headerBytes,{maxByteLength:96*1024*1024}),0,3);
  const started=hostPerformance.now();
  transport({...request,url:target.href,localBlob,opaqueOrigin,redirectPolicy:policy?.redirects,
    upgradeInsecure:contentPolicy?.upgradeInsecure()},signal);
  // A dead IPC peer must not strand the renderer. The controller handles
  // Worker XHR timeouts, including cancellation of the actual transfer.
  if(waitWithWebAudio(signal,0,Math.max(120000,(request.timeout||0)+5000))==='timed-out'||
      Atomics.load(signal,0)!==1)throw new TypeError('Synchronous transport closed');
  const result=JSON.parse(decode.decode(new Uint8Array(signal.buffer,headerBytes,signal[1])));
  for(const index of result.violations??[])policy?.onViolation(index);
  if(result.error)throw new DOMException('Synchronous request failed',result.error);
  // Session cookies carry an infinite expiry in the in-memory jar.
  // Both private hops use JSON, where that sentinel becomes null.
  for(const cookie of result.cookieState?.cookies??[])if(cookie.expires===null)cookie.expires=Infinity;
  result.body=new Uint8Array(new Uint8Array(signal.buffer,headerBytes+signal[1],signal[2]));
  if(result.resourceTiming)recordResource?.({name:target.href,kind:request.script?'other':kind,started,...result.resourceTiming});
  return result;
}
