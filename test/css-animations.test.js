import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {extractAnimationKeyframes,StyleEngine} from '../lib/style/computed-style.js';
import {animationShorthand,animationProperty} from '../lib/style/animation-values.js';
import {transformLength} from '../lib/style/transform.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

function timeline(invalidate=()=>{}) {
 let time=0,next=0;const tasks=new Map(),events=[];
 const element={isConnected:true};
 const animation=createCSSAnimations({now:()=>time,invalidate,dispatch:(_e,type,detail)=>events.push({type,...detail}),
  setTimer:(fn,delay)=>{tasks.set(++next,{fn,at:time+delay});return next;},clearTimer:id=>tasks.delete(id)});
 animation.setSheets(['@keyframes grow {from{width:10px;opacity:0} to{width:110px;opacity:1}}'],{});
 const style={width:200,height:20,opacity:1,display:'block',cssAnimations:animationShorthand('grow 1s linear both')};
 return {animation,element,style,events,tasks,setTime:value=>time=value,
  flush:()=>{for(const [id,task] of [...tasks])if(task.at<=time){tasks.delete(id);task.fn();}}};
}

test('CSS keyframes use balanced blocks, media filtering and prefix aliases',()=>{
 const frames=extractAnimationKeyframes('@media (min-width:500px){@-webkit-keyframes move{from{width:10px}50%,to{width:20px}}} @media (max-width:400px){@keyframes absent{to{opacity:0}}}',{width:800});
 expect([...frames.keys()]).toEqual(['move']);expect(frames.get('move').map(f=>f.offset)).toEqual([0,.5,1]);
 expect(animationProperty('webkitAnimationDuration')).toBe('animation-duration');
 expect(animationProperty('-webkit-animation')).toBe('animation');expect(animationProperty('--MyVar')).toBe('--MyVar');
});

test('keyframe discovery skips unrelated blocks while preserving scoped definitions and cascade order', () => {
 const css = `a {content: "@keyframes quoted"} @layer empty { p {color:red} }
   @media (max-width:400px) { @keyframes hidden { to {opacity:0} } }
   @layer nested { @k/**/eyframes show { from {opacity:0} } }
   @unknown { @keyframes ignored { to {opacity:0} } }
   @-WEBKIT-KEYFRAMES show { 75% {opacity:1} }`;
 const frames = extractAnimationKeyframes(css, {width:800});
 expect([...frames.keys()]).toEqual(['show']);
 expect(frames.get('show').map(frame => frame.offset)).toEqual([.75]);
});

test('numeric animations interpolate without changing DOM declarations, and end once',()=>{
 const t=timeline();
 expect(t.animation.sample(t.element,t.style).width).toBe(10);t.flush();
 t.setTime(500);expect(t.animation.sample(t.element,t.style).width).toBe(60);
 expect(t.animation.sample(t.element,t.style).opacity).toBe(.5);expect(t.style.width).toBe(200);
 t.setTime(1000);expect(t.animation.sample(t.element,t.style).width).toBe(110);t.flush();
 t.setTime(2000);t.animation.sample(t.element,t.style);t.flush();
 expect(t.events.map(e=>[e.type,e.animationName,e.elapsedTime])).toEqual([['animationstart','grow',0],['animationend','grow',1]]);
 t.animation.dispose();expect(t.tasks.size).toBe(0);
});

test('delay, repeat, pause/resume, cancellation and missing definitions',()=>{
 const t=timeline();t.style.cssAnimations=animationShorthand('grow 1s 200ms linear 2');
 expect(t.animation.sample(t.element,t.style).width).toBe(200);t.flush();expect(t.events).toEqual([]);
 t.setTime(700);expect(t.animation.sample(t.element,t.style).width).toBe(60);t.flush();
 t.style.cssAnimations=[{...t.style.cssAnimations[0],playState:'paused'}];t.animation.sample(t.element,t.style);
 t.setTime(1700);expect(t.animation.sample(t.element,t.style).width).toBe(60);
 t.style.cssAnimations=[{...t.style.cssAnimations[0],playState:'running'}];t.animation.sample(t.element,t.style);
 t.setTime(2300);t.animation.sample(t.element,t.style);t.flush();
 expect(t.events.some(e=>e.type==='animationiteration')).toBe(true);
 t.animation.sample(t.element,{display:'block'});t.flush();expect(t.events.at(-1).type).toBe('animationcancel');
 t.animation.sample(t.element,{display:'block',cssAnimations:animationShorthand('missing 1s')});t.flush();
 expect(t.events.filter(e=>e.type==='animationstart')).toHaveLength(1);
 t.animation.dispose();expect(t.tasks.size).toBe(0);
});

test('one-step animations invalidate at keyframes, iteration and a fractional end',()=>{
 let ticks=0;
 const t=timeline(()=>ticks++);
 t.animation.setSheets(['@keyframes blink{from{opacity:0}40%{opacity:.4}to{opacity:1}}'],{});
 t.style.cssAnimations=animationShorthand('blink 1s 100ms steps(1) 1.25 both');
 const sample=()=>t.animation.sample(t.element,t.style).opacity;
 const advance=time=>{t.setTime(time);t.flush();};
 try {
  expect(sample()).toBe(0);
  advance(50);expect(ticks).toBe(0);
  advance(100);expect(ticks).toBe(1);expect(sample()).toBe(0);
  advance(400);expect(ticks).toBe(1);
  advance(500);expect(ticks).toBe(2);expect(sample()).toBe(.4);
  advance(1000);expect(ticks).toBe(2);
  advance(1100);expect(ticks).toBe(3);expect(sample()).toBe(0);
  advance(1350);expect(ticks).toBe(4);expect(sample()).toBe(0);t.flush();
  expect(t.events.map(e=>e.type)).toEqual(['animationstart','animationiteration','animationend']);
 } finally {t.animation.dispose();}
});

test('per-keyframe easing keeps a stepped animation on the continuous sampling path',()=>{
 let ticks=0;
 const t=timeline(()=>ticks++);
 t.animation.setSheets(['@keyframes mixed{from{opacity:0;animation-timing-function:linear}to{opacity:1}}'],{});
 t.style.cssAnimations=animationShorthand('mixed 1s steps(1) both');
 try {
  expect(t.animation.sample(t.element,t.style).opacity).toBe(0);
  t.setTime(250);t.flush();expect(ticks).toBe(1);
  expect(t.animation.sample(t.element,t.style).opacity).toBe(.25);
 } finally {t.animation.dispose();}
});

test('cascade retains shorthand and longhand timing with vendor aliases',()=>{
 const {document,window}=parseHTMLDocument('<div id=a style="animation-delay:2s; -webkit-animation:grow 1s linear; animation-duration:3s"></div>');
 try{const engine=new StyleEngine().compute(document);const style=engine.get(document.getElementById('a'));
 expect(style.cssAnimationLonghands).toMatchObject({delay:['0s'],duration:['3s'],name:['grow']});
 }finally{window.happyDOM.close();}
});

test('transform keyframes animate a drop and bounce with easing per segment',()=>{
 const t=timeline();
 t.animation.setSheets(['@keyframes drop{0%{transform:translateY(-300px);opacity:0}60%{transform:translateY(8px)}80%{transform:translateY(-4px)}100%{transform:translateY(0);opacity:1}}'],{});
 t.style.transform=null;t.style.cssAnimations=animationShorthand('drop 1s ease-in forwards');
 try{
  expect(t.animation.sample(t.element,t.style).transform.y).toBe(-300);
  t.setTime(600);expect(t.animation.sample(t.element,t.style).transform.y).toBe(8);
  t.setTime(700);const y=t.animation.sample(t.element,t.style).transform.y;
  expect(y).toBeLessThan(8);expect(y).toBeGreaterThan(2);
  t.setTime(800);expect(t.animation.sample(t.element,t.style).transform.y).toBe(-4);
  t.setTime(1000);expect(t.animation.sample(t.element,t.style).transform.y).toBe(0);
  expect(t.style.transform).toBeNull();
 }finally{t.animation.dispose()}
});

test('transform interpolation preserves percentage translations and underlying endpoints',()=>{
 const t=timeline();
 t.animation.setSheets(['@keyframes move{to{transform:translateX(100%) scale(2)}}'],{});
 t.style.transform=null;t.style.cssAnimations=animationShorthand('move 1s linear both');
 try{
  t.animation.sample(t.element,t.style);t.setTime(500);
  const value=t.animation.sample(t.element,t.style).transform;
  expect(value.scaleX).toBe(1.5);
  expect([0,20,100,200].map(width=>transformLength(value.x,width))).toEqual([0,10,50,100]);
  expect(value.x).toEqual({unit:'%',value:50});
  t.setTime(1000);const endpoint=t.animation.sample(t.element,t.style).transform.x;
  expect(endpoint).toEqual({unit:'%',value:100});
  expect([0,20,100,200].map(width=>transformLength(endpoint,width))).toEqual([0,20,100,200]);
 }finally{t.animation.dispose()}
});

test('animation names preserve keyword prefixes and disambiguate repeated keywords', () => {
  const [first, second, third] = animationShorthand('1s easeAway, 2s linear linear, 3s NORMAL Reverse');
  expect([first.name, first.timingFunction]).toEqual(['easeAway', 'ease']);
  expect([second.name, second.timingFunction]).toEqual(['linear', 'linear']);
  expect([third.name, third.direction]).toEqual(['Reverse', 'normal']);
});

test('inline animation serializes all eight components and rejects an invalid replacement', () => {
  const {document,window} = parseHTMLDocument('<div></div>');
  try {
    const style = document.querySelector('div').style;
    style.setProperty('animation','none');
    expect(style.cssText).toBe('animation: auto ease 0s 1 normal none running none;');
    style.animation = '-1s fade, spin 300ms infinite';
    const expected = 'auto ease -1s 1 normal none running fade, 300ms ease 0s infinite normal none running spin';
    expect(style.animation).toBe(expected);
    style.animation = 'two names';
    expect(style.animation).toBe(expected);
  } finally { window.happyDOM.close(); }
});

test('numeric transitions use live endpoints, preserve idle identity and retarget without a jump',()=>{
 const t=timeline();
 const style={display:'block',width:0,opacity:1,transitionDuration:'0s',transitionDelay:'0s'};
 const sample=s=>t.animation.sample(t.element,s);
 try{
   expect(sample(style)).toBe(style);
   const idle={...style,opacity:.5};
   expect(sample(idle)).toBe(idle);
   expect(t.tasks.size).toBe(0);
   const target={...idle,width:100,opacity:0,transitionDuration:'1s',transitionTimingFunction:'linear',transitionProperty:'width'};
   expect(sample(target).width).toBe(0);
   t.setTime(250);
   expect(sample(target).width).toBe(25);
   const next={...target,width:225};
   expect(sample(next).width).toBe(25);
   expect(sample(next).opacity).toBe(0);
   t.setTime(750);
   expect(sample(next).width).toBe(125);
   t.setTime(1300);
   expect(sample(next)).toBe(next);
   const reverse={...next,transitionProperty:'all',transitionDelay:'-500ms',width:25,opacity:1};
   expect(sample(reverse)).toMatchObject({width:125,opacity:.5});
   const cancel={...reverse,transitionProperty:'none'};
   expect(sample(cancel)).toBe(cancel);
 }finally{t.animation.dispose()}
});

test('line height keeps unitless interpolation separate from absolute distances',()=>{
 const t=timeline(),s={display:'block',fontSize:20,lineHeight:20,lineHeightFactor:1,
   transitionProperty:'line-height',transitionDuration:'1000ms',transitionDelay:'-500ms',transitionTimingFunction:'linear'};
 try{
   t.animation.sample(t.element,s);
   const next={...s,lineHeight:60,lineHeightFactor:3};
   expect(t.animation.sample(t.element,next)).toMatchObject({lineHeight:40,lineHeightFactor:2});
   const absolute={...next,lineHeight:30,lineHeightFactor:null};
   expect(t.animation.sample(t.element,absolute)).toBe(absolute);
 }finally{t.animation.dispose()}
});

test('object-position animates both axes from the initial center and retains mixed lengths',()=>{
 const t=timeline();
 t.animation.setSheets(['@keyframes grow {from{object-position:initial}to{object-position:10px bottom}}'],{});
 const style={...t.style,objectPosition:null};
 expect(t.animation.sample(t.element,style).objectPosition).toEqual([{unit:'%',value:50},{unit:'%',value:50}]);
 t.setTime(500);
 expect(t.animation.sample(t.element,style).objectPosition).toEqual([
   {unit:'math',kind:'calc',percent:25,px:5},{unit:'%',value:75},
 ]);
 expect(style.objectPosition).toBeNull();
});

test('inline animation expands lists and resets timeline ranges without resetting composition', () => {
  const {document,window} = parseHTMLDocument('<div></div>');
  try {
    const style = document.querySelector('div').style;
    style.setProperty('animation-composition','add');
    style.setProperty('animation-timeline','scroll()');
    style.setProperty('animation-range','10% 80%');
    style.animation = 'reverse fade, spin 300ms steps(4, end) 2';
    expect(style.getPropertyValue('animation-duration')).toBe('auto, 300ms');
    expect(style.getPropertyValue('animation-name')).toBe('fade, spin');
    expect(style.getPropertyValue('animation-timeline')).toBe('auto');
    expect(style.getPropertyValue('animation-range-start')).toBe('normal');
    expect(style.getPropertyValue('animation-range-end')).toBe('normal');
    expect(style.getPropertyValue('animation-composition')).toBe('add');
    expect(style.animation).not.toBe('');
    style.setProperty('animation-range-start','20%');
    expect(style.animation).toBe('');
    style.setProperty('animation','var(--motion)','important');
    expect(style.animation).toBe('var(--motion)');
    expect(style.getPropertyValue('animation-name')).toBe('');
    expect(style.getPropertyPriority('animation-name')).toBe('important');
    style.removeProperty('animation');
    expect(style.cssText).toBe('animation-composition: add;');
    style.cssText='animation-duration:4s !important;animation:2s test';
    expect(style.getPropertyValue('animation-duration')).toBe('4s');
    expect(style.animation).toBe('');
  } finally { window.happyDOM.close(); }
});
