import {cookieIdentity,maxCookieAssignmentLength} from '../network/cookie-jar.js';

// Registration state is held by the controller. Recheck scope and origin
// here since packets from the renderer cannot confer cookie authority.
function checkedURL(value,r){
  const url=new URL(value);
  if(url.origin!==r.origin || url.username || url.password)throw new TypeError('Invalid cookie URL');
  return url;
}
function visible(r){
  const {entries,network,partition}=r.cookieWatch;
  const matches=new Map(),cache=new Map();
  for(const {name,url} of entries.values()){
    let cookies=cache.get(url);
    if(!cookies)cache.set(url,cookies=network.cookies.documentRecords(url,partition));
    for(const c of cookies)if(name===undefined||name===c.name)matches.set(cookieIdentity(c),c);
  }
  return matches;
}
function refresh(r,notify){
  const watch=r.cookieWatch;
  if(!watch)return;
  const old=watch.visible,next=watch.visible=visible(r);
  let deadline=Infinity;
  for(const c of next.values())deadline=Math.min(deadline,c.expires);
  if(watch.deadline!==deadline){
    clearTimeout(watch.timer);
    watch.deadline=deadline;
    if(Number.isFinite(deadline)){
      watch.timer=setTimeout(()=>{
        watch.deadline=Infinity;
        refresh(r,true);
      },Math.min(2147483647,Math.max(0,deadline-Date.now())));
      watch.timer.unref?.();
    }
  }
  if(!notify||!r.active||r.removed)return;
  const changed=[],deleted=[];
  for(const [key,c] of next){
    const prior=old.get(key);
    if(!prior||prior.value!==c.value||prior.secure!==c.secure||prior.expires!==c.expires||
       prior.sameSite!==c.sameSite)changed.push({name:c.name,value:c.value});
  }
  for(const [key,c] of old)if(!next.has(key))deleted.push({name:c.name});
  if(changed.length||deleted.length)r.active.control({event:'cookiechange',changed,deleted});
}
export function stopCookieWatch(r){
  if(!r.cookieWatch)return;
  r.cookieWatch.detach();
  clearTimeout(r.cookieWatch.timer);
  r.cookieWatch=null;
}
export function registrationCookies(r,network,partition,{action,entries}){
  if(!r||r.removed){
    if(action==='unsubscribe')return;
    if(action==='getSubscriptions')return [];
    throw new DOMException('No active worker','InvalidStateError');
  }
  if(action==='getSubscriptions')return [...(r.cookieWatch?.entries.values()??[])];
  if((action!=='subscribe'&&action!=='unsubscribe')||!Array.isArray(entries))throw new TypeError('Invalid subscription');
  const next=new Map(r.cookieWatch?.entries);
  for(const entry of entries){
    const url=checkedURL(entry.url,r).href;
    if(!url.startsWith(r.scope))throw new TypeError('Outside registration scope');
    const name=entry.name;
    if(name!==undefined&&typeof name!=='string')throw new TypeError('Invalid cookie name');
    const key=JSON.stringify([name,url]);
    if(action==='unsubscribe')next.delete(key);
    else next.set(key,name===undefined?{url}:{url,name});
  }
  if(!next.size)return stopCookieWatch(r);
  if(!r.cookieWatch){
    const detach=network.cookies.observe(()=>refresh(r,true));
    r.cookieWatch={network,partition,detach};
  }
  r.cookieWatch.entries=next;
  refresh(r,false);
}

export function workerCookies(worker,network,partition,packet){
  const r=worker.record;
  if(packet.action==='read'){
    const url=checkedURL(packet.url,r).href;
    return network.cookies.documentRecords(url,partition).map(({name,value})=>({name,value}));
  }
  if(packet.action==='write'){
    const {assignment}=packet;
    if(typeof assignment!=='string'||assignment.length>maxCookieAssignmentLength)return false;
    return network.setWorkerCookie(worker.script,assignment,partition);
  }
  if(r.active!==worker)throw new DOMException('Inactive worker','InvalidStateError');
  return registrationCookies(r,network,partition,packet);
}
