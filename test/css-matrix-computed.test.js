import {test,expect} from 'bun:test';
import {parseTransform} from '../lib/style/computed-style.js';
import {resolveAffine} from '../lib/style/transform.js';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';

const matrix=text=>resolveAffine(parseTransform(text,16).affine,40,20);

test('CSS matrix keeps six coefficients and immutable operations, including an explicit identity',()=>{
 const parsed=parseTransform('matrix(2, 0.5, -0.25, 3, 10, -20)',16),op=parsed?.affine?.operations[0];
 expect(op).toEqual({kind:'matrix',matrix:{a:2,b:.5,c:-.25,d:3,e:10,f:-20}});
 expect([parsed,parsed.affine,parsed.affine.operations,op,op.matrix].every(Object.isFrozen)).toBe(true);
 expect(matrix('matrix(1,0,0,1,0,0)')).toEqual({a:1,b:0,c:0,d:1,e:0,f:0});
 expect(matrix('matrix(0,0,0,0,0,0)')).toEqual({a:0,b:0,c:0,d:0,e:0,f:0});
});

test('CSS matrix arguments use CSS numeric grammar and typed calculations',()=>{
 expect(matrix('matrix(1/*,*/, +2e-1, -.25, calc(1 + 2), calc(2px / 1px), min(3,4))'))
  .toEqual({a:1,b:.2,c:-.25,d:3,e:2,f:3});
 expect(matrix('matrix(1,0,0,1,calc(1em / 1px),0)')).toEqual({a:1,b:0,c:0,d:1,e:16,f:0});
 for(const comment of ['/*)*/','/*(*/','/*,*/'])expect(matrix(`matrix(1${comment},0,0,1,0,0)`)).toEqual({a:1,b:0,c:0,d:1,e:0,f:0});
 for(const comment of ['/*)matrix(9,9,9,9,9,9)*/','/*(matrix(9,9,9,9,9,9)*/']) {
  expect(parseTransform(`/*matrix(9,9,9,9,9,9)*/ translate(7px${comment},8px)`,16))
   .toEqual(parseTransform('translate(7px,8px)',16));
  expect(matrix(`matrix(1,0,0,1,2,3) translate(7px${comment},8px)`))
   .toEqual({a:1,b:0,c:0,d:1,e:9,f:11});
 }
 expect(matrix('/*matrix(9,9,9,9,9,9)*/ matrix(1,0,0,1,2,3) matrix(1,0,0,1,4,5)'))
  .toEqual({a:1,b:0,c:0,d:1,e:6,f:8});
});

test('invalid matrix declarations do not apply a valid neighboring transform partially',()=>{
 for(const invalid of ['matrix()','matrix(1,0,0,1,0)','matrix(1,0,0,1,0,0,1)',
  'matrix(1,,0,1,0,0)','matrix(1 0,0,1,0,0)','matrix(1,0,0,1,1px,0)',
  'matrix(1,0,0,1,1%,0)','matrix(1,0,0,1,0x10,0)','matrix(1,0,0,1,Infinity,0)',
  'matrix(1,0,0,1,calc(1px + 2),0)','matrix(1,0,0,1,calc(infinity),0)',
  'matrix(1,0,0,1,0,0) junk','junk matrix(1,0,0,1,0,0)']){
  expect(parseTransform('translate(7px,8px) '+invalid+' scale(2)',16)).toBeUndefined();
 }
});

test('matrix composes in noncommuting list order and leaves percentages for the reference box',()=>{
 expect(matrix('matrix(2,0,0,3,10,20) translate(100%,100%)')).toEqual({a:2,b:0,c:0,d:3,e:90,f:80});
 expect(matrix('translate(100%,100%) matrix(2,0,0,3,10,20)')).toEqual({a:2,b:0,c:0,d:3,e:50,f:40});
 expect(matrix('matrix(2,0,0,3,10,20) matrix(1,0,0,1,5,7)')).toEqual({a:2,b:0,c:0,d:3,e:20,f:41});
 expect(matrix('rotate(90deg) matrix(2,0,0,3,10,20)')).toEqual({a:0,b:2,c:-3,d:0,e:-20,f:10});
});

test('unsupported 3D neighbors and singular endpoints keep the complete list discrete',()=>{
 const engine=createCSSAnimations({now:()=>0,invalidate(){},setTimer:()=>0,clearTimer(){}});
 const element={isConnected:true},style={transform:parseTransform('translate(4px,5px)',16)};
 const from='matrix(2,0,0,3,0,0) rotateX(30deg)',to='matrix(4,0,0,5,6,8) rotateX(60deg)';
 try{
  const animation=engine.animate(element,[{transform:from},{transform:to}],{duration:1000,fill:'both'},{},()=>{});animation.pause();
  for(const [time,text]of [[0,from],[250,from],[499,from],[500,to],[750,to],[1000,to]]){
   animation.currentTime=time;
   expect(resolveAffine(engine.sample(element,style).transform.affine,40,20)).toEqual(matrix(text));
  }
  animation.cancel();
  const singular='matrix(0,0,0,1,6,8) rotate(90deg)';
  const empty=engine.animate(element,[{transform:'none'},{transform:singular}],{duration:1000,fill:'both'},{},()=>{});empty.pause();
  empty.currentTime=250;expect(engine.sample(element,style).transform).toBeNull();
  empty.currentTime=750;expect(resolveAffine(engine.sample(element,style).transform.affine,40,20)).toEqual(matrix(singular));
 }finally{engine.dispose();}
});

test('ordinary translation, scale and rotation keep existing records and interpolation',()=>{
 expect(parseTransform('translate(7px,8px) scale(2,3)',16)).toEqual({x:7,y:8,scaleX:2,scaleY:3,operations:[
  {kind:'translate',x:7,y:8},{kind:'scale',x:2,y:3}]});
 expect(parseTransform('rotate(90deg)',16).affine.hasMatrix).toBeUndefined();
 expect(parseTransform('/*matrix(1,0,0,1,0,0)*/ translate(7px,8px)',16)).toEqual(parseTransform('translate(7px,8px)',16));
 const engine=createCSSAnimations({now:()=>0,invalidate(){},setTimer:()=>0,clearTimer(){}}),element={isConnected:true};
 try{
  const animation=engine.animate(element,[{transform:'translateX(0px)'},{transform:'translateX(20px)'}],1000,{},()=>{});
  animation.pause();animation.currentTime=500;
  expect(engine.sample(element,{transform:null}).transform).toEqual({x:10,y:0,scaleX:1,scaleY:1,operations:[{kind:'translate',x:10,y:0}]});
 }finally{engine.dispose();}
});
