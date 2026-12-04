import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {ensurePropertyRegistry} from '../lib/style/property-registry.js';
import {StyleEngine} from '../lib/style/computed-style.js';

function withPage(run){
 const {window,document}=parseHTMLDocument('<!doctype html><html><body><div id="parent" style="font-size:20px"><div id="target"></div></div></body></html>');
 const registry=ensurePropertyRegistry(document),engine=new StyleEngine();
 registry.register({name:'--x',syntax:'<length>',inherits:false,initialValue:'3px'});
 const target=document.getElementById('target'),parent=document.getElementById('parent');
 const read=(element=target)=>{engine.compute(document);return {style:engine.get(element),custom:engine.customPropertiesOf(element)};};
 try{run({document,registry,target,parent,read});}finally{window.happyDOM.close();}
}

test('registered font-relative cycles invalidate font-size and preserve registered initial values',()=>withPage(({target,read})=>{
 for(const unit of ['em','ex','ch'])for(const value of ['var(--x)','var(--x,42px)','var(--missing,var(--x))']){
  target.style.cssText=`--x:2${unit};font-size:${value}`;
  const {style,custom}=read();expect(style.fontSize).toBe(20);expect(custom.get('--x')).toBe('3px');
 }
}));

test('font cycles invalidate unregistered links without invalidating outside aliases or depending on order',()=>withPage(({target,read})=>{
 const parts=['--x:3em','--y:var(--x)','font-size:var(--y)','--zx:var(--x,5px)','--zy:var(--y,5px)'];
 for(const declarations of [parts,[...parts].reverse(),[parts[1],parts[4],parts[0],parts[3],parts[2]]]){
  target.style.cssText=declarations.join(';');
  const {style,custom}=read();expect(style.fontSize).toBe(20);expect(custom.get('--x')).toBe('3px');
  expect(custom.has('--y')).toBe(false);expect(custom.get('--zx')).toBe('3px');expect(custom.get('--zy')).toBe('5px');
 }
}));

test('font cycles follow units after substitution and the winning font shorthand',()=>withPage(({target,read})=>{
 for(const unit of ['em','ex','ch']){
  target.style.cssText=`--raw:2${unit};--x:var(--raw);font-size:var(--x,42px)`;
  const {style,custom}=read();expect(style.fontSize).toBe(20);expect(custom.get('--x')).toBe('3px');
 }
 target.setAttribute('style','--x:2em;font:var(--x,42px) serif');
 expect(read().style.fontSize).toBe(20);
 target.setAttribute('style','--x:2em;font:var(--x) serif;font-size:24px');
 expect(read().style.fontSize).toBe(24);expect(read().custom.get('--x')).toBe('48px');
 target.setAttribute('style','--x:2em;font-size:24px;font:var(--x) serif');
 expect(read().style.fontSize).toBe(20);
}));

test('root rem dependencies cycle only on the root and use the current computed root font otherwise',()=>withPage(({document,target,read})=>{
 const root=document.documentElement;
 for(const value of ['var(--x)','var(--x,42px)','var(--missing,var(--x))']){
  root.style.cssText=`--x:2rem;font-size:${value}`;
  const {style,custom}=read(root);expect(style.fontSize).toBe(16);expect(custom.get('--x')).toBe('3px');
 }
 root.style.cssText='font-size:24px;--x:2rem';
 expect(read(root).custom.get('--x')).toBe('48px');
 target.style.cssText='--x:2rem;font-size:var(--x)';
 expect(read().style.fontSize).toBe(48);expect(read().custom.get('--x')).toBe('48px');
}));

test('unregistered, universal, inherited, unused fallback and viewport values do not create font cycles',()=>withPage(({registry,target,parent,read})=>{
 registry.register({name:'--universal',syntax:'*',inherits:false,initialValue:'3px'});
 registry.register({name:'--inherited',syntax:'<length>',inherits:true,initialValue:'3px'});
 for(const name of ['--raw','--universal']){
  target.style.cssText=`${name}:2em;font-size:var(${name})`;expect(read().style.fontSize).toBe(40);
 }
 parent.style.cssText='font-size:20px;--inherited:2em';target.style.cssText='font-size:var(--inherited)';
 expect(read().style.fontSize).toBe(40);
 target.style.cssText='--x:2em;--known:24px;font-size:var(--known,var(--x))';
 expect(read().style.fontSize).toBe(24);expect(read().custom.get('--x')).toBe('48px');
 target.style.cssText='--x:10vw;font-size:var(--x)';
 const {style,custom}=read();expect(style.fontSize).toBe(parseFloat(custom.get('--x')));expect(style.fontSize).toBeGreaterThan(20);
 target.style.cssText='--x:2em;--unused:1em var(--unused);font-size:24px';
 expect(read().style.fontSize).toBe(24);expect(read().custom.get('--x')).toBe('48px');
}));

test('recomputing a former font cycle does not rewrite the author declaration or retain invalid state',()=>withPage(({target,read})=>{
 target.style.cssText='--x:2em;font-size:var(--x)';expect(read().style.fontSize).toBe(20);
 expect(target.style.fontSize).toBe('var(--x)');
 target.style.setProperty('--x','30px');expect(read().style.fontSize).toBe(30);
 target.style.setProperty('--x','2em');expect(read().style.fontSize).toBe(20);
 target.style.fontSize='24px';expect(read().custom.get('--x')).toBe('48px');
}));
