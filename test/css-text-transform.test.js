import {test,expect} from 'bun:test';
import {normalizeTextTransform,transformText} from '../lib/style/text-transform.js';
import {sourceOffset,runOffset} from '../lib/layout/text-offsets.js';
import {RendererHost} from '../lib/renderer/host.js';

test('CSS text transformations use canonical order and preserve UTF-16 input boundaries',()=>{
  expect(normalizeTextTransform('full-size-kana uppercase full-width')).toBe('uppercase full-width full-size-kana');
  for(const text of ['none full-width','full-width full-width','math-auto lowercase','uppercase capitalize'])
    expect(normalizeTextTransform(text)).toBeNull();
  expect(transformText('a ぁ ｧ','uppercase full-width full-size-kana',null,true)).toBe('Ａ　あ　ア');
  expect(transformText('h','math-auto')).toBe('ℎ');
  expect(transformText('θ','math-auto')).toBe('𝜃');
  expect(transformText('xy','math-auto')).toBe('xy');
  expect(transformText("foo-bar's foo_bar",'capitalize')).toBe("Foo-Bar's Foo_bar");
  const record={};
  const text=transformText('ß  a','uppercase',null,false,record);
  const run={sourceStart:0,collapsedSource:{source:text,base:0,length:4,offsets:record.offsets}};
  expect([0,1,2,3,4].map(i=>sourceOffset(run,i))).toEqual([0,0,1,3,4]);
  expect([0,1,3,4].map(i=>runOffset(run,i))).toEqual([0,2,3,4]);
});

test('rendered transforms are shared by line layout, innerText and Selection without altering Range',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://transform.test/',source:`<!doctype html>
      <style>span {font:20px monospace} #from {text-transform:uppercase}</style>
      <span id="from">xßz</span> <span id="to">XSSZ</span>
      <div>a<span style="text-transform:capitalize" id="mid">b</span>c</div>
      <div id="sample" style="text-transform:full-size-kana full-width lowercase">Zぁ</div>`});
    const result=await host.call('evaluate',`(()=>{
      const a=document.getElementById('from'),b=document.getElementById('to'),sel=getSelection();
      const result=[a.getBoundingClientRect().width===b.getBoundingClientRect().width,a.innerText,a.textContent];
      sel.setBaseAndExtent(a.firstChild,1,a.firstChild,2);
      result.push(sel.toString(),sel.getRangeAt(0).toString(),mid.innerText,sample.innerText);
      sel.selectAllChildren(sample);
      result.push(sel.toString(),getComputedStyle(sample).textTransform);
      sample.style.textTransform='math-auto';sample.textContent='A';sel.selectAllChildren(sample);
      result.push(sel.toString(),sample.textContent);
      return result;
    })()`);
    expect(result).toEqual([true,'XSSZ','xßz','SS','ß','b','ｚあ','ｚあ','lowercase full-width full-size-kana','𝐴','A']);
  }finally{await host.close();}
},30000);
