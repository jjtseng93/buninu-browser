import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
const property='@property --tone{syntax:"<color>";inherits:true;initial-value:red}';
const base=property+'#target{color:var(--tone)}';
const viewport={width:800,height:600};
function fixture(){const f=parseHTMLDocument('<body><div id="target">target</div><aside id="stable">stable</aside></body>');return {...f,engine:new StyleEngine(),sheets:[base]};}
function compute(f){return f.engine.compute(f.document,f.sheets,viewport,new Set(),new Set());}
function compare(f){const full=new StyleEngine().compute(f.document,f.sheets,viewport);for(const el of f.document.querySelectorAll('*'))expect(f.engine.get(el)).toEqual(full.get(el));}
test('adding an ordinary stylesheet keeps unchanged registered definitions incremental',()=>{
 const f=fixture();try{compute(f);const stable=f.engine.get(f.document.getElementById('stable'));f.sheets.push('#target{--tone:blue}');compute(f);
 expect(f.engine.incremental).toBe(true);expect(f.engine.get(f.document.getElementById('stable'))).toBe(stable);compare(f);
 f.sheets.push('#missing{color:green}');compute(f);expect(f.engine.restyled).toBe(0);compare(f);
 }finally{f.window.happyDOM.abort();}
});
for(const mode of ['replace','remove','layer'])test(`registered definition ${mode} still invalidates style`,()=>{
 const f=fixture();try{compute(f);
 if(mode==='replace')f.sheets.push('@property --tone{syntax:"<color>";inherits:false;initial-value:blue}');
 else if(mode==='remove')f.sheets=['#target{color:var(--tone)}'];
 else f.sheets=['@layer first,second;@layer second{'+property+'}@layer first{@property --tone{syntax:"<color>";inherits:true;initial-value:blue}}#target{color:var(--tone)}'];
 compute(f);expect(f.engine.incremental).toBe(false);compare(f);
 }finally{f.window.happyDOM.abort();}
});
