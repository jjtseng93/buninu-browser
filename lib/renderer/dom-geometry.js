import {geometryNumber} from './geometry-number.js';

// These brands are shared only by host factories: genuine cross-realm values
// are accepted, but changing a prototype or copying properties cannot forge a
// point/rectangle. No symbol, backing object or realm reference is exposed.
const points=new WeakMap(),rects=new WeakMap();
const pointNames=['x','y','z','w'],rectNames=['x','y','width','height'];
const pointOrder=['w','x','y','z'],rectOrder=['height','width','x','y'];

export function createGeometryInterfaces({global=()=>globalThis,matrices}={}) {
  let intrinsics;
  const fail=message=>{throw new (intrinsics?.TypeError??global().TypeError)(message);};
  const number=value=>geometryNumber(value,fail);
  const get=(slots,value,mutable=false)=>{
    const record=slots.get(value);
    if(!record||mutable&&record.readOnly)fail('Illegal invocation');
    return record;
  };
  const object=values=>Object.assign(Object.create(intrinsics?.ObjectPrototype??global().Object.prototype),values);
  function dictionary(source,names,order) {
    if(source!=null&&typeof source!=='object'&&typeof source!=='function')fail('A geometry dictionary is required');
    const result={};
    for(const name of order){const value=source?.[name];result[name]=value===undefined?(name==='w'?1:0):number(value);}
    return names.map(name=>result[name]);
  }
  function allocate(slots,prototype,data,readOnly,target=Object.create(prototype)) {
    Object.setPrototypeOf(target,prototype);
    slots.set(target,{data:data.slice(),readOnly});
    return target;
  }
  function DOMPointReadOnly(x=0,y=0,z=0,w=1) {
    if(!new.target)fail("Constructor DOMPointReadOnly requires 'new'");
    points.set(this,{data:[number(x),number(y),number(z),number(w)],readOnly:true});
  }
  function DOMPoint(x=0,y=0,z=0,w=1) {
    if(!new.target)fail("Constructor DOMPoint requires 'new'");
    points.set(this,{data:[number(x),number(y),number(z),number(w)],readOnly:false});
  }
  function DOMRectReadOnly(x=0,y=0,width=0,height=0) {
    if(!new.target)fail("Constructor DOMRectReadOnly requires 'new'");
    rects.set(this,{data:[number(x),number(y),number(width),number(height)],readOnly:true});
  }
  function DOMRect(x=0,y=0,width=0,height=0) {
    if(!new.target)fail("Constructor DOMRect requires 'new'");
    rects.set(this,{data:[number(x),number(y),number(width),number(height)],readOnly:false});
  }
  const method=(target,name,fn)=>Object.defineProperty(target,name,{value:fn,enumerable:true,writable:true,configurable:true});
  for(const [Mutable,ReadOnly,slots,names,order,from] of [
    [DOMPoint,DOMPointReadOnly,points,pointNames,pointOrder,'fromPoint'],
    [DOMRect,DOMRectReadOnly,rects,rectNames,rectOrder,'fromRect'],
  ]) {
    Object.setPrototypeOf(Mutable,ReadOnly);
    Mutable.prototype=Object.create(ReadOnly.prototype,{constructor:{value:Mutable,writable:true,configurable:true}});
    for(const [Ctor,mutable] of [[ReadOnly,false],[Mutable,true]]) {
      Object.defineProperty(Ctor,'prototype',{writable:false});
      Object.defineProperty(Ctor.prototype,Symbol.toStringTag,{value:Ctor.name,configurable:true});
      const factory=function(other={}){return allocate(slots,Ctor.prototype,dictionary(other,names,order),!mutable);};
      Object.defineProperty(factory,'name',{value:from,configurable:true});method(Ctor,from,factory);
      for(let i=0;i<names.length;i++) {
        const name=names[i],getter=function(){return get(slots,this,mutable).data[i];};
        Object.defineProperty(getter,'name',{value:'get '+name,configurable:true});
        const descriptor={get:getter,enumerable:true,configurable:true};
        if(mutable){
          descriptor.set=function(value){
            const record=get(slots,this,true);
            let next=number(value);
            if(record.svgFloat){
              next=Math.fround(next);
              if(!Number.isFinite(next))fail('Expected a finite SVG coordinate');
            }
            if(record.write) record.write(i,next);
            else record.data[i]=next;
          };
          Object.defineProperty(descriptor.set,'name',{value:'set '+name,configurable:true});
        }
        Object.defineProperty(Ctor.prototype,name,descriptor);
      }
    }
  }
  const edges=data=>{
    const [x,y,width,height]=data;
    return {top:Math.min(y,y+height),right:Math.max(x,x+width),bottom:Math.max(y,y+height),left:Math.min(x,x+width)};
  };
  for(const [name,axis,maximum] of [['top',1,false],['right',0,true],['bottom',1,true],['left',0,false]]) {
    const getter=function(){const data=get(rects,this).data;return maximum?Math.max(data[axis],data[axis]+data[axis+2]):Math.min(data[axis],data[axis]+data[axis+2]);};
    Object.defineProperty(getter,'name',{value:'get '+name,configurable:true});
    Object.defineProperty(DOMRectReadOnly.prototype,name,{get:getter,enumerable:true,configurable:true});
  }
  method(DOMPointReadOnly.prototype,'toJSON',function toJSON(){
    const [x,y,z,w]=get(points,this).data;return object({x,y,z,w});
  });
  method(DOMRectReadOnly.prototype,'toJSON',function toJSON(){
    const data=get(rects,this).data,[x,y,width,height]=data;return object({x,y,width,height,...edges(data)});
  });
  const pointFromValues=data=>allocate(points,DOMPoint.prototype,data,false);
  method(DOMPointReadOnly.prototype,'matrixTransform',function matrixTransform(matrix={}){
    const record=get(points,this);
    // Dictionary conversion can execute author getters, including mutations of
    // this point. The matrix factory reads coordinates after conversion.
    return pointFromValues(matrices.transformPointValues(matrix,()=>record.data));
  });
  matrices?.setPointFactory({coordinates:value=>dictionary(value,pointNames,pointOrder),fromValues:pointFromValues});
  const interfaces={DOMPointReadOnly,DOMPoint,DOMRectReadOnly,DOMRect};
  const constructors=Object.values(interfaces);
  return {
    interfaces,
    createSVGPoint() {
      const point = new DOMPoint();
      points.get(point).svgFloat = true;
      return point;
    },
    svgPointRecord(point) { return points.get(point); },
    createSVGRect() {
      const rect = new DOMRect();
      rects.get(rect).svgFloat = true;
      return rect;
    },
    createLiveSVGRect(read, write) {
      const rect = new DOMRect();
      rects.set(rect, {get data() { return read(); }, svgFloat:true, write});
      return rect;
    },
    initialize(page) {
      if(intrinsics)return;
      intrinsics={TypeError:page.TypeError,ObjectPrototype:page.Object.prototype};
      for(const Ctor of [DOMPointReadOnly,DOMRectReadOnly]){
        Object.setPrototypeOf(Ctor,page.Function.prototype);Object.setPrototypeOf(Ctor.prototype,page.Object.prototype);
      }
      for(const Ctor of constructors)for(const target of [Ctor,Ctor.prototype])for(const key of Reflect.ownKeys(target)){
        const d=Object.getOwnPropertyDescriptor(target,key);
        for(const fn of [d.value,d.get,d.set])if(typeof fn==='function'&&!constructors.includes(fn))Object.setPrototypeOf(fn,page.Function.prototype);
      }
    },
    // Host-only codec boundary, not published on a page global. Snapshot copies
    // private numbers and retains readonly kind. A future codec may hydrate its
    // own empty placeholder in place to preserve graph identity; no wire format
    // or author-controlled tag is accepted by this module.
    snapshot(value) {
      const point=points.get(value),record=point??rects.get(value);if(!record)return null;
      return {kind:(point?'DOMPoint':'DOMRect')+(record.readOnly?'ReadOnly':''),values:record.data.slice()};
    },
    hydrate(target,kind,data) {
      const Ctor=Object.hasOwn(interfaces,kind)?interfaces[kind]:null;
      if(!Ctor||!Array.isArray(data)||data.length!==4||[0,1,2,3].some(i=>!Object.hasOwn(data,i)||typeof data[i]!=='number'))fail('Invalid geometry snapshot');
      return allocate(kind.startsWith('DOMPoint')?points:rects,Ctor.prototype,data,kind.endsWith('ReadOnly'),target);
    },
  };
}
