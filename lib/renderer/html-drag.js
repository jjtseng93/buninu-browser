import {isNativeFile} from './blob.js';
import {encodingString} from './encoding-string.js';
import {geometryNumber} from './geometry-number.js';
import {defaultFileLists} from './file-list.js';
// Text drag data stays in the binding realm; never expose Happy DOM objects.
const stores = new WeakMap();
const transfers = new WeakMap();
const cleanType = type => String(type).trim().replace(/[A-Z]/g, c => c.toLowerCase());
const normalize = type => {
  const clean = cleanType(type);
  if (clean === 'text' || clean.startsWith('text/plain;')) return 'text/plain';
  return clean === 'url' ? 'text/uri-list' : clean;
};
const itemRecords = new WeakMap(), listStores = new WeakMap();
const fileType = Object.getOwnPropertyDescriptor(Blob.prototype,'type').get;
const readable = s => s.mode === 'readwrite' || s.mode === 'readonly';
function refreshFiles(s) {
  if(s.files)s.fileLists.replace(s.files,readable(s)?[...s.data.values()].filter(e=>e.kind==='file').map(e=>e.value):[]);
}
function removeEntry(s,key) {
  const entry=s.data.get(key);
  if (!entry) return;
  entry.store=null;
  s.data.delete(key);
  if(entry.kind==='file')refreshFiles(s);
  s.entries=null;
  s.types=null;
}
function addEntry(s,key,kind,type,value) {
  const entry={store:s,kind,type,value};
  s.data.set(key,entry);
  s.entries=null;
  s.types=null;
  if(kind==='file')refreshFiles(s);
  return entry;
}
export function dragItemInterfaces(global,queue) {
  const fail=message=>{throw new (global().TypeError)(message);};
  const string=value=>encodingString(value,(_name,message)=>fail(message));
  const record=self=>itemRecords.get(self)??fail('Illegal invocation');
  const store=self=>listStores.get(self)??fail('Illegal invocation');
  function wrap(entry) {
    if (!entry.view) {
      entry.view=Object.create(DataTransferItem.prototype);
      itemRecords.set(entry.view,entry);
    }
    return entry.view;
  }
  class DataTransferItem {
    constructor(){fail('Illegal constructor');}
    get kind(){const e=record(this);return e.store && e.store.mode!=='disabled'?e.kind:'';}
    get type(){const e=record(this);return e.store && e.store.mode!=='disabled'?e.type:'';}
    getAsFile(){const e=record(this);return e.store && readable(e.store) && e.kind==='file'?e.value:null;}
    getAsFileSystemHandle(){
      const {Promise}=global();
      try{
        const e=record(this);
        // Script-supplied File snapshots carry no grant to an underlying entry.
        return Promise.resolve(e.store&&readable(e.store)&&e.kind==='file'?e.handle??null:null);
      }catch(error){return Promise.reject(error)}
    }
    getAsString(callback){
      const e=record(this);
      if (!arguments.length || callback!=null && typeof callback!=='function') fail('Expected a callback');
      if(callback && e.store && readable(e.store) && e.kind==='string'){
        const text=e.value;
        queue(()=>callback(text));
      }
    }
  }
  Object.defineProperty(DataTransferItem.prototype,'getAsFileSystemHandle',{enumerable:true});
  class DataTransferItemList {
    constructor(){fail('Illegal constructor');}
    get length(){const s=store(this);return s.mode==='disabled'?0:s.data.size;}
    add(value,type=undefined){
      const s=store(this), file=arguments.length===1;
      if(file && !isNativeFile(value) || !arguments.length)fail('Expected a File or text and a type');
      const data=file?value:string(value);
      const format=file?fileType.call(value):string(type).replace(/[A-Z]/g,c=>c.toLowerCase());
      if(s.mode!=='readwrite')return null;
      if(!file && s.data.has(format))throw new (global().DOMException)('Duplicate string format','NotSupportedError');
      return wrap(addEntry(s,file?Symbol():format,file?'file':'string',format,data));
    }
    remove(index){
      const s=store(this);
      if(!arguments.length)fail('Expected an index');
      const i=geometryNumber(index,fail)>>>0;
      if(s.mode!=='readwrite')throw new (global().DOMException)('Drag store is not writable','InvalidStateError');
      if(i<s.data.size)removeEntry(s,[...s.data.keys()][i]);
    }
    clear(){
      const s=store(this);
      if(s.mode==='readwrite')for(const key of s.data.keys())removeEntry(s,key);
    }
  }
  Object.defineProperty(DataTransferItemList.prototype,Symbol.iterator,{
    configurable:true,writable:true,value:function values(){
      return (global().ArrayPrototype??Array.prototype).values.call(this);
    },
  });
  function list(s) {
    const target=Object.create(DataTransferItemList.prototype);
    const index=k=>typeof k==='string' && /^(0|[1-9][0-9]*)$/.test(k) && +k<0xffffffff;
    const count=()=>s.mode==='disabled'?0:s.data.size;
    const at=i=>wrap((s.entries??=Array.from(s.data.values()))[i]);
    const view=new Proxy(target,{
      get:(t,k,r)=>index(k)&&+k<count()?at(+k):Reflect.get(t,k,r),
      has:(t,k)=>index(k)&&+k<count()||Reflect.has(t,k),
      ownKeys:t=>[...Array.from({length:count()},(_,i)=>String(i)),...Reflect.ownKeys(t)],
      getOwnPropertyDescriptor:(t,k)=>index(k)&&+k<count()?{value:at(+k),enumerable:true,configurable:true,writable:false}:Reflect.getOwnPropertyDescriptor(t,k),
      defineProperty:(t,k,d)=>!index(k)&&Reflect.defineProperty(t,k,d),
      deleteProperty:(t,k)=>!(index(k)&&+k<count())&&Reflect.deleteProperty(t,k),
      preventExtensions:()=>false,
    });
    listStores.set(view,s);
    return view;
  }
  return {DataTransferItem,DataTransferItemList,list};
}
const defaultItems=dragItemInterfaces(()=>globalThis,fn=>setTimeout(fn,0));
export class DataTransfer {
  constructor(fileLists=defaultFileLists) { stores.set(this, {itemAPI:defaultItems,mode:'readwrite', data:new Map(), drop:'none', effect:'uninitialized',fileLists,files:fileLists.create()}); }
  get types() {
    const s=stores.get(this);
    if (!s.types) {
      const types=s.mode==='disabled'?[]:[...s.data.keys()].filter(k=>typeof k==='string');
      if(s.mode!=='disabled' && types.length<s.data.size)types.push('Files');
      if(s.arrayPrototype)Object.setPrototypeOf(types,s.arrayPrototype);
      s.types=Object.freeze(types);
    }
    return s.types;
  }
  get items(){const s=stores.get(this);return s.items??=s.itemAPI.list(s);}
  get files(){
    const s=stores.get(this);
    return s.files??=s.fileLists.create(readable(s)?[...s.data.values()].filter(e=>e.kind==='file').map(e=>e.value):[]);
  }
  getData(type) {
    const s = stores.get(this);
    if (!['readwrite','readonly'].includes(s.mode)) return '';
    const format = cleanType(type);
    const value = s.data.get(normalize(format))?.value ?? '';
    // The legacy URL alias returns one URI, while text/uri-list retains the
    // complete payload. Never consult the host clipboard for synthetic data.
    if (format !== 'url') return value;
    return value.split(/\r\n|\n|\r/).find(line => line && !line.startsWith('#')) ?? '';
  }
  setData(type,value) {
    const s=stores.get(this),key=normalize(type),text=String(value);
    if(s.mode!=='readwrite')return;
    removeEntry(s,key);
    addEntry(s,key,"string",key,text);
  }
  clearData(type) {
    const s=stores.get(this);
    if(s.mode!=='readwrite')return;
    if(type===undefined){for(const key of s.data.keys())if(typeof key==='string')removeEntry(s,key);}
    else removeEntry(s,normalize(type));
  }
  get dropEffect(){return stores.get(this).drop;}
  set dropEffect(value){if(['none','copy','link','move'].includes(value))stores.get(this).drop=value;}
  get effectAllowed(){return stores.get(this).effect;}
  set effectAllowed(value){const s=stores.get(this);if(s.mode==='readwrite'&&['none','copy','copyLink','copyMove','link','linkMove','move','all','uninitialized'].includes(value))s.effect=value;}
}
// Page constructors cannot supply the host-only list factory. Copy the
// interface methods rather than expose the shared internal constructor.
export const isDataTransfer=value=>stores.has(value);
const baseDataTransfer=DataTransfer;
export function dataTransferInterface(fileLists,global=()=>globalThis,itemAPI=defaultItems) {
 function DataTransfer(){
  if(!new.target)throw new (global().TypeError)('DataTransfer requires new');
  const object=new baseDataTransfer(fileLists()??defaultFileLists),prototype=new.target.prototype;
  const state=stores.get(object);state.itemAPI=itemAPI;state.arrayPrototype=global().ArrayPrototype;state.effect="none";
  Object.setPrototypeOf(object,prototype!==null&&(typeof prototype==='object'||typeof prototype==='function')?prototype:DataTransfer.prototype);
  return object;
 }
 const descriptors=Object.getOwnPropertyDescriptors(baseDataTransfer.prototype);delete descriptors.constructor;
 Object.defineProperties(DataTransfer.prototype,descriptors);
 Object.defineProperty(DataTransfer,'prototype',{writable:false});
 return DataTransfer;
}
export function dragData(event){return transfers.get(event);}
export function dragEvent(window,type,init,data){
  const event=new window.MouseEvent(type,init);
  transfers.set(event,data);
  return event;
}
export function setDragMode(data,mode){
  const state=stores.get(data);
  if((state.mode==='disabled')!==(mode==='disabled'))state.types=null;
  const wasReadable=readable(state);
  state.mode=mode;
  if(wasReadable!==readable(state) && [...state.data.keys()].some(k=>typeof k==='symbol'))refreshFiles(state);
}

/** Pointer-driven HTML text drag lifecycle, separate from canvas mouse drawing. */
export class HTMLDrag {
  constructor(window,realm,source,x,y){
    Object.assign(this,{window,realm,source,x,y,startX:x,startY:y,active:false,target:null,accepted:false});
    this.data=realm.DataTransfer?new realm.DataTransfer():new DataTransfer(realm.fileLists);
    stores.get(this.data).effect="uninitialized";
    const url=source.tagName==='A'?source.href:source.tagName==='IMG'?source.src:null;
    if(url){this.data.setData('text/uri-list',url);this.data.setData('text/plain',url);}
  }
  emit(target,type,x,y,options={}){
    const modifiers=options.modifiers??0;
    return this.realm.dispatch(target,dragEvent(this.window,type,{bubbles:true,cancelable:type!=='dragleave'&&type!=='dragend',
      clientX:x,clientY:y,button:0,buttons:type==='dragend'||type==='drop'?0:1,
      altKey:!!(modifiers&1),ctrlKey:!!(modifiers&2),metaKey:!!(modifiers&4),shiftKey:!!(modifiers&8)},this.data));
  }
  move(target,x,y,options){
    this.x=x;this.y=y;
    if(this.cancelled)return false;
    if(!this.active){
      if(Math.hypot(x-this.startX,y-this.startY)<5)return false;
      const cancelled=this.emit(this.source,'dragstart',this.startX,this.startY,options);
      setDragMode(this.data,'protected');
      if(cancelled||!this.source.isConnected){this.cancelled=true;setDragMode(this.data,'disabled');return false;}
      this.active=true;
      this.realm.dispatch(this.source,new this.window.PointerEvent('pointercancel',{bubbles:true,pointerId:1,pointerType:'mouse',isPrimary:true}));
    }
    this.emit(this.source,'drag',x,y,options);
    if(target!==this.target){
      if(target)this.emit(target,'dragenter',x,y,options);
      if(this.target)this.emit(this.target,'dragleave',x,y,options);
      this.target=target;
    }
    const allowed={none:[],copy:['copy'],link:['link'],move:['move'],copyLink:['copy','link'],copyMove:['copy','move'],linkMove:['link','move'],all:['copy','link','move'],uninitialized:['copy','link','move']}[this.data.effectAllowed];
    this.data.dropEffect=allowed[0]??'none';
    this.accepted=!!target&&this.emit(target,'dragover',x,y,options);
    this.accepted=this.accepted&&allowed.includes(this.data.dropEffect);
    if(!this.accepted)this.data.dropEffect='none';
    return true;
  }
  end(x=this.x,y=this.y,options={},cancel=false){
    if(!this.active){setDragMode(this.data,'disabled');return false;}
    if(!cancel&&this.accepted&&this.target?.isConnected){setDragMode(this.data,'readonly');this.emit(this.target,'drop',x,y,options);}
    else {this.data.dropEffect='none';if(this.target)this.emit(this.target,'dragleave',x,y,options);}
    setDragMode(this.data,'protected');
    this.emit(this.source,'dragend',x,y,options);
    setDragMode(this.data,'disabled');this.active=false;return true;
  }
}

export function isDraggable(element){
  const value=element?.getAttribute?.('draggable')?.toLowerCase();
  if(value==='true'||value==='false')return value==='true';
  return element?.tagName==='IMG'||element?.tagName==='A'&&element.hasAttribute('href');
}
