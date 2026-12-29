import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function withPage(check) {
  const host = new RendererHost({timeout:30000});
  try {
    await host.call('loadDocument', {url:'https://range.test/',source:
      '<!doctype html><body><input id="i" value="aabbcc"><textarea id="t">first\nsecond</textarea>'});
    await host.call('whenLoaded');
    const run = source => host.call('evaluate', source);
    await run('window.i=document.getElementById("i");window.t=document.getElementById("t");');
    await check(run, host);
  } finally { await host.close(); }
}

test('node and value ranges expose distinct endpoint types and validate in the page realm', async () => {
  await withPage(async run => {
    expect(await run(`(()=>{
      const fixed=new StaticRange({startContainer:i,startOffset:9,endContainer:t,endOffset:9});
      const live=document.createRange(), value=i.createValueRange(3,1);
      const errors=[];
      for(const check of [()=>i.createValueRange(-1,2),()=>i.createValueRange(0n,2),
        ()=>new StaticRange({}),()=>new OpaqueRange(),()=>new NodeRange(),
        ()=>{i.type='number';i.createValueRange(0,0)}]){
        try{check()}catch(e){errors.push(e instanceof TypeError?'TypeError':e instanceof DOMException?e.name:'wrong realm')}
      }
      return [live instanceof NodeRange,live instanceof AbstractRange,fixed instanceof NodeRange,
        fixed.startContainer===i,fixed.endOffset,fixed.collapsed,value instanceof AbstractRange,
        value instanceof NodeRange,'startContainer' in value,errors];
    })()`)).toEqual([true,true,true,true,9,false,true,false,false,
      ['IndexSizeError','TypeError','TypeError','TypeError','TypeError','NotSupportedError']]);
  });
},30000);

test('control ranges track repeat-character edits before input events, reset and detach independently',async()=>{
  await withPage(async (run,host)=>{
    await run(`
      window.log=[];
      window.r=i.createValueRange(1,4);window.at=i.createValueRange(1,1);
      window.snapshot=()=>log.push([r.startOffset,r.endOffset,at.startOffset,at.endOffset]);
      i.focus();i.setSelectionRange(1,1);
      i.addEventListener('beforeinput',snapshot);
      i.addEventListener('input',snapshot);
    `);
    await host.call('type','a');
    expect(await run(`(()=>{
      i.setRangeText('xx',2,3);snapshot();
      at.disconnect();i.setRangeText('Q',0,0);snapshot();
      i.value=i.value;snapshot();i.value='new';snapshot();
      const detached=i.createValueRange(0,2);
      i.remove(); document.body.appendChild(i);
      return [log,detached.collapsed,detached.getClientRects().length,r.collapsed];
    })()`)).toEqual([[[1,4,1,1],[1,5,1,1],[1,6,1,1],[2,7,0,0],[2,7,0,0],[0,0,0,0]],true,0,true]);
  });
},30000);

test('control range geometry follows the laid-out text without changing the selection',async()=>{
  await withPage(async run=>{
    expect(await run(`(()=>{
      const line=t.createValueRange(0,5),next=t.createValueRange(6,12),both=t.createValueRange(2,9);
      const caret=t.createValueRange(2,2),bounds=caret.getBoundingClientRect();
      const first=line.getBoundingClientRect(),second=next.getBoundingClientRect();
      const visible=both.getClientRects().length;
      t.setRangeText('Q',1,1);
      const grew=line.getBoundingClientRect().width>first.width;
      t.style.visibility='hidden';
      const hidden=caret.getBoundingClientRect();
      t.style.display='none';
      return [first.width>0,second.y>first.y,visible>=2,bounds.width,bounds.height>0,caret.getClientRects().length,
        t.selectionStart,both.getClientRects().length,both.endOffset,grew,hidden.height>0];
    })()`)).toEqual([true,true,true,0,true,0,0,0,10,true,true]);
  });
},30000);
