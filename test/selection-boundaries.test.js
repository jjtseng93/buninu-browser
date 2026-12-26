import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function selectionPage(script) {
  const host=new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://selection.test/',source:'<!doctype html><section><div contenteditable>hello</div></section>'});
    return await host.call('evaluate',`(()=>{
      const s=getSelection(),box=document.querySelector('section'),editor=box.firstChild,text=editor.firstChild;
      const error=fn=>{try{fn();return null}catch(e){return e instanceof DOMException || e instanceof TypeError ? e.name : 'wrong realm'}};
      ${script}
    })()`);
  } finally { host.close(); }
}

test('Selection converts offsets, validates in method order and preserves Range identity on failure',async()=>{
  expect(await selectionPage(`
    const other=document.createTextNode('x');
    const result=[error(()=>s.getRangeAt(0)),error(()=>s.extend(text,9)),error(()=>s.extend(other,9)),
      error(()=>s.collapse(other,2)),error(()=>s.selectAllChildren(document.doctype)),error(()=>s.collapse({})),
      error(()=>s.setBaseAndExtent(text,0,text)),error(()=>s.collapse(text,1n))];
    s.collapse(text,2**32+4);const r=s.getRangeAt(0);
    result.push(document.activeElement===editor,s.anchorOffset,s.direction,error(()=>s.extend(text,-1)),
      error(()=>s.removeRange(r.cloneRange())),s.getRangeAt(0)===r);
    s.selectAllChildren(other);s.collapse(other);s.extend(other);
    result.push(s.getRangeAt(0)===r);
    const marker={};
    try{s.collapse(text,{valueOf(){throw marker}})}catch(e){result.push(e===marker)}
    s.extend(text,1);
    result.push(s.direction,s.toString(),s.getRangeAt(0)!==r,r.startOffset,r.endOffset);
    s.setBaseAndExtent(text,0,text,2);
    result.push(s.direction,s.toString());
    s.collapse(null);result.push(s.rangeCount,s.direction,error(()=>s.collapseToStart()));
    return result;
  `)).toEqual(['IndexSizeError','InvalidStateError',null,'IndexSizeError','InvalidNodeTypeError','TypeError','TypeError','TypeError',
    true,4,'none','IndexSizeError','NotFoundError',true,true,true,'backward','ell',true,4,4,'forward','he',0,'none','InvalidStateError']);
});

test('Selection follows removal in its own tree but a removed shadow retains the script range',async()=>{
  expect(await selectionPage(`
    s.collapse(text,2);
    const r=s.getRangeAt(0);editor.remove();
    const results=[s.anchorNode===box,s.anchorOffset,r.startContainer===box,s.getRangeAt(0)===r];
    const detached=document.createElement('span');
    r.selectNodeContents(detached);results.push(s.rangeCount,r.startContainer===detached);
    s.addRange(r);results.push(s.rangeCount);
    const root=box.attachShadow({mode:'closed'}),inner=document.createTextNode('shadow');
    root.append(inner);s.collapse(inner,4);
    const kept=s.getRangeAt(0);box.remove();
    results.push(s.rangeCount,kept.startContainer===inner,kept.startOffset);
    return results;
  `)).toEqual([true,0,true,true,0,true,0,0,true,4]);
});
