import Matrix from '../../vendor/happy-dom/packages/happy-dom/src/dom/dom-matrix/DOMMatrix.ts';
import {encodingString} from './encoding-string.js';
import {geometryNumber} from './geometry-number.js';
import {parseCSSComponentValues,trimCSSWhitespace} from '../style/css-value-tokens.js';

const names=Array.from({length:16},(_,i)=>`m${(i>>2)+1}${(i%4)+1}`);
const aliases={a:0,b:1,c:4,d:5,e:12,f:13};
const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
const flat=values=>[values[0],values[1],values[4],values[5],values[12],values[13]];
const isFlat=values=>[2,3,6,7,8,9,11,14].every(i=>values[i]===0)&&values[10]===1&&values[15]===1;
const typedArrayPrototype=Object.getPrototypeOf(Uint8Array.prototype);
const typedArrayTag=Object.getOwnPropertyDescriptor(typedArrayPrototype,Symbol.toStringTag).get;
const typedArrayValues=typedArrayPrototype.values;
// Host-only brands accept genuine matrices from another realm without trusting
// visible prototypes. Each factory still owns all exposed functions/prototypes.
const records=new WeakMap();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

function inverseValues(data) {
  // Keep affine structural coefficients exact, even when the public is2D
  // flag retains an earlier 3D history. Translation is not in the determinant.
  if(isFlat(data)){
    const [a,b,c,d,e,f]=flat(data),det=a*d-b*c;
    if(det===0||!Number.isFinite(det))return null;
    const result=identity.slice();
    result[0]=d/det;result[1]=-b/det;result[4]=-c/det;result[5]=a/det;
    result[12]=(c*f-d*e)/det;result[13]=(b*e-a*f)/det;
    return result;
  }
  if(data.some(value=>!Number.isFinite(value)))return null;
  // The vendored inverse masks NaN cofactors with `|| 0`. Eliminate a small
  // augmented matrix instead, with partial pivoting and no lost failures.
  const rows=Array.from({length:4},(_,row)=>Array.from({length:8},(_,column)=>
    column<4?data[column*4+row]:Number(column-4===row)));
  for(let column=0;column<4;column++){
    let pivot=column;
    for(let row=column+1;row<4;row++)if(Math.abs(rows[row][column])>Math.abs(rows[pivot][column]))pivot=row;
    const divisor=rows[pivot][column];if(divisor===0||!Number.isFinite(divisor))return null;
    [rows[column],rows[pivot]]=[rows[pivot],rows[column]];
    for(let i=column;i<8;i++)rows[column][i]/=divisor;
    for(let row=0;row<4;row++)if(row!==column){
      const factor=rows[row][column];if(factor===0)continue;
      rows[row][column]=0;
      for(let i=column+1;i<8;i++)rows[row][i]-=factor*rows[column][i];
    }
  }
  const result=names.map((_,i)=>rows[i%4][4+(i>>2)]);
  return result.every(Number.isFinite)?result:null;
}

/** Page-local geometry wrappers. Only the existing pure-JS arithmetic sees
 * vendored matrices; no backing object, symbol or shared prototype escapes. */
export function createDOMMatrixInterfaces(global=()=>globalThis,{worker=false}={}) {
  let parseTransform=null,intrinsics=null;
  const realm=()=>intrinsics??global();
  const fail=message=>{throw new (realm().TypeError)(message);};
  const syntax=()=>{throw new (realm().DOMException)('Invalid matrix transform','SyntaxError');};
  const num=value=>geometryNumber(value,fail);
  const get=(self,mutable=false)=>{const record=records.get(self);if(!record||mutable&&record.readOnly)fail('Illegal invocation');return record;};
  const values=record=>names.map(name=>record.matrix[name]);
  function build(data,is2D,readOnly=false) {return {matrix:new Matrix(data),is2D,readOnly};}
  function wrap(data,is2D,readOnly=false) {
    const value=Object.create((readOnly?DOMMatrixReadOnly:DOMMatrix).prototype);
    records.set(value,build(data,is2D,readOnly));return value;
  }
  function dictionary(source) {
    if(source!=null&&typeof source!=='object'&&typeof source!=='function')fail('A matrix dictionary is required');
    const data=identity.slice(),read=Object.create(null);
    // Web IDL reads dictionary members in lexicographic order, once each.
    for(const name of [...Object.keys(aliases),'is2D',...names].sort()) {
      const value=source?.[name];if(value!==undefined)read[name]=name==='is2D'?Boolean(value):num(value);
    }
    for(let i=0;i<16;i++)if(names[i] in read)data[i]=read[names[i]];
    for(const [name,i] of Object.entries(aliases))if(name in read){
      if(names[i] in read&&!(read[name]===data[i]||Number.isNaN(read[name])&&Number.isNaN(data[i])))fail('Conflicting matrix aliases');
      data[i]=read[name];
    }
    const dimensional=isFlat(data);if(read.is2D===true&&!dimensional)fail('A 2D matrix cannot contain 3D values');
    return {data,is2D:read.is2D??dimensional};
  }
  function stringRecord(value) {
    const source=encodingString(value,(_name,message)=>fail(message));
    // Geometry special-cases only the original empty DOMString. Whitespace
    // alone is an invalid CSS transform, not an identity matrix.
    if(source===''||source==='none')return build(identity,true);
    if(parseTransform){
      const result=parseTransform(source);if(!result)syntax();
      const record=get(result);return build(values(record),record.is2D);
    }
    // Available even before the Typed OM parser is connected during realm setup.
    const parsed=parseCSSComponentValues(source),only=parsed?.tokens.length===1?parsed.tokens[0]:null;
    if(only?.kind==='ident'&&only.value.toLowerCase()==='none')return build(identity,true);
    const match=/^(matrix|matrix3d)\(([^()]*)\)$/i.exec(trimCSSWhitespace(source));if(!match)syntax();
    const parts=match[2].split(',');if(parts.length!==(match[1].toLowerCase()==='matrix'?6:16))syntax();
    if(parts.some(value=>!/^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*$/i.test(value)))syntax();
    return build(parts.map(Number),parts.length===6);
  }
  function init(value) {
    if(value===undefined)return build(identity,true);
    if(value!==null&&(typeof value==='object'||typeof value==='function')){
      const iterator=value[Symbol.iterator];
      if(iterator!==undefined&&iterator!==null){
        if(typeof iterator!=='function')fail('A sequence is required');
        const iter=Reflect.apply(iterator,value,[]);if(!object(iter))fail('Iterator must return an object');
        const next=iter.next;if(typeof next!=='function')fail('Iterator next must be callable');
        const data=[];
        for(;;){
          const step=Reflect.apply(next,iter,[]);if(!object(step))fail('Iterator result must be an object');
          if(step.done)break;
          // Web IDL sequence conversion propagates failure without IteratorClose.
          data.push(num(step.value));
        }
        if(data.length!==6&&data.length!==16)fail('A matrix requires 6 or 16 values');
        return build(data,data.length===6);
      }
    }
    if(worker){encodingString(value,(_name,message)=>fail(message));fail('CSS matrix strings are not available in a Worker');}
    return stringRecord(value);
  }
  function apply(self,operation,args,is2D,mutate) {
    const previous=get(self,mutate),record=mutate?previous:build(values(previous),previous.is2D);
    // Argument conversion has finished: the arithmetic never calls page code.
    // Arrays in the vendored matrix preserve nonfinite doubles, but several
    // operation methods reject NaN. Update only affected columns in that case;
    // replacing the whole matrix with NaN would lose valid coefficients.
    if(args.some(value=>typeof value==='number'&&!Number.isFinite(value)))record.matrix=new Matrix(nonfiniteOperation(values(record),operation,args));
    else record.matrix[operation](...args);
    record.is2D=record.is2D&&is2D;
    if(mutate)return self;
    return wrap(values(record),record.is2D);
  }
  function invert(self,mutate){
    const record=get(self,mutate),data=inverseValues(values(record));
    const result=data??new Array(16).fill(NaN),is2D=data!==null&&record.is2D;
    if(!mutate)return wrap(result,is2D);
    record.matrix=new Matrix(result);record.is2D=is2D;return self;
  }
  function flip(self,column){
    const record=get(self),data=values(record);
    // Postmultiplication by a reflection only negates one column. Multiplying
    // every column would contaminate unrelated nonfinite values with 0 * NaN.
    for(let i=column;i<column+4;i++)data[i]=-data[i];
    return wrap(data,record.is2D);
  }
  function nonfiniteOperation(data,operation,args){
    const axis2D=()=>isFlat(data)&&data[1]===0&&data[4]===0;
    const translate=(x,y,z)=>{
      if(x===0&&y===0&&z===0)return;
      if(z===0&&axis2D()){data[12]+=data[0]*x;data[13]+=data[5]*y;return;}
      for(let row=0;row<4;row++)data[12+row]+=data[row]*x+data[4+row]*y+data[8+row]*z;
    };
    const scale=(x,y,z,ox=0,oy=0,oz=0)=>{
      if(x===1&&y===1&&z===1)return;
      const origin=ox!==0||oy!==0||oz!==0;if(origin)translate(ox,oy,oz);
      if(z===1&&axis2D()){data[0]*=x;data[5]*=y;}
      else for(let row=0;row<4;row++){data[row]*=x;data[4+row]*=y;data[8+row]*=z;}
      if(origin)translate(-ox,-oy,-oz);
    };
    const rotate=(axis,angle)=>{
      if(angle===0)return;
      const radians=angle*Math.PI/180,cs=Math.cos(radians),sn=Math.sin(radians);
      const [a,b,sign]=axis==='z'?[0,4,1]:axis==='x'?[4,8,1]:[0,8,-1];
      for(let row=0;row<4;row++){const x=data[a+row],y=data[b+row];data[a+row]=x*cs+y*sn*sign;data[b+row]=y*cs-x*sn*sign;}
    };
    switch(operation){
      case 'translateSelf':translate(...args);break;
      case 'scaleSelf':scale(...args);break;
      case 'scale3dSelf':scale(args[0],args[0],args[0],...args.slice(1));break;
      case 'rotateSelf':rotate('z',args[2]);rotate('y',args[1]);rotate('x',args[0]);break;
      case 'rotateFromVectorSelf':rotate('z',Math.atan2(args[1],args[0])*180/Math.PI);break;
      case 'rotateAxisAngleSelf':{
        let [x,y,z,angle]=args;const norm=Math.hypot(x,y,z);if(norm===0)break;
        x/=norm;y/=norm;z/=norm;
        const rad=angle*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad),t=1-c;
        const rotation=[t*x*x+c,t*x*y+s*z,t*x*z-s*y,t*x*y-s*z,t*y*y+c,t*y*z+s*x,t*x*z+s*y,t*y*z-s*x,t*z*z+c];
        const old=data.slice();for(let column=0;column<3;column++)for(let row=0;row<4;row++)data[column*4+row]=old[row]*rotation[column*3]+old[4+row]*rotation[column*3+1]+old[8+row]*rotation[column*3+2];break;
      }
      case 'skewXSelf':case 'skewYSelf':{
        const target=operation==='skewXSelf'?4:0,source=4-target,tangent=Math.tan(args[0]*Math.PI/180);
        for(let row=0;row<4;row++)data[target+row]+=data[source+row]*tangent;break;
      }
    }
    return data;
  }
  function DOMMatrixReadOnly(value=undefined){
    if(!new.target)fail("Constructor DOMMatrixReadOnly requires 'new'");
    const record=init(value);record.readOnly=true;records.set(this,record);
  }
  function DOMMatrix(value=undefined){
    if(!new.target)fail("Constructor DOMMatrix requires 'new'");
    records.set(this,init(value));
  }
  Object.setPrototypeOf(DOMMatrix,DOMMatrixReadOnly);
  DOMMatrix.prototype=Object.create(DOMMatrixReadOnly.prototype,{constructor:{value:DOMMatrix,writable:true,configurable:true}});
  for(const Ctor of [DOMMatrixReadOnly,DOMMatrix])Object.defineProperty(Ctor,'prototype',{writable:false});
  const defineMembers=(target,members)=>{
    for(const key of Reflect.ownKeys(members))Object.defineProperty(target,key,{...Object.getOwnPropertyDescriptor(members,key),enumerable:false});
  };
  defineMembers(DOMMatrixReadOnly.prototype,{
    get is2D(){return get(this).is2D;},
    get isIdentity(){return values(get(this)).every((value,i)=>value===identity[i]);},
    toFloat32Array(){return new (realm().Float32Array)(values(get(this)));},
    toFloat64Array(){return new (realm().Float64Array)(values(get(this)));},
    toJSON(){const record=get(this),data=values(record),result=Object.create(intrinsics?.ObjectPrototype??global().Object.prototype);for(const [key,i]of Object.entries(aliases))result[key]=data[i];for(let i=0;i<16;i++)result[names[i]]=data[i];result.is2D=record.is2D;result.isIdentity=data.every((v,i)=>v===identity[i]);return result;},
    toString(){const record=get(this),data=values(record);if(data.some(value=>!Number.isFinite(value)))throw new (realm().DOMException)('Matrix contains non-finite values','InvalidStateError');return `${record.is2D?'matrix':'matrix3d'}(${(record.is2D?flat(data):data).join(', ')})`;},
    inverse(){return invert(this,false);},
    flipX(){return flip(this,0);},
    flipY(){return flip(this,4);},
    scaleNonUniform(x=1,y=1){get(this);const args=[num(x),num(y),1,0,0,0];return apply(this,'scaleSelf',args,true,false);},
  });
  function fromArray(value,readOnly){
    // Only a branded native typed array reaches here; no author callback is
    // involved. Translate detached-buffer intrinsic errors to the caller realm.
    let data;try{data=Array.from(Reflect.apply(typedArrayValues,value,[]));}catch{fail('Detached typed array');}
    if(data.length!==6&&data.length!==16)fail('A matrix requires 6 or 16 values');return wrap(data,data.length===6,readOnly);
  }
  for(const [Ctor,readOnly]of [[DOMMatrixReadOnly,true],[DOMMatrix,false]])defineMembers(Ctor,{
    fromMatrix(value={}){const {data,is2D}=dictionary(value);return wrap(data,is2D,readOnly);},
    fromFloat32Array(value){if(Reflect.apply(typedArrayTag,value,[])!=='Float32Array')fail('Float32Array required');return fromArray(value,readOnly);},
    fromFloat64Array(value){if(Reflect.apply(typedArrayTag,value,[])!=='Float64Array')fail('Float64Array required');return fromArray(value,readOnly);},
  });
  defineMembers(DOMMatrix.prototype,{
    invertSelf(){return invert(this,true);},
    setMatrixValue(value){get(this,true);if(!arguments.length)fail('Transform required');records.set(this,stringRecord(value));return this;},
    multiplySelf(other={}){get(this,true);const {data,is2D}=dictionary(other);return apply(this,'multiplySelf',[new Matrix(data)],is2D,true);},
    preMultiplySelf(other={}){get(this,true);const {data,is2D}=dictionary(other),own=get(this,true),matrix=new Matrix(data);matrix.multiplySelf(own.matrix);own.matrix=matrix;own.is2D=own.is2D&&is2D;return this;},
  });
  for(const [name,i]of [...names.map((name,i)=>[name,i]),...Object.entries(aliases)]){
    const getter=function(){return get(this).matrix[names[i]];};
    Object.defineProperty(DOMMatrixReadOnly.prototype,name,{get:getter,enumerable:true,configurable:true});
    Object.defineProperty(DOMMatrix.prototype,name,{get(){return get(this,true).matrix[names[i]];},set(value){get(this,true);const converted=num(value),own=get(this,true);own.matrix[names[i]]=converted;if(!Object.values(aliases).includes(i)&&converted!==identity[i])own.is2D=false;},enumerable:true,configurable:true});
  }
  function transforms(prototype,mutate){
    const suffix=mutate?'Self':'';
    const define=(name,length,fn)=>{Object.defineProperty(fn,'name',{value:name+suffix});Object.defineProperty(fn,'length',{value:length});Object.defineProperty(prototype,name+suffix,{value:fn,writable:true,configurable:true});};
    define('translate',0,function(x=0,y=0,z=0){get(this,mutate);const args=[x,y,z].map(num);return apply(this,'translateSelf',args,args[2]===0,mutate);});
    define('scale',0,function(x=1,y,z=1,ox=0,oy=0,oz=0){get(this,mutate);x=num(x);const args=[x,y===undefined?x:num(y),num(z),num(ox),num(oy),num(oz)];return apply(this,'scaleSelf',args,args[2]===1&&args[5]===0,mutate);});
    define('scale3d',0,function(scale=1,ox=0,oy=0,oz=0){get(this,mutate);const args=[scale,ox,oy,oz].map(num);return apply(this,'scale3dSelf',args,args[0]===1&&args[3]===0,mutate);});
    define('rotate',0,function(x=0,y,z){get(this,mutate);x=num(x);if(y===undefined&&z===undefined){z=x;x=0;y=0;}else{y=num(y??0);z=num(z??0);}return apply(this,'rotateSelf',[x,y,z],x===0&&y===0,mutate);});
    define('rotateAxisAngle',0,function(x=0,y=0,z=0,angle=0){get(this,mutate);const args=[x,y,z,angle].map(num);return apply(this,'rotateAxisAngleSelf',args,args[0]===0&&args[1]===0,mutate);});
    define('rotateFromVector',0,function(x=0,y=0){get(this,mutate);const args=[x,y].map(num);return apply(this,'rotateFromVectorSelf',args,true,mutate);});
    define('skewX',0,function(angle=0){get(this,mutate);return apply(this,'skewXSelf',[num(angle)],true,mutate);});
    define('skewY',0,function(angle=0){get(this,mutate);return apply(this,'skewYSelf',[num(angle)],true,mutate);});
  }
  transforms(DOMMatrixReadOnly.prototype,false);transforms(DOMMatrix.prototype,true);
  Object.defineProperty(DOMMatrixReadOnly.prototype,'multiply',{value:function(other={}){get(this);const {data,is2D}=dictionary(other);return apply(this,'multiplySelf',[new Matrix(data)],is2D,false);},writable:true,configurable:true});
  for(const [name,ctor]of Object.entries({DOMMatrixReadOnly,DOMMatrix}))Object.defineProperty(ctor.prototype,Symbol.toStringTag,{value:name,configurable:true});
  if(worker){delete DOMMatrixReadOnly.prototype.toString;delete DOMMatrix.prototype.setMatrixValue;}
  const transform=(data,point,is2D)=>{
    const [x,y,z,w]=point;
    // Geometry's 2D case preserves z/w even for non-finite x/y. Multiplying
    // their zero coefficients in a 4D calculation would introduce NaNs.
    if(is2D&&z===0&&w===1)return [data[0]*x+data[4]*y+data[12],data[1]*x+data[5]*y+data[13],0,1];
    return [0,1,2,3].map(row=>data[row]*x+data[4+row]*y+data[8+row]*z+data[12+row]*w);
  };
  return {interfaces:{DOMMatrix,DOMMatrixReadOnly},isMatrix:value=>records.has(value),
    transformPointValues(matrix,point){const {data,is2D}=dictionary(matrix);return transform(data,point(),is2D);},
    setPointFactory(points){
      Object.defineProperty(DOMMatrixReadOnly.prototype,'transformPoint',{value:function transformPoint(point={}){
        get(this);const coordinates=points.coordinates(point),record=get(this);
        return points.fromValues(transform(values(record),coordinates,record.is2D));
      },writable:true,enumerable:true,configurable:true});
    },
    initialize(page){
      if(intrinsics)return;
      intrinsics={TypeError:page.TypeError,DOMException:page.DOMException,Float32Array:page.Float32Array,Float64Array:page.Float64Array,ObjectPrototype:page.Object.prototype};
      // All of these functions were allocated for this page. Keep DOMMatrix's
      // static inheritance, but route language constructors through its realm.
      Object.setPrototypeOf(DOMMatrixReadOnly,page.Function.prototype);
      Object.setPrototypeOf(DOMMatrixReadOnly.prototype,page.Object.prototype);
      for(const ctor of [DOMMatrixReadOnly,DOMMatrix])for(const object of [ctor,ctor.prototype])for(const key of Reflect.ownKeys(object)){
        const descriptor=Object.getOwnPropertyDescriptor(object,key);
        for(const fn of [descriptor.value,descriptor.get,descriptor.set])if(typeof fn==='function'&&fn!==DOMMatrix&&fn!==DOMMatrixReadOnly)Object.setPrototypeOf(fn,page.Function.prototype);
      }
    },
    snapshot(value){const record=get(value);return {kind:record.readOnly?'DOMMatrixReadOnly':'DOMMatrix',values:values(record),is2D:record.is2D};},
    // Host-only codec boundary. Hydrate its existing placeholder to preserve
    // graph identity and any generated IDB key; never inspect author properties.
    hydrate(target,kind,data,is2D){
      if((kind!=='DOMMatrix'&&kind!=='DOMMatrixReadOnly')||!Array.isArray(data)||data.length!==16
        ||names.some((_,i)=>!Object.hasOwn(data,i)||typeof data[i]!=='number')||typeof is2D!=='boolean'||is2D&&!isFlat(data))fail('Invalid matrix snapshot');
      const readOnly=kind==='DOMMatrixReadOnly';
      Object.setPrototypeOf(target,(readOnly?DOMMatrixReadOnly:DOMMatrix).prototype);
      records.set(target,build(data,is2D,readOnly));return target;
    },
    fromValues:(data,is2D=data.length===6)=>wrap(data,is2D),
    setTransformParser(parser){parseTransform=parser;},
  };
}
