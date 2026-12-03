import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {ensurePropertyRegistry} from '../lib/style/property-registry.js';
import {StyleEngine} from '../lib/style/computed-style.js';
test('invalid universal registered values remain invalid rather than inheriting or using initial',()=>{
 const {window,document}=parseHTMLDocument('<div id=p style="--inherited:parent"><div id=c style="--local:var(--missing);--inherited:var(--missing);--typed:var(--missing);--alias:var(--local, fallback)"></div></div>');
 try{
 const registry=ensurePropertyRegistry(document);
 for(const [name,syntax,inherits,initialValue] of [['--local','*',false,'circle'],['--inherited','*',true,'original'],['--typed','<length>',false,'12px']]) registry.register({name,syntax,inherits,initialValue});
 const engine=new StyleEngine();engine.compute(document);
 const c=document.getElementById('c'),values=engine.customPropertiesOf(c);
 expect(values.has('--local')).toBe(false);expect(values.has('--inherited')).toBe(false);
 expect(values.get('--typed')).toBe('12px');expect(values.get('--alias')).toBe('fallback');
 c.style.cssText='--local:initial;--inherited:inherit';engine.compute(document);
 expect(engine.customPropertiesOf(c).get('--local')).toBe('circle');expect(engine.customPropertiesOf(c).get('--inherited')).toBe('parent');
 }finally{window.happyDOM.close();}
});
test('universal cycle participants invalidate while dependents can use fallbacks',()=>{
 const {window,document}=parseHTMLDocument('<div id=c style="--a:var(--b, hello);--b:var(--a, world);--c:var(--b);--d:var(--c, safe)"></div>');
 try{
 const registry=ensurePropertyRegistry(document);
 registry.register({name:'--a',syntax:'*',inherits:false,initialValue:'circle'});
 registry.register({name:'--c',syntax:'*',inherits:false,initialValue:'square'});
 const engine=new StyleEngine();engine.compute(document);
 const values=engine.customPropertiesOf(document.getElementById('c'));
 expect(values.has('--a')).toBe(false);expect(values.has('--b')).toBe(false);expect(values.has('--c')).toBe(false);expect(values.get('--d')).toBe('safe');
 }finally{window.happyDOM.close();}
});
