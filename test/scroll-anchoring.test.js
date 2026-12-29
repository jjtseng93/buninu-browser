import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(html,code){
  const host=new RendererHost({timeout:30000});
  try {
    await host.call('loadDocument',{url:'https://anchor.test/',source:
      '<!doctype html><style>body{margin:0} .scroll{width:180px;height:100px;overflow:auto}</style>'+html});
    await host.call('whenLoaded');
    return await host.call('evaluate','(()=>{'+code+'})()');
  } finally {await host.close();}
}

test('document and element anchors use independent offsets before clamping',async()=>{
  const result=await page(`
    <div id="spacer" style="height:100px"></div>
    <section id="box" class="scroll">
      <div id="inner" style="height:100px"></div>
      <div style="height:300px"></div>
    </section>
    <div style="height:4000px"></div>`,`
    const box=document.getElementById('box');
    const top=document.getElementById('spacer'),inner=document.getElementById('inner');
    scrollTo(0,130);
    box.scrollTop=110;
    top.style.height='130px';inner.style.height='130.5px';
    const first=[scrollY,box.scrollTop];
    top.style.height='100px';inner.style.height='131px';
    const second=[scrollY,box.scrollTop];
    box.scrollTop=0;
    inner.style.height='151px';
    // At the origin the outer viewport can select a descendant of the
    // box. Separate its size change from the later scrollBy adjustment.
    const reset=[scrollY,box.scrollTop];
    top.style.height='120px';
    scrollBy(0,5);
    const relative=scrollY;
    top.style.height='140px';inner.style.height='171px';
    return [first,second,reset,relative,scrollY];
  `);
  expect(result).toEqual([[160,140.5],[130,141],[130,0],155,155]);
},40000);

test('anchoring skips opted-out subtrees and respects ancestor suppression',async()=>{
  const result=await page(`
    <section id="box" class="scroll">
      <div id="skip" style="height:60px;overflow-anchor:none"><div style="height:60px"></div></div>
      <div id="content"><div style="height:400px"></div></div>
    </section>`,`
    const box=document.querySelector('section'),skip=box.firstElementChild;
    box.scrollTop=40;
    skip.style.height='80px';
    const first=box.scrollTop;
    skip.style.height='100px';
    box.lastElementChild.style.paddingLeft='2px';
    const second=box.scrollTop;
    box.style.overflowAnchor='none';
    skip.style.height='120px';
    return [first,second,box.scrollTop];
  `);
  expect(result).toEqual([60,60,60]);
},40000);

test('scroll padding and explicit scroll changes select a new visible anchor',async()=>{
  const result=await page(`
    <section class="scroll" style="scroll-padding-top:40px">
      <div style="height:60px"></div>
      <div style="height:100px"></div>
      <div style="height:300px"></div>
    </section>`,`
    const box=document.querySelector('section'),[a,b]=box.children;
    box.scrollTop=30;
    a.style.height='80px';
    const first=box.scrollTop;
    box.scrollTop=190;
    b.style.height='120px';
    const second=box.scrollTop;
    box.scrollTop=30;
    b.style.height='160px';
    return [first,second,box.scrollTop];
  `);
  expect(result).toEqual([50,210,30]);
},40000);

test('an end margin extends the scroll range and overflow clipping constrains the search',async()=>{
  const result=await page(`
    <section class="scroll">
      <div style="height:60px"></div>
      <div style="height:30px;margin-bottom:300px"></div>
    </section>
    <section class="scroll"><div style="overflow:hidden;height:400px">
      <div style="height:60px"></div><div style="height:300px"></div>
    </div></section>`,`
    const [a,b]=document.querySelectorAll('section');
    const initial=a.scrollHeight;
    a.scrollTop=70;
    a.firstElementChild.style.height='100px';
    const offset=a.scrollTop;
    a.style.overflowAnchor='none';
    a.firstElementChild.style.height='120px';
    b.scrollTop=80;
    b.firstElementChild.firstElementChild.style.height='95px';
    return [initial,offset,a.scrollTop,b.scrollTop];
  `);
  expect(result).toEqual([390,110,110,115]);
},40000);
