import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
import {parseCSSOMRules} from '../lib/renderer/stylesheet-parser.js';
import {parsePartSelector,serializeIdentifierPseudos,exposedParts} from '../lib/style/shadow-parts.js';
import {compileShadowSelector,shadowSelectorDependencies} from '../lib/style/shadow-selectors.js';
import {RendererHost} from '../lib/renderer/host.js';

function fixture() {
  const {document,window}=parseHTMLDocument('<div id=outer></div><div id=other></div><span part="target">outside</span>');
  const outer=document.getElementById('outer'),root=outer.attachShadow({mode:'closed'});
  root.innerHTML='<div id=middle exportparts="target:alias, target:second"><span part="target">light</span></div><span id=direct part="target other" style="color:red">direct</span>';
  const middle=root.getElementById('middle'),inner=middle.attachShadow({mode:'closed'});
  inner.innerHTML='<span id=leaf part="target">inner</span>';
  const other=document.getElementById('other').attachShadow({mode:'open'});other.innerHTML='<span part="target">other</span>';
  const leaf=inner.getElementById('leaf'),direct=root.getElementById('direct');
  const scopes=new Map([[root,[]],[inner,[]],[other,[]]]),engine=new StyleEngine();
  return {document,window,outer,root,middle,inner,leaf,direct,other,scopes,engine,
    compute:sheets=>engine.compute(document,sheets,{},null,null,scopes),close:()=>window.happyDOM.close()};
}

test('part declarations resolve attribute functions on each exposing host, including nested exports',()=>{
  const f=fixture();try{
    f.outer.setAttribute('data-size','17px');
    f.other.host.setAttribute('data-size','41px');
    f.leaf.setAttribute('data-size','1px');
    const sheets=['div::part(target),div::part(alias){--len:attr(data-size type(<length>));width:var(--len);height:attr(data-size type(<length>))}'];
    f.compute(sheets);
    expect(f.engine.get(f.leaf).width).toBe(17);
    expect(f.engine.get(f.direct).height).toBe(17);
    expect(f.engine.get(f.other.firstElementChild).width).toBe(41);
    f.outer.setAttribute('data-size','23px');
    f.engine.compute(f.document,sheets,{},new Set([f.outer]),null,f.scopes);
    expect(f.engine.get(f.leaf).height).toBe(23);
    expect(f.engine.get(f.direct).width).toBe(23);
    expect(f.engine.get(f.other.firstElementChild).height).toBe(41);
  }finally{f.close()}
});

test('part syntax validates names and hidden-tree boundaries and serializes identifier escapes',()=>{
  const f=fixture();try{
    for(const selector of ['::part(target)','*::part(target other):state(on)','div > ::part(target)::before',String.raw`#outer::p\61rt(\74 arget)`])
      expect(f.document.querySelector(selector)).toBeNull();
    for(const selector of ['::part()','::part(1)','::part(a,b)',':part(a)','::part(a)::part(b)','::part(a) span','::part(a).x','::part(a):first-child','::part(a):not(:first-child)',':not(::part(a))',':has(::part(a))','::part(a):not(::before)'])
      expect(()=>f.document.querySelector(selector)).toThrow();
    expect(f.document.querySelector(':is(::part(a))')).toBeNull();
    expect(parsePartSelector('[data-text="::part(x)"]')).toBeUndefined();
    expect(parsePartSelector('::part(target):is(:first-child,:hover)').suffix).toBe(':is(:hover)');
    expect(parsePartSelector('::part(target):where(.hidden)').suffix).toBe(':where(:not(*))');
    for (const fn of ['is','where']) {
      const author = `[foo='bar']`;
      expect(serializeIdentifierPseudos(`::part(target):${fn}(${author})`)).toBe(`::part(target):${fn}(${author})`);
      expect(serializeIdentifierPseudos(`:${fn}(${author})`)).toBe(`:${fn}([foo="bar"])`);
    }
    expect(parsePartSelector('::part(target)'+':not('.repeat(140)+':hover'+')'.repeat(140))).toBeNull();
    expect(shadowSelectorDependencies(f.outer,compileShadowSelector(f.outer,'::part(target):lang(en)')).outside).toBeTrue();
    expect(shadowSelectorDependencies(f.outer,compileShadowSelector(f.outer,'::part(target):defined')).defined).toBeTrue();
    expect(serializeIdentifierPseudos(String.raw`::part(  -foo  bar\    )`)).toBe(String.raw`::part(-foo bar\ )`);
    const rules=parseCSSOMRules(f.window,String.raw`#outer::part(target):state(on){opacity:.5}:state( \(escaped\ state  ) {}`,{});
    expect(rules).toHaveLength(2);expect(rules[0].cssText).toBe('#outer::part(target):state(on) { opacity: 0.5; }');
    expect(rules[1].selectorText).toBe(String.raw`:state(\(escaped\ state)`);
  }finally{f.close();}
});

test('part rules select only exposed elements and exportparts aliases cross named boundaries',()=>{
  const f=fixture();try{
    const styles=f.compute(['span{color:red} #outer::part(target other){color:green} #outer::part(alias){color:blue} #outer::part(second){background-color:yellow}']);
    expect(styles.get(f.direct).color).toBe('rgba(0, 128, 0, 1)');
    expect(styles.get(f.leaf).color).toBe('rgba(0, 0, 255, 1)');
    expect(styles.get(f.leaf).backgroundColor).toBe('rgba(255, 255, 0, 1)');
    expect(styles.get(f.other.firstChild).color).not.toBe('rgba(0, 128, 0, 1)');
    expect(styles.get(f.document.querySelector('span')).color).toBe('rgba(255, 0, 0, 1)');
    expect([...exposedParts(f.leaf)].map(value=>[value.host.id,[...value.names]])).toEqual([['middle',['target']],['outer',['alias','second']]]);
    f.middle.setAttribute('exportparts','broken:,target:renamed, target:a:b');
    f.compute(['#outer::part(alias){color:blue}#outer::part(renamed){color:green}']);
    expect(styles.get(f.leaf).color).toBe('rgba(0, 128, 0, 1)');
    f.middle.removeAttribute('exportparts');f.compute(['#outer::part(target){color:blue}']);
    expect(styles.get(f.leaf).color).not.toBe('rgba(0, 0, 255, 1)');
  }finally{f.close();}
});

test('part cascade respects encapsulation, important, inline and same-scope specificity',()=>{
  const f=fixture();try{
    f.scopes.set(f.root,['span{color:red!important}#middle::part(target){color:red}']);
    f.scopes.set(f.inner,['span{color:purple}']);
    f.direct.style.color='red';
    let styles=f.compute(['#outer::part(target){color:blue!important}#outer::part(alias){color:green}']);
    expect(styles.get(f.direct).color).toBe('rgba(255, 0, 0, 1)'); // inner important
    expect(styles.get(f.leaf).color).toBe('rgba(0, 128, 0, 1)'); // outer normal
    f.leaf.style.color='red';f.compute(['#outer::part(alias){color:green}']);
    expect(styles.get(f.leaf).color).toBe('rgba(0, 128, 0, 1)'); // outer normal beats inner inline
    f.leaf.style.setProperty('color','purple','important');f.compute(['#outer::part(alias){color:green!important}']);
    expect(styles.get(f.leaf).color).toBe('rgba(128, 0, 128, 1)');
    f.direct.removeAttribute('style');
    f.scopes.set(f.root,['span[part]{color:red}:host::part(target){color:lime;background-color:red}span[part]{background-color:green}']);
    f.compute([]);
    expect(styles.get(f.direct).color).toBe('rgba(0, 255, 0, 1)');
    expect(styles.get(f.direct).backgroundColor).toBe('rgba(0, 128, 0, 1)');
  }finally{f.close();}
});

test('part pseudo-elements and added sheets participate without leaking hidden selector details',()=>{
  const f=fixture();try{
    let sheets=['#outer::part(target):is(:first-child,.hidden){color:red} #outer::part(target)::before{content:"BEFORE";color:blue}'];
    f.direct.removeAttribute('style');
    const styles=f.compute(sheets);
    expect(styles.get(f.direct).color).not.toBe('rgba(255, 0, 0, 1)');
    expect(styles.getPseudo(f.direct,'before')?.color).toBe('rgba(0, 0, 255, 1)');
    sheets=[...sheets,'#outer::part(target){color:green}'];
    styles.compute(f.document,sheets,{},new Set(),new Set(),f.scopes,{reuseUnchangedShadowScopes:true});
    expect(styles.get(f.direct).color).toBe('rgba(0, 128, 0, 1)');
    f.scopes.set(f.inner,[':host::part(target){background-color:yellow}']);
    f.scopes.set(f.root,[':host::part(target){color:red}']);
    f.compute([]);
    expect(styles.get(f.leaf).backgroundColor).toBe('rgba(255, 255, 0, 1)');
    expect(styles.get(f.leaf).color).not.toBe('rgba(255, 0, 0, 1)');
  }finally{f.close();}
});

test('live part, exportparts and custom states restyle exposed nodes and retain shadow isolation',async()=>{
  const host=new RendererHost({timeout:20000});try{
    await host.call('loadDocument',{url:'https://part.test/',source:`<style>#host::part(inner){opacity:0}#host::part(inner):state(on){opacity:.5}#host:state(outer)::part(inner){opacity:.25}.flag #host::part(inner){opacity:.7}.flag + #host::part(inner){opacity:.8}</style><main id=owner><div id=gate></div><x-part id=host></x-part></main><script>customElements.define('x-part',class extends HTMLElement{constructor(){super();this.states=this.attachInternals().states}});globalThis.h=document.getElementById('host');globalThis.r=h.attachShadow({mode:'closed'});r.innerHTML='<x-part part=inner></x-part>';globalThis.p=r.firstChild;</script>`});
    await host.call('whenLoaded');
    const read=()=>host.call('evaluate','getComputedStyle(p).opacity');
    expect(await read()).toBe('0');
    await host.call('evaluate',"document.getElementById('owner').className='flag'");expect(await read()).toBe('0.7');
    await host.call('evaluate',"document.getElementById('owner').className='';document.getElementById('gate').className='flag'");expect(await read()).toBe('0.8');
    await host.call('evaluate',"document.getElementById('gate').className='';p.states.add('on')");expect(await read()).toBe('0.5');
    await host.call('evaluate',"p.states.clear();h.states.add('outer')");expect(await read()).toBe('0.25');
    await host.call('evaluate',"p.removeAttribute('part')");expect(await read()).toBe('1');
    await host.call('evaluate',"p.setAttribute('part','inner')");expect(await read()).toBe('0.25');
    await host.call('evaluate',"h.states.clear();r.innerHTML='<div exportparts=target:inner></div>';globalThis.m=r.firstChild;globalThis.s=m.attachShadow({mode:'closed'});s.innerHTML='<x-part part=target></x-part>';globalThis.p=s.firstChild;");
    expect(await read()).toBe('0');await host.call('evaluate',"p.states.add('on')");expect(await read()).toBe('0.5');
    await host.call('evaluate',"m.removeAttribute('exportparts')");expect(await read()).toBe('1');
    await host.call('evaluate',"m.setAttribute('exportparts','target:inner')");expect(await read()).toBe('0.5');
  }finally{await host.close();}
},30000);
