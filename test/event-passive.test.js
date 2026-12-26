import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('explicit passive listeners cannot cancel an event and do not constrain later active listeners',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://event-options.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const result=[];
      for(const target of [new EventTarget(),window,document.body]){
        const event=new Event('passive',{cancelable:true}),seen=[];
        const passive=e=>{e.preventDefault();seen.push(e.defaultPrevented);};
        target.addEventListener('passive',passive,{passive:true});
        seen.push(target.dispatchEvent(event));target.removeEventListener('passive',passive);
        target.addEventListener('passive',e=>{e.preventDefault();seen.push(e.defaultPrevented);},{once:true,passive:false});
        seen.push(target.dispatchEvent(event));result.push(seen);
      }
      return result;
    })()`)).toEqual(Array.from({length:3},()=>[false,true,true,false]));
  }finally{host.close();}
},20000);

test('trusted wheel cancellation follows the listener path and legacy delivery stays local',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://event-options.test/',source:`<!doctype html>
      <div style="width:200px;height:100px"></div><aside></aside>
      <script>
        const log=[],box=document.querySelector('div'),seen=e=>{
          e.preventDefault();
          log.push([e.type,e.cancelable,e.defaultPrevented]);
        };
        document.addEventListener('wheel',seen);
        document.addEventListener('mousewheel',()=>log.push('duplicate'));
        document.querySelector('aside').addEventListener('wheel',seen);
        box.addEventListener('mousewheel',seen,{once:true});
      </script>`});
    await host.call('whenLoaded');
    await host.call('wheel',40,40,0,10);
    await host.call('wheel',40,40,0,10);
    await host.call('evaluate',`box.addEventListener('mousewheel',seen);
      box.dispatchEvent(new WheelEvent('wheel',{cancelable:true,bubbles:true}))`);
    expect(await host.call('evaluate','log')).toEqual([
      ['mousewheel',true,true],['wheel',true,true],['wheel',false,false],['wheel',true,false]
    ]);
  }finally{host.close();}
},30000);

test('wheel transactions survive layout changes and end on removal or pointer movement',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://event-options.test/',source:`<!doctype html>
      <style>body{margin:0}div{height:60px}</style>
      <div id="topBox"></div><div id="bottomBox"></div>
      <script>
        const seen=[];
        window.addEventListener('wheel',e=>{
          seen.push(e.target.id);
          if(seen.length===1)e.target.style.height='10px';
          if(seen.length===2)e.target.remove();
        });
      </script>`});
    await host.call('whenLoaded');
    for(const y of [25,25,25,80])await host.call('wheel',40,y,0,1);
    expect(await host.call('evaluate','seen')).toEqual(['topBox','topBox','bottomBox','']);
  }finally{host.close();}
},30000);
