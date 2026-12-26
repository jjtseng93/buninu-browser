import {looksLikeHtml,parseContentType} from '../document-types.js';
import {parseNoVarySearch,equivalentNavigationURL} from './no-vary-search.js';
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
          requested.has(url.href))continue;
      // A fragmentless link can request a new document even after pushState
      // has changed the current address to that exact URL.
      if(url.href.includes('#')&&url.href.split('#')[0]===page.href.split('#')[0])continue;
      if(rule.action==='prerender'){if(prerender++>=1)continue}
      else if(rule.action==='prefetch'){if(prefetch++>=2)continue}
      else continue;
      const hint=typeof rule.hint==='string'&&rule.hint.length<=16384?rule.hint:'';
      requested.set(url.href,{action:rule.action,blank:rule.blank===true,policy:referrerPolicy(rule.referrerPolicy)||policy,hint});
    }
    for(const [href,entry] of this.#entries){
      const next=requested.get(href);
      if(entry.action!==next?.action||entry.policy!==next?.policy||entry.blank!==next?.blank||entry.hint!==next?.hint)this.#drop(href,entry);
    }
    for(const [href,rule] of requested){
      if(this.#entries.has(href)||!this.#remaining)continue;
      this.#remaining--;
      const entry={...rule,href,match:parseNoVarySearch(rule.hint),controller:new AbortController()};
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
    // A hint can only make navigation wait. The response determines whether
    // reuse is allowed, and a redirect never authorizes query rewriting.
    entry.match=equivalentNavigationURL(href,response.url,null)
      ?parseNoVarySearch(headers.get('no-vary-search')):null;
    if(entry.action==='prefetch'){
      // A pending navigation response can be consumed once in this document.
      // It never enters the HTTP cache, including for Cache-Control: no-store.
      entry.cookieGeneration=this.#network.cookies?.generation;
      return {response};
    }
    const {type}=parseContentType(response.contentType??'');
    if(type!=='text/html'&&(type||!looksLikeHtml(response.body)))throw Error('Not an HTML document');
    const page=await this.#prepare(response,signal,entry.blank);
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
  #find(href,blank){
    const exact=this.#entries.get(href);
    if(exact?.blank===blank)return exact;
    if(typeof href!=='string'||href.length>8192||!URL.canParse(href))return null;
    for(const entry of this.#entries.values())
      if(entry.blank===blank&&equivalentNavigationURL(entry.href,href,entry.match))return entry;
    return null;
  }
  matches(href,blank=false){return !!this.#find(href,blank)}
  async take(href,blank=false){
    const entry=this.#find(href,blank);
    if(!entry)return null;
    let timer;
    const ready=await Promise.race([entry.ready,new Promise(resolve=>{timer=setTimeout(resolve,3000,null)})]);
    clearTimeout(timer);
    if(this.#entries.get(entry.href)!==entry)return null;
    if(!ready||entry.action==='prefetch'&&entry.cookieGeneration!==this.#network.cookies?.generation){
      this.#drop(entry.href,entry);
      return null;
    }
    if(!equivalentNavigationURL(entry.href,href,entry.match))return null;
    this.#entries.delete(entry.href);
    clearTimeout(entry.timer);
    if(href!==entry.href&&equivalentNavigationURL(entry.href,ready.response.url,null)){
      return {...ready,response:{...ready.response,url:href},activationURL:href};
    }
    return ready;
  }
  clear(){
    for(const [href,entry] of this.#entries)this.#drop(href,entry);
  }
}
