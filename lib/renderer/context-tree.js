// Controller-owned browsing contexts. A renderer may refer only to windows
// it was given. Origins, partition keys and response policy never come from
// the sender of a message, even for re-navigated or nested contexts.
import {upgradeInsecureURL} from '../network/mixed-content.js';
import {redirectCheck} from '../network/csp-source.js';
import {storageHeaderAllows,storageFrameAllows} from './storage-policy.js';
import {inheritedFeatures} from './feature-policy.js';
import {SpeculativeNavigation} from '../network/speculative-navigation.js';
import {createPermissionStore} from './permission-state.js';
import {displayDocument} from '../document-types.js';
import {probeRasterImage} from './raster-image.js';
import {hasHeaderPolicy,responseContentPolicies,responseSandbox,combineSandbox,sandboxedOrigin} from '../header-policy.js';
import {siteOf} from '../network/cookie-jar.js';
import {frameStoragePartition} from '../network/storage-partition.js';
import {isolationPolicy} from '../network/isolation-policy.js';
import {trustworthyHttpUrl,responseReferrerPolicy,referrerPolicy} from '../network/referrer-policy.js';

const http=url=>['http:','https:'].includes(url.protocol)&&!url.username&&!url.password;
// Frame submissions accept only HTML form encodings. Origin, method and
// request headers are derived by the controller from the active document.
export function framePost(post){
  if(!(post?.body instanceof Uint8Array)||post.body.byteLength>32*1024*1024||
      typeof post.contentType!=='string'||post.contentType.length>256||
      !/^(?:application\/x-www-form-urlencoded|text\/plain|multipart\/form-data; boundary=[A-Za-z0-9'-]+)$/.test(post.contentType))
    return null;
  return {body:post.body,contentType:post.contentType};
}
const token=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id);
const size=({width,height,scale}={})=>({
  width:Math.min(4096,Math.max(1,Number.isSafeInteger(width)?width:300)),
  height:Math.min(4096,Math.max(1,Number.isSafeInteger(height)?height:150)),
  scale:Number.isFinite(scale)?Math.min(3,Math.max(0.5,scale)):1,
});
function allowsAncestor(source,origin,ancestor){
  if(ancestor==='null')return false;
  if(source==="'self'")return origin===ancestor;
  if(source==='*')return true;
  const parent=new URL(ancestor);
  if(['https:','http:'].includes(source))return source===parent.protocol;
  try{
    const site=new URL(source.includes('://')?source:new URL(origin).protocol+'//'+source);
    return site.protocol===parent.protocol&&site.port===parent.port&&
      (site.hostname===parent.hostname||site.hostname.startsWith('*.')&&parent.hostname.endsWith(site.hostname.slice(1)));
  }catch{return false}
}
export function canEmbed(response,ancestors){
  const headers=new Headers(response.rawHeaders??response.headers);
  const origin=new URL(response.url).origin;
  let csp=false;
  for(const policy of (headers.get('content-security-policy')??'').split(',')){
    for(const field of policy.split(';')){
      const [name,...sources]=field.trim().toLowerCase().split(/\s+/);
      if(name!=='frame-ancestors')continue;
      csp=true;
      if(!ancestors.every(a=>sources.some(s=>allowsAncestor(s,origin,a))))return false;
      break;
    }
  }
  if(csp)return true;
  for(const value of (headers.get('x-frame-options')??'').split(',')){
    const mode=value.trim().toLowerCase();
    if(mode==='deny'||mode==='sameorigin'&&ancestors.some(a=>a!==origin))return false;
  }
  return true;
}
function openerCompatible(source,target,policy){
  const from=source.policy?.opener||'unsafe-none',to=policy?.opener||'unsafe-none';
  if(to==='unsafe-none'&&(from==='unsafe-none'||from==='same-origin-allow-popups'))return true;
  return source.origin===target.origin&&from===to&&!!source.policy?.isolated===!!policy?.isolated;
}

export function browsingRoot({network,spawn,partition='default',onTraverse,onSpeculate,createEphemeral,permissions=createPermissionStore()}){
  const nodes=new Map();
  class Context {
    id;
    owner;
    parent;
    opener;
    contacts=new Map();
    children=new Set();
    redirects=new Map();
    url='about:blank';
    revision=0;
    userAgent=null;
    origin='null';
    closed=false;
    partition='default';
    depth=0;
    constructor(owner=null,request={}){
      this.id=request.id??crypto.randomUUID();
      this.owner=owner;
      this.parent=request.frame?owner:null;
      this.destination=['frame','object','embed'].includes(request.destination)?request.destination:'iframe';
      if(this.parent&&(this.destination==='object'||this.destination==='embed')){
        const notify=index=>this.parent.send?.({op:'object-violation',id:this.id,index});
        this.checkObjectRedirect=redirectCheck(request.redirectPolicy,this.parent.url,notify);
        this.checkObjectNavigation=redirectCheck(request.redirectPolicy,this.parent.url,notify,false);
      }
      this.inheritedUpgrade=!!this.parent&&request.inheritedUpgrade===true;
      if(this.parent){
        this.frameAllow=typeof request.allow==='string'?request.allow:'';
        // A script navigation can move the child without changing iframe.src.
        // 'src' delegation follows the element, never the new navigation URL.
        const src=typeof request.frameSource==='string'&&URL.canParse(request.frameSource)
          ? new URL(request.frameSource) : new URL(request.url);
        this.sourceOrigin=src.protocol==='about:'&&['blank','srcdoc'].includes(src.pathname)
          ? owner.origin : src.origin;
      }
      this.inheritedSandbox=request.frame ? combineSandbox(owner?.sandbox,request.sandbox)
        :owner?.sandbox?.includes('allow-popups-to-escape-sandbox')?null:owner?.sandbox??null;
      this.opener=!request.frame&&!request.noopener&&!owner?.ephemeral?owner:null;
      this.ephemeral=this.parent&&(this.parent.ephemeral||request.credentialless===true)?
        this.parent.anonymousContext():null;
      this.name=typeof request.name==='string'?request.name.slice(0,1024):'';
      this.dimensions=size(request.size);
      this.depth=owner?owner.depth+1:0;
      this.top=this.parent?.top??this;
      this.partition=owner?'default':partition;
      nodes.set(this.id,this);
      if(owner){
        owner.children.add(this);
        if(this.parent||this.opener)owner.contacts.set(this.id,this);
      }
    }
    // One transient storage and network context per top-level document.
    // Descendants inherit it even when their own iframe lacks the attribute.
    anonymousContext(){
      return this.top.transient??=createEphemeral();
    }
    // Expose only routable child WindowProxy identities, never documents
    // or cross-origin URLs. Local children are managed by their renderer.
    framesOf(other){
      const frames=[];
      for(const child of other.children){
        if(child.parent!==other||child.closed||!child.send)continue;
        if(child!==this)this.contacts.set(child.id,child);
        frames.push({id:child.id,origin:child.origin});
      }
      return frames;
    }
    describe(other){
      if(!other||other.closed)return null;
      if(other===this)return {id:this.id};
      this.contacts.set(other.id,other);
      return {id:other.id,origin:other.origin,kind:other.parent?'frame':'window',
        parent:this.describe(other.parent),opener:this.describe(other.opener),frames:this.framesOf(other)};
    }
    storageAccessAllowed(){
      if(this.ephemeral||this.closed||!this.send||this.origin==='null'||!trustworthyHttpUrl(new URL(this.url))||
          this.sandbox&&!this.sandbox.includes('allow-storage-access-by-user-activation')||
          !storageHeaderAllows(this.permissionsPolicy,this.origin,this.origin))return false;
      return !this.parent||this.parent.storageAccessAllowed()&&
        storageHeaderAllows(this.parent.permissionsPolicy,this.parent.origin,this.origin)&&
        storageFrameAllows(this.frameAllow,this.parent.origin,this.origin,this.sourceOrigin);
    }
    canUseFirstPartyStorage(){
      if(!this.storageAccessAllowed())return false;
      const state=this.permissionSnapshot()['storage-access'];
      return state==='granted'||state!=='denied'&&this.partition==='default';
    }
    permissionSnapshot(){
      return this.ephemeral?{}:permissions.snapshot(this.origin,this.top.origin);
    }
    // Controller methods only. There is no operation in handle() that lets
    // a page grant a permission or choose the storage key for another page.
    setPermission({name,state,origin=this.origin,topOrigin=this.top.origin}){
      permissions.set(origin,topOrigin,name,state);
      for(const node of nodes.values()){
        if(node.origin===origin&&node.top.origin===topOrigin)
          node.permissionsChanged();
      }
    }
    permissionsChanged(){
      if(!this.canUseFirstPartyStorage())this.host?.closeFirstPartyStorage();
      this.send?.({op:'permissions',values:this.permissionSnapshot()});
    }
    resetPermissions(){
      permissions.reset();
      for(const node of nodes.values())node.permissionsChanged();
    }
    documentTarget(href){
      const matches=[];
      for(const node of nodes.values())
        if(!node.closed&&node.send&&node.url===href&&(!node.history||node.history.entries[node.history.index]?.page===node))
          matches.push(node);
      if(matches.length!==1)throw new Error('Expected one active browsing context for this URL');
      return matches[0];
    }
    attach(document,send){
      this.reset();
      this.url=document.url;
      this.policy=document.isolation;
      this.prerendering=document.prerendering===true;
      this.tabHidden=!!document.tabHidden;
      this.speculationBlocked=!!document.hideNonces;
      this.contentPolicies=document.contentPolicies;
      this.reportPolicies=document.reportPolicies;
      this.permissionsPolicy=document.permissionsPolicy;
      this.sandbox=document.sandbox??null;
      this.origin=document.error||sandboxedOrigin(this.sandbox)?'null':new URL(this.url).origin;
      this.send=send;
      if(this.tab&&this.opener){
        if(!openerCompatible(this.opener,new URL(this.url),this.policy)){
          this.opener.contacts.delete(this.id);
          this.opener.send?.({op:'closed',id:this.id});
          this.opener=null;
        }else{
          this.revision++;
          this.commitPopup();
        }
      }
      if(this.parent)for(const node of nodes.values()){
        if(node!==this&&node.contacts.has(this.parent.id))
          node.send?.({op:'frames',id:this.parent.id,frames:node.framesOf(this.parent)});
      }
      const history=this.history;
      if(history)history.entries[history.index].url=this.url;
      return {id:this.id,name:this.name,parent:this.describe(this.parent),opener:this.describe(this.opener),
        inheritedFeatures:this.parent?inheritedFeatures(this):undefined,
        storageAccessAllowed:this.storageAccessAllowed(),permissions:this.permissionSnapshot(),partitioned:this.partition!=='default',
        historyLength:history?.entries.length??this.popupHistory?.entries.length,popup:!!this.owner&&!this.parent||!!this.tab?.popup,
        tabbed:!!this.top.tab};
    }
    popupLength(){
      return this.tab?.historyLength?.()??this.popupHistory?.entries.length??1;
    }
    commitPopup(){
      const visible=this.origin!=='null'&&this.origin===this.opener.origin;
      this.opener.send?.({op:'commit',id:this.id,origin:this.origin,revision:this.revision,
        url:visible?this.url:null,length:visible?this.popupLength():undefined});
    }
    popupEvent(op,href=this.url){
      if(this.opener&&this.origin!=='null'&&this.origin===this.opener.origin)
        this.opener.send?.({op,id:this.id,url:href,length:this.popupLength()});
    }
    // An opener keeps a stable WindowProxy. Unlike isolated history entries,
    // these documents replace the renderer on traversal, keeping only URLs.
    recordPopupURL(url,replace=false,delta=0,index=undefined){
      const history=this.popupHistory;
      if(!history)return;
      if(index!==undefined)history.index=index;
      else if(delta&&history.entries[history.index+delta]?.url===url)history.index+=delta;
      else if(!replace||history.index===-1){
        history.entries.length=++history.index;
        if(history.index>=50){history.entries.shift();history.index--}
      }
      history.entries[history.index]={url,revision:this.revision};
    }
    async traversePopup(delta){
      if(this.tab)return this.tab.traverse(delta);
      const history=this.popupHistory;
      if(!history||!this.host)return;
      const index=history.index+delta,entry=history.entries[index];
      if(!entry)return;
      if(delta&&entry.revision===this.revision&&
          await this.host.call('traverseSameDocument',delta,entry.url).catch(()=>false))return;
      if(history.entries[history.index+delta]!==entry||this.closed)return;
      await this.follow(new URL(entry.url),{historyIndex:index});
    }
    async setTabVisible(visible){
      this.tabHidden=!visible;
      const pending=[];
      for(const child of this.children){
        if(child.parent!==this||child.closed)continue;
        if(child.host)pending.push(child.host.call('setTabVisible',visible).catch(()=>{}));
        pending.push(child.setTabVisible(visible));
      }
      await Promise.all(pending);
    }
    hasRelatedTabs(){
      for(const node of nodes.values())if(node!==this&&node.tab)return true;
      return false;
    }
    // Retain a redirected iframe response only in the controller. The
    // embedding renderer can transfer it once into an isolated child, but
    // receives neither its contents nor its cross-origin destination URL.
    holdRedirect(url,response,credentialless=false){
      if(!this.send||this.closed||this.redirects.size>=8)return null;
      const id=crypto.randomUUID();
      const timer=setTimeout(()=>this.redirects.delete(id),10000);
      timer.unref?.();
      this.redirects.set(id,{url,response,timer,credentialless});
      return id;
    }
    reset(){
      this.speculations?.clear();
      this.speculations=null;
      this.send=null;
      for(const {timer} of this.redirects.values())clearTimeout(timer);
      this.redirects.clear();
      // Independent top-level tabs survive a navigation or a closed opener.
      // Subframes and speculative pages still belong to the old document.
      for(const child of this.children)if(!child.tab)child.close();
      this.transient?.close();
      this.transient=null;
      this.frameProfiles=null;
      this.contacts.clear();
    }
    requestClose(){
      if(this.closed||this.closing)return;
      if(this.parent||!this.send)return this.close();
      // A script-created window runs its lifecycle in its own renderer.
      // The close-self acknowledgement follows any last posted messages.
      // A stuck renderer must not keep the browsing context alive forever.
      this.closing=setTimeout(()=>this.close(),2000);
      this.send({op:'close-popup'});
    }
    close(){
      if(this.closed)return;
      this.closed=true;
      clearTimeout(this.closing);
      const history=this.history;
      if(history){
        const item=history.entries.find(item=>item.page===this);
        if(item)item.page=null;
      }
      this.job?.abort();
      this.reset();
      this.owner?.children.delete(this);
      nodes.delete(this.id);
      for(const other of nodes.values()){
        if(other.contacts.delete(this.id))other.send?.({op:'closed',id:this.id});
        if(other.opener===this)other.opener=null;
        if(other.owner===this&&other.tab)other.owner=null;
      }
      this.children.clear();
      this.host?.close();
      const tab=this.tab;
      this.tab=null;
      tab?.closed();
    }
    open(request,allowSpeculation=true){
      if(!token(request.id)||nodes.has(request.id))return;
      const deny=()=>this.send?.({op:'closed',id:request.id});
      if(this.closed||this.depth>=8||nodes.size>=17||typeof request.url!=='string'||!URL.canParse(request.url))return deny();
      const url=new URL(request.url);
      if(!http(new URL(this.url)))return deny();
      const tabs=!request.frame&&this.top.tab;
      const blank=tabs&&url.href==='about:blank';
      const blob=url.protocol==='blob:'&&!request.frame;
      if(blob){
        if(this.origin==='null'||url.origin!==this.origin||this.partition!=='default'||
          !(request.blob?.body instanceof Uint8Array)||request.blob.body.length>64*1024*1024||
          typeof request.blob.contentType!=='string'||request.blob.contentType.length>4096)return deny();
      }else if(!http(url)&&!blank)return deny();
      if(!request.frame&&this.sandbox&&!this.sandbox.includes('allow-popups'))return deny();
      if(request.sandbox!=null&&(!Array.isArray(request.sandbox)||request.sandbox.length>128||
          request.sandbox.some(t=>typeof t!=='string'||t.length>128||!/^allow-[a-z-]+$/.test(t))))return deny();
      const post=request.post==null?null:framePost(request.post);
      if(request.post!=null&&(!post||request.frame!==true||request.redirect!==undefined||
          this.sandbox&&!this.sandbox.includes('allow-forms')))return deny();
      let redirected;
      if(request.redirect!==undefined){
        const entry=this.redirects.get(request.redirect);
        if(!entry||request.frame!==true||entry.url!==url.href||
            entry.credentialless!==(request.credentialless===true&&!this.ephemeral))return deny();
        this.redirects.delete(request.redirect);
        clearTimeout(entry.timer);
        redirected=entry.response;
      }
      if(request.credentialless===true&&!createEphemeral)return deny();
      if(tabs){
        const child=new Context(this,request);
        tabs.open(child,url.href,{referrer:request.noreferrer?null:this.url,
          referrerPolicy:referrerPolicy(request.referrerPolicy),
          blob:blob?{...request.blob,origin:this.origin,policy:this.policy,
            contentPolicies:this.contentPolicies,reportPolicies:this.reportPolicies,hideNonces:this.speculationBlocked,
            permissionsPolicy:this.permissionsPolicy}:null});
        return;
      }
      if(allowSpeculation&&!request.frame&&request.noopener===true&&!request.noreferrer&&!request.name&&
          this.speculations?.matches(url.href,true)){
        const active=this.send;
        void this.speculations.take(url.href,true).then(async prepared=>{
          if(!this.send||this.send!==active||this.closed){prepared?.page?.close();return}
          const hidden=prepared?.page;
          if(hidden&&!hidden.closed){
            hidden.history={entries:[{url:prepared.activationURL??hidden.url,page:hidden}],index:0,busy:false};
            try{if(await hidden.host.activatePrerender(1,prepared.activationURL))return}catch{}
            hidden.close();
          }
          this.open(request,false);
        });
        return;
      }
      const child=new Context(this,request);
      // An auxiliary without an opener has no live WindowProxy references
      // back to the creator. Keep separate renderers for its history entries.
      if(!child.parent&&!child.opener)
        child.history={entries:[{url:url.href,page:child}],index:0,busy:false};
      else if(child.opener)child.popupHistory={entries:[],index:-1};
      const referrer=typeof request.referrer==='string'&&request.referrer.length<=65536?request.referrer:undefined;
      void child.navigate(url,this,{redirected,blob:blob?request.blob:null,post,opaqueOrigin:request.opaqueOrigin===true,referrer,referrerPolicy:referrerPolicy(request.referrerPolicy),noreferrer:request.noreferrer===true});
    }
    speculate(rules,policy){
      if(this.parent||this.ephemeral||this.prerendering||this.sandbox||this.speculationBlocked||
          this.origin==='null'||!trustworthyHttpUrl(new URL(this.url))||!Array.isArray(rules))return;
      rules=rules.slice(0,16);
      if(!this.owner||this.tab){
        (this.tab?.speculate??onSpeculate)?.(this.url,rules.filter(r=>!r?.blank),policy);
        if(this.tab)return;
        rules=rules.filter(r=>r?.blank===true);
      }else if(this.history){
        if(this.history.entries[this.history.index]?.page!==this)return;
      }else rules=rules.filter(r=>r?.action==='prefetch'||r?.blank);
      if(!rules.length&&!this.speculations)return;
      this.speculations??=new SpeculativeNavigation(network,async(response,signal,blank)=>{
        const owner=blank?this:this.owner;
        if(!owner||this.closed||owner.closed||nodes.size>=16||owner.depth>=8)return null;
        // Hidden pages have neither an opener nor a reference to the
        // initiator. They become history entries only after activation.
        const child=new Context(owner,{noopener:true,name:blank?'':this.name});
        signal.addEventListener('abort',()=>child.close(),{once:true});
        await child.navigate(new URL(response.url),this,{redirected:response,prerendering:true});
        return child.closed?null:child;
      });
      this.speculations.update(this.url,rules,policy);
    }
    async follow(url,options){
      const active=this.send;
      const entry=this.speculations;
      const pending=!options.post&&entry?entry.take(url.href):null;
      await this.host.call('beforeUnload').catch(()=>{});
      const prepared=await pending;
      if(this.closed||!this.send||this.send!==active)return;
      return this.navigate(url,this,{...options,redirected:prepared?.response});
    }
    async traverse(delta,url=null,options={}){
      const history=this.history;
      if(!history||history.busy||history.entries[history.index]?.page!==this)return;
      const index=history.index+delta;
      if(!url&&(index<0||index>=history.entries.length))return;
      history.busy=true;
      try{
        const owner=this.owner;
        const source={url:this.url,origin:this.origin,policy:this.policy};
        const pending=url&&!options.post&&this.speculations?this.speculations.take(url.href):null;
        await this.host.call('beforeUnload').catch(()=>{});
        const prepared=await pending;
        this.speculations?.clear();
        if(this.closed||owner.closed){prepared?.page?.close();return}
        let cached=false;
        if(delta&&this.cacheable&&!this.children.size&&nodes.size<16){
          try{cached=await this.host.freezeForHistory(()=>this.close())}catch{}
        }
        if(owner.closed||this.closed){prepared?.page?.close();return}
        if(!cached)this.close();
        if(url){
          for(const entry of history.entries.splice(index))entry.page?.close();
          history.entries.push({page:null,url:url.href});
        }
        history.index=index;
        // Bound retained processes, keeping the most recently left page.
        for(const [i,item] of history.entries.entries())
          if(i!==index&&item.page!==this)item.page?.close();
        const entry=history.entries[index];
        if(prepared?.page&&!prepared.page.closed){
          const hidden=prepared.page;
          entry.page=hidden;
          entry.url=prepared.activationURL??hidden.url;
          hidden.history=history;
          history.busy=false;
          try{if(await hidden.host.activatePrerender(history.entries.length,prepared.activationURL))return}catch{}
          hidden.close();
        }else if(prepared&&!prepared.page)options={...options,redirected:prepared.response};
        if(entry.page){
          const previous=entry.page;
          try{if(await previous.host.restoreFromHistory(history.entries.length))return}catch{}
          previous.close();
        }
        if(owner.closed||nodes.size>=17)return;
        const next=new Context(owner,{noopener:true,name:this.name});
        next.history=history;
        entry.page=next;
        history.busy=false;
        return next.navigate(new URL(entry.url),source,options);
      }finally{history.busy=false}
    }
    async navigate(url,source,{post=null,referrerPolicy='',referrer,noreferrer=false,redirected,blob=null,opaqueOrigin=false,prerendering=false,replace=false,historyIndex}={}){
      if(this.closed||!blob&&!http(url))return;
      // The embedding element checked its first URL. Later navigations
      // inside this child are fresh requests, including path restrictions.
      if(this.job&&this.checkObjectNavigation&&!this.checkObjectNavigation(url))return;
      this.job?.abort();
      const job=this.job=new AbortController();
      const current=()=>!this.closed&&this.job===job;
      try{
        if(this.inheritedUpgrade)upgradeInsecureURL(url);
        if(this.parent&&trustworthyHttpUrl(new URL(this.parent.url))&&!trustworthyHttpUrl(url))throw Error('Mixed content');
        const requestURL=source.url,transport=this.ephemeral?.network??network;
        const opaque=opaqueOrigin||source.origin==='null';
        const timing = {timeOrigin:performance.timeOrigin + performance.now()};
        const response=blob?{url:url.href,body:blob.body,contentType:blob.contentType,headers:[],status:200}:this.parent?
          redirected??await transport.subresource(url.href,opaque?'data:,':requestURL,this.destination,{
            topLevelURL:this.top.url,checkRedirect:this.checkObjectRedirect,timing,
            signal:job.signal,referrerPolicy,referrer:opaque?undefined:referrer,clientURL:requestURL,post,upgradeInsecure:this.inheritedUpgrade}):
          redirected??await transport.navigate(url.href,{referrer:noreferrer?null:requestURL,referrerPolicy,post,signal:job.signal});
        if(!current())return;
        timing.responseEnd = performance.timeOrigin + performance.now();
        const target=new URL(response.url);
        if(this.parent&&(this.destination==='object'||this.destination==='embed')&&
          (response.status<200||response.status>=300||response.status===204||response.status===205))
          throw Error('Embedded resource failed');
        if(!blob&&!http(target)||response.body.byteLength>64*1024*1024)throw Error('Invalid document');
        const policy=blob?source.policy:isolationPolicy(target.href,response.headers);
        if(this.parent){
          const ancestors=[];
          for(let p=this.parent;p;p=p.parent)ancestors.push(p.origin);
          if(!canEmbed(response,ancestors)||
            trustworthyHttpUrl(new URL(this.parent.url))&&!trustworthyHttpUrl(target)||
            this.parent.policy?.embedder&&!policy?.embedder&&!this.ephemeral)throw Error('Framing denied');
          if(policy)policy.isolated=false;
          this.partition=frameStoragePartition(this.top.url,target.href,this.parent.partition);
        }else if(this.opener&&!openerCompatible(this.opener,target,policy)){
          this.opener.contacts.delete(this.id);
          this.opener.send?.({op:'closed',id:this.id});
          this.opener=null;
        }
        // A foreign raster is a replaced image, not a new document.
        // Only hand a decoded and re-encoded raster to the embedder, never
        // the original cross-origin response, headers or metadata.
        if(this.parent&&(this.destination==='object'||this.destination==='embed')&&
            /^image\/(?!svg\+xml)/i.test(response.contentType)){
          await probeRasterImage(response.body);
          const bytes=await new Bun.Image(response.body).png().bytes();
          if(bytes.byteLength>64*1024*1024)throw Error('Embedded image too large');
          if(current())this.parent.send?.({op:'embedded-image',id:this.id,bytes});
          return;
        }
        const shown=displayDocument({url:response.url,contentType:response.contentType,body:response.body});
        const document={
          url:target.href,source:shown.source,contentType:shown.contentType,encoding:shown.encoding,pdf:shown.pdf,
          status:response.status,statusText:response.statusText,cookie:transport.documentCookie(target.href),
          credentialless:!!this.ephemeral,inheritedUpgrade:this.inheritedUpgrade,prerendering,tabHidden:this.top.tabHidden||this.top.tab?.active===false,
          sandbox:combineSandbox(this.inheritedSandbox,responseSandbox(response.headers)),
          referrer:response.referrer??'',referrerPolicy:responseReferrerPolicy(response.headers),
          refreshHeader:new Headers(response.headers).get('refresh'),
          navigationTiming:response.navigationTiming ?? {...timing, responseStatus:response.status,
            serverTiming:new Headers(response.rawHeaders ?? response.headers).get('server-timing'),
            ...(timing.crossedOrigin ? {redirectStart:0,redirectEnd:0,redirectCount:0} : {})},
          hideNonces:hasHeaderPolicy(response.headers),contentPolicies:responseContentPolicies(response.headers),reportPolicies:responseContentPolicies(response.headers,true),isolation:policy,
          permissionsPolicy:new Headers(response.headers).get('permissions-policy')??'',
          ...(blob?{blobOrigin:source.origin,contentPolicies:source.contentPolicies,reportPolicies:source.reportPolicies,
            hideNonces:source.speculationBlocked,permissionsPolicy:source.permissionsPolicy,referrerPolicy}:{}),
        };
        if(!current())return;
        if (this.host) {
          const unload = await this.host.call('hideDocument').catch(() => null);
          if (!current()) return;
          if (unload && this.origin !== 'null' && target.origin === this.origin && !sandboxedOrigin(document.sandbox))
            Object.assign(document.navigationTiming, unload);
        }
        this.reset();
        this.host?.close();
        this.url=target.href;
        this.origin=sandboxedOrigin(document.sandbox)?'null':target.origin;
        this.cacheable=!post&&!/\bno-store\b/i.test(new Headers(response.headers).get('cache-control')??'');
        // Only a same-origin opener may see a popup's final URL. Recheck
        // after redirects and for each subsequent same-document navigation.
        const popupOwner=()=>this.origin!=='null'&&this.origin===this.opener?.origin?this.opener:null;
        const updateURL=(href,replace=false,delta=0)=>{
          if(!current())return;
          this.url=href;
          this.recordPopupURL(href,replace,delta);
          this.popupEvent('location',href);
        };
        const host=this.host=spawn(this,{
          onNavigate:(href,download,fragment,submission)=>{
            if(!current()||download!==null)return;
            if(this.prerendering&&!fragment){this.close();return}
            if(fragment){updateURL(href);return;}
            const options={post:submission,referrerPolicy:document.referrerPolicy};
            if(this.history)void this.traverse(1,new URL(href),options);
            else void this.follow(new URL(href),options);
          },
          onHistoryState:updateURL,
        });
        if(this.parent)this.parent.send?.({op:'commit',id:this.id,origin:this.origin,url:null});
        else if(this.popupHistory){
          this.revision++;
          this.recordPopupURL(this.url,replace,0,historyIndex);
          if(this.opener)this.commitPopup();
        }
        if(this.parent){
          const {width,height,scale}=this.dimensions;
          await host.call('resize',width,height,scale);
        }else if(this.windowRect){
          const {width,height,x,y}=this.windowRect;
          await host.call('resize',width,height,1,1,x,y);
        }
        // Like an in-process frame, start with the embedding browser's
        // identity before the first page script can observe navigator.
        if(current()&&this.owner?.userAgent)await host.call('setUserAgent',this.owner.userAgent);
        if(!current())return;
        await host.call('loadDocument',document);
        if(!current())return;
        await host.call('whenLoaded');
        if(current())(this.parent??popupOwner())?.send?.({op:'load',id:this.id});
      }catch{
        if(current())this.close();
      }
    }
    handle(packet){
      if(this.closed||!this.send)return;
      const {op,id,slot,bytes}=packet;
      if(op==='speculate')return this.speculate(packet.rules,referrerPolicy(packet.policy));
      if(op==='open'){
        if(this.prerendering)return this.send({op:'closed',id});
        return this.open(packet);
      }
      if(op==='traverse'&&Number.isSafeInteger(packet.delta)){
        if(this.tab||this.popupHistory)void this.traversePopup(packet.delta);
        else if(this.history)void this.traverse(packet.delta);
        else if(!this.owner)onTraverse?.(packet.delta);
        return;
      }
      if(op==='popup-ready'){
        const {ticket,revision,until,didTimeout}=packet;
        if(this.opener&&this.origin!=='null'&&this.opener.origin===this.origin&&revision===this.revision&&
            (ticket>>>0)===ticket&&Number.isFinite(until)&&typeof didTimeout==='boolean'){
          this.opener.send?.({op,id:this.id,ticket,revision,until,didTimeout});
        }
        return;
      }
      if(op==='disown'){this.opener=null;return;}
      if(op==='close-self'){
        if(this.tab?.popup)this.close();
        else if(this.owner&&!this.parent){
          if(this.history)for(const entry of this.history.entries)entry.page?.close();
          else this.close();
        }
        return;
      }
      if(op==='paint'){
        const {width,height,pixels}=packet;
        if(this.parent&&Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&
          width<=12288&&height<=12288&&pixels instanceof Uint8Array&&pixels.byteLength===width*height*4&&pixels.byteLength<=64*1024*1024)
          this.parent.send?.({op:'paint',id:this.id,width,height,pixels});
        return;
      }
      const target=this.contacts.get(id);
      if(!target||target.closed)return;
      if(op==='packet'){
        if(!Number.isSafeInteger(slot)||bytes!==null&&(!(bytes instanceof ArrayBuffer)||bytes.byteLength>64*1024*1024))return;
        if(slot===0&&packet.wanted!==null&&packet.wanted!==target.origin)return;
        if(!target.send)return;
        // Module sharing follows the sending and receiving agent cluster,
        // independent of document.domain and of renderer process boundaries.
        // Opaque origins never share. Isolated clusters are origin keyed.
        const allowModules=!!packet.modules && !packet.opaque && this.origin!=='null' && target.origin!=='null' &&
          (this.origin===target.origin || !this.policy?.isolated && !target.policy?.isolated &&
            !this.policy?.originKeyed && !target.policy?.originKeyed && siteOf(this.origin)===siteOf(target.origin));
        target.send({op:'packet',from:target.describe(this),origin:packet.opaque?'null':this.origin,slot,
          bytes:packet.modules&&!allowModules?null:bytes,allowModules});
      }else if(op==='popup-idle'||op==='popup-cancel'||op==='popup-traverse'){
        const {ticket,revision,timeout,delta}=packet;
        if(target.opener!==this||this.origin==='null'||target.origin!==this.origin||target.revision!==revision)return;
        if(op==='popup-traverse'){
          if(Number.isSafeInteger(delta))void target.traversePopup(delta);
        }else if(ticket>0&&(ticket>>>0)===ticket&&(op==='popup-cancel'||(timeout>>>0)===timeout)){
          target.send?.({op,ticket,revision,timeout});
        }
      }else if(op==='navigate'&&target.owner===this&&typeof packet.url==='string'&&URL.canParse(packet.url)){
        const destination=new URL(packet.url);
        if(target.tab){
          if(http(destination))target.tab.navigate(destination.href,{referrer:this.url,activate:packet.activate===true});
        }else void target.navigate(destination,this,{replace:!!packet.replace});
      }else if(op==='close'&&target.owner===this){
        target.requestClose();
      }else if(op==='resize'&&target.parent===this){
        const {width,height,scale}=target.dimensions=size(packet.size);
        target.host?.call('resize',width,height,scale).catch(()=>{});
      }else if(op==='press'&&target.parent===this&&target.host){
        const {key,options}=packet;
        if(typeof key!=='string'||key.length>256)return;
        const args={repeat:options?.repeat===true,
          modifiers:Number.isSafeInteger(options?.modifiers)?options.modifiers&15:0};
        if(typeof options?.code==='string'&&options.code.length<=128)args.code=options.code;
        if(Number.isSafeInteger(options?.keyCode))args.keyCode=options.keyCode&65535;
        if(options?.eventType==='keyup'||options?.eventType==='keydown')args.eventType=options.eventType;
        target.host.call('press',key,args).catch(()=>{});
      }else if(op==='type'&&target.parent===this&&target.host){
        if(typeof packet.text==='string')target.host.call('type',packet.text).catch(()=>{});
      }else if(target.parent===this&&target.host&&['move','click','wheel'].includes(op)){
        const {x,y,dx,dy,options}=packet;
        if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||
          x>=target.dimensions.width||y>=target.dimensions.height)return;
        const args={modifiers:Number.isSafeInteger(options?.modifiers)?options.modifiers&15:0};
        if(op==='wheel'){
          if(Number.isFinite(dx)&&Number.isFinite(dy))target.host.call('wheel',x,y,dx,dy,
            {...args,scrollViewport:options?.scrollViewport!==false}).catch(()=>{});
          return;
        }
        if(['down','up'].includes(options?.phase))args.phase=options.phase;
        if(['left','middle','right',0,1,2].includes(options?.button))args.button=options.button;
        if([1,2,3].includes(options?.clickCount))args.clickCount=options.clickCount;
        target.host.call(op,x,y,args).then(result=>{
          if(op!=='click'||target.closed||!result||result.download||result.fragmentFrom)return;
          const href=typeof result==='string'?result:result.url;
          if(href&&URL.canParse(href))void target.navigate(new URL(href),target);
        },()=>{});
      }
    }
  }
  return new Context();
}
