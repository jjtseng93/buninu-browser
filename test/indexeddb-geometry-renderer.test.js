import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function load(renderer,script){
 await renderer.call('loadDocument',{url:'https://idb-geometry.test/',source:'<!doctype html><body><script>'+script+'</script>',contentType:'text/html',status:200});
 await renderer.call('whenLoaded');
}
async function result(renderer){
 const end=Date.now()+15000;
 while(Date.now()<end){const value=await renderer.call('evaluate','globalThis.result??null');if(value)return value;await Bun.sleep(20);}
 throw Error('IndexedDB geometry timed out');
}
// Literal source prevents host transpilation of typeof/global probes and makes
// the Window and Worker execute precisely the same page-owned operations.
const helpers=`
 const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const completed=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('aborted'));});
 const catches=fn=>{try{fn();return false;}catch(e){return Object.getPrototypeOf(e)===TypeError.prototype;}};
`;
const roundtrip=`${helpers}
 (async()=>{
  const kinds=['DOMPoint','DOMPointReadOnly','DOMRect','DOMRectReadOnly','DOMMatrix','DOMMatrixReadOnly'];
  const ctors=kinds.map(name=>globalThis[name]);
  const point=new DOMPoint(7,8,9,10),roPoint=new DOMPointReadOnly(1,2,3,4),rect=new DOMRect(11,12,13,14),roRect=new DOMRectReadOnly(3,4,-5,-6);
  const matrix=new DOMMatrix([1,0,0,1,15,16]),roMatrix=DOMMatrixReadOnly.fromMatrix({e:17,f:18,is2D:false});
  let reads=0;
  for(const item of [point,roPoint,rect,roRect,matrix,roMatrix]){
   Object.defineProperty(item,'toJSON',{enumerable:true,get(){reads++;throw Error('author toJSON');}});
   item.uncloneable=()=>{};
  }
  Object.defineProperty(point,'x',{enumerable:true,get(){reads++;throw Error('author x');}});
  const input={point,roPoint,rect,roRect,matrix,roMatrix,again:point,map:new Map([[point,roRect],[matrix,point]]),set:new Set([point,matrix]),error:new Error('cause',{cause:point}),blob:new Blob(['kept'],{type:'text/plain'})};input.self=input;
  const open=indexedDB.open(dbName);open.onupgradeneeded=()=>open.result.createObjectStore('s').add(input,1);
  const db=await request(open);
  // Deserialization must use the trusted receiving factories, never look up
  // author-replaced constructors or call an author toJSON method.
  globalThis.DOMPoint=function(){throw Error('author constructor');};
  const value=await request(db.transaction('s').objectStore('s').get(1));
  globalThis.DOMPoint=ctors[0];
  const items=[value.point,value.roPoint,value.rect,value.roRect,value.matrix,value.roMatrix];
  const brands=items.map((item,i)=>Object.getPrototypeOf(item)===ctors[i].prototype);
  const values=[value.point.x,value.point.w,value.roPoint.z,value.rect.width,value.roRect.bottom,value.matrix.e,value.roMatrix.f,value.roMatrix.is2D];
  const readonly=[catches(()=>Object.getOwnPropertyDescriptor(DOMPoint.prototype,'x').set.call(value.roPoint,99)),catches(()=>Object.getOwnPropertyDescriptor(DOMRect.prototype,'width').set.call(value.roRect,99)),catches(()=>DOMMatrix.prototype.translateSelf.call(value.roMatrix,1))];
  value.point.x=99;value.rect.width=100;value.matrix.translateSelf(2,3);
  const sourceX=Object.getOwnPropertyDescriptor(DOMPointReadOnly.prototype,'x').get.call(point);
  const blobOK=value.blob instanceof Blob&&await value.blob.text()==='kept';
  db.close();finish({brands,values,readonly,reads,sourceX,blobOK,
   graph:value.self===value&&value.point===value.again&&value.map.get(value.point)===value.roRect&&value.map.get(value.matrix)===value.point&&value.set.has(value.point)&&value.error.cause===value.point,
   ignored:items.every(item=>!Object.hasOwn(item,'toJSON')&&!Object.hasOwn(item,'uncloneable')),
   changed:[value.point.x,value.rect.width,value.matrix.e,value.matrix.f]});
 })().catch(e=>finish({error:e.name+': '+e.message,stack:e.stack}));
`;
for(const worker of [false,true])test(`IndexedDB restores real geometry in the receiving ${worker?'Worker':'Window'} realm`,async()=>{
 const renderer=new RendererHost({timeout:25000});
 try{
  const source='const dbName='+JSON.stringify('geometry-'+crypto.randomUUID())+';const finish=value=>'+(worker?'postMessage(value)':'globalThis.result=value')+';'+roundtrip;
  await load(renderer,worker?`const worker=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(source)}])));worker.onmessage=e=>{globalThis.result=e.data;worker.terminate();};worker.onerror=e=>globalThis.result={workerError:e.message};`:source);
  expect(await result(renderer)).toEqual({brands:[true,true,true,true,true,true],values:[7,10,3,13,4,15,18,false],readonly:[true,true,true],reads:0,sourceX:7,blobOK:true,graph:true,ignored:true,changed:[99,100,17,19]});
 }finally{renderer.close();}
},30000);

test('geometry inline generated keys and index backfills keep slots invisible and cursor updates usable',async()=>{
 const renderer=new RendererHost({timeout:25000}),name='geometry-index-'+crypto.randomUUID();
 try{
  await load(renderer,`${helpers}
   (async()=>{
    const open=indexedDB.open(${JSON.stringify(name)});
    open.onupgradeneeded=()=>{const db=open.result;db.createObjectStore('points',{keyPath:'id',autoIncrement:true}).add(new DOMPoint(23,24));db.createObjectStore('outer',{keyPath:'id'}).add({id:7,shape:new DOMRect(1,2,3,4)});};
    let db=await request(open);db.close();
    const upgrade=indexedDB.open(${JSON.stringify(name)},2);upgrade.onupgradeneeded=()=>{const s=upgrade.transaction.objectStore('points');s.createIndex('x','x');s.createIndex('kind','kind');s.createIndex('id','id');};db=await request(upgrade);
    const tx=db.transaction(['points','outer'],'readwrite'),done=completed(tx),s=tx.objectStore('points');
    const idCount=request(s.index('id').count()),xCount=request(s.index('x').count()),kindCount=request(s.index('kind').count()),saved=request(s.get(1));
    const cursor=s.openCursor();let directError;
    cursor.onsuccess=()=>{try{cursor.result.update(cursor.result.value);}catch(e){directError=e.name;}};
    const outer=tx.objectStore('outer').openCursor();outer.onsuccess=()=>{const value=outer.result.value;value.shape.width=31;outer.result.update(value);};
    const value=await saved,counts=await Promise.all([idCount,xCount,kindCount]);await done;
    const updated=await request(db.transaction('outer').objectStore('outer').get(7));db.close();
    globalThis.result={id:value.id,coords:[value.x,value.y],brand:Object.getPrototypeOf(value)===DOMPoint.prototype,counts,directError,updated:updated.shape.width,updatedBrand:Object.getPrototypeOf(updated.shape)===DOMRect.prototype};
   })().catch(e=>globalThis.result={error:e.name+': '+e.message,stack:e.stack});`);
  expect(await result(renderer)).toEqual({id:1,coords:[23,24],brand:true,counts:[1,0,0],directError:'DataError',updated:31,updatedBrand:true});
 }finally{renderer.close();}
},30000);

test('geometry cloning snapshots aliases once and preserves clone-time transaction and exception rules',async()=>{
 const renderer=new RendererHost({timeout:25000});
 try{
  await load(renderer,`${helpers}
   (async()=>{
    const open=indexedDB.open(${JSON.stringify('geometry-order-'+crypto.randomUUID())});open.onupgradeneeded=()=>open.result.createObjectStore('s');
    const db=await request(open),tx=db.transaction('s','readwrite'),done=completed(tx),s=tx.objectStore('s'),point=new DOMPoint(3,4),states=[],sentinel={author:true};
    const value={first:point,get later(){try{s.get(1);}catch(e){states.push(e.name);}point.x=50;return point;}};
    s.add(value,1);let propagated=false;try{s.add({get fail(){throw sentinel;}},2);}catch(e){propagated=e===sentinel;}
    s.add(new DOMPointReadOnly(8,9),3);await done;
    const read=db.transaction('s'),all=await request(read.objectStore('s').getAll());db.close();
    globalThis.result={states,propagated,count:all.length,alias:all[0].first===all[0].later,snapshot:all[0].first.x,source:point.x,readonly:Object.getPrototypeOf(all[1])===DOMPointReadOnly.prototype};
   })().catch(e=>globalThis.result={error:e.name+': '+e.message,stack:e.stack});`);
  expect(await result(renderer)).toEqual({states:['TransactionInactiveError'],propagated:true,count:2,alias:true,snapshot:3,source:50,readonly:true});
 }finally{renderer.close();}
},30000);

test('a fresh page realm hydrates saved geometry without retaining the writer realm or its prototypes',async()=>{
 const renderer=new RendererHost({timeout:25000}),name='geometry-navigation-'+crypto.randomUUID();
 try{
  await load(renderer,`${helpers}(async()=>{const open=indexedDB.open(${JSON.stringify(name)});open.onupgradeneeded=()=>open.result.createObjectStore('s').add({point:new DOMPointReadOnly(6,7),matrix:DOMMatrixReadOnly.fromMatrix({e:8,is2D:false})},1);const db=await request(open);db.close();globalThis.result={written:true};})().catch(e=>globalThis.result={error:e.name});`);
  expect(await result(renderer)).toEqual({written:true});
  await load(renderer,`${helpers}(async()=>{const db=await request(indexedDB.open(${JSON.stringify(name)})),value=await request(db.transaction('s').objectStore('s').get(1));db.close();globalThis.result={point:[value.point.x,value.point.y],matrix:[value.matrix.e,value.matrix.is2D],brands:Object.getPrototypeOf(value.point)===DOMPointReadOnly.prototype&&Object.getPrototypeOf(value.matrix)===DOMMatrixReadOnly.prototype,localError:catches(()=>DOMMatrix.prototype.translateSelf.call(value.matrix,1))};})().catch(e=>globalThis.result={error:e.name+': '+e.message});`);
  expect(await result(renderer)).toEqual({point:[6,7],matrix:[8,false],brands:true,localError:true});
 }finally{renderer.close();}
},30000);
