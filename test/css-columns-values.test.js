import {expect,test} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';
import {RendererHost} from '../lib/renderer/host.js';

test('columns separates count, width, height and the reset-only column-wrap',()=>{
  const f=parseHTMLDocument('<body>');
  try {
    const s=f.document.body.style;
    s.columnWrap='wrap';
    s.columns='2 0 / 30em';
    expect([s.columnCount,s.columnWidth,s.columnHeight,s.columnWrap]).toEqual(['2','0px','30em','auto']);
    expect(s.cssText).toBe('columns: 0px 2 / 30em;');
    s.columns='none';
    s.columns='2 3';
    s.columns='10px / 1%';
    expect(s.columns).toBe('0px 2 / 30em');
    s.columnWrap='nowrap';
    expect(s.columns).toBe('');
    expect(s.cssText).toContain('column-wrap: nowrap;');
    s.cssText='column-width:7px!important; columns:30px 4';
    expect([s.columnWidth,s.columnCount,s.columns]).toEqual(['7px','4','']);
    s.removeProperty('columns');
    expect(s.length).toBe(0);
    expect(supportsDeclaration('columns','0 2 / calc(5em - 1px)')).toBeTrue();
    expect(supportsDeclaration('columns','auto 2 / initial')).toBeFalse();
    expect(supportsDeclaration('column-span','0')).toBeFalse();
    expect(supportsDeclaration('column-span','3')).toBeTrue();
  }finally{f.window.happyDOM.close()}
});

test('columns computes font lengths after pending substitutions and resets omitted fields',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://columns.test/',source:`<!doctype html>
      <style>div {font-size:20px;column-wrap:wrap;columns:var(--columns, auto 2 / 3em);column-span:auto}</style><div></div>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const div=document.querySelector('div'),css=getComputedStyle(div);
      const result=[css.columns,css.columnHeight,css.columnWrap,css.columnSpan];
      div.style.setProperty('--columns','calc(2 + 1) calc(1em - 5px)');
      result.push(css.columns,css.columnHeight);
      div.style.setProperty('--columns','invalid');
      result.push(css.columns);
      return result;
    })()`)).toEqual(['2 / 60px','60px','auto','auto','15px 3','auto','auto']);
  }finally{host.close()}
},25000);
