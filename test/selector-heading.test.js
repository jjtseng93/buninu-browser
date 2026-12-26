import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

test('heading arguments are integer lists, and only HTML heading elements participate',()=>{
  const {document}=parseHTMLDocument('<!doctype html><h2 aria-level=5></h2><p role=heading></p>');
  const h=document.querySelector('h2');
  for(const invalid of ['', '1,','1 2','1.0','1e0','1%','2n','calc(2)','2n of div'])
    expect(()=>h.matches(':heading('+invalid+')')).toThrow();
  expect(h.matches(':heading(-1, 0, +2, 3)')).toBe(true);
  expect(h.matches(':heading(5)')).toBe(false);
  expect(document.querySelector('p').matches(':heading')).toBe(false);
  expect(document.createElementNS('urn:html','h2').matches(':heading')).toBe(false);
});

test('heading offset reflects its own attribute, crosses hosts, and invalidates :has on reset',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://heading.test/',source:`<!doctype html>
      <style>main:has(:heading(5)) + footer {color:green}</style>
      <main headingoffset=2><section headingoffset=1>
      <template shadowrootmode="open"><div headingoffset=4><slot></slot><h1></h1></div></template>
      <h2>Title</h2></section></main><footer></footer>`});
    expect(await host.call('evaluate',`(()=>{
      const section=document.querySelector('section'),h=document.querySelector('h2'),
        inner=section.shadowRoot.querySelector('h1'),footer=document.querySelector('footer');
      const result=[h.matches(':heading(5)'),inner.matches(':heading(8)'),getComputedStyle(footer).color,
        CSS.supports('selector(:heading(1, 2))'),CSS.supports('selector(:heading(2n))')];
      section.headingReset=true;
      result.push(h.matches(':heading(3)'),inner.matches(':heading(6)'),getComputedStyle(footer).color);
      section.headingOffset=15;
      result.push(section.getAttribute('headingoffset'),section.headingOffset,h.matches(':heading(9)'));
      section.headingOffset=-1;
      result.push(section.getAttribute('headingoffset'),h.matches(':heading(2)'));
      section.setAttribute('headingoffset',' +2px');
      result.push(section.headingOffset,h.matches(':heading(4)'));
      section.headingReset=false;
      result.push(h.matches(':heading(6)'));
      return result;
    })()`)).toEqual([true,true,'rgb(0, 128, 0)',true,false,true,true,'rgb(0, 0, 0)','15',8,true,'0',true,2,true,true]);
    expect((await host.call('accessibility','h2')).level).toBe(6);
    await host.call('evaluate','document.querySelector("h2").setAttribute("aria-level",7)');
    expect((await host.call('accessibility','h2')).level).toBe(7);
  }finally{host.close();}
},25000);
