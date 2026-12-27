// Methods borrowed from another window's History.prototype must operate on
// their receiver, not the window in which the function was created.
const histories = new WeakMap();

// A same-origin opener can traverse a popup's joint session history. Keep
// the History object bound to the original document while its WindowProxy
// survives cross-document navigation. No state snapshots cross the channel.
export function installPopupHistory(proxy, History, handle, check, DOMException) {
  let revision, history;
  Object.defineProperty(proxy, 'history', {get() {
    check();
    const current = handle.revision();
    if (history && revision === current) return history;
    const active = () => {
      check();
      if (handle.closed() || current !== handle.revision())
        throw new DOMException('The document is not fully active', 'SecurityError');
    };
    revision = current;
    history = Object.create(History.prototype);
    histories.set(history, {
      go(delta) {
        active();
        const amount = +delta | 0;
        active();
        handle.traverse(amount);
      },
      read(key) {
        active();
        if (key === 'length') return handle.historyLength();
        return key === 'state' ? null : 'auto';
      },
      change: unsupported, setRestoration: unsupported,
    });
    function unsupported() {
      active();
      throw new DOMException('Remote history updates are unavailable', 'NotSupportedError');
    }
    return history;
  }});
}

// HTML "can have its URL rewritten", also checked on receipt from the renderer.
export function canRewriteHistoryUrl(current, target) {
  if (current.protocol !== target.protocol || current.host !== target.host ||
      current.username !== target.username || current.password !== target.password) return false;
  if (current.protocol === "http:" || current.protocol === "https:") return true;
  return current.pathname === target.pathname && (current.protocol === "file:" || current.search === target.search);
}

// A same-document traversal retains the live document and its listeners.
// Only the embedder may load another document. State snapshots never travel
// over the controller pipe.
export function historyBinding(location,baseUrl,commitUrl,traverse=()=>{},length=1,options={}){
  const {clone=structuredClone,queue=fn=>setTimeout(fn,0),active=()=>true,
    error=(name,message)=>name==='TypeError'?new TypeError(message):new DOMException(message,name)}=options;
  // Limit bursts of synchronous state changes (and the resulting controller
  // traffic) per document. Validate arguments even during a throttled burst.
  const now=options.now??(()=>performance.now());
  let intervalStart=now(),changes=0;
  const seed=options.seed;
  const entries=seed?.entries??[{url:location.href,classic:null,state:undefined,doc:{}}];
  let index=seed?.index??0,restoration='auto',value=null,initialized=!seed;
  if(seed)length=entries.length;
  const write=v=>v==null?v:(options.serialize??clone)(v);
  const read=v=>v==null?v:(options.deserialize??clone)(v);
  const current=()=>entries[index];
  const requireActive=()=>{
    if(!active())throw error('SecurityError','The document is not fully active');
  };
  const timeline={
    entries,current,active,serialize:write,deserialize:read,
    sameDocument:entry=>entry.doc===current().doc,
    get index(){return index},
    get length(){return length},
    get restoration(){return restoration},
    commit(type,url,{classic=null,state,delta=0,notify=true,source}={}){
      const from=current();
      let removed=[];
      if(type==='traverse'){
        const next=index+delta;
        if(!delta||!entries[next]||entries[next].url!==url)return false;
        index=next;
      }else if(type==='push'){
        removed=entries.splice(++index);
        length+=1-removed.length;
        entries.push({url,classic,state,doc:from.doc});
      }else if(type==='replace'){
        removed=[from];
        entries[index]={url,classic,state,doc:from.doc};
      }else throw error('TypeError','Invalid history change');
      value=read(current().classic);
      initialized=true;
      if(notify)commitUrl(url,type!=='push',delta);
      timeline.changed?.({type,from,entry:current(),removed,source});
      return true;
    },
    traverse(delta,url=undefined){
      const entry=entries[index+delta];
      if(!active()||!delta||!entry||url!==undefined&&url!==entry.url)return false;
      if(timeline.onTraverse)return timeline.onTraverse(entry,delta);
      const previous=current();
      timeline.commit('traverse',entry.url,{delta});
      options.pop?.(value,previous.url,entry.url);
      return true;
    },
    go(delta){
      requireActive();
      const amount=+delta|0;
      queue(()=>{
        if(!active())return;
        if(!timeline.traverse(amount))traverse(amount);
      });
    },
    change(data,url,push){
      requireActive();
      const classic=write(data);
      let href=location.href;
      if(url!=null&&url!==''){
        let target;
        try{target=options.parseURL?options.parseURL(url):new URL(url,baseUrl())}catch{}
        if(!target||!canRewriteHistoryUrl(new URL(href),target))
          throw error('SecurityError',"History state URL must have the document's origin.");
        href=target.href;
      }
      if(!active())return;
      const time=now();
      if(time-intervalStart>=10000){changes=0;intervalStart=time}
      if(changes>=200)return;
      changes++;
      if(timeline.onClassic)return timeline.onClassic(href,push,classic);
      timeline.commit(push?'push':'replace',href,{classic,state:push?undefined:current().state});
    },
    read(key){
      requireActive();
      if(key==='length')return length;
      if(key==='state'){
        if(!initialized){value=read(current().classic);initialized=true;}
        return value;
      }
      return restoration;
    },
    setRestoration(mode){
      if(mode!=='auto'&&mode!=='manual')return;
      requireActive();
      restoration=mode;
    },
  };
  const receiver=object=>{
    const record=histories.get(object);
    if(!record)throw error('TypeError','Illegal invocation');
    return record;
  };
  const change=(object,args,push)=>{
    const record=receiver(object);
    if(args.length<2)throw error('TypeError','History requires data and a title');
    if(typeof args[1]==='symbol'||typeof args[2]==='symbol')throw error('TypeError','Expected a string');
    String(args[1]);
    record.change(args[0],args[2]==null?null:String(args[2]),push);
  };
  function History(){throw error('TypeError','Illegal constructor')}
  History.prototype={
    get length(){return receiver(this).read('length')},
    get state(){return receiver(this).read('state')},
    get scrollRestoration(){return receiver(this).read('restoration')},
    set scrollRestoration(value){receiver(this).setRestoration(String(value))},
    back(){receiver(this).go(-1)},
    forward(){receiver(this).go(1)},
    go(delta=0){receiver(this).go(delta)},
    pushState(data,title,url=undefined){change(this,arguments,true)},
    replaceState(data,title,url=undefined){change(this,arguments,false)},
  };
  Object.defineProperties(History.prototype,{
    constructor:{value:History,configurable:true,writable:true},
    [Symbol.toStringTag]:{value:'History',configurable:true},
  });
  const history=Object.create(History.prototype);
  histories.set(history,timeline);
  return {History,history,timeline,setLength(v){length=v},pushEntry(replace){
    timeline.commit(replace?'replace':'push',location.href,{state:current().state,notify:false});
  }};
}
