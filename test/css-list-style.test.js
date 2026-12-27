import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {RendererHost} from '../lib/renderer/host.js';

test('list style resets, shorthand priority, ambiguous names and pending values round-trip',()=>{
  const {document,window}=parseHTMLDocument('<ol></ol>');
  const s=document.querySelector('ol').style;
  try{
    s.cssText='list-style: square url(icon.png) inside';
    expect([s.listStylePosition,s.listStyleImage,s.listStyleType]).toEqual(['inside','url("icon.png")','square']);
    expect(s.cssText).toBe('list-style: inside url("icon.png") square;');
    s.listStyle='outside outside';
    expect(s.listStyle).toBe('outside outside');
    s.listStyle='inside disc none';
    expect(s.listStyle).toBe('inside');
    s.listStyle='symbols(numeric "only")';
    expect(s.listStyle).toBe('inside');
    s.cssText='list-style:var(--marker)';
    expect([s.listStyleType,s.listStyleImage,s.listStylePosition,s.listStyle]).toEqual(['','','','var(--marker)']);
    s.cssText='list-style-type:circle!important;list-style:inside none';
    expect(s.listStyle).toBe('');
    expect(s.listStyleType).toBe('circle');
    s.removeProperty('list-style');
    expect(s.cssText).toBe('');
  }finally{window.happyDOM.close();}
});

test('list style computes substituted and inherited values, relative URLs and color stop positions',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://lists.test/a/',source:`<!doctype html>
      <style>ul {--marker: square url(x.png) inside; list-style:var(--marker)}</style>
      <ul><li>row</li></ul>`});
    const result=await host.call('evaluate',`(()=>{
      const li=document.querySelector('li'),style=getComputedStyle(li);
      const base=[style.listStylePosition,style.listStyleImage,style.listStyleType];
      li.style.fontSize='20px';
      li.style.listStyleImage='radial-gradient(circle calc(1em - 5px) at center, red 0 1em, blue 100%)';
      base.push(style.listStyleImage);
      li.style.listStyle='none';
      return [...base,style.listStyleType,style.listStyleImage,style.listStylePosition];
    })()`);
    expect(result).toEqual(['inside','url("https://lists.test/a/x.png")','square',
      'radial-gradient(15px, rgb(255, 0, 0) 0, rgb(255, 0, 0) 20px, rgb(0, 0, 255) 100%)',
      'none','none','outside']);
  }finally{host.close();}
});
