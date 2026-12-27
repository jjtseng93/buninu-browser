import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {animationShorthand} from '../lib/style/animation-values.js';
function fixture(frames){let time=0,id=0;const engine=createCSSAnimations({now:()=>time,invalidate(){},dispatch(){},setTimer(){return ++id},clearTimer(){}}),target={isConnected:true},a={};
 const style={display:'block',fontSize:20,opacity:1,margin:Object.freeze([10,20,30,40]),padding:Object.freeze([1,2,3,4]),inset:Object.freeze([0,0,0,0])};
 if(frames){engine.animate(target,frames,{duration:1000,fill:'both'},a,()=>{});a.pause()}
 return {engine,style,a,target,time:v=>time=v,sample(t=500,s=style){if(frames)a.currentTime=t;return engine.sample(target,s)},close:()=>engine.dispose()};}
test('all physical margin and padding sides interpolate without mutating the base',()=>{
 const f=fixture({marginTop:['-20px','20px'],marginRight:['10px','30px'],marginBottom:['0px','100px'],marginLeft:['100px','200px'],paddingTop:['0px','20px'],paddingRight:['10px','30px'],paddingBottom:['20px','40px'],paddingLeft:['30px','50px']});try{
 const s=f.sample();expect(s.margin).toEqual([0,20,50,150]);expect(s.padding).toEqual([10,20,30,40]);expect(f.style.margin).toEqual([10,20,30,40]);expect(f.style.padding).toEqual([1,2,3,4]);
 }finally{f.close()}
});
test('box shorthands expand once and explicit longhands override their own side',()=>{
 const f=fixture({margin:['0px 10px','100px 30px'],marginLeft:['40px','80px'],padding:['0px','20px 40px 60px 80px'],inset:['0px','20px']});try{
 const s=f.sample();expect(s.margin).toEqual([50,20,50,60]);expect(s.padding).toEqual([10,20,30,40]);expect(s.inset).toEqual([10,10,10,10]);
 }finally{f.close()}
});
test('box lengths retain symbolic percentage math and follow live font changes',()=>{
 const f=fixture({marginLeft:['1em','3em'],marginTop:['10%','calc(30% + 20px)'],paddingLeft:['10%','30%']});try{
 expect(f.sample().margin[3]).toBe(40);expect(f.sample(500,{...f.style,fontSize:30}).margin[3]).toBe(60);
 expect(f.sample().margin[0]).toEqual({unit:'math',kind:'calc',px:10,percent:20});expect(f.sample().padding[3]).toEqual({unit:'%',value:20});
 }finally{f.close()}
});
test('auto stays discrete, absent endpoints use current underlying values and initial is zero',()=>{
 const f=fixture({marginLeft:['auto','100px'],marginTop:['initial','100px'],paddingTop:['unset','20px'],paddingLeft:['20px']});try{
 expect(f.sample(499).margin[3]).toBe('auto');expect(f.sample().margin).toEqual([50,20,30,100]);expect(f.sample().padding).toEqual([10,2,3,12]);
 expect(f.sample(500,{...f.style,padding:[0,0,0,40]}).padding[3]).toBe(30);
 }finally{f.close()}
});
test('CSS keyframes use the same box tracks and replacement refreshes cached stops',()=>{
 const f=fixture(null);try{
 const s={...f.style,cssAnimations:animationShorthand('box 1s linear both')};f.engine.setSheets(['@keyframes box{from{margin:0px;padding:10px}to{margin:100px;padding:30px}}'],{});f.sample(0,s);f.time(500);expect(f.sample(500,s).margin).toEqual([50,50,50,50]);expect(f.sample(500,s).padding).toEqual([20,20,20,20]);
 f.engine.setSheets(['@keyframes box{from{margin-left:100px}to{margin-left:300px}}'],{});expect(f.sample(500,s).margin).toEqual([10,20,30,200]);
 }finally{f.close()}
});
test('padding clamps eased overshoot while margins retain signed results',()=>{
 const f=fixture([{offset:0,paddingLeft:'0px',paddingTop:'0%',paddingRight:'0px',marginLeft:'0px',easing:'cubic-bezier(0, -1, 1, -1)'},{offset:1,paddingLeft:'20px',paddingTop:'20%',paddingRight:'calc(20px + 20%)',marginLeft:'20px'}]);try{
 const s=f.sample();expect(s.padding[3]).toBe(0);expect(s.padding[0]).toEqual({unit:'%',value:0});expect(s.margin[3]).toBeLessThan(0);
 expect(s.padding[1].nonNegative).toBe(true);expect(s.padding[1].px).toBeLessThan(0);expect(s.padding[1].percent).toBeLessThan(0);
 }finally{f.close()}
});

test('logical tracks use the current direction and inherited values at sampling time',()=>{
 const f=fixture({marginInlineStart:['inherit','20px'],paddingBlock:['1em','2em']});
 try{
   const parent={margin:[10,50,20,40]};
   f.a.currentTime=500;
   const sample=direction=>f.engine.sample(f.target,{...f.style,direction},null,parent);
   expect(sample('rtl').margin).toEqual([10,35,30,40]);
   expect(sample('ltr').margin).toEqual([10,20,30,30]);
   expect(sample('ltr').padding).toEqual([30,2,30,4]);
   expect(parent.margin).toEqual([10,50,20,40]);
 }finally{f.close()}
});

test('mixed additive and replacing stops sample the current underlying box without compounding',()=>{
 const f=fixture([{marginLeft:'100px',paddingLeft:'20%',composite:'add'},{marginLeft:'200px',paddingLeft:'30%',composite:'replace'}]);
 try{
   const s=f.sample();
   expect(s.margin[3]).toBe(170);
   expect(s.padding[3]).toEqual({unit:'math',kind:'calc',px:2,percent:25,nonNegative:true});
   expect(f.sample(500,{...f.style,margin:[0,0,0,60]}).margin[3]).toBe(180);
   expect(s.margin[3]).toBe(170);
   expect(f.style.margin[3]).toBe(40);
 }finally{f.close()}
});

test('elliptical radii expand before sampling and keep their percentage basis at endpoints',()=>{
  const f=fixture({borderRadius:['10px 20px / 40px 30px','100% 60px / 80px 90px'],
    borderTopRightRadius:['15px','35px 55px']});
  try{
    const first=f.sample(0),mid=f.sample();
    expect(first.borderTopLeftRadius[0]).toMatchObject({kind:'calc',px:10,percent:0});
    expect(mid.borderTopLeftRadius[0]).toMatchObject({kind:'calc',px:5,percent:50});
    expect(mid.borderTopLeftRadius[1]).toBe(60);
    expect(mid.borderRadius).toBe(mid.borderTopLeftRadius[0]);
    expect(mid.borderTopRightRadius).toEqual([25,35]);
    expect(mid.borderBottomLeftRadius).toEqual([40,60]);
  }finally{f.close()}
});

test('border image quads interpolate whole typed side lists and add compatible bases',()=>{
  const f=fixture([
    {borderImageWidth:'10px auto 3 20%',borderImageSlice:'10 30% fill',borderImageOutset:'1 2px',composite:'add'},
    {borderImageWidth:'30px auto 7 40%',borderImageSlice:'40 50% fill',borderImageOutset:'5 6px',composite:'add'},
  ]);
  try{
    const s=f.sample(500,{...f.style,borderImageWidth:'2',borderImageSlice:'5 10% fill',borderImageOutset:'3 4px'});
    expect(s.borderImageWidth).toBe('20px auto 5 30%');
    expect(s.borderImageSlice).toBe('30 50% fill');
    expect(s.borderImageOutset).toBe('6 8px');
    const mixed=fixture({borderImageWidth:['10%','20px'],borderImageSlice:['60 fill','80']});
    try{
      expect(mixed.sample().borderImageWidth).toBe('calc(5% + 10px)');
      expect(mixed.sample(499).borderImageSlice).toBe('60 fill');
      expect(mixed.sample(500).borderImageSlice).toBe('80');
    }finally{mixed.close()}
  }finally{f.close()}
});
test('border-image keyframes expand without merging incompatible auto or number components',()=>{
  const f=fixture({borderImage:['url(a) 10 / 1 10px / 2','url(b) 40 / 2 auto / 6']});
  try{
    expect(f.sample(250).borderImageWidth).toBe('1 10px');
    expect(f.sample(500).borderImageWidth).toBe('2 auto');
    expect(f.sample().borderImageSlice).toBe('25');
    expect(f.sample().borderImageOutset).toBe('4');
  }finally{f.close()}
});
