import {encodingString} from './encoding-string.js';
import {fontFaceSources, fontFaceUnicodeRanges} from '../style/computed-style.js';
import {fontWeightRange} from '../style/font-weight-values.js';
import {serializeFontFamilyName} from '../style/font-family-values.js';
import {parseCanvasFont} from './canvas-text.js';
import {matchingFontFaces} from './font-loading.js';

// Cross-realm brands never consult author properties or Proxy traps.
const faces = new WeakMap(), sets = new WeakMap(), iterators = new WeakMap(), loadEvents = new WeakMap(), documentOwners = new WeakMap();
const bufferLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength').get;
const typed = Object.getPrototypeOf(Uint8Array.prototype);
const viewBuffer = Object.getOwnPropertyDescriptor(typed, 'buffer').get;
const viewOffset = Object.getOwnPropertyDescriptor(typed, 'byteOffset').get;
const viewLength = Object.getOwnPropertyDescriptor(typed, 'byteLength').get;
const dataBuffer = Object.getOwnPropertyDescriptor(DataView.prototype, 'buffer').get;
const dataOffset = Object.getOwnPropertyDescriptor(DataView.prototype, 'byteOffset').get;
const dataLength = Object.getOwnPropertyDescriptor(DataView.prototype, 'byteLength').get;
const stretchNames = {'ultra-condensed':50,'extra-condensed':62.5,condensed:75,'semi-condensed':87.5,normal:100,
  'semi-expanded':112.5,expanded:125,'extra-expanded':150,'ultra-expanded':200};
const defaults = {style:'normal',weight:'normal',stretch:'normal',unicodeRange:'U+0-10FFFF',display:'auto'};

function binary(value) {
  let length;
  try { length = bufferLength.call(value); } catch {}
  // A detached ArrayBuffer passes its brand check but throws on constructing
  // the view. Do not silently reinterpret it as the string "[object ...]".
  if (length !== undefined) {
    if(length>32*1024*1024)throw new RangeError('Font buffer exceeds the renderer limit');
    return new Uint8Array(value, 0, length).slice();
  }
  if (!ArrayBuffer.isView(value)) return null;
  let buffer, offset;
  try { buffer=viewBuffer.call(value);offset=viewOffset.call(value);length=viewLength.call(value); }
  catch { buffer=dataBuffer.call(value);offset=dataOffset.call(value);length=dataLength.call(value); }
  bufferLength.call(buffer); // BufferSource is not [AllowShared].
  if(length>32*1024*1024)throw new RangeError('Font buffer exceeds the renderer limit');
  return new Uint8Array(buffer, offset, length).slice();
}
function descriptor(name, value) {
  const text=value.trim(), keyword=text.toLowerCase();
  if (name==='weight') {const range=fontWeightRange(text);return range ? {weight:range} : null;}
  if (name==='style') return /^(normal|italic|oblique)$/.test(keyword) ? {style:keyword} : null;
  if (name==='display') return /^(auto|block|swap|fallback|optional)$/.test(keyword) ? {display:keyword} : null;
  if (name==='stretch') {
    const values=keyword.split(/\s+/).map(s=>stretchNames[s] ?? (/^(?:\d+(?:\.\d*)?|\.\d+)%$/.test(s)?parseFloat(s):NaN));
    return values.length<=2 && values.every(v=>Number.isFinite(v)&&v>0)
      ? {stretch:[Math.min(...values),Math.max(...values)]} : null;
  }
  if (name==='unicodeRange') {
    for (const token of text.split(',')) {
      const match=/^\s*U\+([\da-f]{1,6})(?:-([\da-f]{1,6}))?\s*$|^\s*U\+([\da-f]{0,5}\?{1,6})\s*$/i.exec(token);
      if(!match || match[3]?.length>6)return null;
      const low=parseInt(match[3]?.replaceAll('?','0')??match[1],16),high=parseInt(match[3]?.replaceAll('?','f')??match[2]??match[1],16);
      if(low>0x10ffff || low>high)return null;
    }
    return {unicodeRanges:fontFaceUnicodeRanges(text)};
  }
  return null;
}

export function createFontLoadingAPI({global, targets, Event, queueTask, callPage, backend, createBackend, prepare, document, baseURL}) {
  let disposed=false, context=null, stopFaces=null;
  const subscriptions=new Set(), owned=new Set(), pendingFaces=new Set(), cssObjects=new WeakMap();
  const documentSets=new WeakMap(), detachedBackends=new Set();
  const intrinsics=()=>context??global()??globalThis;
  const error=(name,message)=>name==='TypeError' ? new (intrinsics().TypeError)(message) : new (intrinsics().DOMException)(message,name);
  const string=value=>encodingString(value,error);
  const required=(count,n)=>{if(count<n)throw error('TypeError','Missing required argument');};
  const brand=(map,value)=>{const record=map.get(value);if(!record)throw error('TypeError','Illegal invocation');return record;};
  const array=values=>{const result=new (intrinsics().Array)();for(const value of values)result.push(value);return result;};
  const promise=()=>{let resolve,reject;const value=new (intrinsics().Promise)((yes,no)=>{resolve=yes;reject=no;});return {value,resolve,reject,settled:false};};
  const translated=cause=>error(cause?.name==='AbortError'?'AbortError':cause?.name==='SyntaxError'?'SyntaxError':'NetworkError',cause?.message??'Font loading failed');

  function update(record) {
    if(disposed)return;
    record.status=record.backend.status(record.face);
    if(record.status==='error'&&!record.error)record.error=translated(record.backend.failure(record.face));
    if(record.loaded&&!record.loaded.settled && (record.status==='loaded'||record.status==='error')) {
      record.loaded.settled=true;pendingFaces.delete(record.pendingReference);
      if(record.status==='loaded')record.loaded.resolve(record.object);
      else record.loaded.reject(record.error);
    }
  }
  function loaded(record) {
    record.loaded??=record.promise();
    record.update();
    record.trackPending();
    return record.loaded.value;
  }
  function retain(record) {
    // The backend already retains descriptors/resources. It must not retain
    // an otherwise unreachable script FontFace and its whole page realm.
    owned.add(new WeakRef(record));
    if(!stopFaces) {
      stopFaces=backend.subscribe(()=>{
        // CSS rules with identical source descriptors may share a resource.
        // Every live wrapper must observe its completion, not just the rule
        // whose text run first requested the download.
        for(const reference of owned){const record=reference.deref();if(record)record.update();else owned.delete(reference);}
      });
      subscriptions.add(stopFaces);
    }
  }
  function recordFace(object,face,owner,values,css=false) {
    const record={object,face,backend:owner,values,loaded:null,error:null,status:owner.status(face),sets:new Set(),css,promise};
    record.update=()=>update(record);
    record.trackPending=()=>{if(!record.loaded.settled)pendingFaces.add(record.pendingReference??=new WeakRef(record));};
    faces.set(object,record);
    if(owner===backend)retain(record);
    return record;
  }
  function attachResource(face,owner) {
    if(!face.resourceFor)Object.defineProperties(face,{owner:{value:owner},resourceFor:{value:()=>owner.resource(face)}});
  }
  function wrap(face,owner) {
    let object=cssObjects.get(face);
    if(object)return object;
    object=Object.create(FontFace.prototype);
    const range=(values,suffix='')=>values[0]===values[1]?values[0]+suffix:values.map(v=>v+suffix).join(' ');
    const values={...defaults,family:face.family,style:face.style??'normal',weight:range(face.weight??[400,400]),
      stretch:range(face.stretch??[100,100],'%'),unicodeRange:(face.unicodeRanges??[[0,0x10ffff]]).map(([a,b])=>'U+'+a.toString(16).toUpperCase()+'-'+b.toString(16).toUpperCase()).join(', '),display:face.display??'auto'};
    attachResource(face,owner);owner.defineFace(face,true);
    recordFace(object,face,owner,values,true);cssObjects.set(face,object);return object;
  }
  function FontFace(family, source, options=undefined) {
    if(!new.target)throw error('TypeError','FontFace requires new');required(arguments.length,2);
    family=string(family);
    let bytes;
    try { bytes=binary(source); } catch { throw error('TypeError','Invalid, shared, or detached font buffer'); }
    if(!bytes)source=string(source);
    if(options!=null && typeof options!=='object' && typeof options!=='function')throw error('TypeError','FontFace descriptors must be an object');
    const values={family,...defaults}, parsed={family,sources:bytes?[{bytes}]:fontFaceSources(source,baseURL(),true)};
    let failure=null;
    // Dictionary conversion finishes before descriptor parsing takes effect;
    // author getter/conversion exceptions escape with their original identity.
    for(const name of Object.keys(defaults).sort()) {
      const value=options?.[name];values[name]=value===undefined?defaults[name]:string(value);
    }
    for(const name of Object.keys(defaults)) {
      const result=descriptor(name,values[name]);
      if(result)Object.assign(parsed,result);else failure??=error('SyntaxError','Invalid font '+name);
    }
    if(!parsed.sources.length)failure??=error('SyntaxError','Invalid font source');
    backend??=createBackend();
    attachResource(parsed,backend);backend.defineFace(parsed);
    const record=recordFace(this,parsed,backend,values);
    if(failure)backend.failFace(parsed,failure);
    else if(bytes)backend.initializeBinary(parsed);
    record.update();
  }
  Object.defineProperty(FontFace.prototype,Symbol.toStringTag,{value:'FontFace',configurable:true});
  for(const name of ['family',...Object.keys(defaults)])Object.defineProperty(FontFace.prototype,name,{enumerable:true,configurable:true,
    get(){const record=brand(faces,this);return name==='family'?serializeFontFamilyName(record.face.family):record.values[name];},set(value){
      const record=brand(faces,this);value=string(value);
      const parsed=name==='family'?{family:value}:descriptor(name,value);
      if(!parsed)throw error('SyntaxError','Invalid font '+name);
      if(record.values[name]===value)return;
      record.values[name]=value;Object.assign(record.face,parsed);
      record.backend.changedFace(record.face);
      for(const reference of record.sets) {
        const set=reference.deref();
        if(!set)record.sets.delete(reference);
        else if(set.backend!==record.backend)set.backend.changedFace(record.face);
      }
    }});
  Object.defineProperties(FontFace.prototype,{
    status:{enumerable:true,configurable:true,get(){return brand(faces,this).status;}},
    loaded:{enumerable:true,configurable:true,get(){return loaded(brand(faces,this));}},
    load:{enumerable:true,configurable:true,writable:true,value:function(){
      let r;try {r=brand(faces,this);}catch(cause){const out=promise();out.reject(cause);return out.value;}
      const result=loaded(r);
      if(r.status==='unloaded')r.backend.load(r.face).then(()=>{r.update();},()=>{r.update();});
      return result;
    }},
  });

  function FontFaceSetLoadEvent(type,options=undefined) {
    if(!new.target)throw error('TypeError','FontFaceSetLoadEvent requires new');
    required(arguments.length,1);type=string(type);
    if(options!=null&&typeof options!=='object'&&typeof options!=='function')throw error('TypeError','Event init must be an object');
    const bubbles=Boolean(options?.bubbles),cancelable=Boolean(options?.cancelable),composed=Boolean(options?.composed);
    const source=options?.fontfaces,items=[];
    if(source!==undefined){
      if(source===null || typeof source!=='object'&&typeof source!=='function')throw error('TypeError','fontfaces must be an iterable object');
      for(const item of source){brand(faces,item);items.push(item);}
    }
    const event=new Event(type,{bubbles,cancelable,composed});
    const prototype=new.target.prototype;
    Object.setPrototypeOf(event,prototype!==null&&(typeof prototype==='object'||typeof prototype==='function')?prototype:FontFaceSetLoadEvent.prototype);
    loadEvents.set(event,Object.freeze(array(items)));
    return event;
  }
  FontFaceSetLoadEvent.prototype=Object.create(Event.prototype,{constructor:{value:FontFaceSetLoadEvent,writable:true,configurable:true}});
  Object.setPrototypeOf(FontFaceSetLoadEvent,Event);
  Object.defineProperty(FontFaceSetLoadEvent.prototype,'fontfaces',{get(){return brand(loadEvents,this);},enumerable:true,configurable:true});
  Object.defineProperty(FontFaceSetLoadEvent.prototype,Symbol.toStringTag,{value:'FontFaceSetLoadEvent',configurable:true});

  function sync(record) {
    if(disposed)return;
    // Only a CSS definition change rebuilds the ordered CSS prefix. Status
    // notifications and script add/delete keep both traversal identities.
    if(record.seenCSSRevision!==record.backend.cssRevision){
      record.seenCSSRevision=record.backend.cssRevision;
      const css=new Set(record.backend.cssFaces());
      for(const face of record.css)if(!css.has(face))cssObjects.delete(face);
      record.css=css;
      const cssValues=[...css].map(face=>wrap(face,record.backend)),activeCSS=new Set(cssValues);
      for(const object of record.cssEntries.keys())if(!activeCSS.has(object)){
        record.cssEntries.delete(object);
        if(!record.script.has(object))record.values.delete(object);
      }
      const order=cssValues.map(object=>{
        record.values.add(object);
        let entry=record.cssEntries.get(object);
        if(!entry)record.cssEntries.set(object,entry={object});
        return entry;
      });
      if(order.length!==record.cssOrder.length||order.some((entry,index)=>entry!==record.cssOrder[index])) {
        record.cssOrder=order;record.cssVersion++;
      }
    }
    const loading=new Set();
    for(const object of record.values) {
      const r=faces.get(object),status=record.backend.status(r.face);
      r.update();
      if(status==='loading')loading.add(object);
      else if(record.loading.has(object)) (status==='loaded'?record.done:record.failed).add(object);
    }
    if(loading.size && record.status!=='loading') {
      record.status='loading';record.fireLoading=true;
      if(record.ready?.settled)record.ready=null;
    }
    record.loading=loading;
    if(record.fireLoading || !loading.size&&(record.status==='loading'||record.ready&&!record.ready.settled))schedule(record);
  }
  function schedule(record) {
    if(record.queued||disposed)return;record.queued=true;
    queueTask(()=>{
      record.queued=false;if(disposed)return;
      if(record.fireLoading){record.fireLoading=false;dispatch(record,'loading',[]);}
      record.prepare(true);
      record.sync();
      if(record.loading.size)return;
      const finished=record.status==='loading';record.status='loaded';
      // Complete this cycle before events can start another load. Such a load
      // replaces the fulfilled ready promise; it must not delay the old one.
      if(record.ready&&!record.ready.settled){record.ready.settled=true;record.ready.resolve(record.object);}
      if(finished) {
        const done=[...record.done],failed=[...record.failed];record.done.clear();record.failed.clear();
        dispatch(record,'loadingdone',done);if(failed.length)dispatch(record,'loadingerror',failed);
      }
    });
  }
  function dispatch(record,type,items) {
    targets.dispatchTrusted(record.object,new FontFaceSetLoadEvent(type,{fontfaces:items.filter(item=>record.values.has(item))}));
  }
  function refresh(record,layout=false){record.prepare(layout);record.sync();}
  class FontFaceSet extends targets.EventTarget {
    constructor(){super();throw error('TypeError','Illegal constructor');}
    get size(){const r=brand(sets,this);refresh(r);return r.values.size;}
    get status(){return brand(sets,this).status;}
    get ready(){const r=brand(sets,this);refresh(r,true);r.ready??=r.promise();r.schedule();return r.ready.value;}
    add(value){
      const r=brand(sets,this);required(arguments.length,1);const f=brand(faces,value);refresh(r);
      if(r.values.has(value))return this;
      r.script.add(value);r.values.add(value);f.sets.add(r.reference);r.backend.addFace(f.face);
      if(f.status!=='unloaded')r.backend.load(f.face).catch(()=>{});
      r.sync();return this;
    }
    delete(value){
      const r=brand(sets,this);required(arguments.length,1);const f=brand(faces,value);
      if(!r.script.delete(value))return false;
      r.values.delete(value);f.sets.delete(r.reference);r.backend.deleteFace(f.face);r.sync();return true;
    }
    clear(){const r=brand(sets,this);const previous=[...r.script];r.script.clear();
      for(const object of previous)r.values.delete(object);
      for(const object of previous){const f=faces.get(object);f.sets.delete(r.reference);r.backend.deleteFace(f.face);}r.sync();}
    has(value){const r=brand(sets,this);required(arguments.length,1);brand(faces,value);refresh(r);return r.values.has(value);}
    check(font,text=' '){
      const r=brand(sets,this);required(arguments.length,1);font=string(font);text=string(text);
      const style=parseCanvasFont(font,10,10);if(!style)throw error('SyntaxError','Invalid font shorthand');refresh(r);
      return matchingFontFaces(r.backend.faces(),style,text).every(face=>r.backend.status(face)==='loaded');
    }
    load(font,text=' '){
      const out=promise();
      // Promise-returning WebIDL operations turn conversion exceptions into
      // rejections, preserving author exceptions rather than translating them.
      try {
        const r=brand(sets,this);required(arguments.length,1);font=string(font);text=string(text);
        const style=parseCanvasFont(font,10,10);if(!style)throw error('SyntaxError','Invalid font shorthand');
        refresh(r);const matched=matchingFontFaces(r.backend.faces(),style,text);
        const objects=matched.map(face=>[...r.values].find(object=>faces.get(object).face===face));
        Promise.all(matched.map(face=>r.backend.load(face))).then(()=>{
          try {r.prepare();out.resolve(array(objects));}catch(cause){out.reject(cause);}
        },cause=>out.reject(objects.map(object=>faces.get(object)).find(record=>record?.error)?.error??translated(cause)));
      } catch(cause){out.reject(cause);}
      return out.value;
    }
    values(){return iteratorFor(brand(sets,this),false);}
    keys(){return iteratorFor(brand(sets,this),false);}
    entries(){return iteratorFor(brand(sets,this),true);}
    forEach(callback,thisArg=undefined){
      const r=brand(sets,this);required(arguments.length,1);if(typeof callback!=='function')throw error('TypeError','Expected callback');refresh(r);
      const traversal=traversalFor(r);
      for(;;){const step=advance(traversal);if(step.done)return;callPage(callback,thisArg,[step.value,step.value,this]);}
    }
  }
  for(const name of Object.getOwnPropertyNames(FontFaceSet.prototype))if(name!=='constructor')
    Object.defineProperty(FontFaceSet.prototype,name,{...Object.getOwnPropertyDescriptor(FontFaceSet.prototype,name),enumerable:true});
  Object.defineProperty(FontFaceSet.prototype,Symbol.iterator,{value:FontFaceSet.prototype.values,writable:true,configurable:true});
  Object.defineProperty(FontFaceSet.prototype,Symbol.toStringTag,{value:'FontFaceSet',configurable:true});
  const iteratorPrototype=Object.create(Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())));
  Object.defineProperties(iteratorPrototype,{
    next:{value:function next(){
      const r=brand(iterators,this),step=advance(r);
      return Object.assign(Object.create(intrinsics().Object.prototype),{done:step.done,value:!step.done&&r.entries?array([step.value,step.value]):step.value});
    },writable:true,configurable:true},
    [Symbol.toStringTag]:{value:'FontFaceSet Iterator',configurable:true},
  });
  function traversalFor(record,entries=false){
    return {record,entries,script:record.script.values(),cssSeen:new Set(),cssVersion:record.cssVersion,cssIndex:0,phase:0,done:false};
  }
  function advance(state){
    if(state.done)return {value:undefined,done:true};
    const record=state.record;
    // DOM stylesheet edits can change the CSS prefix. Script-only changes are
    // already reflected by the same native Set used for the entire traversal.
    record.prepare();
    if(state.phase===0){
      if(state.cssVersion!==record.cssVersion){state.cssVersion=record.cssVersion;state.cssIndex=0;}
      while(state.cssIndex<record.cssOrder.length){
        const entry=record.cssOrder[state.cssIndex++];
        if(state.cssSeen.has(entry))continue;
        state.cssSeen.add(entry);return {value:entry.object,done:false};
      }
      state.phase=1;
    }
    const step=state.script.next();
    if(step.done){state.done=true;state.record=null;state.script=null;state.cssSeen.clear();}
    return step;
  }
  function iteratorFor(record,entries){refresh(record);const iterator=Object.create(iteratorPrototype);iterators.set(iterator,traversalFor(record,entries));return iterator;}
  for(const name of ['loading','loadingdone','loadingerror'])targets.defineHandler(FontFaceSet.prototype,name);
  function getSet(doc=document) {
    let result=documentSets.get(doc);if(result)return result;
    backend??=createBackend();
    const active=doc===document,owner=active?backend:backend.fork();
    if(!active)detachedBackends.add(owner);
    result=Reflect.construct(targets.EventTarget,[],FontFaceSet);
    const record={object:result,backend:owner,css:new Set(),cssEntries:new Map(),cssOrder:[],cssVersion:0,seenCSSRevision:-1,
      script:new Set(),values:new Set(),loading:new Set(),done:new Set(),failed:new Set(),
      status:'loaded',ready:null,queued:false,fireLoading:false,promise,prepare:active?prepare:()=>{}};
    record.reference=new WeakRef(record);record.sync=()=>sync(record);record.schedule=()=>schedule(record);
    sets.set(result,record);documentSets.set(doc,result);documentOwners.set(doc,getSet);
    subscriptions.add(owner.subscribe(()=>record.sync()));refresh(record);return result;
  }
  documentOwners.set(document,getSet);
  return {interfaces:{FontFace,FontFaceSet,FontFaceSetLoadEvent},getSet:doc=>(documentOwners.get(doc??document)??getSet)(doc??document),
    initialize(value){
      if(context)return;
      context={Array:value.Array,Object:value.Object,Promise:value.Promise,TypeError:value.TypeError,DOMException:value.DOMException};
      const functionPrototype=value.Function.prototype;
      Object.setPrototypeOf(FontFace,functionPrototype);
      Object.setPrototypeOf(FontFace.prototype,value.Object.prototype);
      // Do not change inherited/shared functions or the derived constructor
      // chains FontFaceSet -> EventTarget and FontFaceSetLoadEvent -> Event.
      for(const prototype of [FontFace.prototype,FontFaceSet.prototype,FontFaceSetLoadEvent.prototype,iteratorPrototype])
        for(const key of Reflect.ownKeys(prototype)){
          if(key==='constructor')continue;
          const descriptor=Object.getOwnPropertyDescriptor(prototype,key);
          for(const fn of [descriptor.value,descriptor.get,descriptor.set])if(typeof fn==='function')Object.setPrototypeOf(fn,functionPrototype);
        }
      const iterator=Reflect.apply(value.Array.prototype.values,[],[]);
      Object.setPrototypeOf(iteratorPrototype,Object.getPrototypeOf(Object.getPrototypeOf(iterator)));
    },
    dispose(){
      if(disposed)return;
      for(const reference of pendingFaces){const record=reference.deref();if(record&&!record.loaded.settled){record.status='error';record.error=error('AbortError','Document was disposed');record.loaded.settled=true;record.loaded.reject(record.error);}}
      pendingFaces.clear();disposed=true;
      for(const stop of subscriptions)stop();subscriptions.clear();
      for(const owner of detachedBackends)owner.dispose();detachedBackends.clear();
    }};
}
