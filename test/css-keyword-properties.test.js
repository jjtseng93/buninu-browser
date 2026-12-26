import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {normalizeKeywordProperty} from '../lib/style/keyword-properties.js';

test('keyword grammars enforce complete tokens and canonicalize unordered pairs',()=>{
  for(const [name,value,expected] of [
    ['break-inside','aVoId-Page','avoid-page'],['break-inside','avoid page',null],
    ['font-kerning','n\\6f ne','none'],['text-decoration-skip-spaces','end start','start end'],
    ['scrollbar-gutter','both-edges STABLE','stable both-edges'],['scrollbar-gutter','both-edges',null],
    ['ruby-overhang','none','spaces'],['resize','none auto',null],
    ['widows','0',null],['column-count','1.2',null],['orphans','+02','2'],
    ['orphans','calc(10px + 1px)',null],['text-combine-upright','var(--pending)','var(--pending)'],
  ]) expect(normalizeKeywordProperty(name,value,true)).toBe(expected);
});

test('keyword longhands follow inheritance, CSS-wide resets and live declaration changes',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://keywords.test/',source:`<!doctype html>
    <style>section {font-kerning:none; break-inside:avoid; --n: 4; widows:calc(var(--n) + 2)}
    p {break-before:avoid-page; orphans:var(--invalid);}</style>
    <section><p></p></section>`});
    await host.call('whenLoaded');
    const values=await host.call('evaluate',`(()=>{
      const p=document.querySelector('p'), parent=p.parentElement;
      const css=getComputedStyle(p), list=[css.fontKerning,css.breakInside,css.breakBefore,css.widows,css.orphans];
      p.style.breakInside='inherit';
      parent.style.fontKerning='normal';
      parent.style.setProperty('--n','7');
      p.style.breakBefore='bogus';
      list.push(css.fontKerning,css.breakInside,css.breakBefore,css.widows);
      p.style.fontKerning='initial'; p.style.breakInside='unset';
      p.style.textDecorationSkipSpaces='end start';
      list.push(css.fontKerning,css.breakInside,p.style.textDecorationSkipSpaces,css.textDecorationSkipSpaces,
        CSS.supports('resize','vertical'),CSS.supports('resize','none both'));
      return list;
    })()`);
    expect(values).toEqual(['none','auto','avoid-page','6','2','normal','avoid','avoid-page','9',
      'auto','auto','start end','start end',true,false]);
  }finally{host.close()}
});
