import {encodingString} from './encoding-string.js';
import {registrableDomain} from '../network/public-suffix.js';

const dictionary=value=>value!=null&&(typeof value==='object'||typeof value==='function');
const prohibited=/[;\x00-\x08\x0a-\x1f\x7f]/;
const trim=value=>value.replace(/^[\t ]+|[\t ]+$/g,'');

// CookieListItem is intentionally smaller than the controller record.
// In particular, neither a read nor a change event reveals its scope.
export function cookieItem(cookie,deleted=false){
  return deleted?{name:cookie.name}:{name:cookie.name,value:cookie.value};
}

export function createCookieStore({targets,fail,DOMException,Promise:LocalPromise=Promise,
  url,worker=false,read,write,expose}){
  const text=x=>encodingString(x,(_,message)=>fail(message)).toWellFormed();
  const key=Symbol();
  let pendingWrite;
  class CookieStore extends targets.EventTarget {
    constructor(token=undefined){
      if(token!==key)throw fail('Illegal constructor');
      super();
    }
    set(options,value=undefined){
      return LocalPromise.resolve(change(this,options,value,false,arguments.length));
    }
    delete(options){
      return LocalPromise.resolve(change(this,options,undefined,true,arguments.length));
    }
    get(options=undefined){return LocalPromise.resolve(query(this,options,true));}
    getAll(options=undefined){return LocalPromise.resolve(query(this,options,false));}
  }
  for(const name of ['get','getAll','set','delete'])
    Object.defineProperty(CookieStore.prototype,name,{enumerable:true});
  Object.defineProperty(CookieStore.prototype,Symbol.toStringTag,{value:'CookieStore',configurable:true});
  const cookieStore=new CookieStore(key);

  function current(){
    const href=url();
    if(!href)throw new DOMException('Cookies are unavailable in this context','SecurityError');
    const u=new URL(href);
    u.hash='';
    return u;
  }
  async function change(receiver,options,value,deleting,count){
    if(receiver!==cookieStore || !count)throw fail('Expected a cookie name or options');
    const object=count<2&&dictionary(options),dict=object?options:null;
    const rawName=object?dict.name:options;
    if(rawName===undefined)throw fail('Expected a cookie name');
    const name=trim(text(rawName));
    const rawValue=deleting?(name?'':'deleted'):object?dict.value:value;
    if(!deleting&&count===1&&rawValue===undefined)throw fail('Expected a cookie value');
    const content=trim(text(rawValue));
    const u=current();
    if(name.includes('=')||prohibited.test(name)||prohibited.test(content)||
        (!name&&(!content||content.includes('=')||/^__(?:http|host|secure)-/i.test(content)))||
        /^(?:__http-|__host-http-)/i.test(name)||Buffer.byteLength(name)+Buffer.byteLength(content)>4096)
      throw fail('Invalid cookie name or value');
    const pathText=dict?.path;
    const path=pathText===undefined?'/':text(pathText)||u.pathname.slice(0,u.pathname.lastIndexOf('/'))||'/';
    const domainText=dict?.domain;
    if(!path.startsWith('/')||prohibited.test(path)||Buffer.byteLength(path)>1024||
        (/^__host-/i.test(name)&&(domainText!=null||path!=='/')))throw fail('Invalid cookie path or domain');
    const sameSite=deleting?'strict':text(dict?.sameSite??'strict');
    if(!['strict','lax','none'].includes(sameSite))throw fail('Invalid SameSite value');
    if(dict?.partitioned)throw fail('Partitioned cookie storage is unavailable');
    let assignment=name+'='+content+'; Secure; SameSite='+sameSite+'; Path='+path;
    if(domainText!=null){
      const raw=text(domainText);
      if(!raw||raw.startsWith('.')||/[;\s\x00-\x1f\x7f/\\?#@%]/.test(raw)||raw.includes(':')&&!raw.startsWith('['))
        throw fail('Invalid cookie domain');
      let domain;
      try{domain=new URL('https://'+raw+'/').hostname;}catch{throw fail('Invalid cookie domain');}
      if(Buffer.byteLength(domain)>1024||domain!==u.hostname&&
        (!u.hostname.endsWith('.'+domain)||!registrableDomain(domain)))throw fail('Invalid cookie domain');
      assignment+='; Domain='+domain;
    }
    if(deleting)assignment+='; Max-Age=0';
    else{
      const expires=dict?.expires,maxAge=dict?.maxAge;
      if(expires!=null&&maxAge!=null)throw fail('Cannot combine expires and maxAge');
      if(expires!=null){
        const date=new Date(+expires);
        if(!Number.isFinite(date.getTime()))throw fail('Invalid cookie expiry');
        assignment+='; Expires='+date.toUTCString();
      }
      if(maxAge!=null){
        const seconds=Math.trunc(+maxAge);
        if(!Number.isSafeInteger(seconds))throw fail('Invalid cookie maxAge');
        assignment+='; Max-Age='+seconds;
      }
    }
    // Loading a later read from the script mirror before confirmation
    // would miss a preceding set() made without awaiting its promise.
    const operation=write(assignment);
    pendingWrite=operation;
    try{
      if(!await operation)throw fail('Cookie write was rejected');
    }finally{
      if(pendingWrite===operation)pendingWrite=undefined;
    }
  }
  async function query(receiver,options,first){
    if(receiver!==cookieStore)throw fail('Illegal invocation');
    const object=options==null||dictionary(options);
    const name=object?options?.name:options;
    const filter=name===undefined?undefined:trim(text(name));
    const requested=object?options?.url:undefined;
    if(first&&filter===undefined&&requested===undefined)throw fail('Expected a cookie name or URL');
    let u=current();
    if(requested!==undefined){
      const input=text(requested);
      let target;
      try{target=new URL(input,u);}catch{throw fail('Invalid cookie URL');}
      target.hash='';
      if(worker?target.origin!==u.origin:target.href!==u.href)throw fail('URL is outside the cookie scope');
      u=target;
    }
    if(pendingWrite)try{await pendingWrite;}catch{}
    const found=await read(u.href);
    const items=[];
    for(const cookie of found){
      if(filter!==undefined&&cookie.name!==filter)continue;
      items.push(cookieItem(cookie));
      if(first)break;
    }
    return expose(first?items[0]??null:items);
  }
  return {CookieStore,cookieStore};
}
