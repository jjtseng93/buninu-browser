import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:15000});try{
 await host.call('loadDocument',{url:'https://update-timing.test/',source:'<!doctype html><div id="box" style="opacity:.2"></div>'});
 return await host.call('evaluate',`(()=>{if(typeof AnimationEffect.prototype.updateTiming!=='function')return {missing:'updateTiming'};${code}})()`);
}finally{await host.close();}}

test('updateTiming immediately resamples paused effects while preserving currentTime and existing frames',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),a=box.animate({opacity:[0,1]},{duration:1000,fill:'both'});a.pause();a.currentTime=500;
  const effect=a.effect,frames=JSON.stringify(effect.getKeyframes()),values=[getComputedStyle(box).opacity];
  for(const patch of [{duration:2000},{direction:'reverse'},{delay:1000,fill:'none'},{delay:-500}]){effect.updateTiming(patch);values.push(getComputedStyle(box).opacity);}
  return {values,time:a.currentTime,state:a.playState,frames:JSON.stringify(effect.getKeyframes())===frames,duration:effect.getTiming().duration};
 `)).toEqual({values:['0.5','0.25','0.75','0.2','0.5'],time:500,state:'paused',frames:true,duration:2000});
},20000);

test('updateTiming handles finished extension shortening auto and canceled effects without restarting time',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),a=box.animate({opacity:[0,1]},{duration:100000,fill:'both'}),effect=a.effect,rows=[];
  a.finish();for(const patch of [{duration:200000},{duration:50000},{duration:0},{duration:'auto'},{duration:Infinity}]){
   effect.updateTiming(patch);const c=effect.getComputedTiming();rows.push([a.currentTime,a.playState,c.progress,c.currentIteration]);
  }
  a.cancel();effect.updateTiming({duration:300000,fill:'none'});return {rows,idle:[a.currentTime,a.playState,effect.getComputedTiming().localTime,box.getAnimations().length]};
 `)).toEqual({rows:[[100000,'running',.5,0],[100000,'finished',1,0],[100000,'finished',1,0],[100000,'finished',1,0],[100000,'running',0,0]],idle:[null,'idle',null,0]});
},20000);

test('timing update dictionary conversions are atomic reentrant and respect Web IDL optional members',async()=>{
 expect(await page(`
  const effect=new KeyframeEffect(null,null,{duration:100,fill:'both'}),failures=[],check=(label,ok)=>{if(!ok)failures.push(label);};
  const initial=JSON.stringify(effect.getTiming()),order=[],input={};
  for(const name of ['delay','direction','duration','easing','endDelay','fill','iterationStart','iterations'])Object.defineProperty(input,name,{get(){order.push(name);return undefined;}});
  effect.updateTiming(input);check('all known members once',order.join(',')==='delay,direction,duration,easing,endDelay,fill,iterationStart,iterations');
  check('undefined preserves',JSON.stringify(effect.getTiming())===initial);effect.updateTiming(null);effect.updateTiming();check('empty preserves',JSON.stringify(effect.getTiming())===initial);
  for(const bad of [{delay:20,duration:-1},{fill:'none',easing:'bad'},{iterations:1n},{delay:Symbol()},false,3,'x']){
   let caught;try{effect.updateTiming(bad);}catch(error){caught=error;}
   check('realm '+String(bad),caught&&Object.getPrototypeOf(caught)===TypeError.prototype);check('atomic',JSON.stringify(effect.getTiming())===initial);
  }
  effect.updateTiming({get delay(){effect.updateTiming({duration:300});return 20;}});check('reentrant omitted',effect.getTiming().duration===300&&effect.getTiming().delay===20);
  let caught;const sentinel={author:true};try{effect.updateTiming({get duration(){effect.updateTiming({fill:'none'});throw sentinel;}});}catch(error){caught=error;}
  check('author exception',caught===sentinel);check('inner update retained',effect.getTiming().fill==='none'&&effect.getTiming().duration===300);
  effect.updateTiming({duration:{toString(){return 'auto';}}});check('duration union',effect.getTiming().duration==='auto');
  return failures;
 `)).toEqual([]);
},20000);

test('timing updates distinguish transient finish from a finish event already committed by finish()',async()=>{
 expect(await page(`
  return (async()=>{
   const box=document.getElementById('box'),a=box.animate({opacity:[0,1]},{duration:100000,fill:'both'}),events=[];a.onfinish=()=>events.push('finish');
   a.currentTime=75000;a.effect.updateTiming({duration:50000});a.effect.updateTiming({duration:200000});
   await new Promise(resolve=>setTimeout(resolve,0));const transient=events.length;
   a.finish();a.effect.updateTiming({duration:400000});await new Promise(resolve=>setTimeout(resolve,0));
   const result={transient,committed:events.length,state:a.playState};a.cancel();return result;
  })();
 `)).toEqual({transient:0,committed:1,state:'running'});
},20000);

test('updateTiming borrowed methods preserve brands error realm and avoid public method overrides',async()=>{
 expect(await page(`
  const frame=document.createElement('iframe');document.body.append(frame);const other=frame.contentWindow,method=other.AnimationEffect.prototype.updateTiming;
  try{
   const effect=new KeyframeEffect(null,null,{duration:100}),failures=[],check=(label,ok)=>{if(!ok)failures.push(label);};
   method.call(effect,{duration:200});check('cross realm true brand',effect.getTiming().duration===200);
   for(const receiver of [{},null,Object.create(KeyframeEffect.prototype),new Proxy(effect,{})]){
    let called=false,caught;try{method.call(receiver,{get duration(){called=true;return 1;}});}catch(error){caught=error;}
    check('brand before conversion',!called&&caught&&Object.getPrototypeOf(caught)===other.TypeError.prototype);
   }
   const get=effect.getTiming;effect.getTiming=()=>{throw Error('public getter');};method.call(effect,{fill:'both'});check('private state',get.call(effect).fill==='both');
   check('metadata',method.length===0);check('reflection',method.constructor('return typeof Bun + ":" + typeof process + ":" + typeof require')()==='undefined:undefined:undefined');
   return failures;
  }finally{frame.remove();}
 `)).toEqual([]);
},20000);
