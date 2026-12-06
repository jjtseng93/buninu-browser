import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:20000});try{
 await host.call('loadDocument',{url:'https://animation-ready.test/',source:'<!doctype html><div id="box"></div>'});
 return await host.call('evaluate',`(async()=>{const probe=document.createElement('div').animate(null,100000);const supported='ready'in probe&&'pending'in probe;probe.cancel();if(!supported)return {missing:'Animation ready/pending'};${code}})()`);
}finally{await host.close();}}

test('ready promises commit playback at one stable frame time',async()=>{
 expect(await page(`
  const a=document.getElementById('box').animate({opacity:[0,1]},{duration:100000,fill:'both'}),p=a.ready;
  const initial=[a.pending,a.currentTime,a.playState];getComputedStyle(document.getElementById('box'));const afterStyle=a.pending;
  const value=await p;const result={initial,afterStyle,after:[a.pending,a.currentTime,a.playState],same:p===a.ready,value:value===a};a.cancel();return result;
 `)).toEqual({initial:[true,0,'running'],afterStyle:true,after:[false,0,'running'],same:true,value:true});
},30000);

test('pending replacements share ready and settled pause play transitions get new generations',async()=>{
 expect(await page(`
  const a=document.getElementById('box').animate(null,100000),p=a.ready;a.pause();const shared=p===a.ready;
  await p;const paused=[a.pending,a.playState];a.pause();const redundant=p===a.ready;a.play();const q=a.ready;
  const newGeneration=q!==p;a.play();const same=q===a.ready;await q;
  a.pause();const r=a.ready;a.currentTime=123;const seek=[a.pending,a.currentTime,a.playState];await r;
  const result={shared,paused,redundant,newGeneration,same,seek};a.cancel();return result;
 `)).toEqual({shared:true,paused:[false,'paused'],redundant:true,newGeneration:true,same:true,seek:[false,123,'paused']});
},30000);

test('cancel marks ready rejection handled without consulting author Promise hooks',async()=>{
 expect(await page(`
  const a=document.getElementById('box').animate(null,100000),P=Promise,T=TypeError,events=[];let calls=0,error=null,p;
  addEventListener('unhandledrejection',()=>events.push('unhandled'));addEventListener('rejectionhandled',()=>events.push('handled'));
  const then=Object.getOwnPropertyDescriptor(P.prototype,'then'),species=Object.getOwnPropertyDescriptor(P,Symbol.species);
  Object.defineProperty(P.prototype,'then',{configurable:true,value(){calls++;throw Error('author then');}});
  Object.defineProperty(P,Symbol.species,{configurable:true,get(){calls++;throw Error('author species');}});
  window.Promise=function(){calls++;throw Error('author Promise');};
  try{p=a.ready;a.cancel();}catch(e){error=e.name;}
  finally{window.Promise=P;if(then)Object.defineProperty(P.prototype,'then',then);else delete P.prototype.then;if(species)Object.defineProperty(P,Symbol.species,species);else delete P[Symbol.species];}
  await new P(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const reason=await p.then(()=>null,e=>e),idle=a.ready;const value=await idle;
  return {calls,error,events,reason:reason.name,local:Object.getPrototypeOf(reason)===DOMException.prototype,owner:Object.getPrototypeOf(p)===P.prototype,newPromise:idle!==p,identity:value===a,state:[a.pending,a.currentTime,a.playState]};
 `)).toEqual({calls:0,error:null,events:[],reason:'AbortError',local:true,owner:true,newPromise:true,identity:true,state:[false,null,'idle']});
},30000);

test('ready reactions precede the rAF snapshot while new pending operations await another opportunity',async()=>{
 expect(await page(`
  const events=[],timestamps=[];let a,b,resolveFirst,resolveNext;
  const first=new Promise(r=>resolveFirst=r),next=new Promise(r=>resolveNext=r);
  requestAnimationFrame(time=>{events.push('first:'+a.pending);timestamps.push(time);resolveFirst();});
  a=document.getElementById('box').animate(null,100000);
  a.ready.then(()=>{events.push('ready');b=document.createElement('div').animate(null,100000);requestAnimationFrame(time=>{events.push('next:'+b.pending);timestamps.push(time);resolveNext();});});
  await first;const initial=events.slice();await next;const result={initial,events,sameTime:timestamps[1]===timestamps[0]};a.cancel();b.cancel();return result;
 `)).toEqual({initial:['ready','first:false'],events:['ready','first:false','next:true'],sameTime:true});
},30000);

test('borrowed ready getters preserve real brands owner promises and sandboxed reflection',async()=>{
 expect(await page(`
  const frame=document.createElement('iframe');document.body.append(frame);const other=frame.contentWindow;
  try{
   const own=document.getElementById('box').animate(null,100000),a=other.document.createElement('div').animate(null,100000);
   const getter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(own),'ready').get,p=getter.call(a),failures=[];
   if(p!==a.ready||Object.getPrototypeOf(p)!==other.Promise.prototype)failures.push('owner');
   for(const fake of [{},null,Object.create(Object.getPrototypeOf(a)),new Proxy(a,{})]){let e;try{getter.call(fake);}catch(error){e=error;}if(!e||Object.getPrototypeOf(e)!==TypeError.prototype)failures.push('brand');}
   if(getter.constructor('return typeof Bun+":"+typeof process+":"+typeof require')()!=='undefined:undefined:undefined')failures.push('reflection');
   if(await p!==a)failures.push('identity');own.cancel();a.cancel();return failures;
  }finally{frame.remove();}
 `)).toEqual([]);
},30000);

test('detached hidden and zero-length effects become ready without author animation frames',async()=>{
 expect(await page(`
  const animations=Array.from({length:30},(_,i)=>{const div=document.createElement('div');div.style.display='none';if(i%2)document.body.append(div);return div.animate(null,i===0?0:Infinity);});
  const allPending=animations.every(a=>a.pending);const values=await Promise.all(animations.map(a=>a.ready));
  const done=animations.every((a,i)=>!a.pending&&values[i]===a);for(const a of animations)a.cancel();return {allPending,done};
 `)).toEqual({allPending:true,done:true});
},30000);

test('shared playback methods and time accessors operate on their receiver', async()=>{
 expect(await page(`
  const a=new Animation(), b=document.body.animate(null,100000), proto=Animation.prototype;
  const time=Object.getOwnPropertyDescriptor(proto,'currentTime');
  const pause=a.pause;
  pause.call(b);time.set.call(b,42);
  const result=[pause===b.pause,!Object.hasOwn(b,'playState'),a.playState,b.playState,time.get.call(b)];
  try {proto.cancel.call({});} catch(e){result.push(e instanceof TypeError);}
  b.cancel();return result;
 `)).toEqual([true,true,'idle','paused',42,true]);
});
