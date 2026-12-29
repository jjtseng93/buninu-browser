import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function sample(css,body,script){
  const host=new RendererHost({timeout:25000});
  try {
    await host.call('loadDocument',{url:'https://timeline.test/',source:`<!doctype html>
      <style>
        @keyframes grow {from{width:100px}to{width:300px}}
        @keyframes fade {from{opacity:0}to{opacity:1}}
        body{margin:0}
        #port{width:320px;height:100px;overflow:auto}
        #content{height:500px}
        #target{height:50px;width:40px}
        ${css}
      </style>${body}`});
    await host.call('whenLoaded');
    return await host.call('evaluate',`(async()=>{
      const next=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      ${script}
    })()`);
  }finally{await host.close();}
}

test('anonymous CSS scroll timelines share the animation clock and respect percentage ranges',async()=>{
  expect(await sample(
    '#target{animation:grow linear both;animation-timeline:scroll();animation-range:20% 80%}',
    '<div id="port"><div id="content"><div id="target"></div></div></div>',`
      const [animation]=target.getAnimations();
      const timeline=animation.timeline;
      await animation.ready;
      port.scrollTop=140;
      await next();
      const width=getComputedStyle(target).width;
      target.style.color='blue';
      return [animation instanceof CSSAnimation,timeline instanceof ScrollTimeline,timeline.source===port,
        timeline.axis,timeline.currentTime.value,width,target.getAnimations()[0].timeline===timeline];
    `
  )).toEqual([true,true,true,'block',35,'150px',true]);
},30000);

test('a scoped sibling and descendant share the named timeline until its definition is removed',async()=>{
  expect(await sample(
    'main{timeline-scope:--track} #port{scroll-timeline:--track y} #target,#content{animation:grow 3s linear both;animation-timeline:--track}',
    '<main><div id="target"></div><div id="port"><div id="content"></div></div></main>',`
      const [outer]=target.getAnimations(),[inner]=content.getAnimations();
      await Promise.all([outer.ready,inner.ready]);
      port.scrollTop=200;
      await next();
      const initial=[outer.timeline===inner.timeline,outer.timeline.source===port,outer.timeline.axis,getComputedStyle(target).width];
      port.style.scrollTimelineName='none';
      await next();
      return [...initial,outer.timeline,outer.currentTime,getComputedStyle(target).width];
    `
  )).toEqual([true,true,'y','200px',null,null,'40px']);
},30000);

test('view() follows the subject through its nearest scrollport without a script-created animation',async()=>{
  expect(await sample(
    '#target{animation:fade 1s linear both;animation-timeline:view()}',
    '<div id="port"><div id="content"><div style="height:200px"></div><div id="target"></div></div></div>',`
      port.scrollTop=175;
      await next();
      const opacity=getComputedStyle(target).opacity;
      const [effect]=target.getAnimations();
      const timeline=effect.timeline;
      return [opacity,timeline instanceof ViewTimeline,timeline.subject===target,timeline.source===port,
        timeline.startOffset.value,timeline.endOffset.value,timeline.currentTime.value,effect.pending];
    `
  )).toEqual(['0.5',true,true,true,100,250,50,false]);
},30000);

test('the default scroll timeline follows the document scroller in quirks mode',async()=>{
  const host=new RendererHost({timeout:25000});
  try{
    await host.call('loadDocument',{url:'https://timeline.test/',source:'<style>html{overflow:hidden}</style><body></body>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const previous=new ScrollTimeline();
      const initial=document.scrollingElement===document.body;
      document.body.style.overflow='scroll';
      return [initial,previous.source===document.body,document.scrollingElement,new ScrollTimeline().source];
    })()`)).toEqual([true,true,null,null]);
  }finally{await host.close();}
},30000);

test('scroll effects interpolate individual CSS translate lengths and percentages on separate axes',async()=>{
  expect(await sample(
    '@keyframes shift {from{translate:-20px 40%}to{translate:100px 80%}} #target{animation:shift 1s linear;animation-timeline:scroll()}',
    '<div id="port"><div id="content"><div id="target"></div></div></div>',`
      port.scrollTop=200;
      await next();
      const style=getComputedStyle(target);
      return [style.translate,style.transform,target.getBoundingClientRect().left-port.getBoundingClientRect().left];
    `
  )).toEqual(['40px 60%','none',40]);
},30000);

test('CSS view insets preserve computed dimensions as well as percentages',async()=>{
  expect(await sample(
    '#target{animation:fade 1s linear both;animation-timeline:view(10px 20%)}',
    '<div id="port"><div id="content"><div style="height:200px"></div><div id="target"></div></div></div>',`
      port.scrollTop=180;
      await next();
      const [animation]=target.getAnimations(), timeline=animation.timeline;
      return [timeline.startOffset.value,timeline.endOffset.value,timeline.currentTime.value,getComputedStyle(target).opacity];
    `
  )).toEqual([120,240,50,'0.5']);
},30000);
