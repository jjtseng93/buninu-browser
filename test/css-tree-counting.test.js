import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';

test('tree counting is typed, per element, and invalidated for element siblings',async()=>{
  expect(supportsDeclaration('left','calc(2px * sibling-index())')).toBe(true);
  expect(supportsDeclaration('left','calc(2px * sibling-count(1))')).toBe(false);
  expect(supportsDeclaration('width','calc(2px + sibling-count())')).toBe(false);
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://count.test/',source:`<!doctype html>
      <style>
        main { --count:sibling-count() }
        main div {width:calc(12px * sibling-index());height:calc(10px * var(--count));
          z-index:sibling-index();counter-increment: foo calc(sibling-count());
          shape-outside:circle(at right calc(10% * sibling-index()) top 0%)}
        main div::before {content:'x';font-size:calc(3px * sibling-count())}
      </style>
      <main><span hidden></span>hello<!--comment--><div id=target></div><b></b></main>`});
    const run=code=>host.call('evaluate',code);
    await run(`window.read = () => {
      const s=getComputedStyle(target);
      return [target.offsetWidth,target.offsetHeight,s.zIndex,s.counterIncrement,s.shapeOutside,getComputedStyle(target,'::before').fontSize];
    };void 0`);
    expect(await run('read()')).toEqual([24,30,'2','foo 3','circle(at 80% 0%)','9px']);
    expect(await run('document.querySelector("span").remove(); read()')).toEqual([12,20,'1','foo 2','circle(at 90% 0%)','6px']);
    expect(await run('target.parentElement.append("text"); read()')).toEqual([12,20,'1','foo 2','circle(at 90% 0%)','6px']);
    expect(await run('target.parentElement.append(target); read()')).toEqual([24,20,'2','foo 2','circle(at 80% 0%)','6px']);
  } finally {host.close();}
},15000);

test('order is stable in flex and grid and leaves DOM and sibling indexing unchanged',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://count.test/',source:`<!doctype html>
      <style>main{display:flex;width:120px;grid-template-columns:40px 40px 40px}
      main>div{width:40px;height:40px}#last{order:calc(-1 * sibling-index())}</style>
      <main><div></div><div></div><div id=last></div></main>`});
    const run=code=>host.call('evaluate',code);
    const positions=`(()=>{const [a,b,c]=document.querySelector('main').children;
      return [c===last,getComputedStyle(last).order,a.offsetLeft-c.offsetLeft,b.offsetLeft-c.offsetLeft]})()`;
    expect(await run(positions)).toEqual([true,'-3',40,80]);
    expect(await run('last.parentElement.style.display="grid";'+positions)).toEqual([true,'-3',40,80]);
    expect(await run('last.style.order="1";'+positions)).toEqual([true,'1',-80,-40]);
  }finally{host.close();}
},15000);

test('order determines hit testing over earlier sibling text and responds to updates',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://count.test/',source:`<!doctype html><style>
      body{margin:0}main{display:flex;width:400px}a,div{width:160px;height:40px}
      a{white-space:nowrap;overflow:hidden;background:white}
      #overlay{order:1;margin-left:-90px;background:green}
    </style><main><div id=overlay></div><a href="#">abcdefghijkabcdefghijk</a></main>`});
    const read='document.elementFromPoint(80,6).tagName';
    expect(await host.call('evaluate',read)).toBe('DIV');
    expect(await host.call('evaluate','overlay.style.order="0";'+read)).toBe('A');
  }finally{host.close();}
},15000);
