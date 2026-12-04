import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(code){const host=new RendererHost({timeout:15000});try{
 await host.call('loadDocument',{url:'https://animation-finished.test/',source:'<!doctype html><div id="box"></div>'});
 return await host.call('evaluate',`(async()=>{
  const probe=document.createElement('div').animate(null,100000),supported='finished'in probe;probe.cancel();
  if(!supported)return {missing:'Animation.finished'};
  const bounded=(promise,label)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('deadline: '+label)),3000);Promise.resolve(promise).then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});
  const frame=()=>bounded(new Promise(resolve=>requestAnimationFrame(resolve)),'frame');
  ${code}
 })()`);
}finally{await host.close();}}

test('finished commits after pending ready and a replay creates an independent promise generation',async()=>{
 expect(await page(`
  const a=document.getElementById('box').animate(null,100000),events=[],f=a.finished;
  try{
   a.ready.then(()=>events.push('ready'));f.then(()=>events.push('finished'));a.finish();
   const value=await bounded(f,'explicit finish');
   const ended=[a.pending,a.currentTime,a.playState],same=f===a.finished;
   a.play();const next=a.finished,newGeneration=next!==f;a.play();const repeated=next===a.finished;
   await bounded(a.ready,'replay ready');
   return {events,value:value===a,ended,same,newGeneration,repeated};
  }finally{a.cancel();}
 `)).toEqual({events:['ready','finished'],value:true,ended:[false,100000,'finished'],same:true,newGeneration:true,repeated:true});
},25000);

test('running seeks distinguish transient finish redundant finish and leaving a committed generation',async()=>{
 expect(await page(`
  const a=document.getElementById('box').animate(null,100000);try{
   await bounded(a.ready,'ready');const f=a.finished;let done=false;f.then(()=>{done=true;},()=>{});
   a.currentTime=100000;const atEnd=a.playState;a.currentTime=50000;
   await Promise.resolve();await Promise.resolve();const transient={done,same:a.finished===f,state:a.playState};
   a.currentTime=110000;await bounded(f,'seek finish');
   const ended=[a.currentTime,a.playState,a.finished===f];a.currentTime=120000;
   const redundant=[a.currentTime,a.playState,a.finished===f];a.currentTime=10000;
   return {atEnd,transient,ended,redundant,left:[a.currentTime,a.playState,a.finished!==f]};
  }finally{a.cancel();}
 `)).toEqual({atEnd:'finished',transient:{done:false,same:true,state:'running'},ended:[110000,'finished',true],redundant:[120000,'finished',true],left:[10000,'running',true]});
},25000);

test('pause-pending and paused seeks to the end preserve the pending finished promise',async()=>{
 expect(await page(`
  const a=document.getElementById('box').animate(null,100000);try{
   await bounded(a.ready,'ready');const f=a.finished;let done=false;f.then(()=>{done=true;},()=>{});
   a.currentTime=50000;a.pause();a.currentTime=100000;await bounded(a.ready,'pause ready');
   await frame();await frame();const paused=[done,a.playState,a.currentTime,a.finished===f];
   a.finish();const value=await bounded(f,'finish paused');return {paused,value:value===a,state:a.playState};
  }finally{a.cancel();}
 `)).toEqual({paused:[false,'paused',100000,true],value:true,state:'finished'});
},25000);

test('timing shortening resolves before the next frame and extension replaces only the committed generation',async()=>{
 expect(await page(`
  const a=document.getElementById('box').animate(null,100000);try{
   await bounded(a.ready,'ready');a.currentTime=75000;const f=a.finished;let framed=false;
   requestAnimationFrame(()=>{framed=true;});a.effect.updateTiming({duration:50000});
   await bounded(f,'shorten');const shortened=[framed,a.currentTime,a.playState];
   a.effect.updateTiming({duration:200000});const next=a.finished;
   let resolved=false;next.then(()=>{resolved=true;},()=>{});a.effect.updateTiming({duration:60000});a.effect.updateTiming({duration:200000});
   await Promise.resolve();await Promise.resolve();
   return {shortened,extended:[a.currentTime,a.playState,next!==f,next===a.finished,resolved]};
  }finally{a.cancel();}
 `)).toEqual({shortened:[false,75000,'finished'],extended:[75000,'running',true,true,false]});
},25000);

test('cancel rejects ready before finished with local AbortError and keeps idle cancel idempotent',async()=>{
 expect(await page(`
  const a=document.getElementById('box').animate(null,100000),events=[],unhandled=[];
  addEventListener('unhandledrejection',event=>unhandled.push(event.reason?.name));
  const ready=a.ready,f=a.finished;
  ready.then(()=>events.push('bad-ready'),e=>events.push(['ready',e.name,Object.getPrototypeOf(e)===DOMException.prototype]));
  f.then(()=>events.push('bad-finished'),e=>events.push(['finished',e.name,Object.getPrototypeOf(e)===DOMException.prototype]));
  a.cancel();await Promise.resolve();await Promise.resolve();
  const next=a.finished;a.cancel();const same=a.finished===next;let resolved=false;next.then(()=>{resolved=true;},()=>{});
  const other=document.createElement('div').animate(null,100000);other.finished;other.cancel();
  await frame();await frame();return {events,unhandled,same,newGeneration:next!==f,resolved,state:[a.currentTime,a.playState]};
 `)).toEqual({events:[['ready','AbortError',true],['finished','AbortError',true]],unhandled:[],same:true,newGeneration:true,resolved:false,state:[null,'idle']});
},25000);

test('borrowed finished getters keep owner promises and errors while reflected functions remain sandboxed',async()=>{
 expect(await page(`
  const frameElement=document.createElement('iframe');document.body.append(frameElement);const other=frameElement.contentWindow;
  const own=document.getElementById('box').animate(null,100000),a=other.document.createElement('div').animate(null,100000);
  try{
   const getter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(own),'finished').get,p=getter.call(a),failures=[];
   if(p!==a.finished||Object.getPrototypeOf(p)!==other.Promise.prototype)failures.push('owner');
   for(const fake of [{},null,Object.create(Object.getPrototypeOf(a)),new Proxy(a,{})]){
    let error;try{getter.call(fake);}catch(e){error=e;}if(!error||Object.getPrototypeOf(error)!==TypeError.prototype)failures.push('brand');
   }
   if(getter.constructor('return typeof Bun+":"+typeof process+":"+typeof require')()!=='undefined:undefined:undefined')failures.push('reflection');
   let reason;p.then(()=>{},error=>{reason=error;});a.cancel();await Promise.resolve();await Promise.resolve();
   if(!reason||Object.getPrototypeOf(reason)!==other.DOMException.prototype)failures.push('abort realm');
   return failures;
  }finally{own.cancel();a.cancel();frameElement.remove();}
 `)).toEqual([]);
},25000);
