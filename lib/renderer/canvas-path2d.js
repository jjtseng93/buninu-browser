import {geometryNumber} from './geometry-number.js';
import {encodingString} from './encoding-string.js';
import {roundRect} from './canvas-round-rect.js';
import {canvasPathNumbers} from './canvas-path-arguments.js';

// Shared brands allow legitimate paths to be used by another same-process
// realm, without trusting instanceof, author properties, or native handles.
const paths=new WeakMap();
const collectedPaths=new FinalizationRegistry(builder=>builder.delete());
const matrixNames=['a','b','c','d','e','f','m11','m12','m21','m22','m41','m42'];
const aliases=['m11','m12','m21','m22','m41','m42'];
const defaults=[1,0,0,1,0,0];
const tau=2*Math.PI;
export const path2DRecord=value=>paths.get(value);

// This host-only converter is deliberately DOMMatrix2DInit, not DOMMatrixInit:
// addPath must not read author is2D / 3D getters at all.
function matrix2D(source,num,fail){
  if(source!=null&&typeof source!=='object'&&typeof source!=='function')fail('A matrix dictionary is required');
  const values=Object.create(null);
  for(const name of matrixNames){const value=source?.[name];if(value!==undefined)values[name]=num(value);}
  const out=defaults.slice();
  for(let i=0;i<6;i++){
    const short=matrixNames[i],long=aliases[i];
    if(short in values&&long in values&&!(values[short]===values[long]||Number.isNaN(values[short])&&Number.isNaN(values[long])))fail('Conflicting matrix aliases');
    out[i]=short in values?values[short]:long in values?values[long]:defaults[i];
  }
  return out;
}

function oval(builder,kit,x,y,rx,ry,rotation,start,end,anticlockwise){
  const sweep=end-start;
  const from=((start%tau)+tau)%tau;
  let delta;
  if(!anticlockwise&&sweep>=tau)delta=tau;
  else if(anticlockwise&&-sweep>=tau)delta=-tau;
  else if(!anticlockwise&&sweep<0)delta=tau-((-sweep)%tau);
  else if(anticlockwise&&sweep>0)delta=-(tau-(sweep%tau));
  else delta=sweep;
  if(!rx||!ry||!delta){
    // A collapsed ellipse still connects to its start and visits the extrema
    // in sweep order. Skia's zero-area oval shortcut can omit those segments.
    const cosine=Math.cos(rotation),sine=Math.sin(rotation),quarter=Math.PI/2;
    const line=angle=>{
      const ax=rx*Math.cos(angle),ay=ry*Math.sin(angle),px=x+cosine*ax-sine*ay,py=y+sine*ax+cosine*ay;
      if(builder.isEmpty())builder.moveTo(px,py);builder.lineTo(px,py);
    };
    line(from);
    if(delta>0)for(let angle=(Math.floor(from/quarter)+1)*quarter;angle<from+delta;angle+=quarter)line(angle);
    else if(delta<0)for(let angle=(Math.ceil(from/quarter)-1)*quarter;angle>from+delta;angle-=quarter)line(angle);
    if(delta)line(from+delta);
    return;
  }
  let arc=builder,temporary=null,snapshot=null;
  try{
    if(rotation)arc=temporary=new kit.PathBuilder();
    const bounds=[x-rx,y-ry,x+rx,y+ry],degrees=from*180/Math.PI,span=delta*180/Math.PI;
    // Skia arcToOval represents a full circle as two connected arcs.
    if(Math.abs(span)>=360){arc.arcToOval(bounds,degrees,span/2,false);arc.arcToOval(bounds,degrees+span/2,span/2,false);}
    else arc.arcToOval(bounds,degrees,span,false);
    if(temporary){snapshot=temporary.snapshot();builder.addPath(snapshot,kit.Matrix.rotated(rotation,x,y),true);}
  }finally{snapshot?.delete();temporary?.delete();}
}

export function createPath2DInterface({getKit,global=()=>globalThis}){
  let intrinsics=null;
  const realm=()=>intrinsics??global();
  const fail=message=>{throw new (realm().TypeError)(message);};
  const error=(name,message)=>new (realm().DOMException)(message,name);
  const num=value=>geometryNumber(value,fail);
  const string=value=>encodingString(value,(_name,message)=>new (realm().TypeError)(message));
  const get=value=>{const record=paths.get(value);if(!record)fail('Illegal invocation');return record;};
  function Path2D(path=undefined){
      if(!new.target)fail('Path2D requires new');
      const previous=paths.get(path);
      const source=path===undefined||previous?null:string(path);
      const kit=getKit();if(!kit)throw error('InvalidStateError','Canvas graphics are not initialized');
      if(previous&&previous.kit!==kit)fail('Path belongs to another graphics instance');
      const builder=new kit.PathBuilder();let snapshot=null;
      try{
        if(previous)snapshot=previous.builder.snapshot();
        else if(source!==null)snapshot=kit.Path.MakeFromSVGString(source);
        if(snapshot)builder.addPath(snapshot);
      }catch(e){builder.delete();throw e;}
      finally{snapshot?.delete();}
      // Path2D is not serializable. An empty proxy preserves ordinary own
      // properties/subclassing while native structuredClone rejects the brand.
      const value=new Proxy(this,{});
      paths.set(value,{builder,kit});collectedPaths.register(value,builder);
      return value;
  }
  Object.defineProperty(Path2D,'prototype',{writable:false});
  Object.defineProperty(Path2D.prototype,Symbol.toStringTag,{value:'Path2D',configurable:true});
  function method(name,length,call){
    const fn={ [name](...args){const record=get(this);if(args.length<length)fail(name+' requires '+length+' arguments');return call(record,args);} }[name];
    Object.defineProperty(fn,'length',{value:length,configurable:true});
    Object.defineProperty(Path2D.prototype,name,{value:fn,writable:true,enumerable:true,configurable:true});
  }
  function numeric(name,length,call){method(name,length,(record,args)=>{
    if(!canvasPathNumbers(args,length,fail))return;
    args.length=length+1;return call(record,...args);
  });}
  method('addPath',1,(own,args)=>{
    const other=paths.get(args[0]);if(!other)fail('A Path2D is required');
    const [a,b,c,d,e,f]=matrix2D(args[1],num,fail);
    if(other.kit!==own.kit)fail('Path belongs to another graphics instance');
    if(![a,b,c,d,e,f].every(Number.isFinite))return;
    const copy=other.builder.snapshot();
    try{own.builder.addPath(copy,[a,c,e,b,d,f,0,0,1]);}finally{copy.delete();}
  });
  method('closePath',0,({builder})=>{if(!builder.isEmpty()&&builder.countPoints()!==1)builder.close();});
  numeric('moveTo',2,({builder},x,y)=>{builder.moveTo(x,y);});
  numeric('lineTo',2,({builder},x,y)=>{if(builder.isEmpty())builder.moveTo(x,y);builder.lineTo(x,y);});
  numeric('quadraticCurveTo',4,({builder},cx,cy,x,y)=>{if(builder.isEmpty())builder.moveTo(cx,cy);builder.quadTo(cx,cy,x,y);});
  numeric('bezierCurveTo',6,({builder},ax,ay,bx,by,x,y)=>{if(builder.isEmpty())builder.moveTo(ax,ay);builder.cubicTo(ax,ay,bx,by,x,y);});
  numeric('rect',4,({builder},x,y,w,h)=>{builder.moveTo(x,y);if(!w&&!h)return;builder.lineTo(x+w,y);builder.lineTo(x+w,y+h);builder.lineTo(x,y+h);builder.close();});
  numeric('arcTo',5,({builder},ax,ay,bx,by,r)=>{
    if(r<0)throw error('IndexSizeError','Radius must not be negative');
    if(builder.isEmpty())builder.moveTo(ax,ay);builder.arcToTangent(ax,ay,bx,by,r);
  });
  numeric('arc',5,({builder,kit},x,y,r,start,end,ccw)=>{
    if(r<0)throw error('IndexSizeError','Radius must not be negative');oval(builder,kit,x,y,r,r,0,start,end,!!ccw);
  });
  numeric('ellipse',7,({builder,kit},x,y,rx,ry,rotation,start,end,ccw)=>{
    if(rx<0||ry<0)throw error('IndexSizeError','Radius must not be negative');oval(builder,kit,x,y,rx,ry,rotation,start,end,!!ccw);
  });
  method('roundRect',4,(record,args)=>{
    const values=args.slice(0,4).map(num),radii=args[4]===undefined?0:args[4];
    const point=value=>{
      if(value!==null&&(typeof value==='object'||typeof value==='function')){
        const read={};for(const key of ['w','x','y','z']){const v=value[key];read[key]=v===undefined?(key==='w'?1:0):num(v);}
        return {x:read.x,y:read.y};
      }
      const n=num(value);return {x:n,y:n};
    };
    let corners;
    if(radii!==null&&(typeof radii==='object'||typeof radii==='function')){
      const iterator=radii[Symbol.iterator];
      if(iterator!=null){
        if(typeof iterator!=='function')fail('Radii must be iterable');
        const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
        const iter=Reflect.apply(iterator,radii,[]);if(!object(iter))fail('Iterator must be an object');
        const next=iter.next;if(typeof next!=='function')fail('Iterator next must be callable');
        corners=[];
        for(;;){
          const step=Reflect.apply(next,iter,[]);if(!object(step))fail('Iterator result must be an object');
          if(step.done)break;
          try{corners.push(point(step.value));}catch(e){
            // Conversion failures close the iterator, without replacing the
            // original author exception with one thrown while closing it.
            try{const close=iter.return;if(typeof close==='function')Reflect.apply(close,iter,[]);}catch{}
            throw e;
          }
        }
      }
      else corners=[point(radii)];
    }else corners=[point(radii)];
    if(corners.length<1||corners.length>4)throw new (realm().RangeError)('Expected one to four radii');
    if(!values.every(Number.isFinite)||corners.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))return;
    if(corners.some(p=>p.x<0||p.y<0))throw new (realm().RangeError)('Radius must not be negative');
    const {builder,kit}=record;
    roundRect({moveTo:(x,y)=>builder.moveTo(x,y),lineTo:(x,y)=>builder.lineTo(x,y),closePath:()=>builder.close(),
      ellipse:(...coordinates)=>oval(builder,kit,...coordinates)},...values,corners);
  });
  return {Path2D,initialize(page){
    if(intrinsics)return;
    intrinsics={TypeError:page.TypeError,RangeError:page.RangeError,DOMException:page.DOMException};
    Object.setPrototypeOf(Path2D,page.Function.prototype);Object.setPrototypeOf(Path2D.prototype,page.Object.prototype);
    for(const key of Reflect.ownKeys(Path2D.prototype)){
      const value=Object.getOwnPropertyDescriptor(Path2D.prototype,key).value;
      if(typeof value==='function'&&value!==Path2D)Object.setPrototypeOf(value,page.Function.prototype);
    }
  }};
}
