import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(body) {
  const host=new RendererHost({timeout:15000,indexedDBDirectory:null});
  try {
    await host.call('loadDocument',{url:'https://timelines.test/main',source:`<!doctype html>
      <style>body{margin:0}#port{height:100px;width:100px;overflow:auto;border:7px solid navy;}
      #item{height:50px;width:30px;background:lime;}</style>
      <div id="port"><div style="height:200px;width:300px"></div><div id="item"></div><div style="height:250px"></div></div>`});
    await host.call('whenLoaded');
    return await host.call('evaluate',`(async()=>{
      const port=document.getElementById('port'),item=document.getElementById('item');
      const frame=()=>new Promise(requestAnimationFrame);
      ${body}
    })()`);
  } finally {host.close();}
}

test('scroll timelines have typed percentages and snapshot scroll geometry per animation frame',async()=>{
  expect(await page(`
    const y=new ScrollTimeline({source:port}),x=new ScrollTimeline({source:port,axis:'inline'});
    const atStart=[y.source===port,y.duration.toString(),y.axis,y.currentTime.toString(),x.currentTime.toString()];
    port.scrollTop=200;port.scrollLeft=150;
    const sameFrame=y.currentTime.value;
    await frame();
    return [...atStart,sameFrame,y.currentTime instanceof CSSUnitValue,y.currentTime.value,x.currentTime.value];
  `)).toEqual([true,'100%','block','0%','0%',0,true,50,75]);
},25000);

test('view timeline offsets use the padding edge, snapport and detached snapshots of inset values',async()=>{
  expect(await page(`
    const inset=CSS.percent(10);
    const view=new ViewTimeline({subject:item,inset:[inset,CSS.px(20)]});
    inset.value=80;
    port.scrollTop=150;
    await frame();
    const result=[view instanceof ScrollTimeline,view.source===port,view.subject===item,
      view.startOffset.toString(),view.endOffset.toString(),view.currentTime.value];
    item.remove();
    await frame();
    return [...result,view.source,view.currentTime,view.startOffset,view.endOffset];
  `)).toEqual([true,true,true,'120px','240px',25,null,null,null,null]);
},25000);

test('timeline members and options enforce WebIDL brands and page errors',async()=>{
  expect(await page(`
    const failures=[];
    for(const run of [
      ()=>new ScrollTimeline({source:{}}),()=>new ScrollTimeline({axis:'sideways'}),
      ()=>new ViewTimeline(),()=>new ViewTimeline({subject:item,inset:[CSS.s(2)]}),
      ()=>new ViewTimeline({subject:item,inset:[]}),
      ()=>Object.getOwnPropertyDescriptor(ViewTimeline.prototype,'subject').get.call(new ScrollTimeline()),
      ()=>Object.getOwnPropertyDescriptor(ScrollTimeline.prototype,'axis').get.call(document.timeline)
    ]){
      try{run();failures.push(false)}catch(error){failures.push(error instanceof TypeError)}
    }
    return [new ScrollTimeline().source===document.scrollingElement,new ScrollTimeline({source:null}).currentTime,...failures];
  `)).toEqual([true,null,true,true,true,true,true,true,true]);
},25000);
