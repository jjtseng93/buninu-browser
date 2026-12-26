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

test('scroll-linked playback aligns once ready and follows scroll through completion and reversal',async()=>{
  expect(await page(`
    port.scrollTop=100;
    const timeline=new ScrollTimeline({source:port});
    const animation=new Animation(new KeyframeEffect(item,{opacity:[0,1]},500),timeline);
    animation.play();
    const pending=[animation.pending,animation.startTime,animation.currentTime];
    await animation.ready;
    const read=()=>[animation.playState,animation.startTime.toString(),animation.currentTime.toString(),
      animation.effect.getComputedTiming().progress,getComputedStyle(item).opacity];
    const initial=read();
    port.scrollTop=400;
    await animation.finished;
    const final=read();
    // The finished reaction runs before this frame's rAF callbacks.
    await frame();
    port.scrollTop=200;
    await frame();
    const reversed=read();
    animation.cancel();
    return [pending,initial,final,reversed,animation.currentTime,animation.effect.getTiming().duration];
  `)).toEqual([[true,null,null],['running','0%','25%',.25,'0.25'],['finished','0%','100%',1,'1'],
    ['running','0%','50%',.5,'0.5'],null,500]);
},25000);

test('view timeline ranges retime effect sampling without changing author keyframes',async()=>{
  expect(await page(`
    const timeline=new ViewTimeline({subject:item});
    const offset=CSS.percent(50);
    const animation=item.animate({opacity:[0,1]},
      {timeline,fill:'both',rangeStart:{rangeName:'entry',offset},rangeEnd:'entry 100%'});
    offset.value=0;
    port.scrollTop=140;
    await animation.ready;
    const result=[animation.rangeStart.offset.value,animation.rangeEnd.rangeName,
      animation.effect.getTiming().duration,animation.effect.getComputedTiming().duration.unit,getComputedStyle(item).opacity];
    await frame();
    animation.rangeStart='contain 0%';animation.rangeEnd='contain 100%';
    port.scrollTop=175;
    await frame();
    const middle=getComputedStyle(item).opacity;
    let invalid;
    try{animation.currentTime=100;}catch(error){invalid=error instanceof TypeError;}
    animation.cancel();
    return [...result,middle,invalid];
  `)).toEqual([50,'entry','auto','percent','0.6','0.5',true]);
},25000);

test('temporarily losing a scroll box hides both offsets and restores them within the new extent',async()=>{
  expect(await page(`
    const read=()=>[port.scrollLeft,port.scrollTop];
    const rows=[];
    for(const [property,value]of [['overflow','visible'],['overflow','clip'],['display','none'],['display','contents']]){
      port.scrollTo(42,150);
      port.style[property]=value;
      const hidden=read();
      port.style[property]='';
      rows.push([...hidden,...read()]);
    }
    port.style.overflow='visible';
    const inactive=read();
    port.firstElementChild.style.width='115px';
    port.style.overflow='auto';
    const narrower=read();
    port.remove();const removed=read();document.body.append(port);
    return [rows,inactive,narrower,removed,read()];
  `)).toEqual([Array(4).fill([0,0,42,150]),[0,0],[15,150],[0,0],[0,0]]);
},25000);

test('intermediate transforms do not alter view ranges and a held end time leaves the active phase',async()=>{
  expect(await page(`
    item.style.translate='0 30px';
    const timeline=new ViewTimeline({subject:item});
    const animation=item.animate({opacity:[.3,.7]},{timeline});
    let event;
    animation.onfinish=e=>event=e;
    await animation.ready;await frame();
    port.scrollTop=175;await frame();
    const middle=getComputedStyle(item).opacity;
    port.scrollTop=400;await frame();
    return [timeline.startOffset.value,timeline.endOffset.value,middle,
      animation.currentTime.value,getComputedStyle(item).opacity,event instanceof AnimationPlaybackEvent,
      event.currentTime.value,event.timelineTime.value];
  `)).toEqual([100,250,'0.5',100,'1',true,100,200]);
},25000);
