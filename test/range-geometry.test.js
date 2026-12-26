import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function evaluate(source,code){
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://text.test/',source:'<!doctype html>'+source});
    await host.call('whenLoaded');
    return await host.call('evaluate','(()=>{'+code+'})()');
  }finally{host.close()}
}

test('ranges use laid out runs and caret positions map folded whitespace back to their text node',async()=>{
  const result=await evaluate('<div style="width:500px;font:20px monospace;user-select:none">  ab   cd😀e</div>',`
    const div=document.querySelector('div'), n=div.firstChild, range=document.createRange();
    function rect(s,e){range.setStart(n,s);range.setEnd(n,e);return range.getBoundingClientRect()}
    const a=rect(2,3),c=rect(7,8),space=rect(4,7),emoji=rect(9,11);
    const pos=document.caretPositionFromPoint(c.left+1,c.top+c.height/2);
    const legacy=document.caretRangeFromPoint(c.left+1,c.top+c.height/2);
    const bounds=pos.getClientRect();
    const values=[Math.round(c.left-a.left),Math.round(space.width),Math.round(a.width),c.width<div.offsetWidth,
      pos instanceof CaretPosition,pos.offsetNode===n,pos.offset,legacy.startContainer===n,legacy.startOffset,
      Math.abs(bounds.left-c.left)<1,bounds.width,bounds!==pos.getClientRect(),
      rect(9,10).width===emoji.width,rect(10,11).width===emoji.width];
    div.remove();
    values.push(range.getClientRects().length,pos.getClientRect());
    return values;
  `);
  expect(result).toEqual([36,12,12,true,true,true,7,true,7,true,0,true,true,true,0,null]);
});

test('caret retargets a shadow text node unless its root is supplied and rejects nonfinite coordinates',async()=>{
  const result=await evaluate('<main></main>',`
    const host=document.querySelector('main'),root=host.attachShadow({mode:'closed'});
    root.innerHTML='<p style="margin:0;font:20px monospace">abc</p>';
    const p=root.firstChild,r=p.getBoundingClientRect();
    const outside=document.caretPositionFromPoint(r.left+12,r.top+2);
    const inside=document.caretPositionFromPoint(r.left+12,r.top+2,{shadowRoots:[root]});
    let error=false;try{document.caretPositionFromPoint(1,NaN)}catch(e){error=e instanceof TypeError}
    return [outside.offsetNode===host.parentNode,outside.offset,inside.offsetNode===p.firstChild,inside.offset,
      !!inside.getClientRect(),document.caretPositionFromPoint(-1,0),error,document.caretRangeFromPoint().collapsed];
  `);
  expect(result).toEqual([true,0,true,1,true,null,true,true]);
});

test('textarea rows establish a scrollable viewport and caret geometry respects hard line breaks',async()=>{
  const result=await evaluate('<textarea cols=4 rows=2 style="padding:0;border:0;font:20px/20px monospace">abc\ndef\nghi</textarea>',`
    const ta=document.querySelector('textarea'), box=ta.getBoundingClientRect();
    const caret=document.caretPositionFromPoint(box.left+13,box.top+30);
    const r=caret.getClientRect();
    return [ta.clientHeight,ta.scrollHeight>ta.clientHeight,caret.offsetNode===ta,caret.offset,
      Math.round(r.left-box.left),r.top-box.top,r.width];
  `);
  expect(result).toEqual([40,true,true,5,12,20,0]);
});
