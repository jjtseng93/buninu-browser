import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
import {ensurePropertyRegistry} from '../lib/style/property-registry.js';
for(const source of ['css','js'])test(`${source} registrations retain unchanged initial values after URL changes`,()=>{
 const f=parseHTMLDocument('<base href="https://example.test/a/"><div id="target">target</div><aside>stable</aside>');
 try {
 const sheets=['div{color:var(--tone)}'];
 if(source==='css')sheets.unshift('@property --tone{syntax:"<color>";inherits:true;initial-value:red}');
 else ensurePropertyRegistry(f.document).register({name:'--tone',syntax:'<color>',inherits:true,initialValue:'red'});
 const engine=new StyleEngine().compute(f.document,sheets);const stable=engine.get(f.document.querySelector('aside'));
 f.document.querySelector('base').href='https://example.test/b/';
 const target=f.document.getElementById('target');target.style.color='blue';
 engine.compute(f.document,sheets,{},new Set(),new Set([target]));
 expect(engine.incremental).toBe(true);expect(engine.restyled).toBe(1);expect(engine.get(f.document.querySelector('aside'))).toBe(stable);
 const fresh=new StyleEngine().compute(f.document,sheets);
 for(const el of f.document.querySelectorAll('*'))expect(engine.get(el)).toEqual(fresh.get(el));
 }finally{f.window.happyDOM.abort();}
});
test('relative URL initial values still invalidate after a base URL change',()=>{
 const f=parseHTMLDocument('<base href="https://example.test/a/"><div>target</div>');
 try {
 const sheets=['@property --image{syntax:"<image>";inherits:true;initial-value:url(icon.png)}div{background-image:var(--image)}'];
 const engine=new StyleEngine().compute(f.document,sheets);const before=engine.get(f.document.querySelector('div')).backgroundImage;
 f.document.querySelector('base').href='https://example.test/b/';engine.compute(f.document,sheets,{},new Set(),new Set());
 expect(engine.incremental).toBe(false);const fresh=new StyleEngine().compute(f.document,sheets);
 expect(engine.get(f.document.querySelector('div')).backgroundImage).not.toEqual(before);
 for(const el of f.document.querySelectorAll('*'))expect(engine.get(el)).toEqual(fresh.get(el));
 }finally{f.window.happyDOM.abort();}
});
for(const type of ['url','image'])test(`a relative <${type}> declaration depends on the base even with a fixed initial`,()=>{
 const f=parseHTMLDocument('<base href="https://example.test/a/"><div>target</div>');
 try {
 const sheets=[`@property --icon{syntax:"<${type}>";inherits:false;initial-value:url(https://example.test/default.png)}
   div{--icon:url(icon.png)}`];
 const target=f.document.querySelector('div');
 const engine=new StyleEngine().compute(f.document,sheets);
 expect(engine.customPropertiesOf(target).get('--icon')).toBe('url("https://example.test/a/icon.png")');
 f.document.querySelector('base').href='https://example.test/b/';
 engine.compute(f.document,sheets,{},new Set(),new Set());
 expect(engine.customPropertiesOf(target).get('--icon')).toBe('url("https://example.test/b/icon.png")');
 }finally{f.window.happyDOM.abort();}
});
test('viewport-relative initials and later registrations still refresh computed values',()=>{
 const f=parseHTMLDocument('<div>target</div>');
 try {
 const registry=ensurePropertyRegistry(f.document);
 registry.register({name:'--width',syntax:'<length>',inherits:true,initialValue:'10vw'});
 const sheets=['div{width:var(--width);color:var(--tone,red)}'];
 const engine=new StyleEngine().compute(f.document,sheets,{width:400,height:300});
 expect(engine.get(f.document.querySelector('div')).width).toBe(40);
 engine.compute(f.document,sheets,{width:800,height:300},new Set(),new Set());
 expect(engine.get(f.document.querySelector('div')).width).toBe(80);
 registry.register({name:'--tone',syntax:'<color>',inherits:true,initialValue:'blue'});
 engine.compute(f.document,sheets,{width:800,height:300},new Set(),new Set());expect(engine.incremental).toBe(false);
 const fresh=new StyleEngine().compute(f.document,sheets,{width:800,height:300});
 for(const el of f.document.querySelectorAll('*'))expect(engine.get(el)).toEqual(fresh.get(el));
 }finally{f.window.happyDOM.abort();}
});
