import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {parseTransform} from '../lib/style/computed-style.js';
import {resolveAffine,transformLength} from '../lib/style/transform.js';
function withAnimation(from,to,run){
 const engine=createCSSAnimations({now:()=>0,invalidate(){},setTimer:()=>0,clearTimer(){}}),element={isConnected:true};
 const animation=engine.animate(element,[{transform:from},{transform:to}],{duration:1000,fill:'both'},{},()=>{});animation.pause();
 const sample=time=>{animation.currentTime=time;return engine.sample(element,{transform:null}).transform;};
 try{return run(sample);}finally{animation.cancel();engine.dispose();}
}
function close(actual,expected){for(const name of ['a','b','c','d','e','f'])expect(actual[name]).toBeCloseTo(expected[name],10);}
const m=(a,b,c,d,e=0,f=0)=>({a,b,c,d,e,f});
test('matrix animation computes actual decomposed midpoint instead of an endpoint',()=>{
 withAnimation('matrix(2,0,0,2,10,30)','matrix(4,0,0,6,14,10)',sample=>{
  close(resolveAffine(sample(500).affine,40,20),m(3,0,0,4,12,20));
 });
});
test('matching matrix list keeps symbolic percentages and explicit rotate interpolation',()=>{
 withAnimation('translate(0%,20%) matrix(1,0,0,1,0,0) rotate(0deg)',
  'translate(100%,40%) matrix(3,0,0,5,10,20) rotate(90deg)',sample=>{
  const ops=sample(500).affine.operations;
  expect(ops.map(op=>op.kind)).toEqual(['translate','matrix','rotate']);
  expect([transformLength(ops[0].x,80),transformLength(ops[0].y,40)]).toEqual([40,12]);
  close(ops[1].matrix,m(2,0,0,3,5,10));expect(ops[2].angle).toBeCloseTo(Math.PI/4,12);
 });
});
test('none and shorter matching lists receive corresponding identity functions',()=>{
 withAnimation('none','translate(20px,30px) matrix(3,0,0,5,10,20) rotate(90deg)',sample=>{
  const ops=sample(500).affine.operations;
  expect(ops[0]).toEqual({kind:'translate',x:10,y:15});close(ops[1].matrix,m(2,0,0,3,5,10));
  expect(ops[2].angle).toBeCloseTo(Math.PI/4,12);
 });
 withAnimation('matrix(1,0,0,1,0,0)','matrix(3,0,0,3,0,0) translate(20px,30px)',sample=>{
  expect(sample(500).affine.operations[1]).toEqual({kind:'translate',x:10,y:15});
 });
});
test('matrix rotation follows the short path rather than coefficient interpolation',()=>{
 const s=Math.sqrt(3)/2;
 withAnimation(`matrix(-.5,${s},${-s},-.5,0,0)`,`matrix(-.5,${-s},${s},-.5,0,0)`,sample=>{
  close(resolveAffine(sample(500).affine,40,20),m(-1,0,0,-1));
 });
});
test('singular matrix endpoint keeps the entire transform list discrete',()=>{
 const from='translate(10px,20px) matrix(1,1,1,1,0,0)',to='translate(30px,40px) matrix(2,0,0,3,0,0)';
 withAnimation(from,to,sample=>{
  expect(sample(499)).toEqual(parseTransform(from,16));expect(sample(500)).toEqual(parseTransform(to,16));
 });
});
test('mismatching suffixes and 3D neighbors remain explicit unsupported discrete paths',()=>{
 for(const [from,to]of [
  ['matrix(2,0,0,2,0,0) translate(10px,20px)','rotate(30deg) matrix(4,0,0,4,0,0)'],
  ['matrix(2,0,0,2,0,0) rotateX(30deg)','matrix(4,0,0,4,0,0) rotateX(60deg)']]){
  withAnimation(from,to,sample=>{
   expect(sample(250)).toEqual(parseTransform(from,16));expect(sample(750)).toEqual(parseTransform(to,16));
  });
 }
});
