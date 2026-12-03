import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';
const bytes = (prefix, data, suffix='') => new Uint8Array([...new TextEncoder().encode(prefix),...data,...new TextEncoder().encode(suffix)]);
test('hidden iframe decodes legacy bytes and exposes its document encoding',async()=>{
  const host=new RendererHost({network:new NetworkService({fetch:async()=>new Response(bytes('<meta charset=euc-kr><span>',[0xb0,0xa1],'</span>'),{headers:{'content-type':'text/html'}})})});
  try {
    await host.call('loadDocument',{url:'https://encoding.test/',source:'<iframe id=f style="display:none" src="/legacy"></iframe>'});
    let result;
    for(let i=0;i<100;i++) {
      result=await host.call('evaluate',`(()=>{const d=document.getElementById('f').contentDocument;return [d?.characterSet,d?.querySelector('span')?.textContent]})()`);
      if(result?.[1])break;
      await Bun.sleep(20);
    }
    expect(result).toEqual(['EUC-KR','가']);
  } finally {await host.close();}
},30000);

test('parent load waits for hidden iframe fetch and child load handlers',async()=>{
  const host=new RendererHost({network:new NetworkService({fetch:async()=>{
    await Bun.sleep(120);
    return new Response('<meta charset=utf-8><span>ready</span>',{headers:{'content-type':'text/html'}});
  }})});
  try {
    await host.call('loadDocument',{url:'https://encoding.test/',source:`<script>var seen=[];window.onload=()=>seen.push(document.getElementById('f').contentDocument.querySelector('span')?.textContent);</script><iframe id=f style="display:none" onload="seen.push('child')" src="/slow"></iframe>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','seen')).toEqual(['child','ready']);
  }finally{await host.close();}
},30000);

test('data iframe decodes its declared charset but retains an opaque origin',async()=>{
 const host=new RendererHost({network:new NetworkService()});
 const source=`<script>parent.postMessage({text:'あ'},'*')</script>`;
 const url='data:text/html;charset=shift_jis,'+source.split('あ').map(encodeURIComponent).join('%82%A0');
 try{
  await host.call('loadDocument',{url:'https://encoding.test/',source:`<script>var received=new Promise(resolve=>addEventListener('message',e=>resolve([e.origin,e.data.text,e.source===document.getElementById('f').contentWindow])));</script><iframe id=f src="${url}"></iframe>`});
  expect(await host.call('evaluate','received')).toEqual(['null','あ',true]);
  expect(await host.call('evaluate',`(()=>{const f=document.getElementById('f');let blocked=false;try{f.contentWindow.document}catch(e){blocked=e.name==='SecurityError'}return [f.contentDocument,blocked]})()`)).toEqual([null,true]);
 }finally{await host.close();}
},30000);
