import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {extractAnimationKeyframes} from '../lib/style/computed-style.js';
import {animationShorthand} from '../lib/style/animation-values.js';

function fixture(frames=null) {
 let time=0,id=0;
 const animation=createCSSAnimations({now:()=>time,invalidate(){},dispatch(){},setTimer(){return ++id;},clearTimer(){}});
 const element={isConnected:true},controller={};
 const style={display:'block',width:200,height:100,opacity:1,fontSize:20,inset:Object.freeze([10,20,30,40])};
 if(frames!==null){animation.animate(element,frames,{duration:1000,fill:'both'},controller,()=>{});controller.pause();}
 return {animation,element,controller,style,setTime(value){time=value;},sample(value=500,base=style){if(frames!==null)controller.currentTime=value;return animation.sample(element,base);}};
}

test('physical inset lengths interpolate independently without mutating underlying sides',()=>{
 const t=fixture({top:['-20px','20px'],right:['10px','30px'],bottom:['0px','100px'],left:['100px','200px']});
 try{
  expect(t.sample(250).inset).toEqual([-10,15,25,125]);
  expect(t.sample(500).inset).toEqual([0,20,50,150]);
  expect(t.sample(1000).inset).toEqual([20,30,100,200]);
  expect(t.style.inset).toEqual([10,20,30,40]);expect(Object.isFrozen(t.style.inset)).toBe(true);
 }finally{t.animation.dispose();}
});

test('auto endpoints stay discrete and missing endpoints use the underlying inset',()=>{
 const mixed=fixture({left:['auto','200px']}),missing=fixture([{offset:1,left:'120px'}]);
 try{
  expect(mixed.sample(499).inset[3]).toBe('auto');expect(mixed.sample(500).inset[3]).toBe(200);
  expect(mixed.sample(0).inset[3]).toBe('auto');expect(mixed.sample(1000).inset[3]).toBe(200);
  expect(missing.sample(500).inset[3]).toBe(80);
  expect(missing.sample(499,{...missing.style,inset:[0,0,0,'auto']}).inset[3]).toBe('auto');
  expect(missing.sample(500,{...missing.style,inset:[0,0,0,'auto']}).inset[3]).toBe(120);
  for(const keyword of ['initial','unset']){
   const wide=fixture({left:[keyword,'200px']});
   try{expect(wide.sample(499).inset[3]).toBe('auto');expect(wide.sample(500).inset[3]).toBe(200);}
   finally{wide.animation.dispose();}
  }
 }finally{mixed.animation.dispose();missing.animation.dispose();}
});

test('inset percentage math stays symbolic and relative units follow the current computed font',()=>{
 const t=fixture({top:['1em','3em'],right:['calc(10% + 10px)','calc(30% + 30px)'],bottom:['10%','50%'],left:['10%','calc(50% + 20px)']});
 try{
  expect(t.sample().inset).toEqual([40,{unit:'math',kind:'calc',px:20,percent:20},{unit:'%',value:30},{unit:'math',kind:'calc',px:10,percent:30}]);
  expect(t.sample(500,{...t.style,fontSize:30}).inset[0]).toBe(60);
  expect(t.sample(0).inset[3]).toEqual({unit:'%',value:10});
  expect(t.sample(1000).inset[3]).toEqual({unit:'math',kind:'calc',px:20,percent:50});
 }finally{t.animation.dispose();}
});

test('unsupported inset endpoints preserve the whole underlying track and unanimated sides',()=>{
 const t=fixture(null);
 try{
  const source='@keyframes anchors{from{left:anchor(--target left);top:0px}to{left:100px;top:100px}}';
  expect(extractAnimationKeyframes(source).get('anchors')[0].declarations.get('left')?.value).toBe('anchor(--target left)');
  t.animation.setSheets([source],{});
  const style={...t.style,cssAnimations:animationShorthand('anchors 1s linear both')};
  t.sample(0,style);t.setTime(500);
  expect(t.sample(500,style).inset).toEqual([50,20,30,40]);
  expect(style.inset).toBe(t.style.inset);
 }finally{t.animation.dispose();}
});

test('CSS keyframe replacement invalidates inset tracks and respects per-frame easing',()=>{
 const t=fixture(null);
 try{
  const style={...t.style,cssAnimations:animationShorthand('move 1s linear both')};
  t.animation.setSheets(['@keyframes move{from{left:0px;animation-timing-function:step-start}to{left:100px}}'],{});
  t.sample(0,style);t.setTime(250);expect(t.sample(250,style).inset[3]).toBe(100);
  t.animation.setSheets(['@keyframes move{from{left:100px}to{left:300px}}'],{});
  t.setTime(500);expect(t.sample(500,style).inset[3]).toBe(200);
 }finally{t.animation.dispose();}
});

test('absent inset tracks keep the original style and important keyframes cannot create tracks',()=>{
 const empty=fixture({opacity:[1,1]}),important=fixture(null);
 try{
  const value=empty.sample();expect(value.inset).toBe(empty.style.inset);
  important.animation.setSheets(['@keyframes ignored{from{left:100px!important}to{left:200px!important}}'],{});
  const style={...important.style,cssAnimations:animationShorthand('ignored 1s linear both')};
  important.sample(0,style);important.setTime(500);
  expect(important.sample(500,style).inset).toBe(style.inset);
 }finally{empty.animation.dispose();important.animation.dispose();}
});


test('cached numeric tracks resolve absent endpoints from each current underlying style',()=>{
 const t=fixture([{offset:1,opacity:.4,width:'100px'}]);
 try{
  const first=t.sample();expect([first.opacity,first.width]).toEqual([.7,150]);
  const base={...t.style,opacity:0,width:400},next=t.sample(500,base);
  expect([next.opacity,next.width]).toEqual([.2,250]);
  expect([base.opacity,base.width]).toEqual([0,400]);
 }finally{t.animation.dispose();}
});
