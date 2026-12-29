import {afterAll, beforeAll, expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const host=new RendererHost({timeout:20000});
const call=(...args)=>host.call(...args);
const run=code=>call('evaluate',code);
beforeAll(async()=>{await host.start();await call('resize',480,360,1);});
afterAll(()=>host.close());

async function load(css='',inner='<div id="target"></div>') {
  await call('loadDocument',{url:'https://scroll.test/',contentType:'text/html',status:200,source:
    '<!doctype html><style>body{margin:0;height:1500px}#box{position:relative;width:200px;height:180px;overflow:auto}'+
    '#space{width:900px;height:900px}#target{position:absolute;top:300px;left:320px;width:80px;height:60px}'+
    css+'</style><div id="box" tabindex="0"><div id="space"></div>'+inner+'</div>'});
  await call('whenLoaded');
}

test('scroll properties use logical sides, typed lengths and independent shorthand priorities',async()=>{
  await load('#box{font-size:40px;direction:rtl;--pad:10px 20%;scroll-padding:var(--pad);scroll-padding-inline-start:3em;scroll-margin:calc(10px - 0.5em);overscroll-behavior:chain none}');
  expect(await run(`(()=>{
    const box=document.getElementById('box'),s=getComputedStyle(box);
    box.style.scrollSnapType='both proximity';
    box.style.scrollSnapAlign='center center';
    box.style.scrollMargin='20%';
    return [s.scrollPadding,s.scrollMargin,s.overscrollBehavior,s.scrollSnapType,s.scrollSnapAlign,
      box.style.scrollMargin,CSS.supports('scroll-margin','calc(2px + 10%)'),CSS.supports('scroll-padding','-1em')];
  })()`)).toEqual(['10px 120px 10px 20%','-10px','chain none','both','center','',false,false]);
});

test('at the end of the inner scroller only axes with chaining enabled pass the remaining wheel delta',async()=>{
  await load('#box{overscroll-behavior:contain none}');
  await run('box.scrollTop=box.scrollHeight');
  expect(await call('wheel',60,60,0,35)).toEqual({x:0,y:0});
  await run('box.style.overscrollBehaviorBlock="chain"');
  expect(await call('wheel',60,60,0,35)).toEqual({x:0,y:35});
  await run('box.style.overscrollBehavior="none";box.style.overflow="hidden"');
  expect(await call('wheel',60,60,5,35)).toEqual({x:0,y:0});
});

test('pending scroll shorthands keep their variable and important longhands through CSSOM edits',async()=>{
  await load();
  expect(await run(`(()=>{
    const box=document.getElementById('box'),style=box.style;
    style.cssText='--sizes:5px 10%;scroll-padding-left:7px!important;scroll-padding:var(--sizes)';
    const before=[style.scrollPadding,style.scrollPaddingTop,getComputedStyle(box).scrollPadding];
    style.scrollPadding='var(--sizes)';
    return before.concat(style.scrollPadding,getComputedStyle(box).scrollPadding);
  })()`)).toEqual(['','','5px 10% 5px 7px','var(--sizes)','5px 10%']);
});

test('absolute scrolling selects the nearest area, relative scrolling respects the first stop and reflow follows the target',async()=>{
  await load('#box{scroll-snap-type:y mandatory}#box>div{scroll-snap-align:start}#target{left:0;top:250px;scroll-snap-stop:always}#space{scroll-snap-align:none}#last{position:absolute;top:600px;width:50px;height:40px}',
    '<div></div><div id=target></div><div id=last></div><div style="position:absolute;top:0;width:40px;height:40px"></div>');
  expect(await run(`(()=>{
    box.scrollTo(0,590);
    const values=[box.scrollTop];
    box.scrollTop=0;box.scrollBy(0,590);values.push(box.scrollTop);
    target.style.top='400px';values.push(box.scrollTop);
    box.style.scrollSnapType='none';box.scrollTop=10;values.push(box.scrollTop);
    box.style.scrollSnapType='y mandatory';values.push(box.scrollTop);
    return values;
  })()`)).toEqual([600,250,400,10,0]);
});

test('scrolling to a target accounts for scroll-padding, scroll-margin and preventScroll',async()=>{
  await load('#box{scroll-padding:10% 20px}#target{scroll-margin:7px 4px}', '<button id="target">OK</button>');
  expect(await run(`(()=>{
    target.focus({preventScroll:true});
    const offsets=[box.scrollLeft,box.scrollTop];
    target.scrollIntoView({block:'start',inline:'start'});
    return offsets.concat(box.scrollLeft,box.scrollTop);
  })()`)).toEqual([0,0,296,275]);
});

test('snap targets are exposed as page Nodes before scrollend without duplicate notifications',async()=>{
  await load('#box{scroll-snap-type:both mandatory}#target,#start{scroll-snap-align:start}#start{position:absolute;top:0;left:0;width:10px;height:10px}',
    '<div id=start></div><div id=target></div>');
  await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  expect(await run(`(()=>{
    const log=[];
    for(const type of ['scrollsnapchanging','scroll','scrollsnapchange','scrollend']){
      box.addEventListener(type,event=>log.push(event instanceof SnapEvent
        ?[event.type,event.snapTargetBlock===target,event.snapTargetInline===target,event.bubbles,event.isTrusted]:event.type));
    }
    box.scrollTo(305,285);box.scrollTo(310,300);
    return new Promise(r=>requestAnimationFrame(()=>r([box.scrollLeft,box.scrollTop,log])));
  })()`)).toEqual([320,300,[['scrollsnapchanging',true,true,false,true],'scroll',['scrollsnapchange',true,true,false,true],'scrollend']]);
});

test('scroll container queries sample layout, sticky offsets and relative directions between frames',async()=>{
  await load(`
    #box{container:port / scroll-state}
    #space{container:pin / scroll-state;position:sticky;top:0;width:100px;height:40px}
    @container port scroll-state(scrollable: bottom){span{--below:yes}}
    @container port scroll-state(scrolled: block-end){span{--down:yes}}
    @container pin scroll-state(stuck: top){span{--pinned:yes}}
  `,'<div style="height:500px"></div>');
  const sample=action=>run(`(async()=>{
    const pin=document.getElementById('space');
    if(!pin.firstChild)pin.append(document.createElement('span'));
    ${action}
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const style=getComputedStyle(pin.firstChild);
    return ['--below','--down','--pinned'].map(name=>style.getPropertyValue(name));
  })()`);
  expect(await sample('')).toEqual(['yes','','']);
  expect(await sample('box.scrollTop=20')).toEqual(['yes','','yes']);
  expect(await sample('box.scrollBy(0,20)')).toEqual(['yes','yes','yes']);
  expect(await sample('box.scrollTop=0')).toEqual(['yes','yes','']);
  expect(await sample('pin.nextElementSibling.remove()')).toEqual(['','yes','']);
});

test('reversed scroll axes expose signed positions, clamping after reflow and independent body scrolling',async()=>{
  await load(`html{overflow:scroll}body{height:250px;overflow:auto}body::after{display:block;content:"";height:1200px}
    #box{direction:rtl}#target{display:none}`);
  expect(await run(`(()=>{
    box.scrollTo(-900,1000);
    const values=[box.scrollLeft,box.scrollTop,box.scrollWidth,box.scrollHeight];
    box.style.writingMode='vertical-rl';
    box.scrollTo(-900,-1000);
    values.push(box.scrollLeft,box.scrollTop);
    space.style.width='240px';
    space.style.height='210px';
    values.push(box.scrollLeft,box.scrollTop);
    document.body.scrollTop=100;
    return values.concat(document.body.scrollTop,scrollY);
  })()`)).toEqual([-700,720,900,900,-700,-720,-40,-30,100,0]);
});

test('diagonal touch pans track both axes and snap on release, respecting the touch-action axis lock',async()=>{
  await load('#box{scroll-snap-type:both mandatory}#start,#target{position:absolute;top:0;left:0;width:60px;height:60px;scroll-snap-align:start}#target{top:100px;left:100px}',
    '<div id=start></div><div id=target></div>');
  const touch={pointerType:'touch',pointerId:42};
  const position=()=>run('[box.scrollLeft,box.scrollTop]');
  await call('click',150,140,{...touch,phase:'down'});
  await call('move',70,60,touch);
  expect(await position()).toEqual([80,80]);
  await call('click',70,60,{...touch,phase:'up'});
  expect(await position()).toEqual([100,100]);
  await run('box.scrollTo(0,0);box.style.touchAction="pan-y"');
  await call('click',150,140,{...touch,phase:'down'});
  await call('move',80,60,touch);
  await call('click',80,60,{...touch,phase:'up'});
  expect(await position()).toEqual([0,100]);
});
