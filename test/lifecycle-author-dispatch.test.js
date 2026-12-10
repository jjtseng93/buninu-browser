import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('author lifecycle dispatch reaches listeners and handlers on Document and Window',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://lifecycle.test/',source:'<!doctype html>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const seen=[];
      for(const target of [document,window])for(const type of ['load','DOMContentLoaded','readystatechange']){
        const event=new Event(type);let listener=0,handler=0;
        target.addEventListener(type,e=>{if(e===event)listener++;},{once:true});
        if(type==='load')target.onload=e=>{if(e===event)handler++;};
        target.dispatchEvent(event);seen.push([listener,handler]);
        if(type==='load')target.onload=null;
      }
      return seen;
    })()`)).toEqual([[1,1],[1,0],[1,0],[1,1],[1,0],[1,0]]);
  }finally{host.close();}
},20000);

test('internal parser lifecycle events do not duplicate renderer lifecycle notifications',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://lifecycle.test/',source:`<!doctype html><script>
      globalThis.counts=[0,0,0,0];
      document.addEventListener('DOMContentLoaded',()=>counts[0]++);
      window.addEventListener('DOMContentLoaded',()=>counts[1]++);
      document.addEventListener('load',()=>counts[2]++);
      window.addEventListener('load',()=>counts[3]++);
    </script>`});
    await host.call('whenLoaded');await Bun.sleep(40);
    expect(await host.call('evaluate','counts')).toEqual([1,1,0,1]);
  }finally{host.close();}
},20000);
