import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {animationShorthand} from '../lib/style/animation-values.js';
import {parseTransform} from '../lib/style/computed-style.js';
import {transformLength} from '../lib/style/transform.js';
function setup(frames){
 let time=0;const element={isConnected:true},engine=createCSSAnimations({now:()=>time,invalidate(){},dispatch(){},setTimer:()=>0,clearTimer(){}});
 const animation=engine.animate(element,frames,{duration:1000,fill:'both'},{},()=>{});animation.pause();
 return {engine,element,animation,sample(style={},at=500){animation.currentTime=at;return engine.sample(element,{display:'block',transform:null,...style}).transform;},time(value){time=value;},close(){animation.cancel();engine.dispose();}};
}
test('prepared transform stops keep font-relative and relative math endpoints live',()=>{
 for(const [from,to,multiplier,constant]of [
  ['translateX(1em)','translateX(3em)',2,0],
  ['translateX(calc(1em + 10px))','translateX(calc(3em + 30px))',2,20],
  ['translateX(min(1em, 100px))','translateX(max(3em, 10px))',2,0],
 ]){
  const s=setup([{transform:from},{transform:to}]);try{
   for(const fontSize of [10,20,8])expect(s.sample({fontSize}).x).toBe(fontSize*multiplier+constant);
  }finally{s.close();}
 }
});
test('prepared incomplete tracks read fresh underlying transforms without modifying stored stops',()=>{
 const s=setup([{offset:1,transform:'translateX(100px)'}]);try{
  for(const x of [10,30,-20,10])expect(s.sample({transform:parseTransform('translateX('+x+'px)',16)}).x).toBe((x+100)/2);
  expect(s.sample({transform:parseTransform('translateX(30px)',16)},1000).x).toBe(100);
 }finally{s.close();}
});
test('prepared percentages keep the live reference box and component snapshots independent',()=>{
 const s=setup([{transform:'translateX(20px) scale(1)'},{transform:'translateX(50%) scale(3)'}]);try{
  const value=s.sample(),ops=value.operations;
  expect(value.operations).toBe(ops);expect(ops).toEqual([{kind:'translate',x:{unit:'math',kind:'calc',px:10,percent:25},y:0},{kind:'scale',x:2,y:2}]);
  expect([0,20,100,200].map(width=>transformLength(value.x,width))).toEqual([10,15,35,60]);
  const frozen=s.sample({},250);Object.freeze(frozen);const frozenOps=frozen.operations;
  expect(frozen.operations).toBe(frozenOps);expect(frozenOps[0].x).toEqual({unit:'math',kind:'calc',px:15,percent:12.5});
  const later=s.sample({},750);expect(later.operations).not.toBe(ops);expect(later.operations[0].x).toEqual({unit:'math',kind:'calc',px:5,percent:37.5});
  ops[1].x=200;expect(s.sample().operations[1].x).toBe(2);expect(frozenOps[1].x).toBe(1.5);
 }finally{s.close();}
});
test('stylesheet replacement invalidates prepared stops at the existing animation time',()=>{
 const s=setup([]),style={display:'block',transform:null,cssAnimations:animationShorthand('move 1s linear both')};
 const sheet=x=>'@keyframes move{from{transform:translateX('+x+'px)}to{transform:translateX('+(x+100)+'px)}}';
 try{
  s.engine.setSheets([sheet(0)],{});expect(s.engine.sample(s.element,style).transform.x).toBe(0);
  s.time(500);expect(s.engine.sample(s.element,style).transform.x).toBe(50);
  s.engine.setSheets([sheet(100)],{});expect(s.engine.sample(s.element,style).transform.x).toBe(150);
  s.engine.setSheets([sheet(0)],{});expect(s.engine.sample(s.element,style).transform.x).toBe(50);
 }finally{s.close();}
});
test('prepared static tokens preserve matrix comments and invalid dynamic endpoint behavior',()=>{
 const s=setup([{transform:'matrix(1/*)*/,0,0,1,10,0)'},{transform:'matrix(1/*(*/,0,0,1,30,0)'}]);
 try{expect(s.sample().affine.operations[0].matrix).toEqual({a:1,b:0,c:0,d:1,e:20,f:0});}finally{s.close();}
 // A malformed/unsupported unresolved value must not become a cached identity.
 const t=setup([{transform:'translateX(var(--unresolved))'},{transform:'translateX(100px)'}]);
 try{for(const x of [10,30])expect(t.sample({transform:parseTransform('translateX('+x+'px)',16)}).x).toBe((x+100)/2);}finally{t.close();}
});
