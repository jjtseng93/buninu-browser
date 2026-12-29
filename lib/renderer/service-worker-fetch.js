// A service worker is a separate, untrusted renderer. It can synthesize
// responses for its own clients but cannot write the cookie jar, select the
// controller's cache entries, or attribute its bytes to a different origin.
const maximum=64*1024*1024;
const failed=()=>new TypeError('Service worker fetch failed');

function response(record,request,origin) {
  const {status,statusText,body}=record;
  if(!Number.isInteger(status)||status<200||status>599||typeof statusText!=='string'||
      /[^\t\x20-\x7e\x80-\xff]/.test(statusText)||!Array.isArray(record.headers)||
      record.headers.length>4096||body!==null&&(!(body instanceof Uint8Array)||body.length>maximum))
    throw failed();
  const headers=[];
  for(const pair of record.headers){
    if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||typeof pair[1]!=='string')throw failed();
    const [key,value]=pair;
    if(!/^(?:set-cookie|set-cookie2)$/i.test(key))headers.push([key,value]);
  }
  const list=new Headers(headers);
  const url=new URL(record.url||request.url);
  if(url.origin!==origin||!['https:','http:'].includes(url.protocol)||url.username||url.password)throw failed();
  const bytes=body??new Uint8Array();
  return {url:url.href,status,statusText,ok:status>=200&&status<300,type:'basic',
    redirected:record.redirected===true,headers,rawHeaders:headers,
    contentType:list.get('content-type')??'',body:bytes,serviceWorker:true};
}

export function dispatchServiceFetch(worker,request,signal,clientId='',resultingClientId=''){
  if(!worker||signal.aborted)return;
  const origin=worker.record.origin;
  const target=new URL(request.url);
  if(target.origin!==origin||!['https:','http:'].includes(target.protocol)||target.username||target.password)return;
  target.hash='';
  if(worker.requests.size>=512)return Promise.reject(failed());
  return new Promise((resolve,reject)=>{
    const id=worker.next++;
    const abort=()=>finish({error:true});
    const timer=setTimeout(abort,45000);
    function finish(packet){
      if(!worker.requests.delete(id))return;
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      try{
        if(packet.error)throw failed();
        resolve(packet.fallback?null:response(packet.data,request,origin));
      }catch(error){reject(error)}
    }
    finish.activate=()=>{
      if(!worker.control({event:'fetch',id,clientId,resultingClientId,request:{...request,url:target.href}}))
        finish({error:true});
    };
    worker.requests.set(id,finish);
    signal.addEventListener('abort',abort,{once:true});
    if(worker.state==='activated')finish.activate();
    else if(worker.state!=='activating')finish({error:true});
  });
}
