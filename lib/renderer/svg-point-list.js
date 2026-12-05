import {indexedElement} from './indexed-element.js';
import {serializeFloat} from './svg-unit.js';

export function installSvgPointLists(interfaces, realm, nodeOf, window, geometry, setAttribute, toNumber) {
  const lists = new WeakMap(), elements = new WeakMap();
  const error = () => new realm.inputValueIntrinsics.TypeError('Invalid SVG point list invocation');
  const indexError = () => new DOMException('Point index outside the list','IndexSizeError');
  const readonly = () => { throw new DOMException('Animated points are read-only','NoModificationAllowedError'); };
  const record = geometry.svgPointRecord;
  function point(x,y) {
    const value = geometry.createSVGPoint();
    record(value).data[0] = x;
    record(value).data[1] = y;
    return value;
  }
  function detach(p) { delete record(p).write; }
  function commit(s) {
    s.text = s.points.map(p => record(p).data.slice(0,2).map(serializeFloat).join(',')).join(' ');
    setAttribute.call(s.owner, 'points', s.text);
  }
  function attach(p,s) {
    record(p).write = (axis,value) => {
      sync(s);
      record(p).data[axis] = value;
      if (axis < 2 && record(p).write) commit(s);
    };
    return p;
  }
  function sync(s) {
    const text = s.node.getAttribute('points');
    if (text === s.text) return;
    s.text = text;
    for (const p of s.points) detach(p);
    s.points = [];
    const pattern = /[\t\n\r ]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[\t\n\r ]*,?/y;
    let x;
    while (true) {
      const match = pattern.exec(text ?? '');
      if (!match) break;
      const value = Math.fround(Number(match[1]));
      if (!Number.isFinite(value)) break;
      if (x === undefined) x = value;
      else { s.points.push(attach(point(x,value),s)); x = undefined; }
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
    const s = state(self), p = s.points[index];
    if (!p) throw indexError();
    if (!lists.get(self).animated) return p;
    let view = s.animatedPoints.get(p);
    if (!view) {
      view = point(0,0);
      record(view).data = record(p).data;
      record(view).write = readonly;
      s.animatedPoints.set(p,view);
    }
    return view;
  }
  function insert(self,p,index,mode) {
    const r = record(p);
    if (!r || r.readOnly) throw error();
    const s = state(self,true);
    if (mode==='replace' && !s.points[index]) throw indexError();
    const owned = r.write || !r.svgFloat ? point(r.data[0],r.data[1]) : p;
    if (mode==='initialize') { for (const old of s.points) detach(old); s.points=[]; }
    if (mode==='replace') detach(s.points[index]);
    s.points.splice(index,mode==='replace'?1:0,attach(owned,s));
    commit(s);
    return owned;
  }
  class SVGPointList {
    constructor() { throw error(); }
    get length() { return state(this).points.length; }
    get numberOfItems() { return state(this).points.length; }
    clear() { const s=state(this,true); for(const p of s.points) detach(p); s.points=[]; commit(s); }
    initialize(p) { return insert(this,p,0,'initialize'); }
    appendItem(p) { return insert(this,p,Infinity,'insert'); }
    insertItemBefore(p,index) { if(arguments.length<2)throw error(); return insert(this,p,toNumber(index)>>>0,'insert'); }
    replaceItem(p,index) { if(arguments.length<2)throw error(); return insert(this,p,toNumber(index)>>>0,'replace'); }
    getItem(index) { if(!arguments.length)throw error(); return item(this,toNumber(index)>>>0); }
    removeItem(index) {
      if (!arguments.length) throw error();
      index=toNumber(index)>>>0;
      const s=state(this,true);
      if (!s.points[index]) throw indexError();
      const [p]=s.points.splice(index,1); detach(p); commit(s); return p;
    }
    *[Symbol.iterator]() { for(let i=0;i<this.length;i++) yield item(this,i); }
  }
  for (const name of ['SVGPolylineElement','SVGPolygonElement']) {
    for (const [key,animated] of [['points',false],['animatedPoints',true]]) {
      Object.defineProperty(interfaces[name].prototype,key,{enumerable:true,configurable:true,get() {
        const node=nodeOf(this);
        if (!(node instanceof window[name])) throw error();
        let s=elements.get(node);
        if (!s) { s={node,owner:this,points:[],animatedPoints:new WeakMap()}; elements.set(node,s); }
        const field=animated?'animatedList':'baseList';
        if (!s[field]) {
          const view=indexedElement(Object.create(SVGPointList.prototype),{
            length:()=>state(view).points.length,get:index=>item(view,index),
            set:(index,p)=>insert(view,p,index,'replace'),
          });
          lists.set(view,{s,animated}); s[field]=view;
        }
        return s[field];
      }});
    }
  }
  interfaces.SVGPointList=SVGPointList;
}
