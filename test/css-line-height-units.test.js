import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
import {ensurePropertyRegistry} from '../lib/style/property-registry.js';

function page(run,options={}) {
 const {window,document}=parseHTMLDocument('<!doctype html><html><body><div id="parent"><div id="target"><span id="child"></span></div></div></body></html>');
 const root=document.documentElement,parent=document.getElementById('parent'),target=document.getElementById('target'),child=document.getElementById('child');
 const engine=new StyleEngine({fontMetrics:style=>({height:style.fontSize*1.25}),...options});
 const read=(element=target)=>{engine.compute(document);return engine.get(element);};
 const set=(element,css)=>element.setAttribute('style',css);
 try {run({document,root,parent,target,child,engine,read,set});}finally{window.happyDOM.close();}
}

test('CSSOM setters retain and compute lh/rlh lengths, including font shorthands',()=>page(({root,parent,target,read})=>{
 root.style.cssText='font-size:20px;line-height:2';
 parent.style.cssText='font-size:10px;line-height:30px';
 for(const [unit,basis] of [['lh',30],['rlh',40]]) {
  target.style.cssText=`font-size:2${unit};line-height:1${unit};width:3${unit};padding-left:1${unit}`;
  expect(target.style.fontSize).toBe(`2${unit}`);expect(target.style.lineHeight).toBe(`1${unit}`);
  expect(target.style.paddingLeft).toBe(`1${unit}`);
  let s=read();expect(s.fontSize).toBe(2*basis);expect(s.lineHeight).toBe(basis);expect(s.width).toBe(3*basis);expect(s.padding[3]).toBe(basis);
  target.style.fontSize=`3${unit.toUpperCase()}`;target.style.lineHeight=`2${unit.toUpperCase()}`;
  expect(target.style.fontSize).toBe(`3${unit}`);expect(target.style.lineHeight).toBe(`2${unit}`);
  s=read();expect(s.fontSize).toBe(3*basis);expect(s.lineHeight).toBe(2*basis);
  target.style.font=`2${unit}/1${unit} serif`;
  s=read();expect(s.fontSize).toBe(2*basis);expect(s.lineHeight).toBe(basis);
 }
 for(const unit of ['lh','rlh']) {
  root.style.cssText=`font-size:142px;line-height:2${unit}`;
  expect(read(root).lineHeight).toBe(40);
  root.style.cssText=`font-size:2${unit};line-height:142px`;
  expect(read(root).fontSize).toBe(40);
 }
}));

test('lh uses final line-height regardless of declaration order or font shorthand priority',()=>page(({target,read,set})=>{
 for(const css of [
  'width:2lh;line-height:30px;font-size:10px',
  'font-size:10px;line-height:30px;width:2lh',
  'width:2lh;font:10px/3 serif',
  'width:2lh;font:10px/5 serif;line-height:30px',
  'width:2lh;line-height:50px;font:10px/3 serif',
  'width:2lh;line-height:30px !important;font:10px/5 serif',
  'width:2lh;font:10px/3 serif;line-height:invalid',
 ]) {set(target,css);const s=read();expect(s.width).toBe(60);expect(s.lineHeight).toBe(30);}
}));

test('font-size and line-height use parent lh while line-height em uses the current font',()=>page(({parent,target,read,set})=>{
 set(parent,'font-size:20px;line-height:30px');
 set(target,'font-size:2lh;line-height:calc(1lh + 1em);width:1lh');
 let s=read();expect(s.fontSize).toBe(60);expect(s.lineHeight).toBe(90);expect(s.width).toBe(90);
 set(target,'font-size:10px;line-height:min(2lh, calc(1lh + 1em));width:1lh');
 s=read();expect(s.lineHeight).toBe(40);expect(s.width).toBe(40);
 set(target,'font-size:2lh;line-height:calc(1lh + 50% + 1em);width:1lh');
 s=read();expect(s.lineHeight).toBe(120);expect(s.width).toBe(120);
 set(target,'font-size:20px;line-height:clamp(50%, calc(1lh + 10%), 200%);width:1lh');
 s=read();expect(s.lineHeight).toBe(32);expect(s.width).toBe(32);
}));

test('lh inherits unitless factors with the child font but fixed and percentage heights as lengths',()=>page(({parent,target,read,set})=>{
 for(const [line,expected] of [['2',20],['200%',40],['40px',40],['normal',12.5]]) {
  set(parent,`font-size:20px;line-height:${line}`);set(target,'font-size:10px;width:1lh');
  expect(read().width).toBe(expected);
 }
}));

test('root lh and rlh in font-size and line-height use initial metrics without previous-pass feedback',()=>page(({root,read,set})=>{
 for(const unit of ['lh','rlh'])for(const size of [1,2]) {
  set(root,`font-size:142px;line-height:${size}${unit};width:1lh;padding-left:1rlh`);
  for(let i=0;i<3;i++){const s=read(root);expect(s.lineHeight).toBe(20*size);expect(s.width).toBe(20*size);expect(s.padding[3]).toBe(20*size);}
  set(root,`font-size:${size}${unit};line-height:142px;width:1lh`);
  const s=read(root);expect(s.fontSize).toBe(20*size);expect(s.lineHeight).toBe(142);expect(s.width).toBe(142);
 }
}));

test('rlh uses the root rather than parent and updates through incremental root and child restyles',()=>page(({document,root,parent,target,child,engine,read,set})=>{
 set(root,'font-size:20px;line-height:2;padding-left:2rlh');set(parent,'font-size:10px;line-height:7');
 set(target,'font-size:1rlh;line-height:calc(1rlh + 1em);width:2rlh');set(child,'width:3rlh');
 let s=read();expect(s.fontSize).toBe(40);expect(s.lineHeight).toBe(80);expect(s.width).toBe(80);expect(engine.get(root).padding[3]).toBe(80);
 root.style.lineHeight='3';engine.compute(document,[],{},new Set(),new Set([root]));
 expect(engine.get(target).fontSize).toBe(60);expect(engine.get(target).width).toBe(120);expect(engine.get(child).width).toBe(180);
 target.style.width='4rlh';engine.compute(document,[],{},new Set([target]));expect(engine.get(target).width).toBe(240);
 root.style.fontSize='30px';engine.compute(document,[],{},new Set(),new Set([root]));expect(engine.get(target).width).toBe(360);
}));

test('root line-height changes reach insulated descendants, pseudos and deferred hidden queries',()=>page(({document,root,parent,target,engine,set})=>{
 set(root,'line-height:40px');set(parent,'font:10px/7px serif');set(target,'font:12px/9px serif;width:2rlh');
 const hidden=document.createElement('div'),inside=document.createElement('div');
 set(hidden,'display:none;font:14px/11px serif');set(inside,'width:3rlh');hidden.append(inside);document.body.append(hidden);
 const sheets=['#target::before{content:"";width:4rlh}'];
 engine.compute(document,sheets);expect(engine.get(target).width).toBe(80);expect(engine.getPseudo(target,'before').width).toBe(160);expect(engine.get(inside).width).toBe(120);
 root.style.lineHeight='70px';engine.compute(document,sheets,{},new Set(),new Set([root]));
 expect(engine.get(target).width).toBe(140);expect(engine.getPseudo(target,'before').width).toBe(280);expect(engine.get(inside).width).toBe(210);
},{deferHidden:true}));

test('normal lh requests final font metrics lazily and retains CSS normal',()=>{
 const measured=[];let scale=1.5;
 page(({document,parent,target,engine,read,set})=>{
  set(parent,'font-size:20px;line-height:31px');set(target,'font-size:12px;width:24px');read();expect(measured).toHaveLength(0);expect(engine.usesFontMetrics).toBeFalse();
  set(target,'width:2lh;font:12px "test font";font-weight:700');
  let s=read();expect(s.width).toBe(36);expect(s.lineHeight).toBeNull();expect(engine.usesFontMetrics).toBeTrue();
  expect(measured.at(-1)).toMatchObject({fontSize:12,fontWeight:700});
  const before={...measured.at(-1)};scale=2;engine.compute(document);expect(engine.get(target).width).toBe(48);expect(measured[0]).toEqual(before);
  set(target,'font-size:12px;line-height:17px;width:2lh');const count=measured.length;expect(read().width).toBe(34);expect(measured).toHaveLength(count);
 },{fontMetrics:style=>{measured.push(style);return {height:style.fontSize*scale};}});
});

test('normal lh reuses a font snapshot within a computation without retaining metrics across generations',()=>{
 let calls=0,scale=1.25;
 page(({target,read,set})=>{
  set(target,'font:20px serif;width:calc(1lh + 1lh);height:3lh;padding:1lh');
  let style=read();expect(style.width).toBe(50);expect(style.height).toBe(75);expect(style.padding).toEqual([25,25,25,25]);expect(calls).toBe(1);
  scale=1.5;style=read();expect(style.width).toBe(60);expect(style.height).toBe(90);expect(calls).toBe(2);
 },{fontMetrics:style=>{calls++;return {height:style.fontSize*scale};}});
});

test('zero line-height is a valid lh basis',()=>page(({target,read,set})=>{
 for(const css of ['font-size:20px;line-height:0px;width:1lh','font-size:20px;line-height:0;width:1lh']) {
  set(target,css);expect(read().width).toBe(0);
 }
}));

function registered(run){page(context=>{
 const registry=ensurePropertyRegistry(context.document);
 registry.register({name:'--x',syntax:'<length>',inherits:false,initialValue:'3px'});
 registry.register({name:'--y',syntax:'<length>',inherits:false,initialValue:'5px'});
 context.set(context.parent,'font-size:20px;line-height:30px');
 run({...context,registry,custom:(element=context.target)=>context.engine.customPropertiesOf(element)});
});}

test('registered lh detects font-size and line-height cycles even with fallback or a fixed other property',()=>registered(({target,read,set,custom})=>{
 for(const property of ['font-size','line-height'])for(const value of ['var(--x)','var(--x,99px)','var(--missing,var(--x))']) {
  set(target,`--x:2lh;${property}:${value};${property==='font-size'?'line-height:40px':'font-size:10px'}`);
  const s=read();expect(s[property==='font-size'?'fontSize':'lineHeight']).toBe(property==='font-size'?20:30);expect(custom().get('--x')).toBe('3px');
 }
}));

test('registered lh cycles follow substituted aliases and preserve external fallback values',()=>registered(({target,read,set,custom})=>{
 const parts=['--raw:2lh','--x:var(--raw)','--alias:var(--x)','line-height:var(--alias)','--out:var(--alias,7px)','--ok:var(--x)'];
 for(const declarations of [parts,[...parts].reverse()]) {
  set(target,declarations.join(';'));expect(read().lineHeight).toBe(30);
  expect(custom().get('--x')).toBe('3px');expect(custom().has('--alias')).toBeFalse();expect(custom().get('--out')).toBe('7px');expect(custom().get('--ok')).toBe('3px');
 }
}));

test('root registered rlh cycles use both native dependencies but descendant rlh has no local cycle',()=>registered(({root,target,read,set,custom})=>{
 for(const property of ['font-size','line-height']) {
  set(root,`--x:2rlh;${property}:var(--x,99px)`);const s=read(root);
  expect(s[property==='font-size'?'fontSize':'lineHeight']).toBe(property==='font-size'?16:null);expect(custom(root).get('--x')).toBe('3px');
 }
 set(root,'font-size:20px;line-height:40px;--x:2rlh');expect(read(root).lineHeight).toBe(40);expect(custom(root).get('--x')).toBe('80px');
 set(target,'--x:2rlh;font-size:var(--x);line-height:var(--x)');const s=read();expect(s.fontSize).toBe(80);expect(s.lineHeight).toBe(80);expect(custom().get('--x')).toBe('80px');
}));

test('universal, inherited and unused fallback lh values do not create typed cycles',()=>registered(({registry,parent,target,read,set,custom})=>{
 registry.register({name:'--universal',syntax:'*',inherits:false});registry.register({name:'--inherited',syntax:'<length>',inherits:true,initialValue:'3px'});
 for(const name of ['--raw','--universal']) {set(target,`${name}:2lh;font-size:var(${name});line-height:var(${name})`);const s=read();expect(s.fontSize).toBe(60);expect(s.lineHeight).toBe(60);}
 set(parent,'font-size:20px;line-height:30px;--inherited:2lh');set(target,'font-size:var(--inherited);line-height:var(--inherited)');const s=read();expect(s.fontSize).toBe(60);expect(s.lineHeight).toBe(60);
 set(target,'--x:2lh;--known:40px;line-height:var(--known,var(--x))');expect(read().lineHeight).toBe(40);expect(custom().get('--x')).toBe('80px');
}));

test('registered lh resolves final normal font metrics and winning line-height shorthand',()=>registered(({target,read,set,custom})=>{
 for(const [css,expected] of [
  ['--x:2lh;font:12px serif',30],
  ['--x:2lh;font:12px/3 serif',72],
  ['--x:2lh;line-height:30px;font:12px/3 serif',72],
  ['--x:2lh;font:12px/3 serif;line-height:30px',60],
 ]) {set(target,css);read();expect(custom().get('--x')).toBe(`${expected}px`);}
 set(target,'--x:2lh;font:12px/var(--x) serif');expect(read().lineHeight).toBe(30);expect(custom().get('--x')).toBe('3px');
}));
