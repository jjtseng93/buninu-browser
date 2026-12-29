import {test,expect} from 'bun:test';
import {parsePropertySyntax} from '../lib/style/property-syntax.js';
import {interpolateRegisteredProperty,addRegisteredProperty} from '../lib/style/registered-property-interpolation.js';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {StyleEngine,parseTransform} from '../lib/style/computed-style.js';
import {resolveAffine} from '../lib/style/transform.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

const mix=(syntax,a,b,t=.5)=>interpolateRegisteredProperty(parsePropertySyntax(syntax),a,b,t);
test('registered numeric animation shares canonical units, typed arithmetic and integer rounding',()=>{
  for(const [type,a,b,expected]of [
    ['number','2','6','4'],['integer','1','4','3'],['integer','-4','-1','-2'],
    ['length','1in','240px','168px'],['percentage','20%','80%','50%'],
    ['angle','1turn','180deg','270deg'],['time','100ms','1.9s','1s'],['resolution','96dpi','3dppx','2dppx'],
    ['length-percentage','20px','60%','calc(30% + 10px)'],
  ])expect(mix('<'+type+'>',a,b)).toBe(expected);
  expect(mix('<number>','0','4',1.25)).toBe('5');
  expect(mix('<length> | <color>','10px','red',.49)).toBe('10px');
  expect(mix('<length> | <color>','10px','red',.5)).toBe('red');
  expect(mix('*','10px','20px',.49)).toBe('10px');expect(mix('*','10px','20px',.5)).toBe('20px');
});

test('registered color animation premultiplies alpha and does not blend hidden transparent color',()=>{
  expect(mix('<color>','red','blue')).toBe('rgb(128, 0, 128)');
  expect(mix('<color>','rgba(255,0,0,0)','blue')).toBe('rgba(0, 0, 255, 0.5)');
  expect(mix('<color>','rgba(255,0,0,0)','rgba(0,255,0,0)')).toBe('rgba(0, 0, 0, 0)');
});

test('registered lists combine componentwise only for matching components and lengths',()=>{
  expect(mix('<number>+','2 4 6','6 8 10')).toBe('4 6 8');
  expect(mix('<length-percentage>#','1in, 90%','50%, 2px')).toBe('calc(25% + 48px), calc(45% + 1px)');
  expect(mix('<color>+','rgb(10, 20, 30) red','black blue')).toBe('rgb(5, 10, 15) rgb(128, 0, 128)');
  expect(mix('<number>+','1 2','4',.49)).toBe('1 2');
  expect(mix('<number>+','1 2','4',.5)).toBe('4');
  const syntax=parsePropertySyntax('<angle>+ | <number>+');
  expect(addRegisteredProperty(syntax,'1turn 0.5turn','1deg 2deg',2)).toBe('721deg 362deg');
  expect(addRegisteredProperty(syntax,'1turn 0.5turn','1 2')).toBe('1 2');
});

test('transform functions interpolate in their primitive space and lists pad with identity',()=>{
  expect(mix('<transform-function>','translateX(1in)','translateX(20%)')).toBe('translateX(calc(10% + 48px))');
  expect(mix('<transform-function>#','translateX(20px), scale(2)','translateX(80px), scale(4)')).toBe('translateX(50px), scale(3)');
  expect(mix('<transform-list>','translateY(10px)','translateX(20px) scale(3)')).toBe('translate(10px, 5px) scale(2)');
  expect(mix('<transform-list>','translateZ(10px)','scale(3)')).toBe('matrix3d(2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1)');
  const list=parsePropertySyntax('<transform-list>');
  expect(addRegisteredProperty(list,'scale(2)','scale(4)',1,true)).toBe('scale(2) scale(4)');
  expect(addRegisteredProperty(list,'scale(2)','scale(4)',2)).toBe('scale(6)');
  expect(mix('<transform-function> | <transform-list>','scale(2)','scale(4) rotate(1deg)')).toBe('scale(4) rotate(1deg)');
});

test('a reference-dependent transform matrix remains live when substituted into a different box',()=>{
  const result=mix('<transform-list>','translateX(40%)','scale(3)');
  expect(result).toBe('mix(50%; translateX(40%); scale(3))');
  const transform=parseTransform(result,16);
  expect(resolveAffine(transform.affine,100,20)).toEqual({a:2,b:0,c:0,d:2,e:20,f:0});
  expect(resolveAffine(transform.affine,600,20).e).toBe(120);
  expect(parseTransform('mix(50%; translateX(40%);)',16)).toBeUndefined();
});

function scene(css,body='<div id=box><div id=child></div></div>'){
  const parsed=parseHTMLDocument(body),tasks=new Map();let clock=0,task=0;
  const animation=createCSSAnimations({now:()=>clock,invalidate(){},dispatch(){},
    setTimer:(fn,delay)=>{tasks.set(++task,{fn,delay});return task;},clearTimer:id=>tasks.delete(id)});
  const contexts=[];
  const engine=new StyleEngine({sampleStyle:(element,style,context)=>{contexts.push(context);return animation.sample(element,style,context);},
    hasCustomAnimation:animation.hasCustomAnimation,canRetainSample:animation.canRetainSample});
  const api={...parsed,engine,animation,contexts,box:parsed.document.getElementById('box'),
    update(next=css){css=next;const sheets=[css];animation.setSheets(sheets,{width:800,height:600});engine.compute(parsed.document,sheets,{width:800,height:600});},
    time(value){clock=value;api.update();},close(){animation.dispose();parsed.window.happyDOM.abort();}};
  api.update();return api;
}
const registration='@property --Size{syntax:"<length>";inherits:true;initial-value:0px}';

test('custom CSS animation updates var consumers, aliases and inherited descendants without changing declarations',()=>{
  const css=registration+'#box{--Alias:var(--Size);width:var(--Alias);animation:grow 1s -500ms linear paused both}#child{width:var(--Size)}@keyframes grow{from{--Size:20px}to{--Size:100px}}';
  const s=scene(css);
  try{
    expect(s.engine.customPropertiesOf(s.box).get('--Size')).toBe('60px');
    expect(s.engine.customPropertiesOf(s.box).get('--Alias')).toBe('60px');
    expect(s.engine.get(s.box).width).toBe(60);expect(s.engine.get(s.document.getElementById('child')).width).toBe(60);
    expect(s.box.style.getPropertyValue('--Size')).toBe('');
    s.update(registration+'#box{--Size:30px;width:var(--Size)}');
    expect(s.engine.customPropertiesOf(s.box).get('--Size')).toBe('30px');expect(s.engine.get(s.box).width).toBe(30);
  }finally{s.close();}
});

test('important custom values win, native animation endpoints use the animated variable style',()=>{
  const s=scene(registration+'#box{--Size:20px;width:var(--Size);animation:grow 1s -500ms linear paused both}@keyframes grow{from{--Size:20px}to{--Size:100px;width:200px}}');
  try{
    expect(s.engine.get(s.box).width).toBe(130);
    s.box.style.setProperty('--Size','40px','important');s.update();
    expect(s.engine.customPropertiesOf(s.box).get('--Size')).toBe('40px');expect(s.engine.get(s.box).width).toBe(120);
    s.box.style.removeProperty('--Size');
    s.update(registration+'#box{--Size:20px;width:var(--Size);animation:grow 1s -500ms linear paused both}@keyframes grow{from{--Size:999px!important}to{--Size:100px}}');
    expect(s.engine.customPropertiesOf(s.box).get('--Size')).toBe('60px');
    s.update(registration+'#box{--Size:20px;width:var(--Size);animation:grow 1s -500ms linear paused both,upper 1s -500ms linear paused both}@keyframes grow{from{--Size:20px}to{--Size:100px}}@keyframes upper{to{--Size:200px}}');
    expect(s.engine.customPropertiesOf(s.box).get('--Size')).toBe('130px');
  }finally{s.close();}
});

test('current registration and inherited keyframe values are consulted again after stylesheet or parent changes',()=>{
  const frames='#box{animation:grow 1s -500ms linear paused both}@keyframes grow{from{--Size:inherit}to{--Size:100px}}';
  const s=scene(registration+frames,'<div id=parent style="--Size:20px"><div id=box></div></div>');
  try{
    expect(s.engine.customPropertiesOf(s.box).get('--Size')).toBe('60px');
    s.document.getElementById('parent').style.setProperty('--Size','40px');s.update();
    expect(s.engine.customPropertiesOf(s.box).get('--Size')).toBe('70px');
    const colors='#box{animation:grow 1s -500ms linear paused both}@keyframes grow{from{--Size:rgb(100,100,100)}to{--Size:rgb(200,200,200)}}';
    s.update(registration+colors);expect(s.engine.customPropertiesOf(s.box).get('--Size')).toBe('40px');
    s.update('@property --Size{syntax:"<color>";inherits:false;initial-value:black}'+colors);
    expect(s.engine.customPropertiesOf(s.box).get('--Size')).toBe('rgb(150, 150, 150)');
  }finally{s.close();}
});

test('unregistered custom animations stay discrete and ordinary animations allocate no custom context',()=>{
  const s=scene('#box{--Token:10px;width:var(--Token);animation:grow 1s linear both}@keyframes grow{from{--Token:10px}to{--Token:90px}}');
  try{
    s.time(490);expect(s.engine.get(s.box).width).toBe(10);
    s.time(500);expect(s.engine.get(s.box).width).toBe(90);
    s.contexts.length=0;s.update('#box{animation:ordinary 1s linear both}@keyframes ordinary{from{width:10px}to{width:90px}}');
    expect(s.contexts.every(value=>value===null)).toBe(true);
  }finally{s.close();}
});


test('script endpoints keep the lower CSS animation result alongside custom tracks',()=>{
  const s=scene(registration+'#box{width:20px;animation:lower 1s -500ms linear paused both}@keyframes lower{to{width:100px}}');
  try{
    const effect=s.animation.animate(s.box,[{'--Size':'0px'},{width:'200px','--Size':'10px'}],{duration:1000,fill:'both'},{},()=>{});
    effect.pause();effect.currentTime=500;s.update();
    expect(s.engine.customPropertiesOf(s.box).get('--Size')).toBe('5px');
    expect(s.engine.get(s.box).width).toBe(130);
    effect.cancel();s.update();
    expect(s.engine.get(s.box).width).toBe(60);
  }finally{s.close();}
});
