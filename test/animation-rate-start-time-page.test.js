import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:15000});try{
 await host.call('loadDocument',{url:'https://animation-rate.test/',source:'<!doctype html><div id="box" style="opacity:.25"></div>'});
 return await host.call('evaluate',`(async()=>{
  const probe=document.createElement('div').animate(null,100000),p=Object.getPrototypeOf(probe),supported=!!Object.getOwnPropertyDescriptor(p,'playbackRate')?.set&&!!Object.getOwnPropertyDescriptor(p,'startTime')?.set&&typeof p.updatePlaybackRate==='function';probe.cancel();
  if(!supported)return {missing:'Animation playbackRate/startTime'};
  const bounded=(promise,label)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('deadline: '+label)),3000);Promise.resolve(promise).then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});
  const frame=()=>bounded(new Promise(resolve=>requestAnimationFrame(resolve)),'frame');
  ${code}
 })()`);
}finally{await host.close();}}

test('real animation zero rate retains finished generation and reverse play rewinds at the opposite boundary',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),a=box.animate({opacity:[0,1]},{duration:100000,fill:'both'});try{
   await bounded(a.ready,'ready');a.currentTime=100;a.playbackRate=2;
   const accelerated=[a.currentTime,a.playbackRate,a.playState];a.playbackRate=0;a.currentTime=150000;
   const f=a.finished;let done=false;f.then(()=>done=true,()=>{});await frame();await frame();
   const held=[a.currentTime,a.playState,done,a.finished===f,getComputedStyle(box).opacity];
   let rejected;try{a.finish();}catch(error){rejected=[error.name,Object.getPrototypeOf(error)===DOMException.prototype];}
   a.playbackRate=1;await bounded(f,'positive finish');const ended=[a.currentTime,a.playState];
   a.playbackRate=-1;const next=a.finished,changed=next!==f;a.play();const pending=[a.currentTime,a.pending];
   await bounded(a.ready,'reverse ready');return {accelerated,held,rejected,ended,changed,pending,reversed:[a.playState,a.playbackRate,a.finished===next]};
  }finally{a.cancel();}
 `)).toEqual({accelerated:[100,2,'running'],held:[150000,'running',false,true,'1'],rejected:['InvalidStateError',true],ended:[150000,'finished'],changed:true,pending:[100000,true],reversed:['running',-1,true]});
},25000);

test('time setters convert private Typed OM slots and keep defining-realm errors and sandbox reflection',async()=>{
 expect(await page(`
  const iframe=document.createElement('iframe');document.body.append(iframe);const other=iframe.contentWindow;
  const a=document.getElementById('box').animate(null,100000),local=Object.getPrototypeOf(a),foreign=other.document.createElement('div').animate(null,100000),remote=Object.getPrototypeOf(foreign);
  try{
   const setter=Object.getOwnPropertyDescriptor(local,'startTime').set,remoteSetter=Object.getOwnPropertyDescriptor(remote,'startTime').set,checks=[];
   const value=other.CSS.ms(120);let reads=0;for(const key of ['value','unit','to','toString','valueOf'])Object.defineProperty(value,key,{get(){reads++;throw Error('public numeric access');}});
   setter.call(a,value);checks.push(Math.abs(a.startTime-120)<1e-8,reads===0);
   a.currentTime=CSS.s(.125);checks.push(Math.abs(a.currentTime-125)<1e-8);
   a.currentTime=new CSSMathSum(CSS.ms(5),CSS.s(.02));checks.push(Math.abs(a.currentTime-25)<1e-8);
   a.currentTime=CSS.number(12);checks.push(Math.abs(a.currentTime-12)<1e-8);
   const TypeErrorCtor=TypeError,foreignTypeError=other.TypeError;
   for(const value of [CSS.px(1),CSS.percent(1),Symbol(),1n,Infinity,NaN]){
    let error;try{setter.call(a,value);}catch(caught){error=caught;}checks.push(!!error&&Object.getPrototypeOf(error)===TypeErrorCtor.prototype);
   }
   for(const receiver of [{},null,Object.create(remote),new Proxy(a,{})]){
    let error;try{remoteSetter.call(receiver,0);}catch(caught){error=caught;}checks.push(!!error&&Object.getPrototypeOf(error)===foreignTypeError.prototype);
   }
   const sentinel={};let error;try{setter.call(a,{valueOf(){throw sentinel;}});}catch(caught){error=caught;}checks.push(error===sentinel);
   checks.push(setter.constructor('return typeof Bun+":"+typeof process+":"+typeof require')()==='undefined:undefined:undefined');
   const update=remote.updatePlaybackRate;
   for(const receiver of [{},null,Object.create(remote),new Proxy(a,{})]){
    let error;try{update.call(receiver,2);}catch(caught){error=caught;}checks.push(!!error&&Object.getPrototypeOf(error)===foreignTypeError.prototype);
   }
   update.call(a,{valueOf(){a.cancel();return 3;}});checks.push(a.playState==='idle'&&a.playbackRate===3&&!a.pending);
   checks.push(update.constructor('return typeof Bun+":"+typeof process+":"+typeof require')()==='undefined:undefined:undefined');
   return {all:checks.every(Boolean),count:checks.length};
  }finally{a.cancel();foreign.cancel();iframe.remove();}
 `)).toEqual({all:true,count:23});
},25000);

test('negative natural playback completes at zero with the before fill phase and one event',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),a=box.animate({opacity:[0,1]},{duration:1000,fill:'none'});let events=0;
  const event=new Promise(resolve=>a.onfinish=()=>{events++;resolve();});try{
   await bounded(a.ready,'ready');a.currentTime=20;a.playbackRate=-1;const f=a.finished;
   await bounded(f,'negative natural finish');await bounded(event,'negative finish event');await frame();
   return {ended:[a.currentTime,a.playState,a.pending],events,progress:a.effect.getComputedTiming().progress,opacity:getComputedStyle(box).opacity,attached:box.getAnimations().includes(a),same:a.finished===f};
  }finally{a.cancel();}
 `)).toEqual({ended:[0,'finished',false],events:1,progress:null,opacity:'0.25',attached:false,same:true});
},25000);

test('seamless frame service preserves old-speed time and commits before a reentrant ready then getter',async()=>{
 expect(await page(`
  const a=document.getElementById('box').animate(null,100000);try{
   await bounded(a.ready,'initial ready');await frame();a.currentTime=100;const oldStart=a.startTime,oldReady=a.ready;
   const sampled=new Promise(resolve=>requestAnimationFrame(time=>resolve({time,current:a.currentTime,start:a.startTime,rate:a.playbackRate,pending:a.pending})));
   a.updatePlaybackRate(2);const ready=a.ready;const queued=[a.playbackRate,a.pending,ready!==oldReady];a.updatePlaybackRate(4);const same=ready===a.ready;
   await bounded(ready,'rate ready');const atFrame=await bounded(sampled,'same frame');
   // Public rAF is floored to 0.1ms; rate 4 scales that error to <0.4ms.
   const continuous=Math.abs(atFrame.current-(atFrame.time-oldStart))<.101&&Math.abs(atFrame.current-(atFrame.time-atFrame.start)*4)<.401;
   a.updatePlaybackRate(3);const pending=a.ready;let observed;
   Object.defineProperty(a,'then',{configurable:true,get(){delete a.then;observed=[a.playbackRate,a.pending];a.updatePlaybackRate(5);return undefined;}});
   await bounded(pending,'reentrant ready');const replaced=[a.playbackRate,a.pending,a.ready!==pending];await bounded(a.ready,'latest ready');
   return {queued,same,continuous,frame:[atFrame.rate,atFrame.pending],observed,replaced,latest:[a.playbackRate,a.pending]};
  }finally{a.cancel();}
 `)).toEqual({queued:[1,true,true],same:true,continuous:true,frame:[4,false],observed:[3,false],replaced:[3,true,true],latest:[5,false]});
},25000);

test('animation persistence survives cancel and replay, with per-instance remove handlers',async()=>{
 expect(await page(`
  const a=new Animation(), b=new Animation(), states=[a.replaceState];
  a.persist(); a.persist(); states.push(a.replaceState);
  a.cancel(); states.push(a.replaceState); a.play(); states.push(a.replaceState,b.replaceState);
  let count=0; a.onremove=()=>count++; b.dispatchEvent(new Event('remove'));
  a.dispatchEvent(new Event('remove')); a.onremove=null; a.dispatchEvent(new Event('remove'));
  a.cancel();
  return [...states,count];
 `)).toEqual(['active','persisted','persisted','persisted','active',1]);
});
