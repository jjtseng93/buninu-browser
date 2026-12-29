// Private, memory-only cache for Fetch/XHR. The network service owns the
// LRU and byte budget shared with subresources. Cache entries contain HTTP
// representations, never a page Response or its filtered header list.
// Fetch §4.6 HTTP-network-or-cache fetch and RFC 9111 §§3–4.
import {parseNoVarySearch,equivalentNavigationURL} from './no-vary-search.js';

const validators=['if-match','if-unmodified-since','if-none-match','if-modified-since','if-range'];
const heuristicStatus=new Set([200,203,204,206,300,301,308,404,405,410,414,501]);
const noBody=new Set([204,205,304]);
const omit=new Set(['set-cookie','set-cookie2','connection','transfer-encoding','keep-alive','upgrade','trailer']);
const MAX_VARIANTS=8;
const MAX_ENTRY=8*1024*1024;
const urlKey=url=>url.split('#',1)[0];
const seconds=(value,fallback=0)=>/^\d+$/.test(value)?Number(value)*1000:fallback;

// Cache-Control field values may contain commas in quoted arguments.
function directives(value) {
  const result=Object.create(null);
  for(const item of (value??'').match(/(?:[^,"]|"(?:[^"\\]|\\.)*")+/g)??[]){
    const [name,arg]=item.trim().split(/\s*=\s*/,2);
    const key=name.toLowerCase();
    if(!key)continue;
    result[key]=key in result?'0':arg===undefined?true:arg.replace(/^"|"$/g,'');
  }
  return result;
}

function policy(status,headers,now) {
  const cc=directives(headers.get('cache-control'));
  // Match the interoperable legacy Pragma exception for immutable entries.
  if(!('immutable' in cc)&&/(?:^|,)\s*no-cache\s*(?:$|,)/i.test(headers.get('pragma')??''))return;
  const vary=(headers.get('vary')??'').toLowerCase().split(',').map(s=>s.trim()).filter(Boolean);
  if('no-store' in cc||vary.length>32||vary.some(k=>k==='*'||!/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(k)))return;
  const date=Date.parse(headers.get('date')??'');
  const when=Number.isFinite(date)?date:now;
  const age=Math.max(0,now-when,seconds(headers.get('age')));
  const expires=Date.parse(headers.get('expires')??'');
  const etag=headers.get('etag'),modified=headers.get('last-modified');
  const implicit=heuristicStatus.has(status)||'public' in cc||'private' in cc;
  if(!implicit&&!('max-age' in cc)&&!Number.isFinite(expires))return;
  let lifetime=0;
  if('max-age' in cc)lifetime=seconds(cc['max-age']);
  else if(headers.has('expires'))lifetime=Number.isFinite(expires)?Math.max(0,expires-when):0;
  else if(implicit&&modified){
    const last=Date.parse(modified);
    if(last<when)lifetime=Math.min(86400000,(when-last)/10);
  }
  return {vary,etag,modified,created:now-age,lifetime,validate:'no-cache' in cc,must:'must-revalidate' in cc};
}

function matches(entry,headers,url){
  return (entry.url===url||entry.search&&equivalentNavigationURL(entry.url,url,entry.search))&&
    entry.fields.every(([name,value])=>headers.get(name)===value);
}

function reusable(entry,mode,cc,now){
  if(entry.validate||mode==='no-cache'||'no-cache' in cc)return false;
  const age=now-entry.created;
  if(mode==='force-cache'||mode==='only-if-cached')return !entry.must||age<entry.lifetime;
  if('max-age' in cc&&age>=seconds(cc['max-age']))return false;
  if(age+seconds(cc['min-fresh'])<entry.lifetime)return true;
  return !entry.must&&'max-stale' in cc&&
    (cc['max-stale']===true||age-entry.lifetime<=seconds(cc['max-stale']));
}

function byteRange(value,length){
  const match=/^bytes=(\d*)-(\d*)$/i.exec(value);
  if(!match||!length||(!match[1]&&!match[2]))return;
  const start=match[1]?Number(match[1]):Math.max(0,length-Number(match[2]));
  const end=match[1]&&match[2]?Math.min(length,Number(match[2])+1):length;
  if(start<end&&Number.isSafeInteger(start)&&Number.isSafeInteger(end))return {start,end};
}

function replayRange(entry,value){
  if(entry.status!==200&&entry.status!==206)return;
  const headers=new Headers(entry.headers);
  if(headers.has('content-encoding'))return;
  const {start:offset,total}=entry.partial??{start:0,total:entry.body.length};
  const range=byteRange(value,total);
  if(!range||range.start<offset||range.end>offset+entry.body.length)return;
  headers.set('content-length',String(range.end-range.start));
  headers.set('content-range','bytes '+range.start+'-'+(range.end-1)+'/'+total);
  return new Response(entry.body.slice(range.start-offset,range.end-offset),
    {status:206,statusText:'Partial Content',headers});
}

function replay(entry,headers=entry.headers){
  return new Response(noBody.has(entry.status)?null:entry.body.slice(),{
    headers,status:entry.status,statusText:entry.statusText,
  });
}

// Run after mixed content, redirect policy and author header preflights.
// UA validators and cache mode headers must not trigger another preflight.
export function lookupFetch(cache,context,target,headers,withCredentials,type,method,limit){
  let mode=context.cacheMode;
  if(mode==='default'&&validators.some(name=>headers.has(name)))mode='no-store';
  const control=headers.get('cache-control');
  const cc=directives(control);
  if(mode==='no-store'||mode==='reload'){
    if(!control)headers.set('cache-control','no-cache');
    if(!headers.has('pragma'))headers.set('pragma','no-cache');
  }else if(mode==='no-cache'&&!control)headers.set('cache-control','max-age=0');
  const update=method==='POST'||method==='PATCH';
  const range=headers.get('range');
  const eligible=limit>0&&(method==='GET'||update)&&type!=='opaque'&&context.origin!=='null'&&
    !target.username&&!target.password&&!headers.has('authorization')&&!headers.has('if-range')&&
    context.eventSourceId===undefined&&mode!=='no-store'&&!('no-store' in cc);
  if(eligible){
    const url=urlKey(target.href);
    // Cookies are included even when the origin forgot Vary: Cookie. Never
    // share a representation across credential partitions or requesting sites.
    const key='fetch '+JSON.stringify([context.topSite,context.storagePartition??'default',context.origin,type,url.split('?',1)[0],withCredentials,
      type==='cors'?headers.get('origin'):null,headers.get('cookie')]);
    const bucket=cache.get(key);
    const stored=update?null:bucket?.variants.find(v=>(range||!v.partial)&&matches(v,headers,url));
    if(context.prefetchOnly&&!stored?.prefetch)return;
    const state={key,url,limit:Math.min(MAX_ENTRY,limit),headers,stored,update,range,prefetch:context.prefetch};
    if(stored&&mode!=='reload'){
      if(reusable(stored,mode,cc,Date.now())){
        state.hit=range?replayRange(stored,range):replay(stored);
        if(state.hit){
          cache.delete(key);cache.set(key,bucket);
          return state;
        }
      }
      // A subresource cache miss must leave its headers and validators
      // alone. Only a still-fresh link hint may shortcut that transport.
      if(context.prefetchOnly)return;
      if(!range&&!validators.some(name=>headers.has(name))&&(stored.etag||stored.modified)){
        if(stored.etag)headers.set('if-none-match',stored.etag);
        if(stored.modified)headers.set('if-modified-since',stored.modified);
        state.validating=true;
      }
    }
    if(mode!=='only-if-cached'&&!('only-if-cached' in cc))return state;
  }
  if(mode==='only-if-cached')throw new TypeError('No matching HTTP cache entry');
  if('only-if-cached' in cc)return {miss:true};
}

export function validatedResponse(state,response){
  if(!state?.validating||response.status!==304)return response;
  const {stored}=state;
  const headers=new Headers(stored.headers);
  for(const [name,value] of response.headers){
    if(!omit.has(name)&&name!=='content-length'&&name!=='content-encoding')headers.set(name,value);
  }
  state.validated=true;
  return replay(stored,headers);
}

// Capture only storable responses. Stream the first chunk immediately and
// discard the candidate on overflow, abort or an incomplete body.
export function captureFetch(state,response,commit){
  if(!state||state.hit||state.miss||response.status===304||response.status<200)return;
  const {headers,status,statusText}=response;
  let partial;
  if(status===206){
    // Do not join incomplete or inconsistent ranges. A full representation
    // can satisfy a GET with Range, but the converse is never safe.
    const match=/^bytes (\d+)-(\d+)\/(\d+)$/i.exec(headers.get('content-range'));
    if(!state.range||!match||headers.has('content-encoding'))return;
    const start=Number(match[1]),end=Number(match[2])+1,total=Number(match[3]);
    const requested=byteRange(state.range,total);
    if(!Number.isSafeInteger(total)||requested?.start!==start||requested.end!==end)return;
    partial={start,end,total};
  }
  if(state.update){
    const location=headers.get('content-location');
    const explicit=headers.has('expires')||'max-age' in directives(headers.get('cache-control'));
    if(status!==200||!explicit||location===null||URL.parse(location,state.url)?.href!==state.url)return;
  }
  const freshness=policy(status,headers,Date.now());
  if(!freshness||Number(headers.get('content-length'))>state.limit){
    if(state.stored)commit(state,null);
    return;
  }
  const search=parseNoVarySearch(headers.get('no-vary-search'));
  const fields=freshness.vary.map(name=>[name,state.headers.get(name)]);
  const storedHeaders=[...headers].filter(([name])=>!omit.has(name));
  const overhead=2*(state.key.length+JSON.stringify(fields).length+JSON.stringify(storedHeaders).length)+256;
  if(overhead>state.limit)return;
  let bytes=overhead,first,sink;
  return {
    chunk(value){
      if(bytes>state.limit||state.validated)return;
      bytes+=value.byteLength;
      if(bytes>state.limit){first=sink=null;return;}
      if(!first&&!sink){first=new Uint8Array(value);return;}
      if(!sink){
        sink=new Bun.ArrayBufferSink();
        sink.start({asUint8Array:true});
        sink.write(first);
        first=null;
      }
      sink.write(value);
    },
    finish(){
      if(bytes>state.limit)return;
      const body=state.validated?state.stored.body:sink?sink.end():first??new Uint8Array();
      if(partial&&body.length!==partial.end-partial.start)return;
      commit(state,{...freshness,prefetch:state.prefetch,url:state.url,search,fields,status,statusText,headers:storedHeaders,body,partial,bytes:overhead+body.byteLength});
    },
  };
}

export function updateVariants(bucket,state,entry){
  const variants=bucket?.variants.filter(item=>item!==state.stored&&!matches(item,state.headers,state.url))??[];
  if(entry)variants.unshift(entry);
  if(variants.length>MAX_VARIANTS)variants.length=MAX_VARIANTS;
  return {variants,bytes:variants.reduce((sum,v)=>sum+v.bytes,0)};
}
