import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('browser load events are trusted and Window load targets the document until author redispatch',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://lifecycle.test/',source:`<!doctype html><script>
      window.events=[];
      document.addEventListener('DOMContentLoaded',e=>events.push([e.isTrusted,e.target===document]));
      window.addEventListener('load',e=>{
        events.push([e.isTrusted,e.target===document,e.currentTarget===window]);
        window.saved=e;
      },{once:true});
    </script>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      events.push([saved.isTrusted,saved.target===document]);
      window.dispatchEvent(saved);
      events.push([saved.isTrusted,saved.target===window]);
      return events;
    })()`)).toEqual([[true,true],[true,true,true],[true,true],[false,true]]);
  }finally{host.close();}
});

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

test('document readiness events and microtasks precede deferred scripts and the load timing mark',async()=>{
  const host=new RendererHost({fetch:async()=>new Response("steps.push('defer')",{headers:{'content-type':'text/javascript'}})});
  try{
    await host.call('loadDocument',{url:'https://lifecycle.test/',source:`<!doctype html><script>
      window.steps=[document.readyState];
      document.onreadystatechange=e=>steps.push([document.readyState,e.target===document,e.isTrusted,
        e.bubbles,e.cancelable,performance.getEntriesByType('navigation')[0].loadEventStart>0]);
      document.addEventListener('readystatechange',()=>queueMicrotask(()=>steps.push('micro')));
      document.addEventListener('DOMContentLoaded',()=>steps.push('dom'));
      window.addEventListener('load',()=>steps.push('load'));
    </script><script defer src="/late.js"></script>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','steps')).toEqual(['loading',
      ['interactive',true,true,false,false,false],'micro','defer','dom',
      ['complete',true,true,false,false,false],'micro','load']);
  }finally{host.close();}
});
