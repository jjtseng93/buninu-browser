import {looksLikeHtml,parseContentType} from '../document-types.js';
import {referrerPolicy,trustworthyHttpUrl} from './referrer-policy.js';

// One document owns its candidates, including the optional hidden renderer.
// No speculative response is placed in a global or cross-tab cache.
export class SpeculativeNavigation {
  #network;
  #prepare;
  #entries=new Map();
  #remaining=12;
  constructor(network,prepare){
    this.#network=network;
    this.#prepare=prepare;
  }
  update(source,rules,policy=''){
    if(!Array.isArray(rules)||!URL.canParse(source))return;
    const page=new URL(source);
    if(!trustworthyHttpUrl(page)||page.username||page.password)return;
    const requested=new Map();
    let prefetch=0,prerender=0;
    for(const rule of rules.slice(0,16)){
      if(typeof rule?.url!=='string'||rule.url.length>8192||!URL.canParse(rule.url))continue;
      const url=new URL(rule.url);
      if(url.origin!==page.origin||url.protocol!==page.protocol||url.username||url.password||
          url.href.split('#')[0]===page.href.split('#')[0]||requested.has(url.href))continue;
      if(rule.action==='prerender'){if(prerender++>=1)continue}
      else if(rule.action==='prefetch'){if(prefetch++>=2)continue}
      else continue;
      requested.set(url.href,{action:rule.action,policy:referrerPolicy(rule.referrerPolicy)||policy});
    }
    for(const [href,entry] of this.#entries){
      const next=requested.get(href);
      if(entry.action!==next?.action||entry.policy!==next?.policy)this.#drop(href,entry);
    }
    for(const [href,rule] of requested){
      if(this.#entries.has(href)||!this.#remaining)continue;
      this.#remaining--;
      const entry={...rule,controller:new AbortController()};
      this.#entries.set(href,entry);
      entry.timer=setTimeout(()=>this.#drop(href,entry),60000);
      entry.timer.unref?.();
      entry.ready=this.#start(source,href,entry).catch(()=>{this.#drop(href,entry);return null});
    }
  }
  async #start(source,href,entry){
    const {signal}=entry.controller;
    const response=await this.#network.navigate(href,{referrer:source,referrerPolicy:entry.policy,
      speculation:entry.action,signal});
    signal.throwIfAborted();
    const headers=new Headers(response.headers);
    if(response.status<200||response.status>=300||[204,205,206].includes(response.status)||
        !response.body||response.body.byteLength>16*1024*1024||
        new URL(response.url).origin!==new URL(source).origin||
        /^\s*attachment\b/i.test(headers.get('content-disposition')??'')||
        headers.get('vary')?.split(',').some(v=>v.trim()==='*'))throw Error('Ineligible speculative response');
    if(entry.action==='prefetch'){
      if(/\b(?:no-store|no-cache|max-age\s*=\s*0)\b/i.test(headers.get('cache-control')??''))throw Error('Uncacheable prefetch');
      return {response};
    }
    const {type}=parseContentType(response.contentType??'');
    if(type!=='text/html'&&(type||!looksLikeHtml(response.body)))throw Error('Not an HTML document');
    const page=await this.#prepare(response,signal);
    signal.throwIfAborted();
    if(!page)throw Error('Prerender was discarded');
    return {response,page};
  }
  #drop(href,entry){
    if(this.#entries.get(href)!==entry)return;
    this.#entries.delete(href);
    clearTimeout(entry.timer);
    entry.controller.abort();
  }
  async take(href){
    const entry=this.#entries.get(href);
    if(!entry)return null;
    let timer;
    const ready=await Promise.race([entry.ready,new Promise(resolve=>{timer=setTimeout(resolve,3000,null)})]);
    clearTimeout(timer);
    if(this.#entries.get(href)!==entry)return null;
    if(!ready){this.#drop(href,entry);return null}
    this.#entries.delete(href);
    clearTimeout(entry.timer);
    return ready;
  }
  clear(){
    for(const [href,entry] of this.#entries)this.#drop(href,entry);
  }
}
