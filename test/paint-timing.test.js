import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('paint timing buffers visible text once, resets on navigation and observes later content',async()=>{
  const host=new RendererHost();
  const load=source=>host.call('loadDocument',{url:'http://127.0.0.1:18643/',contentType:'text/html',source:'<!doctype html><body>'+source});
  const evaluate=source=>host.call('evaluate',source);
  try {
    await load('hello');
    await host.call('whenLoaded');
    expect(await evaluate("typeof PerformancePaintTiming")).toBe('function');
    expect(await evaluate(`performance.getEntriesByType('paint').map(e=>[e.name,e.duration,
      e instanceof PerformancePaintTiming,e instanceof PerformanceEntry,e.paintTime<=e.startTime,
      e.startTime===e.presentationTime,e.startTime<=performance.now(),e.toJSON().name===e.name])`))
      .toEqual(['first-paint','first-contentful-paint'].map(name=>[name,0,true,true,true,true,true,true]));
    await load('<style>body{background:red}</style><div style="display:none">hidden</div>');
    await host.call('whenLoaded');
    expect(await evaluate("performance.getEntriesByType('paint').map(e=>e.name)")).toEqual(['first-paint']);
    await evaluate(`window.seen=[];new PerformanceObserver(list=>seen.push(...list.getEntries().map(e=>e.name))).observe({type:"paint",buffered:true});document.querySelector('div').style.display="block";void 0`);
    for(let i=0;i<60&&await evaluate('seen.length')<2;i++)await Bun.sleep(20);
    expect(await evaluate('seen')).toEqual(['first-paint','first-contentful-paint']);
    expect(await evaluate('performance.getEntriesByType("paint").length')).toBe(2);
  } finally {host.close();}
});

test('text with transparent fill counts as content after its visibility changes',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://paint.test/',contentType:'text/html',
      source:'<!doctype html><div style="visibility:hidden;color:transparent">transparent</div>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',"performance.getEntriesByName('first-contentful-paint').length")).toBe(0);
    await host.call('evaluate',"document.querySelector('div').style.visibility='visible'");
    for(let i=0;i<60;i++){
      if(await host.call('evaluate',"performance.getEntriesByName('first-contentful-paint').length"))break;
      await Bun.sleep(25);
    }
    expect(await host.call('evaluate',"performance.getEntriesByName('first-contentful-paint').length")).toBe(1);
  } finally {host.close();}
});

test('opacity zero and offscreen text do not produce contentful paint',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'http://127.0.0.1:18643/',contentType:'text/html',
      source:'<!doctype html><div style="opacity:0">invisible</div><div style="position:absolute;top:6000px">offscreen</div>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',"performance.getEntriesByName('first-contentful-paint').length")).toBe(0);
  } finally {host.close();}
});

test('only the child document reports content for frame pixels and empty video controls do not qualify',async()=>{
  const host=new RendererHost({timeout:25000});
  try {
    await host.call('loadDocument',{url:'https://paint.test/',source:`<!doctype html>
      <iframe srcdoc="<p>inside</p>"></iframe><video controls width="120" height="80"></video>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const count=p=>p.getEntriesByName('first-contentful-paint').length;
      resolve([count(performance),count(document.querySelector('iframe').contentWindow.performance)]);
    })))`)).toEqual([0,1]);
  } finally {await host.close();}
},30000);
