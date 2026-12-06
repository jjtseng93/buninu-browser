import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
test('custom-only generic boxes share ordinary style while descendants retain distinct variables',()=>{
 const f=parseHTMLDocument('<div id=a><span>A</span></div><div id=b><span>B</span></div>');
 try {
 const sheets=['#a{--tone:red}#b{--tone:blue}span{color:var(--tone)}div::before{content:"X";color:var(--tone)}'];
 const engine=new StyleEngine().compute(f.document,sheets);const a=f.document.getElementById('a'),b=f.document.getElementById('b');
 expect(engine.get(a)).toBe(engine.get(b));
 expect(engine.getPseudo(a,'before').color).toBe('rgba(255, 0, 0, 1)');expect(engine.getPseudo(b,'before').color).toBe('rgba(0, 0, 255, 1)');
 expect(engine.get(a.firstElementChild).color).toBe('rgba(255, 0, 0, 1)');expect(engine.get(b.firstElementChild).color).toBe('rgba(0, 0, 255, 1)');
 a.style.setProperty('--tone','green');engine.compute(f.document,sheets,{},new Set([a]),new Set());
 expect(engine.get(a.firstElementChild).color).toBe('rgba(0, 128, 0, 1)');
 const full=new StyleEngine().compute(f.document,sheets);for(const el of f.document.querySelectorAll('*'))expect(engine.get(el)).toEqual(full.get(el));
 }finally{f.window.happyDOM.abort();}
});
test('ordinary declarations, hidden and direction remain distinct from custom-only boxes',()=>{
 const f=parseHTMLDocument('<div id=a></div><div id=b hidden></div><div id=c dir=rtl></div><div id=d></div>');
 try {const e=new StyleEngine().compute(f.document,['div{--x:red}#d{color:var(--x)}']);const get=id=>e.get(f.document.getElementById(id));expect(get('b').display).toBe('none');expect(get('c').direction).toBe('rtl');expect(get('d').color).toBe('rgba(255, 0, 0, 1)');expect(get('a')).not.toBe(get('d'));}finally{f.window.happyDOM.abort();}
});

test('registered non-inherited variables and pseudo styles remain per element',()=>{
 const f=parseHTMLDocument('<div id=a><span>A</span></div><div id=b><span>B</span></div>');
 try {
 const sheets=['@property --tone { syntax:"<color>"; inherits:false; initial-value:blue } #a{--tone:red} #b{--tone:green} span{color:var(--tone)} div::before{content:"X";color:var(--tone)}'];
 const e=new StyleEngine().compute(f.document,sheets),a=f.document.getElementById('a'),b=f.document.getElementById('b');
 expect(e.get(a)).toBe(e.get(b));
 expect(e.get(a.firstElementChild).color).toBe('rgba(0, 0, 255, 1)');
 expect(e.getPseudo(a,'before').color).toBe('rgba(0, 0, 255, 1)');
 expect(e.customPropertiesOf(a).get('--tone')).not.toBe(e.customPropertiesOf(b).get('--tone'));
 a.style.color='red';e.compute(f.document,sheets,{},new Set([a]),new Set());expect(e.get(a)).not.toBe(e.get(b));
 a.style.removeProperty('color');e.compute(f.document,sheets,{},new Set([a]),new Set());
 const full=new StyleEngine().compute(f.document,sheets);
 for(const el of f.document.querySelectorAll('*')){expect(e.get(el)).toEqual(full.get(el));expect(e.customPropertiesOf(el)).toEqual(full.customPropertiesOf(el));expect(e.getPseudo(el,'before')).toEqual(full.getPseudo(el,'before'));}
 }finally{f.window.happyDOM.abort();}
});

test('a box-sizing reset shares generic styles without sharing variable-dependent sizing', () => {
  const page = parseHTMLDocument('<main><div></div><div></div><div></div><div></div></main>');
  try {
    const nodes = Array.from(page.document.querySelectorAll('div'));
    const sheets = ['*{box-sizing:border-box} div:last-child{box-sizing:var(--sizing)}'];
    nodes[2].style.boxSizing = 'content-box';
    nodes[3].style.setProperty('--sizing', 'content-box');
    const engine = new StyleEngine().compute(page.document, sheets);
    expect(engine.get(nodes[0])).toBe(engine.get(nodes[1]));
    expect(nodes.map(node => engine.get(node).boxSizing)).toEqual(['border-box','border-box','content-box','content-box']);
    nodes[3].style.setProperty('--sizing', 'border-box');
    engine.compute(page.document, sheets, {}, new Set([nodes[3]]), new Set());
    expect(engine.get(nodes[3]).boxSizing).toBe('border-box');
  } finally { page.window.happyDOM.abort(); }
});
