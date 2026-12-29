import {tabButtonAt} from './paint/tab-controls.js';

// A browser viewport follows the selected top-level page. The per-page
// renderer, history, compositor, and document stay in place while hidden.
// Embedder listeners and the CDP connection stay with the viewport.
export class BrowserTabs {
  #tabs=[];
  #current;
  #wanted;
  #next=1;
  #pressed=null;
  #closed=false;
  #closing=new Set();
  #options;
  #createPage;
  #listeners={frame:new Set(),lifecycle:new Set(),download:new Set(),announcement:new Set(),navigation:new Set()};
  #dialog;
  #downloadBehavior;
  #viewport;
  #userAgent;
  constructor(options,createPage){
    this.#options=options;
    this.#createPage=createPage;
    this.#viewport={deviceScaleFactor:1,...options.initialViewport};
    const root=this.#create(null,null);
    root.ready=root.active=true;
    this.#current=root;
    this.ready=root.page.ready;
    this.context=this.#view();
  }
  get sandbox(){return this.#current.page.sandbox}
  get rendererPid(){return this.#current.page.rendererPid}
  get sparePid(){return this.#current.page.sparePid}
  #notify(kind,...args){
    for(const listener of this.#listeners[kind]){
      try{listener(...args)}catch(error){console.error('Tab listener failed',error.message)}
    }
  }
  #create(node,opener){
    const tabs=this;
    const controller=new AbortController();
    const tab={
      id:this.#next++,node,openerId:opener?.id,popup:!!node,active:false,ready:false,
      signal:controller.signal,abort:()=>controller.abort(),
      get multiple(){return tabs.#multiple()},
      open:(child,url,options)=>this.#open(tab,child,url,options),
      closed:()=>this.#remove(tab),
      navigate:(url,options)=>this.#navigate(tab,url,options),
    };
    if(node)node.tab=tab;
    this.#tabs.push(tab);
    const options={...this.#options,initialViewport:this.#viewport,tab};
    if(node){
      // Popups always use the sandboxed web renderer. A spare per hidden
      // popup would almost double the process count.
      options.allowHostJs=false;
      options.spareRenderer=false;
      if(options.profile)options.profile=popupStorage(options.profile);
    }
    const page=tab.page=this.#createPage(options);
    const ctx=page.context;
    if(this.#downloadBehavior)ctx.setDownloadBehavior(this.#downloadBehavior);
    if(this.#userAgent)ctx.setUserAgent(this.#userAgent);
    ctx.onFrame(frame=>{if(tab.active)this.#notify('frame',frame)});
    ctx.onLifecycle(name=>{if(tab.active)this.#notify('lifecycle',name)});
    ctx.onAnnouncement(event=>{if(tab.active)this.#notify('announcement',event)});
    ctx.onDownload((...args)=>this.#notify('download',...args));
    ctx.onNavigated(event=>{if(tab.active)this.#notify('navigation',event)});
    ctx.onDialog((...args)=>{if(tab.active)this.#dialog?.(...args)});
    return tab;
  }
  #open(opener,node,url,options){
    if(this.#closed){node.close();return}
    const tab=this.#create(node,opener);
    this.#wanted=tab;
    void this.#navigate(tab,url,{...options,initial:true});
  }
  async #navigate(tab,url,options){
    if(options.activate)this.#wanted=tab;
    const sequence=tab.navigation=(tab.navigation??0)+1;
    try{
      await tab.page.ready;
      if(tab.signal.aborted||sequence!==tab.navigation)return;
      const result=await tab.page.context.navigate(url,options);
      if(tab.signal.aborted||sequence!==tab.navigation)return;
      if(result===null){
        if(!tab.ready)tab.node.close();
        return;
      }
      tab.ready=true;
      if(this.#wanted===tab)this.#select(tab);
      else if(tab.active)this.#notify('navigation',{url:tab.page.context.url,sameDocument:false});
      else this.#notify('frame');
    }catch(error){
      if(tab.signal.aborted)return;
      console.error('Tab navigation failed',error.message);
      if(!tab.ready)tab.node.close();
    }
  }
  #multiple(){
    return this.#tabs.length>1&&this.#tabs.some(tab=>tab!==this.#current&&tab.ready);
  }
  #previous(){
    const list=this.#tabs.filter(tab=>tab.ready);
    return list[(list.indexOf(this.#current)+list.length-1)%list.length];
  }
  #select(tab){
    this.#wanted=null;
    const old=this.#current;
    if(!tab||old===tab||!tab.ready)return;
    old.active=false;
    tab.active=true;
    this.#current=tab;
    if(!old.signal.aborted)old.page.setVisible(false)?.catch(()=>{});
    tab.page.setVisible(true)?.catch(()=>{});
    const ctx=tab.page.context;
    this.#notify('navigation',{url:ctx.url,sameDocument:false,tabChanged:true,tabId:tab.id,
      previousTab:old.page.context,tab:ctx,history:ctx.navigationState()});
    this.#notify('frame');
  }
  #remove(tab){
    if(this.#closed||tab.signal.aborted)return;
    const previous=this.#previous();
    tab.abort();
    if(this.#wanted===tab)this.#wanted=null;
    this.#tabs.splice(this.#tabs.indexOf(tab),1);
    if(tab.active){
      // Prefer the page that opened this one, even across noopener. This
      // is a UI relationship only and never exposes a WindowProxy.
      const opener=this.#tabs.find(t=>t.ready&&t.id===tab.openerId);
      let next=opener??(previous!==tab?previous:null);
      if(!next){
        // A final script-opened tab may close itself after its opener was
        // closed manually. Keep the shell usable with an empty document.
        next=this.#create(null,null);
        next.ready=true;
        next.page.ready.catch(()=>{});
      }
      this.#select(next);
    }else this.#notify('frame');
    if(this.#pressed?.tab===tab)this.#pressed.cancelled=true;
    if(!this.#options.profile)tab.page.close();
    else{
      const done=Promise.resolve(tab.page.drainStorage()).catch(()=>{}).finally(()=>{
        tab.page.close();
        this.#closing.delete(done);
      });
      this.#closing.add(done);
    }
  }
  #button(x,y){
    return this.#multiple()&&!this.#current.page.context.dialogState
      ?tabButtonAt(x,y,this.#viewport):null;
  }
  async #click(x,y,options={}){
    const tab=this.#current,hit=this.#button(x,y);
    const left=options.button==null||options.button==='left'||options.button===0;
    if(options.phase==='down'){
      this.#pressed={tab,hit,left};
      if(hit)return null;
    }else if(options.phase==='up'){
      const pressed=this.#pressed;
      this.#pressed=null;
      if(pressed&&(pressed.tab!==tab||pressed.cancelled))return null;
      if(pressed?.hit||!pressed&&hit){
        if(pressed?.hit===hit&&pressed.left&&left)this.#activate(hit);
        return null;
      }
    }else if(hit){
      if(left)this.#activate(hit);
      return null;
    }
    const navigation=await tab.page.context.click(x,y,options);
    return tab.active?navigation:null;
  }
  #activate(hit){
    if(hit==='previous')this.#select(this.#previous());
    else if(hit==='close'&&this.#multiple())this.#current.node.close();
  }
  #view(){
    const owner=this;
    const current=()=>owner.#current.page.context;
    const listen=kind=>listener=>{
      const set=owner.#listeners[kind];
      set.add(listener);
      return ()=>set.delete(listener);
    };
    const view={
      get url(){return current().url},
      get viewport(){return current().viewport},
      get userAgent(){return current().userAgent},
      get dialogState(){return current().dialogState},
      get tabId(){return owner.#current.id},
      onFrame:listen('frame'),onLifecycle:listen('lifecycle'),onDownload:listen('download'),onAnnouncement:listen('announcement'),
      onNavigated:listen('navigation'),
      onDialog(handler){owner.#dialog=handler},
      setDownloadBehavior(options){
        owner.#downloadBehavior=options;
        for(const tab of owner.#tabs)tab.page.context.setDownloadBehavior(options);
      },
      resize(width,height,deviceScaleFactor=1){
        owner.#viewport={width,height,deviceScaleFactor};
        return owner.#broadcast('resize',[width,height,deviceScaleFactor]);
      },
      setUserAgent(value){
        owner.#userAgent=value;
        return owner.#broadcast('setUserAgent',[value]);
      },
      move(x,y,options){
        if(owner.#pressed?.hit||owner.#button(x,y))return;
        return current().move(x,y,options);
      },
      pointerButton(x,y,button,state,options={}){
        return owner.#click(x,y,{...options,button:button===273?'right':button===274?'middle':'left',phase:state?'down':'up'});
      },
      click:(...args)=>owner.#click(...args),
      async screenshot(options){
        // An encode in flight on the previous compositor must never
        // overwrite a newly selected page or resurrect its buttons.
        const tab=owner.#current,multi=owner.#multiple();
        let data;
        try{data=await tab.page.context.screenshot(options)}
        catch(error){if(tab===owner.#current)throw error}
        if(tab===owner.#current&&multi===owner.#multiple())return data;
        return current().screenshot(options);
      },
    };
    for(const method of ['navigate','reload','goBack','goForward','title','evaluate','resourceContent','addInitScript',
      'removeInitScript','handleDialog','lifecycleState','scrollOffset','scroll','press','type','setInputFiles',
      'getWindowRect','setWindowRect','minimizeWindow',
      'setPermission','resetPermissions','clickDocument','accessibility','cdp','close']){
      if(current()[method])view[method]=(...args)=>current()[method](...args);
    }
    return view;
  }
  #broadcast(method,args){
    for(const tab of this.#tabs)if(!tab.active)
      Promise.resolve(tab.page.context[method](...args)).catch(()=>{});
    return this.#current.page.context[method](...args);
  }
  drainStorage(){
    return Promise.all([...this.#closing,...this.#tabs.map(tab=>tab.page.drainStorage())]);
  }
  close(){
    this.#closed=true;
    this.#pressed=null;
    for(const tab of this.#tabs){
      tab.abort();
      tab.node?.close();
      tab.page.close();
    }
    this.#tabs=[];
  }
}

// localStorage and the on-disk profile are shared. sessionStorage stays
// with this tab across renderer swaps and cannot erase the opener's session.
function popupStorage(profile){
  const sessions=new Map();
  return {
    async snapshot(origin){
      const {local}=await profile.snapshot(origin);
      return {origin,local,session:[...sessions.get(origin)??[]]};
    },
    update(origin,changes,sender){
      if(!Array.isArray(changes))return;
      const local=[];
      for(const change of changes){
        if(!Array.isArray(change))continue;
        const [kind,key,value]=change;
        if(kind==='local'){local.push(change);continue}
        if(kind!=='session')continue;
        let data=sessions.get(origin);
        if(!data)sessions.set(origin,data=new Map());
        if(key===null&&value===null)data.clear();
        else if(typeof key==='string'){
          if(value===null)data.delete(key);
          else if(typeof value==='string')data.set(key,value);
        }
      }
      if(local.length)profile.update(origin,local,sender);
    },
    closeTab(){sessions.clear()},
  };
}
