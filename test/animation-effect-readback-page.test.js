import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(code){
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://effect-readback.test/',source:'<!doctype html><div id="box" style="opacity:.2"></div>'});
  return await host.call('evaluate',`(()=>{if(typeof AnimationEffect!=='function'||typeof KeyframeEffect.prototype.getTiming!=='function')return {missing:'AnimationEffect timing readback'};${code}})()`);
 }finally{await host.close();}
}

test('effect timing dictionaries expose specified and computed values without obsolete startTime',async()=>{
 expect(await page(`
  const effect=new KeyframeEffect(null,null),specified=effect.getTiming(),computed=effect.getComputedTiming();
  const custom=new KeyframeEffect(null,null,{duration:100,delay:-20,endDelay:30,iterations:2.5,iterationStart:.2,direction:'alternate',fill:'auto',easing:'ease /**/'});
  return {specified,computed,custom:custom.getComputedTiming(),local:Object.getPrototypeOf(computed)===Object.prototype,
   chain:effect instanceof AnimationEffect&&Object.getPrototypeOf(KeyframeEffect.prototype)===AnimationEffect.prototype,
   obsolete:Object.hasOwn(computed,'startTime'),fresh:specified!==effect.getTiming()&&computed!==effect.getComputedTiming()};
 `)).toEqual({
  specified:{delay:0,direction:'normal',duration:'auto',easing:'linear',endDelay:0,fill:'auto',iterationStart:0,iterations:1},
  computed:{delay:0,direction:'normal',duration:0,easing:'linear',endDelay:0,fill:'none',iterationStart:0,iterations:1,activeDuration:0,endTime:0,localTime:null,progress:null,currentIteration:null},
  custom:{delay:-20,direction:'alternate',duration:100,easing:'ease',endDelay:30,fill:'none',iterationStart:.2,iterations:2.5,activeDuration:250,endTime:260,localTime:null,progress:null,currentIteration:null},
  local:true,chain:true,obsolete:false,fresh:true,
 });
},20000);

test('timing queries agree with sampled opacity across pauses iterations direction and fill',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),rows=[];
  for(const [extra,times]of [[{},[-1,0,50,100,199,200]], [{direction:'alternate'},[0,100,150,200]], [{direction:'reverse',easing:'steps(2, start)'},[-1,25,100,200]], [{iterations:2.5,endDelay:-25},[225]]]){
   const a=box.animate({opacity:[0,1]},{duration:100,iterations:2,fill:'both',...extra});a.pause();
   for(const time of times){a.currentTime=time;const c=a.effect.getComputedTiming();rows.push([c.localTime===time,Math.abs(c.progress-Number(getComputedStyle(box).opacity))<.0001,c.currentIteration]);}
   a.cancel();
  }
  return rows;
 `)).toEqual([...[0,0,0,1,1,1],...[0,1,1,1],...[0,0,1,1],2].map(iteration=>[true,true,iteration]));
},20000);

test('querying finished canceled and detached effects uses private state and does not restart playback',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),a=box.animate({opacity:[0,1]},{duration:100}),effect=a.effect;
  a.pause();a.currentTime=25;const first=effect.getComputedTiming();
  Object.defineProperty(a,'currentTime',{configurable:true,get(){throw Error('author currentTime');}});
  const privateTime=effect.getComputedTiming().localTime;
  a.finish();box.remove();const ended=effect.getComputedTiming(),state=a.playState;
  effect.setKeyframes({opacity:[.1,.5]});const after=effect.getComputedTiming();
  a.cancel();const idle=effect.getComputedTiming();
  return {first:[first.localTime,first.progress,first.currentIteration],privateTime,
   ended:[ended.localTime,ended.progress,ended.currentIteration,state],after:[after.localTime,after.progress],idle:[idle.localTime,idle.progress,idle.currentIteration,a.playState]};
 `)).toEqual({first:[25,.25,0],privateTime:25,ended:[100,null,null,'finished'],after:[100,null],idle:[null,null,null,'idle']});
},20000);

test('timing readback methods enforce private brands and create dictionaries in the calling method realm',async()=>{
 expect(await page(`
  const frame=document.createElement('iframe');document.body.append(frame);const other=frame.contentWindow;
  try{
   const own=new KeyframeEffect(null,null,{duration:100}),foreign=new other.KeyframeEffect(null,null,{duration:200}),failures=[];
   const check=(name,ok)=>{if(!ok)failures.push(name);};
   for(const name of ['getTiming','getComputedTiming']){
    const local=AnimationEffect.prototype[name],remote=other.AnimationEffect.prototype[name];
    check(name+' foreign brand',local.call(foreign).duration===200);
    check(name+' local dictionary',Object.getPrototypeOf(local.call(foreign))===Object.prototype);
    check(name+' remote dictionary',Object.getPrototypeOf(remote.call(own))===other.Object.prototype);
    for(const receiver of [{},null,Object.create(KeyframeEffect.prototype),new Proxy(own,{})]){
     let caught;try{remote.call(receiver);}catch(error){caught=error;}
     check(name+' error realm',caught&&Object.getPrototypeOf(caught)===other.TypeError.prototype);
    }
    check(name+' reflection',remote.constructor('return typeof Bun + ":" + typeof process + ":" + typeof require')()==='undefined:undefined:undefined');
   }
   for(const fn of [()=>AnimationEffect(),()=>new AnimationEffect()]){let caught;try{fn();}catch(error){caught=error;}check('illegal constructor',caught&&Object.getPrototypeOf(caught)===TypeError.prototype);}
   check('constructor chain',Object.getPrototypeOf(KeyframeEffect)===AnimationEffect&&Object.getPrototypeOf(AnimationEffect)===Function.prototype);
   const original=other.Object;try{other.Object=function(){throw Error('author Object');};check('captured prototype',Object.getPrototypeOf(foreign.getTiming())===original.prototype);}finally{other.Object=original;}
   own.getTiming().duration=500;check('snapshot independent',own.getTiming().duration===100);
   return failures;
  }finally{frame.remove();}
 `)).toEqual([]);
},20000);

test('timing input validation returns realm errors and preserves author exceptions',async()=>{
 expect(await page(`
  const failures=[],check=(name,ok)=>{if(!ok)failures.push(name);};
  for(const options of [{duration:'100'},{easing:''},{easing:'var(--x)'},{easing:'linear, ease'},{easing:'steps(0, start)'},{easing:'cubic-bezier(2, 0, 1, 1)'}]){
   let caught;try{new KeyframeEffect(null,null,options);}catch(error){caught=error;}
   check('invalid '+JSON.stringify(options),caught&&Object.getPrototypeOf(caught)===TypeError.prototype);
  }
  const sentinel={author:true};let caught;
  try{new KeyframeEffect(null,null,{easing:{toString(){throw sentinel;}}});}catch(error){caught=error;}
  check('author identity',caught===sentinel);
  const effect=new KeyframeEffect(null,null,{easing:'step-start'});check('canonical easing',effect.getTiming().easing==='steps(1, start)');
  return failures;
 `)).toEqual([]);
},20000);
