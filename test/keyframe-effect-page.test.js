import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(code,style='') {
 const host=new RendererHost({timeout:15000});
 try {
  await host.call('loadDocument',{url:'https://keyframes.test/',source:'<!doctype html><style>#box{width:5px;height:10px}'+style+'</style><div id="box"><div id="child"></div></div>'});
  return await host.call('evaluate',`(()=>{if(typeof KeyframeEffect!=='function')return {missing:'KeyframeEffect'};${code}})()`);
 } finally {await host.close();}
}

test('setKeyframes immediately replaces paused keyframes without changing animation time',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),a=box.animate({width:['20px','100px']},{duration:1000,fill:'both'});
  a.pause();a.currentTime=500;const effect=a.effect,cs=getComputedStyle(box),before=cs.width;
  effect.setKeyframes({width:['200px','400px']});
  return {before,after:cs.width,same:a.effect===effect,instance:effect instanceof KeyframeEffect,time:a.currentTime,state:a.playState};
 `)).toEqual({before:'60px',after:'300px',same:true,instance:true,time:500,state:'paused'});
},20000);

test('setKeyframes refreshes custom track names and restores underlying inherited values when cleared',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),child=document.getElementById('child'),a=box.animate({opacity:[0,1]},{duration:1000,fill:'both'});
  a.pause();a.currentTime=500;const cs=getComputedStyle(box),cc=getComputedStyle(child);
  const sample=()=>[cs.getPropertyValue('--a'),cs.getPropertyValue('--b'),cc.width],out=[sample()];
  a.effect.setKeyframes({'--a':['100px','200px']});out.push(sample());
  a.effect.setKeyframes({'--b':['400px','600px']});out.push(sample());
  a.effect.setKeyframes(null);out.push(sample());
  return {out,frames:a.effect.getKeyframes(),time:a.currentTime,state:a.playState};
 `,'@property --a{syntax:"<length>";inherits:true;initial-value:10px}@property --b{syntax:"<length>";inherits:true;initial-value:20px}#child{width:var(--a)}')).toEqual({out:[['10px','20px','10px'],['150px','20px','150px'],['10px','500px','10px'],['10px','20px','10px']],frames:[],time:500,state:'paused'});
},20000);

test('setKeyframes validates before atomic replacement and preserves author exceptions and reentrant changes',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),a=box.animate({width:['20px','100px']},{duration:1000,fill:'both'});a.pause();a.currentTime=500;
  const effect=a.effect,cs=getComputedStyle(box),before=JSON.stringify(effect.getKeyframes()),errors=[],same=[];
  for(const bad of [[{offset:.8},{offset:.2}],{width:['10px','20px'],offset:[1,0]},{width:['10px'],easing:['linear','invalid']},{composite:'bad'}]){
   let error;try{effect.setKeyframes(bad);}catch(value){error=value;}
   errors.push(error&&Object.getPrototypeOf(error)===TypeError.prototype);same.push(before===JSON.stringify(effect.getKeyframes())&&cs.width==='60px'&&a.currentTime===500);
  }
  const sentinel=new TypeError('author');let caught;
  try{effect.setKeyframes({get width(){throw sentinel;}});}catch(error){caught=error;}
  const exact=caught===sentinel&&before===JSON.stringify(effect.getKeyframes());
  try{effect.setKeyframes({get width(){effect.setKeyframes({width:['200px','400px']});throw sentinel;}});}catch(error){caught=error;}
  return {errors,same,exact,reentrant:caught===sentinel&&cs.width==='300px'};
 `)).toEqual({errors:[true,true,true,true],same:[true,true,true,true],exact:true,reentrant:true});
},20000);

test('setKeyframes on finished or canceled animations keeps playback state and queued events',async()=>{
 expect(await page(`
  return (async()=>{
   const box=document.getElementById('box'),a=box.animate({width:['20px','100px']},{duration:1000,fill:'both'}),events=[];
   a.onfinish=()=>events.push('finish');a.oncancel=()=>events.push('cancel');
   a.finish();await new Promise(resolve=>setTimeout(resolve,0));
   const effect=a.effect;effect.setKeyframes({width:['200px','400px']});
   const finished=[getComputedStyle(box).width,a.currentTime,a.playState];
   a.cancel();effect.setKeyframes({width:['300px','500px']});await new Promise(resolve=>setTimeout(resolve,0));
   return {finished,idle:[getComputedStyle(box).width,a.currentTime,a.playState,box.getAnimations().length],same:a.effect===effect,events};
  })();
 `)).toEqual({finished:['400px',1000,'finished'],idle:['5px',null,'idle',0],same:true,events:['finish','cancel']});
},20000);

test('KeyframeEffect returns independent realm-local copies and enforces private method brands',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),a=box.animate({width:['20px','100px']},1000),effect=a.effect;
  const failures=[],check=(name,ok)=>{if(!ok)failures.push(name);},TypeErrorClass=TypeError;
  const wrong=(name,fn)=>{let error;try{fn();}catch(value){error=value;}check(name,error&&Object.getPrototypeOf(error)===TypeErrorClass.prototype);};
  const frames=effect.getKeyframes();check('array realm',Object.getPrototypeOf(frames)===Array.prototype);check('object realm',Object.getPrototypeOf(frames[0])===Object.prototype);
  frames[0].width='999px';frames.length=0;check('fresh copy',effect.getKeyframes()[0].width==='20px');
  for(const value of [{},null,Object.create(KeyframeEffect.prototype),new Proxy(effect,{})]){
   wrong('get brand',()=>KeyframeEffect.prototype.getKeyframes.call(value));wrong('set brand',()=>KeyframeEffect.prototype.setKeyframes.call(value,[]));
  }
  const getter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(a),'effect').get;
  wrong('animation brand',()=>getter.call({}));wrong('constructor direct',()=>KeyframeEffect(box,[]));wrong('target brand',()=>new KeyframeEffect({},[]));wrong('required argument',()=>effect.setKeyframes());
  wrong('constructor numeric conversion realm',()=>new KeyframeEffect(box,[],{duration:Symbol()}));
  wrong('animate numeric conversion realm',()=>box.animate([],{duration:{valueOf(){return 1n;}}}));
  const sentinel=new TypeErrorClass('author');let caught;
  try{new KeyframeEffect(box,[],{get duration(){throw sentinel;}});}catch(error){caught=error;}check('author timing exception',caught===sentinel);
  for(const fn of [KeyframeEffect,KeyframeEffect.prototype.getKeyframes,KeyframeEffect.prototype.setKeyframes,getter]){
   let output;try{output=Reflect.get(fn,'constructor')('return typeof Bun + ":" + typeof process + ":" + typeof require')();}catch(error){output='unexpected:'+error.name;}
   check('reflection '+fn.name,output==='undefined:undefined:undefined');
  }
  const saved=TypeError;try{globalThis.TypeError=function(){throw Error('replaced');};wrong('captured TypeError',()=>effect.setKeyframes([{offset:-1}]));}finally{globalThis.TypeError=saved;}
  check('metadata',KeyframeEffect.length===2&&KeyframeEffect.prototype.getKeyframes.length===0&&KeyframeEffect.prototype.setKeyframes.length===1);
  return failures;
 `)).toEqual([]);
},20000);

test('animate and KeyframeEffect share conversion and registration-dependent keyframes stay live',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),input={width:['20px','100px'],offset:[.2,.8],easing:'step-start'},standalone=new KeyframeEffect(box,input);
  const a=box.animate(input,{duration:1000,fill:'both'});a.pause();a.currentTime=500;
  const same=JSON.stringify(a.effect.getKeyframes())===JSON.stringify(standalone.getKeyframes());a.cancel();
  const b=box.animate({'--size':['rgb(100, 100, 100)','rgb(200, 200, 200)']},{duration:1000,fill:'both'});b.pause();b.currentTime=500;
  const cs=getComputedStyle(box),before=cs.getPropertyValue('--size');b.effect.setKeyframes({'--size':['100px','200px']});
  const borders=new KeyframeEffect(box,[{border:'pink',borderTop:'2px',borderRight:'medium SOLID CurrentColor',borderBottom:'RED dashed 4px',borderLeft:'medium none currentcolor'}]).getKeyframes()[0];
  return {same,before,after:cs.getPropertyValue('--size'),borders:[borders.border,borders.borderTop,borders.borderRight,borders.borderBottom,borders.borderLeft]};
 `,'@property --size{syntax:"<length>";inherits:false;initial-value:0px}')).toEqual({same:true,before:'0px',after:'150px',borders:['pink','2px','solid','4px dashed red','']});
},20000);

test('effect composition updates paused samples and copies own independent timing and stops',async()=>{
 expect(await page(`
  const box=document.getElementById('box');
  box.style.marginLeft='40px';
  const a=box.animate({marginLeft:['10px','20px']},{duration:1000,iterations:3,composite:'add'});
  a.pause();a.currentTime=1500;
  const e=a.effect,cs=getComputedStyle(box),out=[cs.marginLeft,e.getKeyframes()[0].composite];
  e.iterationComposite='accumulate';out.push(cs.marginLeft);
  const copy=new KeyframeEffect(e);
  out.push(copy.target===box,copy.composite,copy.iterationComposite,copy.getComputedTiming().localTime);
  e.composite='replace';out.push(cs.marginLeft);
  e.setKeyframes({marginLeft:['30px','50px']});out.push(cs.marginLeft);
  e.updateTiming({iterations:5});
  out.push(copy.getTiming().iterations,copy.getKeyframes()[0].marginLeft);
  for(const [k,v] of [['iterationComposite','add'],['composite','auto']]){
    try{e[k]=v}catch(err){out.push(err instanceof TypeError)}
  }
  out.push(e.composite,e.iterationComposite);a.cancel();return out;
 `)).toEqual(['55px','auto','115px',true,'add','accumulate',null,'35px','90px',3,'10px',true,true,'replace','accumulate']);
},20000);
