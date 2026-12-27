import {syncFileRequest} from '../file-system/sync-transport.js';
import {waitWithWebAudio} from './web-audio-demand.js';
export async function createDialogClient(endpoint) {
  const worker=new Worker(new URL('./dialog-worker.js',import.meta.url).href);
  await new Promise((resolve,reject)=>{
    worker.onmessage=({data})=>data.type==='ready'?resolve():reject(Error(data.message));
    worker.onerror=event=>reject(Error(event.message));
    worker.postMessage({type:'connect',endpoint});
  }).catch(error=>{worker.terminate();throw error;});
  let next=0,failed=false;const files=new Map();
  worker.onerror=()=>{failed=true;for(const resolve of files.values())resolve({accept:false});files.clear();};
  worker.onmessage=({data})=>{if(data.type==='files'){files.get(data.id)?.(data.result);files.delete(data.id);}};
  const dialog = (type,message,defaultPrompt)=>{
    if(failed)return type==='alert'?undefined:type==='confirm'?false:null;
    const buffer=new SharedArrayBuffer(12,{maxByteLength:64*1024*1024}),state=new Int32Array(buffer,0,3);
    worker.postMessage({type:'dialog',buffer,request:{type,message,defaultPrompt}});
    while(Atomics.load(state,0)===0)Atomics.wait(state,0,0);
    if(type==='alert')return undefined;
    if(type==='confirm')return Boolean(state[2]);
    if(!state[2])return null;
    const text=new Uint16Array(buffer,12,state[1]);let value='';
    for(let i=0;i<text.length;i+=8192)value+=String.fromCharCode(...text.subarray(i,i+8192));
    return value;
  };
  const pick=request=>new Promise(resolve=>{
    if(failed){resolve({accept:false});return;}
    const id=++next;files.set(id,resolve);
    try{worker.postMessage({type:'files',id,request});}
    catch{files.delete(id);resolve({accept:false});}
  });
  dialog.syncNetwork=(request,signal)=>{
    if(failed)throw new TypeError('Network transport unavailable');
    worker.postMessage({type:'network',id:++next,request,signal});
  };
  dialog.syncFiles=({scope,credentialless,payload})=>{
    if(failed)throw new DOMException('File transport unavailable','InvalidStateError');
    return syncFileRequest(message=>worker.postMessage(message),{type:'opfs',id:++next,scope,credentialless,payload});
  };
  dialog.pickFiles=options=>pick({...options,type:'file'});
  dialog.pickInput=options=>pick({...options,type:'input'});
  dialog.loadWebGLWorkerAssets=(includeWasm=true)=>{
    if(failed)return null;
    const buf=new SharedArrayBuffer(16,{maxByteLength:32*1024*1024}), state=new Int32Array(buf,0,4);
    try{worker.postMessage({type:'gl-assets',buf,id:++next,includeWasm});}catch{return null;}
    if(waitWithWebAudio(state,0,5000)==='timed-out'||!state[1]||(includeWasm&&!state[2]))return null;
    const src=new Uint8Array(buf,16,state[1]).slice(), wasm=state[2]?new Uint8Array(buf,16+state[1],state[2]).slice():null;
    return {source:src,wasm};
  };
  return dialog;
}
