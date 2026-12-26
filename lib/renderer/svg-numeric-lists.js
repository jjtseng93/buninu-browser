import {observeSvgList} from '../happy-dom/svg-list-attributes.js';
import {svgAnimatedValues,observeSvgAnimatedList} from '../render-tree/svg-animated-values.js';
import {svgListNumbers} from '../render-tree/svg-list-values.js';
import {indexedElement} from './indexed-element.js';
import {serializeFloat} from './svg-unit.js';

function numericListInterface({realm, setAttribute, toNumber, className, size, record, create}) {
  const lists = new WeakMap();
  const error = () => new realm.inputValueIntrinsics.TypeError('Invalid ' + className + ' invocation');
  const indexError = () => new realm.inputValueIntrinsics.DOMException('Index outside the list','IndexSizeError');
  const readonly = () => { throw new realm.inputValueIntrinsics.DOMException('Animated list is read-only','NoModificationAllowedError'); };
  function detach(p) { delete record(p).write; }
  function commit(s) {
    s.text = s.items.map(p => record(p).data.slice(0,size).map(serializeFloat).join(',')).join(' ');
    setAttribute.call(s.owner, s.attribute, s.text);
  }
  function attach(p,s) {
    record(p).write = (axis,value) => {
      sync(s);
      record(p).data[axis] = value;
      if (axis < size && record(p).write) commit(s);
    };
    return p;
  }
  function sync(s) {
    const text = (s.sampled?svgAnimatedValues(s.node)?.[s.attribute]:null)??s.node.getAttribute(s.attribute);
    if (text === s.text) return;
    if(s.text===undefined){
      const update=()=>sync(s);
      observeSvgList(s.node,s.attribute,update);
      if(s.sampled)observeSvgAnimatedList(s.node,s.attribute,update);
    }
    s.text=text;
    const values=svgListNumbers(text,size===2);
    const count=values.length/size;
    while(s.items.length>count)detach(s.items.pop());
    for(let i=0;i<count;i++){
      const x=values[size*i],y=values[size*i+1];
      if(i===s.items.length)s.items.push(attach(create(x,y),s));
      else{
        const data=record(s.items[i]).data;
        data[0]=x;
        if(size===2)data[1]=y;
      }
    }
  }
  function state(self, writing=false) {
    const slot = lists.get(self);
    if (!slot) throw error();
    if (writing && slot.animated) readonly();
    sync(slot.s);
    return slot.s;
  }
  function item(self,index) {
    const s = state(self), p = s.items[index];
    if (!p) throw indexError();
    if (!lists.get(self).animated) return p;
    let view = s.animatedItems.get(p);
    if (!view) {
      view = create(0,0);
      record(view).data = record(p).data;
      record(view).write = readonly;
      s.animatedItems.set(p,view);
    }
    return view;
  }
  function insert(self,p,index,mode) {
    const r = record(p);
    if (!r || r.readOnly) throw error();
    const s = state(self,true);
    if (mode==='replace' && !s.items[index]) throw indexError();
    const owned = r.write || !r.svgFloat ? create(r.data[0],r.data[1]) : p;
    if (mode==='initialize') { for (const old of s.items) detach(old); s.items=[]; }
    if (mode==='replace') detach(s.items[index]);
    s.items.splice(index,mode==='replace'?1:0,attach(owned,s));
    commit(s);
    return owned;
  }
  return svgListInterface({className,error,indexError,state,item,insert,detach,commit,lists,toNumber});
}

export function svgListInterface({className,error,indexError,state,item,insert,detach,commit,lists,toNumber}) {
  const Interface = {[className]: class {
    constructor() { throw error(); }
    get length() { return state(this).items.length; }
    get numberOfItems() { return state(this).items.length; }
    clear() { const s=state(this,true); for(const p of s.items) detach(p); s.items=[]; commit(s); }
    initialize(p) { return insert(this,p,0,'initialize'); }
    appendItem(p) { return insert(this,p,Infinity,'insert'); }
    insertItemBefore(p,index) { if(arguments.length<2)throw error(); return insert(this,p,toNumber(index)>>>0,'insert'); }
    replaceItem(p,index) { if(arguments.length<2)throw error(); return insert(this,p,toNumber(index)>>>0,'replace'); }
    getItem(index) { if(!arguments.length)throw error(); return item(this,toNumber(index)>>>0); }
    removeItem(index) {
      if (!arguments.length) throw error();
      index=toNumber(index)>>>0;
      const s=state(this,true);
      if (!s.items[index]) throw indexError();
      const [p]=s.items.splice(index,1); detach(p); commit(s); return p;
    }
    *[Symbol.iterator]() { for(let i=0;i<this.length;i++) yield item(this,i); }
  }}[className];
  function list(s, animated) {
    const view=indexedElement(Object.create(Interface.prototype),{
      length:()=>state(view).items.length,get:index=>item(view,index),
      set:(index,p)=>insert(view,p,index,'replace'),
    });
    lists.set(view,{s,animated});
    return view;
  }
  return {Interface,list};
}

export function installSvgNumericLists(interfaces, realm, nodeOf, window, geometry, setAttribute, toNumber, numbers) {
  const common = {realm, setAttribute, toNumber};
  const pointLists = numericListInterface({...common, className:'SVGPointList', size:2, record:geometry.svgPointRecord,
    create(x,y) {
      const p = geometry.createSVGPoint(), data = geometry.svgPointRecord(p).data;
      data[0] = x; data[1] = y;
      return p;
    }});
  const numberLists = numericListInterface({...common, className:'SVGNumberList', size:1, ...numbers});
  const pairs = new WeakMap();
  class SVGAnimatedNumberList {
    constructor() { throw new realm.inputValueIntrinsics.TypeError('Illegal constructor'); }
    get baseVal() { return pairs.get(this).base; }
    get animVal() { return pairs.get(this).animated; }
  }
  const elements = new WeakMap();
  for (const [name, attribute] of [
    ['SVGPolygonElement','points'], ['SVGPolylineElement','points'],
    ['SVGFEColorMatrixElement','values'], ['SVGFEConvolveMatrixElement','kernelMatrix'],
    ['SVGComponentTransferFunctionElement','tableValues'], ['SVGTextPositioningElement','rotate'],
  ]) {
    const pointAttribute = attribute === 'points';
    for (const key of pointAttribute ? ['points','animatedPoints'] : [attribute]) {
      Object.defineProperty(interfaces[name].prototype,key,{enumerable:true,configurable:true,get() {
        const node=nodeOf(this);
        if (!(node instanceof window[name])) throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
        let s=elements.get(node);
        if (!s) {
          s={node,owner:this,attribute,items:[],animatedItems:new WeakMap()};
          s.sample={...s,items:[],sampled:true};
          elements.set(node,s);
        }
        if (pointAttribute) return s[key] ??= pointLists.list(key==='points'?s:s.sample,key==='animatedPoints');
        if (!s.pair) {
          s.pair=Object.create(SVGAnimatedNumberList.prototype);
          pairs.set(s.pair,{base:numberLists.list(s,false),animated:numberLists.list(s.sample,true)});
        }
        return s.pair;
      }});
    }
  }
  Object.assign(interfaces,{SVGPointList:pointLists.Interface, SVGNumberList:numberLists.Interface, SVGAnimatedNumberList});
}
