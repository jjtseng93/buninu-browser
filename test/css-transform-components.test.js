import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {parseTransform} from '../lib/style/computed-style.js';
import {resolveAffine,transformLength} from '../lib/style/transform.js';
function animate(from,to,run){
 const engine=createCSSAnimations({now:()=>0,invalidate(){},setTimer:()=>0,clearTimer(){}}),element={isConnected:true};
 const animation=engine.animate(element,[{transform:from},{transform:to}],{duration:1000,fill:'both'},{},()=>{});animation.pause();
 const sample=time=>{animation.currentTime=time;return engine.sample(element,{transform:null}).transform;};
 try{return run(sample);}finally{animation.cancel();engine.dispose();}
}
function resolved(value,w=100,h=40){
 if(value?.affine)return resolveAffine(value.affine,w,h);
 return {a:value?.scaleX??1,b:0,c:0,d:value?.scaleY??1,e:transformLength(value?.x??0,w),f:transformLength(value?.y??0,h)};
}
function close(actual,expected){for(const key of ['a','b','c','d','e','f'])expect(actual[key]).toBeCloseTo(expected[key],10);}
const m=(a=1,b=0,c=0,d=1,e=0,f=0)=>({a,b,c,d,e,f});
test('flat two-dimensional sampling preserves only the authored component kinds',()=>{
 for(const [from,to,kinds,expected]of [
  ['translateX(10px)','translateY(20px)',['translate'],m(1,0,0,1,5,10)],
  ['scaleX(2)','scaleY(3)',['scale'],m(1.5,0,0,2)],
  ['translate(10px,20px) scale(2,3)','translate(30px,40px) scale(4,5)',['translate','scale'],m(3,0,0,4,20,30)],
  ['none','translate(20px) scale(3)',['translate','scale'],m(2,0,0,2,10,0)],
 ])animate(from,to,sample=>{const value=sample(500);close(resolved(value),expected);expect(value.affine).toBeUndefined();expect(value.operations?.map(op=>op.kind)).toEqual(kinds);});
});
test('translation interpolation keeps percentage units and adopts the target unit for two zero endpoints',()=>{
 for(const [from,to,x]of [
  ['translateX(0%)','translateX(50%)',{unit:'%',value:25}],
  ['translateX(0px)','translateX(50%)',{unit:'%',value:25}],
  ['translateX(50%)','translateX(0px)',{unit:'%',value:25}],
  ['translateX(0%)','translateX(0px)',0],
  ['translateX(0px)','translateX(0%)',{unit:'%',value:0}],
  ['translateX(20px)','translateX(50%)',{unit:'math',kind:'calc',px:10,percent:25}],
 ])animate(from,to,sample=>expect(sample(500).x).toEqual(x));
});
test('flat translation sampling keeps the untouched axis in pixels rather than flattened zero percentages',()=>{
 for(const [from,to,expected]of [
  ['translateX(0%)','translateX(50%)',{x:{unit:'%',value:25},y:0}],
  ['translateY(0%)','translateY(50%)',{x:0,y:{unit:'%',value:25}}],
  ['translateX(0%) scale(2)','translateX(50%) scale(4)',{x:{unit:'%',value:25},y:0}],
  ['none','translateY(50%)',{x:0,y:{unit:'%',value:25}}],
 ])animate(from,to,sample=>{
  const value=sample(500);expect({x:value.x,y:value.y}).toEqual(expected);
  expect(value.operations?.[0]).toEqual({kind:'translate',...expected});
 });
});
test('repeated scales interpolate their components before multiplying the matrices',()=>{
 animate('scale(2) scale(3)','scale(4) scale(5)',sample=>{
  const value=sample(500);close(resolved(value),m(12,0,0,12));
  expect(value.affine.operations.map(op=>[op.kind,op.x,op.y])).toEqual([['scale',3,3],['scale',4,4]]);
 });
});
test('noncommuting translations and scales follow authored component order',()=>{
 animate('translateX(10px) scaleX(3) translate(50px) scale(2)','translateY(20px) scale(5) translateX(10px) scaleY(3)',sample=>{
  close(resolved(sample(250)),m(6.125,0,0,4.5,147.5,5));
  close(resolved(sample(750)),m(5.625,0,0,11,92.5,15));
 });
});
test('identity padding keeps a longer translate scale list instead of blending flattened endpoints',()=>{
 animate('translate(10px) scale(2)','translate(20px) scale(4) translate(50px)',sample=>{
  const value=sample(500);close(resolved(value),m(3,0,0,3,90,0));expect(value.affine.operations).toHaveLength(3);
 });
});
test('a singular mismatched flat endpoint keeps the entire transform discrete',()=>{
 const from='scale(0)',to='translate(20px)';
 animate(from,to,sample=>{for(const [time,text]of [[0,from],[250,from],[499,from],[500,to],[750,to],[1000,to]])expect(sample(time)).toEqual(parseTransform(text,16));});
});
test('existing unsupported 3D flat sampling and exact endpoints retain their prior behavior',()=>{
 const from='translate3d(10px,20px,30px) scale3d(2,3,4)',to='translate3d(30px,40px,50px) scale3d(4,5,6)';
 animate(from,to,sample=>{
  expect(sample(0)).toEqual(parseTransform(from,16));expect(sample(1000)).toEqual(parseTransform(to,16));
  expect(sample(500)).toEqual({x:20,y:30,scaleX:3,scaleY:4});
 });
});

test('legacy underlying records without component metadata keep their full flattened fallback',()=>{
 const engine=createCSSAnimations({now:()=>0,invalidate(){},setTimer:()=>0,clearTimer(){}}),element={isConnected:true};
 const animation=engine.animate(element,[{offset:1,transform:'translateX(20px)'}],{duration:1000,fill:'both'},{},()=>{});
 try{animation.pause();animation.currentTime=500;
  const value=engine.sample(element,{transform:{x:10,y:0,scaleX:2,scaleY:3}}).transform;
  expect(value).toEqual({x:15,y:0,scaleX:1.5,scaleY:2});
 }finally{animation.cancel();engine.dispose();}
});
