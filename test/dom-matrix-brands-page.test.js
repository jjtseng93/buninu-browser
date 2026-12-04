import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source){
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://matrix-brands.test/',source:'<!doctype html><body>Matrix brands</body>'});
  return await host.call('evaluate',source);
 }finally{await host.close();}
}

// Literal page source keeps host transpilation from folding typeof checks.
const probe=`()=>{
 const failures=[],check=(label,condition)=>{if(!condition)failures.push(label);};
 const ActualTypeError=TypeError,RootObject=Object;
 const throwsHere=(name,fn)=>{let error;try{fn();}catch(value){error=value;}check(name,error instanceof ActualTypeError&&RootObject.getPrototypeOf(error)===ActualTypeError.prototype);};
 const {DOMMatrix:M,DOMMatrixReadOnly:R}=globalThis;
 check('root prototype is local',Object.getPrototypeOf(R.prototype)===Object.prototype);
 check('constructor chain is local',Object.getPrototypeOf(R)===Function.prototype&&Object.getPrototypeOf(M)===R);
 for(const Ctor of [M,R]){
  throwsHere(Ctor.name+' call without new',()=>Ctor());
  check(Ctor.name+' private state',Reflect.ownKeys(new Ctor()).length===0);
  for(const target of [Ctor,Ctor.prototype])for(const key of Reflect.ownKeys(target)){
   const d=Object.getOwnPropertyDescriptor(target,key);
   for(const fn of [d.value,d.get,d.set])if(typeof fn==='function'){
    let result;try{result=Reflect.get(fn,'constructor')('return typeof Bun + ":" + typeof process + ":" + typeof require')();}catch(error){result='unexpected:'+error.name;}
    check(Ctor.name+'.'+String(key)+' reflection',result==='undefined:undefined:undefined');
   }
  }
 }
 const desc=Object.getOwnPropertyDescriptor(M.prototype,'a'),readonly=new R();
 for(const receiver of [readonly,{},Object.create(M.prototype),new Proxy(new M(),{}),Reflect.construct(R,[],M)]){
  let called=0;const value={valueOf(){called++;return 2;}};
  throwsHere('mutable getter brand',()=>desc.get.call(receiver));
  throwsHere('mutable setter brand',()=>desc.set.call(receiver,value));
  for(const name of ['translateSelf','scaleSelf','rotateSelf','skewXSelf'])throwsHere(name+' brand',()=>M.prototype[name].call(receiver,value));
  throwsHere('dictionary brand',()=>M.prototype.multiplySelf.call(receiver,{get a(){called++;return 1;}}));
  check('brand before author conversion',called===0);
 }
 const sentinel=new Error('author');
 const invalid=[{[Symbol.iterator](){return 1;}},{[Symbol.iterator](){return {next:1};}},{[Symbol.iterator](){return {next(){return 1;}};}}];
 try{
  globalThis.TypeError=function(){throw sentinel;};
  for(const value of invalid)for(const Ctor of [M,R])throwsHere('iterator error realm',()=>new Ctor(value));
  throwsHere('captured constructor error',()=>M());
  let caught;try{new M({[Symbol.iterator](){throw sentinel;}});}catch(error){caught=error;}check('author exception identity',caught===sentinel);
 }finally{globalThis.TypeError=ActualTypeError;}
 const real=new M();Object.setPrototypeOf(real,null);M.prototype.translateSelf.call(real,3,4);
 check('prototype-independent real brand',Object.getOwnPropertyDescriptor(R.prototype,'e').get.call(real)===3);
 check('result JSON realm',Object.getPrototypeOf(R.prototype.toJSON.call(real))===RootObject.prototype);
 return failures;
}`;

test('Window matrix constructors, errors and reflected operations use their own realm',async()=>{
 expect(await page('('+probe+')()')).toEqual([]);
},20000);

test('Worker matrix constructors and readonly brands have the same realm protections',async()=>{
 const source='postMessage(('+probe+')());';
 expect(await page(`new Promise((resolve,reject)=>{
  const url=URL.createObjectURL(new Blob([${JSON.stringify(source)}],{type:'text/javascript'})),worker=new Worker(url);
  worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve(e.data);};
  worker.onerror=e=>{worker.terminate();URL.revokeObjectURL(url);reject(new Error(e.message));};
 })`)).toEqual([]);
},20000);

test('same-origin iframe matrix methods accept genuine foreign brands and return local objects',async()=>{
 expect(await page(`new Promise((resolve,reject)=>{
  const frame=document.createElement('iframe');
  frame.onload=()=>{try{
   const other=frame.contentWindow,failures=[],check=(name,ok)=>{if(!ok)failures.push(name);};
   const matrix=new DOMMatrix([1,0,0,1,5,7]),foreign=new other.DOMMatrix([1,0,0,1,2,3]);
   const childGetter=Object.getOwnPropertyDescriptor(other.DOMMatrix.prototype,'e').get;
   check('foreign getter',childGetter.call(matrix)===5);
   other.DOMMatrix.prototype.translateSelf.call(matrix,1,2);
   check('foreign mutation',matrix.e===6&&matrix.f===9);
   DOMMatrix.prototype.translateSelf.call(foreign,3,4);
   check('parent mutation',foreign.e===5&&foreign.f===7);
   const copy=other.DOMMatrixReadOnly.prototype.translate.call(matrix,3,4);
   check('copy belongs to invoked realm',other.Object.getPrototypeOf(copy)===other.DOMMatrix.prototype);
   check('copy values',copy.e===9&&copy.f===13&&matrix.e===6);
   let caught;try{childGetter.call(new DOMMatrixReadOnly());}catch(error){caught=error;}
   check('foreign error realm',caught instanceof other.TypeError&&Object.getPrototypeOf(caught)===other.TypeError.prototype);
   const component=new CSSMatrixComponent(foreign);
   check('Typed OM accepts foreign matrix',component.toMatrix().e===5);
   frame.remove();resolve(failures);
  }catch(error){frame.remove();reject(error);}};
  frame.srcdoc='<!doctype html><body>Other matrix realm</body>';document.body.append(frame);
 })`)).toEqual([]);
},20000);
