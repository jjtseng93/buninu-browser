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
export class DataTransfer {
  constructor(fileLists=defaultFileLists) { stores.set(this, {mode:'readwrite', data:new Map(), drop:'none', effect:'uninitialized',files:fileLists.create()}); }
  get types() {
    const s=stores.get(this);
    if (!s.types) {
      const types=s.mode==='disabled'?[]:[...s.data.keys()];
      if(s.arrayPrototype)Object.setPrototypeOf(types,s.arrayPrototype);
      s.types=Object.freeze(types);
    }
    return s.types;
  }
  get files() { return stores.get(this).files; }
  getData(type) {
    const s = stores.get(this);
    if (!['readwrite','readonly'].includes(s.mode)) return '';
    const format = cleanType(type);
    const value = s.data.get(normalize(format)) ?? '';
    // The legacy URL alias returns one URI, while text/uri-list retains the
    // complete payload. Never consult the host clipboard for synthetic data.
    if (format !== 'url') return value;
    return value.split(/\r\n|\n|\r/).find(line => line && !line.startsWith('#')) ?? '';
  }
  setData(type,value) {
    const s=stores.get(this),key=normalize(type),text=String(value);
    if(s.mode!=='readwrite')return;
    s.data.delete(key);
    s.data.set(key,text);
    s.types=null;
  }
  clearData(type) {
    const s=stores.get(this);
    if(s.mode!=='readwrite')return;
    if(type===undefined && s.data.size){s.data.clear();s.types=null;}
    else if(type!==undefined && s.data.delete(normalize(type)))s.types=null;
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
export function dataTransferInterface(fileLists,global=()=>globalThis) {
 function DataTransfer(){
  if(!new.target)throw new (global().TypeError)('DataTransfer requires new');
  const object=new baseDataTransfer(fileLists()??defaultFileLists),prototype=new.target.prototype;
  const state=stores.get(object);state.arrayPrototype=global().ArrayPrototype;state.effect="none";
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
  state.mode=mode;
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
