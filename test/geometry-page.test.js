import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source) {
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://geometry.test/',source:'<!doctype html><p>Geometry realm</p>'});
  return await host.call('evaluate',source);
 }finally{await host.close();}
}

// This is also the before-version negative control: no new module imports are
// required, and missing APIs are reported as data rather than a timeout.
test('Window exposes functional point and rectangle interfaces',async()=>{
 expect(await page(`(()=>{
  const names=['DOMPoint','DOMPointReadOnly','DOMRect','DOMRectReadOnly'];
  const missing=names.filter(name=>typeof globalThis[name]!=='function');if(missing.length)return {missing};
  const p=new DOMPoint(2,3),r=new DOMRect(10,20,-30,-40);
  return {missing,point:p.matrixTransform({a:2,d:3,e:4,f:5}).toJSON(),rect:r.toJSON(),
   mutable:new DOMMatrix().transformPoint() instanceof DOMPoint,
   aliases:SVGPoint===DOMPoint&&SVGRect===DOMRect};
 })()`)).toEqual({missing:[],point:{x:8,y:14,z:0,w:1},rect:{x:10,y:20,width:-30,height:-40,top:-20,right:10,bottom:20,left:-20},mutable:true,aliases:true});
},20000);

test('geometry reflected functions and captured errors stay in the receiving Window realm',async()=>{
 expect(await page(`(()=>{
  const failures=[],check=(name,ok)=>{if(!ok)failures.push(name);};
  const actualTypeError=TypeError,sentinel=new actualTypeError('author conversion');
  const p=new DOMPoint(1),r=new DOMRect();
  const failHere=(name,fn)=>{let error;try{fn();}catch(value){error=value;}check(name,error instanceof actualTypeError&&error!==sentinel);};
  const constructors=[DOMPointReadOnly,DOMPoint,DOMRectReadOnly,DOMRect];
  for(const Ctor of constructors){
   check(Ctor.name+' length',Ctor.length===0);
   check(Ctor.name+' private',Reflect.ownKeys(new Ctor()).length===0);
   for(const object of [Ctor,Ctor.prototype])for(const key of Reflect.ownKeys(object)){
    const d=Object.getOwnPropertyDescriptor(object,key);
    for(const fn of [d.value,d.get,d.set])if(typeof fn==='function'){
     let output;try{output=Reflect.get(fn,'constructor')('return typeof Bun + ":" + typeof process + ":" + typeof require')();}
     catch(error){output='unexpected:'+error.name;}
     check(Ctor.name+'.'+String(key)+' isolation',output==='undefined:undefined:undefined');
    }
   }
  }
  const getter=Object.getOwnPropertyDescriptor(DOMPoint.prototype,'x').get;
  const setter=Object.getOwnPropertyDescriptor(DOMPoint.prototype,'x').set;
  const savedObject=Object,savedTypeError=TypeError;
  try{
   globalThis.TypeError=function(){throw sentinel;};globalThis.Object=function(){throw sentinel;};
   failHere('constructor without new',()=>DOMPoint());
   failHere('fake receiver',()=>getter.call({}));
   failHere('readonly receiver',()=>setter.call(new DOMPointReadOnly(),1));
   failHere('point wrong primitive',()=>new DOMPoint({valueOf(){return 1n;}}));
   failHere('matrix wrong primitive',()=>new DOMMatrix([1,{valueOf(){return 1n;}},0,1,0,0]));
   let caught;try{new DOMPoint({valueOf(){throw sentinel;}});}catch(error){caught=error;}check('preserve author exception',caught===sentinel);
   check('JSON realm',savedObject.getPrototypeOf(p.toJSON())===savedObject.prototype);
  }finally{globalThis.Object=savedObject;globalThis.TypeError=savedTypeError;}
  failHere('cross-interface',()=>getter.call(r));
  return failures;
 })()`)).toEqual([]);
},20000);

test('each Worker owns geometry functions and excludes Window-only matrix syntax',async()=>{
 const worker=`(()=>{
  const failures=[],check=(name,ok)=>{if(!ok)failures.push(name);};
  const names=['DOMPoint','DOMPointReadOnly','DOMRect','DOMRectReadOnly','DOMMatrix','DOMMatrixReadOnly'];
  const missing=names.filter(name=>typeof globalThis[name]!=='function');if(missing.length){postMessage({missing});return;}
  check('parent or earlier worker method mutation',DOMPoint.prototype.toJSON.marker===undefined);
  check('parent matrix mutation',DOMMatrix.prototype.marker===undefined);
  DOMPoint.prototype.toJSON.marker=99;
  for(const Ctor of [DOMMatrix,DOMMatrixReadOnly]){
   let caught;try{new Ctor('matrix(1,0,0,1,0,0)');}catch(error){caught=error;}
   check(Ctor.name+' CSS rejects',caught instanceof TypeError);
   check(Ctor.name+' stringifier',String(new Ctor())==='[object '+Ctor.name+']');
   check(Ctor.name+' setMatrixValue hidden',!('setMatrixValue' in Ctor.prototype));
  }
  for(const Ctor of [DOMPointReadOnly,DOMRectReadOnly,DOMMatrixReadOnly])check(Ctor.name+' local function',Object.getPrototypeOf(Ctor)===Function.prototype);
  const functions=[DOMPoint,DOMRect.fromRect,DOMPointReadOnly.prototype.toJSON,DOMMatrixReadOnly.prototype.transformPoint,Object.getOwnPropertyDescriptor(DOMPoint.prototype,'x').get];
  for(const fn of functions){
   let value;try{value=Reflect.get(fn,'constructor')('return typeof Bun + ":" + typeof process + ":" + typeof require')();}catch(error){value='unexpected:'+error.name;}
   check('reflective isolation '+fn.name,value==='undefined:undefined:undefined');
  }
  check('aliases not exposed',typeof globalThis.SVGPoint==='undefined'&&typeof globalThis.SVGRect==='undefined');
  const p=new DOMPoint(1,2,3,2).matrixTransform({e:10,f:20}),r=DOMRectReadOnly.fromRect({width:-2,height:3});
  check('point result realm',Object.getPrototypeOf(p)===DOMPoint.prototype);
  check('JSON realm',Object.getPrototypeOf(p.toJSON())===Object.prototype);
  postMessage({missing,failures,point:p.toJSON(),rect:r.toJSON()});
 })();`;
 expect(await page(`new Promise((resolve,reject)=>{
  DOMMatrix.prototype.marker=1;DOMPoint.prototype.toJSON.marker=1;
  const results=[];
  function next(){
   const url=URL.createObjectURL(new Blob([${JSON.stringify(worker)}],{type:'text/javascript'})),w=new Worker(url);
   w.onerror=e=>{w.terminate();URL.revokeObjectURL(url);reject(new Error(e.message));};
   w.onmessage=e=>{results.push(e.data);w.terminate();URL.revokeObjectURL(url);if(results.length===2)resolve({results,parent:DOMPoint.prototype.toJSON.marker});else next();};
  }next();
 })`)).toEqual({results:Array.from({length:2},()=>({missing:[],failures:[],point:{x:21,y:42,z:3,w:2},rect:{x:0,y:0,width:-2,height:3,top:0,right:0,bottom:3,left:-2}})),parent:1});
},20000);
