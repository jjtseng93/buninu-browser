import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {supportsSelector} from '../lib/happy-dom/selector-syntax.js';
import {compileShadowSelector, shadowSelectorDependencies} from '../lib/style/shadow-selectors.js';

async function page(source, body) {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://slot.test/', source:'<!doctype html>'+source});
    return await host.call('evaluate', '(() => {'+body+'})()');
  } finally { await host.close(); }
}

test('slotted selectors keep sibling relationships in the originating light tree', async () => {
  const {window,document} = parseHTMLDocument('<body><div><b></b><i slot="after"></i></div><slot>outside</slot>');
  try {
    const host=document.querySelector('div'),root=host.attachShadow({mode:'open'});
    root.innerHTML='<slot></slot><slot name="after"></slot><slot name="other"><em>fallback</em></slot>';
    const [first,after,other]=root.querySelectorAll('slot');
    expect(document.querySelector('slot').matches(':has-slotted')).toBeFalse();
    expect(first.matches(':has-slotted(b)')).toBeTrue();
    expect(after.matches(':has-slotted(b + i)')).toBeTrue();
    expect(other.matches(':has-slotted(em)')).toBeTrue();
    expect(root.querySelector(':has-slotted(b) + :has-slotted(i)')).toBe(after);
    host.firstChild.remove();
    expect(first.matches(':has-slotted')).toBeFalse();
    expect(after.matches(':has-slotted(b + i)')).toBeFalse();
    for (const q of [':has-slotted',':has-slotted(*)',':has-slotted(b ~ i)',':has-slotted(i:has(> em))'])
      expect(supportsSelector(q)).toBeTrue();
    for (const q of ['::has-slotted(*)',':has-slotted()',':has-slotted(0)',':has-slotted(div > i)',
      ':has-slotted(div i)',':has-slotted(::before)',':has-slotted(.a,.b)']) {
      expect(supportsSelector(q)).toBeFalse();
      expect(()=>after.matches(q)).toThrow();
    }
    const deps=shadowSelectorDependencies(after,compileShadowSelector(after,'slot:has-slotted(:defined:target)'));
    expect([deps.defined,deps.target]).toEqual([true,true]);
  } finally { await window.happyDOM.close(); }
});

test('named assignment through two roots invalidates actual slotted content and sibling styles',async()=>{
  const result=await page(`<div id="host"><template shadowrootmode="open"><div id="inner"><template shadowrootmode="open">
    <style>p{color:black}slot:has-slotted + p{padding-top:2px}
      slot:has-slotted(*) + p{color:red}slot:has-slotted(.ok) + p{color:blue}
      slot:has-slotted(div:has(> i)) + p{padding-left:4px}
      slot:not(:has-slotted(div)) + p{padding-right:6px}</style>
    <slot></slot><p>target</p></template><slot></slot></div></template></div>`,`
    const h=document.querySelector('#host'),root=h.shadowRoot.querySelector('#inner').shadowRoot;
    const slot=root.querySelector('slot'),s=getComputedStyle(root.querySelector('p')),out=[];
    function read(){
      out.push([slot.matches(':has-slotted'),root.querySelector(':has-slotted(*)')===slot,
        s.color,s.paddingTop,s.paddingLeft,s.paddingRight]);
    }
    read();
    h.append(document.createTextNode(''));read();
    const child=document.createElement('div');
    h.replaceChildren(child);read();
    child.className='ok';read();
    child.append(document.createElement('i'));read();
    child.slot='unmatched';read();
    child.removeAttribute('slot');read();
    h.textContent='';read();
    return out;
  `);
  const empty=[false,false,'rgb(0, 0, 0)','0px','0px','6px'];
  const nested=[true,true,'rgb(0, 0, 255)','2px','4px','0px'];
  expect(result).toEqual([empty,[true,false,'rgb(0, 0, 0)','2px','0px','6px'],
    [true,true,'rgb(255, 0, 0)','2px','0px','0px'],[true,true,'rgb(0, 0, 255)','2px','0px','0px'],
    nested,empty,nested,empty]);
},30000);

test('manual reassignment clears cached slot matches and queries before slotchange',async()=>{
  const result=await page('<div><b></b></div>',`
    const h=document.querySelector('div'),root=h.attachShadow({mode:'closed',slotAssignment:'manual'});
    root.innerHTML='<style>slot:has-slotted{color:red}</style><slot id=a></slot><slot id=b></slot>';
    const [a,b]=root.querySelectorAll('slot'),out=[];
    function read(){
      out.push([a.matches(':has-slotted'),b.matches(':has-slotted(b)'),
        root.querySelector(':has-slotted')?.id??null,root.querySelectorAll(':has-slotted').length,
        getComputedStyle(a).color,getComputedStyle(b).color]);
    }
    read();a.assign(h.firstChild);read();b.assign(h.firstChild);read();b.assign();read();
    return out;
  `);
  const black='rgb(0, 0, 0)', red='rgb(255, 0, 0)', empty=[false,false,null,0,black,black];
  expect(result).toEqual([empty,[true,false,'a',1,red,black],[false,true,'b',1,black,red],empty]);
},30000);
