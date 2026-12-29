import {observeSvgAnimatedList,svgAnimatedValues} from '../render-tree/svg-animated-values.js';
import {observeSvgList} from '../happy-dom/svg-list-attributes.js';
import {indexedElement} from './indexed-element.js';
import {parseTransform, multiply as multiplyMatrices} from '../render-tree/svg.js';
import {geometryNumber} from './geometry-number.js';
export function installSvgTransform(interfaces, realm, nodeOf, window, matrices, setAttribute) {
  const slots = new WeakMap();
  const illegal = () => new realm.inputValueIntrinsics.TypeError('Illegal invocation');
  function state(self) {
    const s = slots.get(self);
    if (!s) throw illegal();
    return s;
  }
  const coordinate = matrices.coordinate;
  function update(s, type, values, angle = 0, args) {
    if (s.readonly) deny();
    matrices.replace(s.matrix, values);
    s.type = type;
    s.angle = angle;
    s.args = args ?? values;
    changed(s);
  }
  class SVGTransform {
    constructor() { throw illegal(); }
    get matrix() { return state(this).matrix; }
    get type() { return state(this).type; }
    get angle() { return state(this).angle; }
    setMatrix(matrix) {
      const s = state(this);
      update(s, 1, matrices.values(matrix));
    }
    setTranslate(x,y) {
      const s = state(this);
      update(s, 2, [1,0,0,1,coordinate(x),coordinate(y)]);
    }
    setScale(x,y) {
      const s = state(this);
      update(s, 3, [coordinate(x),0,0,coordinate(y),0,0]);
    }
    setRotate(angle,x,y) {
      const s = state(this);
      angle = coordinate(angle); x = coordinate(x); y = coordinate(y);
      const radians = angle * Math.PI / 180, c = Math.cos(radians), sin = Math.sin(radians);
      update(s, 4, [c,sin,-sin,c,x*(1-c)+y*sin,y*(1-c)-x*sin], angle,[angle,x,y]);
    }
    setSkewX(angle) {
      const s = state(this);
      angle = coordinate(angle);
      update(s, 5, [1,0,Math.tan(angle*Math.PI/180),1,0,0], angle,[angle]);
    }
    setSkewY(angle) {
      const s = state(this);
      angle = coordinate(angle);
      update(s, 6, [1,Math.tan(angle*Math.PI/180),0,1,0,0], angle,[angle]);
    }
  }
  for (const [value,type] of ['UNKNOWN','MATRIX','TRANSLATE','SCALE','ROTATE','SKEWX','SKEWY'].entries())
    for (const target of [SVGTransform,SVGTransform.prototype])
      Object.defineProperty(target,'SVG_TRANSFORM_'+type,{value,enumerable:true});
  function create(values) {
    const view = Object.create(SVGTransform.prototype), s = {type:1,angle:0};
    s.matrix = matrices.createLive(() => {
      s.type = 1; s.angle = 0; s.args = matrices.values(s.matrix); changed(s);
    }, () => { if (s.readonly) deny(); });
    if (values) matrices.replace(s.matrix, values);
    slots.set(view,s);
    return view;
  }
  for (const [name, method] of Object.entries({
    createSVGTransform() { if (!(nodeOf(this) instanceof window.SVGSVGElement)) throw illegal(); return create(); },
    createSVGTransformFromMatrix(matrix) { if (!(nodeOf(this) instanceof window.SVGSVGElement)) throw illegal(); return create(matrices.values(matrix)); },
  })) Object.defineProperty(interfaces.SVGSVGElement.prototype,name,{value:method,enumerable:true,writable:true,configurable:true});
  const names = ['', 'matrix', 'translate', 'scale', 'rotate', 'skewX', 'skewY'];
  const counts = [[],[6],[1,2],[1,2],[1,3],[1],[1]];
  const deny = () => { throw new realm.inputValueIntrinsics.DOMException('Animated transform is read-only','NoModificationAllowedError'); };
  const pairs = new WeakMap(), lists = new WeakMap();
  function copy(source,target) {
    matrices.replace(target.matrix,matrices.values(source.matrix));
    target.type=source.type; target.angle=source.angle; target.args=source.args;
  }
  function changed(s) {
    if (!s.list) return;
    sync(s.list);
    if (s.list) commit(s.list);
  }
  function serialize(item) {
    const s=state(item), m=matrices.values(s.matrix);
    const args=s.type===2?m.slice(4):s.type===3?[m[0],m[3]]:s.args??m;
    return names[s.type]+'('+args.join(' ')+')';
  }
  function commit(list) {
    list.text=list.items.map(serialize).join(' ');
    setAttribute.call(list.owner,list.attr,list.text);
  }
  function detach(item) { state(item).list=null; }
  function sync(list) {
    const text=(list.sampled?svgAnimatedValues(list.node)?.[list.attr]:null)??list.node.getAttribute(list.attr);
    if (text===list.text) return;
    if(list.text===undefined){
      const update=()=>sync(list);
      observeSvgList(list.node,list.attr,update);
      if(list.sampled)observeSvgAnimatedList(list.node,list.attr,update);
    }
    list.text=text;
    const parsed=[];
    const functions=/[\t\n\r ]*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^()]*)\)[\t\n\r ]*/y;
    let pos=0;
    while (pos<(text?.length??0)) {
      functions.lastIndex=pos;
      const match=functions.exec(text);
      if (!match) break;
      const args=match[2].trim().split(/\s*,\s*|\s+/);
      const type=names.indexOf(match[1]);
      if (!counts[type].includes(args.length) || !args.every(arg=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(arg)&&Number.isFinite(+arg))) break;
      const item=create(parseTransform(match[0])), s=state(item);
      s.type=type; s.args=args.map(Number); s.angle=type>=4?s.args[0]:0;
      parsed.push(item);
      pos=functions.lastIndex;
      if(text[pos]===',')pos++;
    }
    if(pos<(text?.length??0)||text?.endsWith(','))parsed.length=0;
    while(list.items.length>parsed.length)detach(list.items.pop());
    for(let i=0;i<parsed.length;i++){
      const incoming=state(parsed[i]);
      if(i===list.items.length){
        incoming.list=list;
        incoming.readonly=list.sampled;
        list.items.push(parsed[i]);
      }else{
        const held=state(list.items[i]);
        copy(incoming,held);
      }
    }
  }
  function store(self,write=false) {
    const slot=lists.get(self);
    if (!slot) throw illegal();
    if (write && slot.readonly) deny();
    sync(slot.list);
    return slot.list;
  }
  const indexOf=value=>geometryNumber(value,()=>{throw illegal();})>>>0;
  function check(list,index) {
    if (index>=list.items.length) throw new realm.inputValueIntrinsics.DOMException('Index outside the list','IndexSizeError');
  }
  function itemAt(self,index) {
    const list=store(self);check(list,index);
    return list.items[index];
  }
  function put(self,item,index,mode) {
    const s=state(item), list=store(self,true);
    if(mode==='replace')check(list,index);
    if (s.list || s.readonly) {item=create();copy(s,state(item));}
    if(mode==='init'){list.items.forEach(detach);list.items=[];}
    if(mode==='replace')detach(list.items[index]);
    state(item).list=list;
    list.items.splice(index,mode==='replace'?1:0,item);
    commit(list);return item;
  }
  class SVGTransformList {
    constructor() {throw illegal();}
    get length(){return store(this).items.length;}
    get numberOfItems(){return store(this).items.length;}
    getItem(index){if(!arguments.length)throw illegal();return itemAt(this,indexOf(index));}
    clear(){const list=store(this,true);list.items.forEach(detach);list.items=[];commit(list);}
    initialize(item){return put(this,item,0,'init');}
    appendItem(item){return put(this,item,Infinity,'insert');}
    insertItemBefore(item,index){if(arguments.length<2)throw illegal();return put(this,item,indexOf(index),'insert');}
    replaceItem(item,index){if(arguments.length<2)throw illegal();return put(this,item,indexOf(index),'replace');}
    removeItem(index){
      if(!arguments.length)throw illegal();
      index=indexOf(index);const list=store(this,true);check(list,index);
      const [item]=list.items.splice(index,1);detach(item);commit(list);return item;
    }
    createSVGTransformFromMatrix(matrix){store(this);return create(matrices.values(matrix));}
    consolidate(){
      const list=store(this,true);
      if(!list.items.length)return null;
      const matrix=list.items.map(item=>matrices.values(state(item).matrix)).reduce(multiplyMatrices);
      return put(this,create(matrix),0,'init');
    }
    *[Symbol.iterator](){for(let i=0;i<this.length;i++)yield itemAt(this,i);}
  }
  class SVGAnimatedTransformList {
    constructor(){throw illegal();}
    get baseVal(){return pairs.get(this).base;}
    get animVal(){return pairs.get(this).animated;}
  }
  function listView(list,readonly) {
    const view=indexedElement(Object.create(SVGTransformList.prototype),{
      length:()=>store(view).items.length,get:i=>itemAt(view,i),set:(i,item)=>put(view,item,i,'replace'),
    });
    lists.set(view,{list,readonly});return view;
  }
  for(const [name,attr] of [['SVGGraphicsElement','transform'],['SVGGradientElement','gradientTransform'],['SVGPatternElement','patternTransform']]){
    const cache=new WeakMap();
    Object.defineProperty(interfaces[name].prototype,attr,{configurable:true,enumerable:true,get(){
      const node=nodeOf(this);if(!(node instanceof window[name]))throw illegal();
      if(cache.has(node))return cache.get(node);
      const list={node,owner:this,attr,items:[]},pair=Object.create(SVGAnimatedTransformList.prototype);
      pairs.set(pair,{base:listView(list,false),animated:listView({...list,items:[],sampled:true},true)});cache.set(node,pair);return pair;
    }});
  }
  Object.assign(interfaces,{SVGTransformList,SVGAnimatedTransformList});
  interfaces.SVGTransform = SVGTransform;
}
