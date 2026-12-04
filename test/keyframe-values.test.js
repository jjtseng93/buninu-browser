import {test,expect} from 'bun:test';
import {normalizeKeyframes} from '../lib/renderer/keyframe-values.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';

const describe=frames=>frames.map(frame=>({offset:frame.specifiedOffset,computedOffset:frame.offset,easing:frame.easing,composite:frame.composite,...Object.fromEntries(frame.values)}));
const k=(offset,computedOffset,properties={},easing='linear',composite='auto')=>({offset,computedOffset,easing,composite,...properties});

test('keyframe conversion preserves specified offsets and distributes property lists independently',()=>{
 expect(describe(normalizeKeyframes({width:['10px','20px','30px'],opacity:[0,1]}))).toEqual([
  k(null,0,{width:'10px',opacity:'0'}),k(null,.5,{width:'20px'}),k(null,1,{width:'30px',opacity:'1'}),
 ]);
 expect(describe(normalizeKeyframes([{width:'10px'}]))).toEqual([k(null,1,{width:'10px'})]);
 expect(describe(normalizeKeyframes([{offset:'calc(.5)',width:'10px'}]))).toEqual([k(.5,.5,{width:'10px'})]);
 // Property-list positions merge and order frames. Their still-unspecified
 // offsets are then distributed across that merged list (Blink/spec order).
 expect(normalizeKeyframes({opacity:[0,.5,1],width:['0px','10px','20px','30px']}).map(frame=>frame.offset)).toEqual([0,.25,.5,.75,1]);
 expect(describe(normalizeKeyframes({opacity:[0,.5,1],offset:[.25,null,.75],easing:['ease-in','step-start'],composite:['replace','add']}))).toEqual([
  k(.25,.25,{opacity:'0'},'ease-in','replace'),k(null,.5,{opacity:'0.5'},'steps(1, start)','add'),k(.75,.75,{opacity:'1'},'ease-in','replace'),
 ]);
});

test('keyframe conversion respects iterables and reads supported own getters once in order',()=>{
 const order=[],frame={};
 for(const [name,value]of [['width','20px'],['offset','0'],['height','10px'],['easing','linear'],['composite','auto']])
  Object.defineProperty(frame,name,{enumerable:true,get(){order.push(name);return value;}});
 for(const name of ['unsupportedProperty','animation','font-size','float'])Object.defineProperty(frame,name,{enumerable:true,get(){throw Error('must not read '+name);}});
 Object.defineProperty(frame,'opacity',{value:'1'});
 expect(describe(normalizeKeyframes({*[Symbol.iterator](){yield frame;yield null;yield {width:'40px'};}}))).toEqual([
  k(0,0,{height:'10px',width:'20px'}),k(null,.5),k(null,1,{width:'40px'}),
 ]);
 expect(order).toEqual(['composite','easing','offset','height','width']);
});

test('keyframe grammar rejects invalid offsets easing and composites after reading properties',()=>{
 let visited=false;
 expect(()=>normalizeKeyframes({*[Symbol.iterator](){yield {opacity:0,easing:'invalid'};yield {opacity:1};visited=true;}})).toThrow(TypeError);
 expect(visited).toBe(true);
 for(const value of [
  [{offset:NaN}],[{offset:Infinity}],[{offset:-.1}],[{offset:1.1}],[{offset:.8},{offset:.2}],
  {opacity:[0,1],offset:[1,0]}, {opacity:[0,1],easing:['linear','linear','invalid']},
  {easing:'invalid'}, {easing:['invalid']}, [{easing:'inherit'}],
  {opacity:[0,1],composite:['replace','invalid']},[{composite:null}],
  1, true, 'width', [1], {[Symbol.iterator]:1}, {[Symbol.iterator](){return 1;}},
  {[Symbol.iterator](){return {next(){return 1;}};}},
 ])expect(()=>normalizeKeyframes(value)).toThrow(TypeError);
 for(const value of [null,undefined,{},[]])expect(normalizeKeyframes(value)).toEqual([]);
});

test('keyframe values serialize independently and preserve registration-dependent custom tokens',()=>{
 const frames=describe(normalizeKeyframes([{backgroundColor:'rgb(1,2,3)',width:'invalid','--size':'rgb(100, 100, 100)'}]));
 expect(frames).toEqual([k(null,1,{backgroundColor:'rgb(1, 2, 3)','--size':'rgb(100, 100, 100)'})]);
 expect(describe(normalizeKeyframes([{width:'20px; opacity: 0'}]))).toEqual([k(null,1)]);
 expect(describe(normalizeKeyframes([{width:'20px !important'}]))).toEqual([k(null,1)]);
 expect(describe(normalizeKeyframes([{width:['20px','30px']}]))).toEqual([k(null,1)]);
});

test('keyframe conversion propagates author exceptions and closes iterators on member failure',()=>{
 const sentinel=new TypeError('author'),input={get width(){throw sentinel;}};
 let caught;try{normalizeKeyframes(input);}catch(error){caught=error;}expect(caught).toBe(sentinel);
 let closed=false;
 const iterable={*[Symbol.iterator](){try{yield {width:{toString(){throw sentinel;}}};}finally{closed=true;}}};
 try{normalizeKeyframes(iterable);}catch(error){caught=error;}expect(caught).toBe(sentinel);expect(closed).toBe(true);
});

test('effect keyframe replacement does not schedule completion or reactivate idle playback',()=>{
 let time=0,next=0,invalidations=0;
 const tasks=new Map(),events=[],element={isConnected:true},api=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});
 api.initialize(globalThis);
 const animations=createCSSAnimations({now:()=>time,invalidate(){invalidations++;},dispatch(){},setTimer(fn,ms){const id=++next;tasks.set(id,{fn,ms});return id;},clearTimer(id){tasks.delete(id);}});
 const binding=api.create(element,{width:['20px','100px']},{duration:1000,fill:'both'}),controller={};
 animations.animate(element,null,null,controller,type=>events.push(type),api.bind(controller,binding));
 controller.pause();controller.currentTime=500;
 const base={width:5,height:5,opacity:1},sample=()=>animations.sample(element,base).width;
 expect(sample()).toBe(60);const pending=tasks.size,before=invalidations;
 binding.setKeyframes({width:['200px','400px']});
 expect(sample()).toBe(300);expect(controller.currentTime).toBe(500);expect(controller.playState).toBe('paused');expect(tasks.size).toBe(pending);expect(invalidations).toBe(before+1);
 controller.finish();expect(sample()).toBe(400);const completion=tasks.size;
 binding.setKeyframes({width:['40px','80px']});expect(sample()).toBe(80);expect(controller.playState).toBe('finished');expect(tasks.size).toBe(completion);
 controller.cancel();const canceled=tasks.size;
 binding.setKeyframes({width:['100px','200px']});expect(sample()).toBe(5);expect(controller.currentTime).toBeNull();expect(controller.playState).toBe('idle');expect(tasks.size).toBe(canceled);expect(animations.getAnimations(element)).toEqual([]);
 animations.dispose();expect(tasks.size).toBe(0);
});


test('border keyframe shorthand serialization omits initial components without losing sample input',()=>{
 for(const name of ['border','borderTop','borderRight','borderBottom','borderLeft']){
  for(const [raw,expected]of [['pink','pink'],['2px','2px'],['medium SOLID CurrentColor','solid'],['RED dashed 4px','4px dashed red'],['MeDiuM NONE CurrentColor',''],['inherit','inherit'],['var(--edge)','var(--edge)']]){
   const frame=normalizeKeyframes({[name]:raw})[0],property=name.replace(/[A-Z]/g,char=>'-'+char.toLowerCase());
   expect(Object.fromEntries(frame.values)[name]).toBe(expected);
   expect(frame.declarations.get(property).value).toBe(expected||raw);
  }
 }
 expect(describe(normalizeKeyframes({border:['pink','2px'],borderColor:['green','blue']}))).toEqual([
  k(null,0,{border:'pink',borderColor:'green'}),k(null,1,{border:'2px',borderColor:'blue'}),
 ]);
});

test('cached primitive parsing repeats author conversion and never shares mutable frame state',()=>{
 let reads=0,strings=0,easings=0;
 const source={get width(){reads++;return {toString(){strings++;return '22px'}}},get easing(){easings++;return 'ease-in'}};
 const first=normalizeKeyframes(source);first[0].declarations.get('width').value='999px';first[0].values[0][1]='999px';
 const second=normalizeKeyframes(source);
 expect([reads,strings,easings]).toEqual([2,2,2]);expect(Object.fromEntries(second[0].values).width).toBe('22px');
 expect(second[0].declarations.get('width').value).toBe('22px');expect(first[0].declarations).not.toBe(second[0].declarations);
 const sentinel={};let caught;
 try{normalizeKeyframes({get width(){throw sentinel}})}catch(error){caught=error}expect(caught).toBe(sentinel);
 const errors=[];
 for(let i=0;i<2;i++)try{normalizeKeyframes({easing:'invalid'},message=>({realm:i,message}))}catch(error){errors.push(error)}
 expect(errors.map(error=>error.realm)).toEqual([0,1]);expect(errors[0]).not.toBe(errors[1]);
});
