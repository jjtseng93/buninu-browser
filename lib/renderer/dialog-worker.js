// This worker stays responsive while the page thread waits synchronously for
// alert/confirm/prompt. The authenticated socket is opened before seccomp.
import {finishFileOperation} from '../file-system/sync-transport.js';
import {connectCompositor} from './compositor-channel.js';
import {finishSyncNetwork} from './sync-network.js';
let assets=null,opfs=null;
const requests=new Map();
function replyNetwork(result,bytes){
  const signal=requests.get(result.id);
  if(!signal)return;
  requests.delete(result.id);
  finishSyncNetwork(signal,result,bytes);
}
async function network({id,request,signal}){
  requests.set(id,signal);
  try{
    const {body,localBlob,...options}=request;
    if(localBlob){
      const bytes=new Uint8Array(await localBlob.arrayBuffer());
      replyNetwork({id,url:options.url,status:200,statusText:'OK',
        headers:[['content-type',localBlob.type],['content-length',String(bytes.byteLength)]]},bytes);
      return;
    }
    const bytes=body==null?undefined:new Uint8Array(await body.arrayBuffer());
    channel.send({type:'network',id,options},bytes);
  }catch{replyNetwork({id,error:'NetworkError'})}
}
function finishFile(message,bytes){
  if(!opfs||message.id!==opfs.id)return;
  finishFileOperation(opfs.signal,message.error,bytes?.length?bytes:message.value);
  opfs=null;
}
function finishAssets(message,bytes){
  if(!assets||message.id!==assets.id)return;
  const {buffer}=assets;assets=null;
  const state=new Int32Array(buffer,0,4);
  try{
    if(!message.source||!bytes?.length)return;
    const source=new TextEncoder().encode(message.source);
    buffer.grow(16+source.length+bytes.length);
    const out=new Uint8Array(buffer,16);
    out.set(source);out.set(bytes,source.length);
    state[1]=source.length;state[2]=bytes.length;
  }catch{/* The caller falls back to same-thread graphics. */}
  finally{Atomics.store(state,0,1);Atomics.notify(state,0);}
}
let pending=null,channel,fileId=null;
function finishSync(buffer,result={}) {
  const state=new Int32Array(buffer,0,3);
  let value=String(result.promptText??'');
  try { buffer.grow(12+value.length*2); }
  catch { value='';result={accept:false}; }
  const text=new Uint16Array(buffer,12);
  for(let i=0;i<value.length;i++)text[i]=value.charCodeAt(i);
  state[1]=value.length;state[2]=result.accept?1:0;
  Atomics.store(state,0,1);Atomics.notify(state,0);
}
function finish(result={}) {
  if(fileId!==null){postMessage({type:'files',id:fileId,result});fileId=null;return;}
  if(!pending)return;
  const buffer=pending;pending=null;
  finishSync(buffer,result);
}
self.onmessage=async({data})=>{
  if(data.type==='connect') {
    try{channel=await connectCompositor(data.endpoint,(message,bytes)=>{
      if(message?.type==='network')return replyNetwork(message,bytes);
      if(message?.type==='opfs'){finishFile(message,bytes);return;}
      if(message?.type!=='gl-assets'){finish(message);return;}
      finishAssets(message,bytes);
    },()=>{channel=null;
      for(const id of requests.keys())replyNetwork({id,error:'NetworkError'});
      if(opfs)finishFile({id:opfs.id,error:'InvalidStateError'});if(assets)finishAssets(assets);finish();});postMessage({type:'ready'});}
    catch(error){postMessage({type:'error',message:String(error)});}
  } else if(data.type==='network'){
    await network(data);
  } else if(data.type==='opfs') {
    if(opfs)finishFileOperation(opfs.signal,'InvalidStateError');
    const {signal,payload:{data:bytes,...payload},...request}=data;
    opfs={id:request.id,signal};
    try{channel.send({...request,payload},bytes)}
    catch{finishFile({id:opfs.id,error:'InvalidStateError'})}
  } else if(data.type==='gl-assets') {
    if(assets)finishAssets(assets);
    assets={id:data.id,buffer:data.buf};
    try{channel.send({type:'gl-assets',id:data.id});}catch{finishAssets(assets);}
  } else if(data.type==='files') {
    if(pending||fileId!==null){postMessage({type:'files',id:data.id,result:{accept:false}});return;}
    fileId=data.id;try{if(!channel)throw Error('Dialog channel closed');channel.send(data.request);}catch{finish();}
  } else if(data.type==='dialog') {
    // A page timer may request a synchronous dialog while a file picker is
    // open. Never replace either outstanding reply or leave its page blocked.
    if(pending||fileId!==null){finishSync(data.buffer,{accept:false});return;}
    pending=data.buffer;
    try{if(!channel)throw Error('Dialog channel closed');channel.send(data.request);}catch{finish();}
  }
};
