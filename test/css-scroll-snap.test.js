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
