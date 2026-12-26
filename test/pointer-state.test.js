import {test,expect} from "bun:test";
import {RendererHost} from "../lib/renderer/host.js";

const source=`<!doctype html><style>
 body {margin:0} .box {height:80px;width:150px}
 #child {width:90px;height:60px}
 #box:hover {background-color:lime} #box:active #child {color:red}
 #box:hover + .box {color:blue}
 #box:focus-visible {color:green}
 </style><div class=box id=box tabindex=0><div id=child></div></div>
 <div class=box id=next></div>
 <script>
 const child=document.getElementById('child'),box=document.getElementById('box'),next=document.getElementById('next');
 const events=[];
 const state=()=>[box.matches(':hover'),!!document.querySelector('#child:hover'),child.matches(':active'),
   box.matches(':active'),getComputedStyle(box).backgroundColor,getComputedStyle(child).color,getComputedStyle(next).color];
 for(const type of ['pointerover','pointerdown','pointerup','click'])child.addEventListener(type,()=>events.push([type,...state()]));
 </script>`;

async function pointer(run) {
 const host=new RendererHost({timeout:20000});
 try {
   await host.call('loadDocument',{url:'https://input.test/',source});
   await run((...a)=>host.call(...a), js=>host.call('evaluate',js));
 } finally {await host.close()}
}

test('hover and active propagate to ancestors, restyle siblings and change before trusted listeners run',async()=>{
 await pointer(async(call,evaluate)=>{
   expect(await evaluate('state().slice(0,4)')).toEqual([false,false,false,false]);
   await call('move',15,20);
   await call('click',15,20,{phase:'down'});
   expect(await evaluate('state()')).toEqual([true,true,true,true,'rgb(0, 255, 0)','rgb(255, 0, 0)','rgb(0, 0, 255)']);
   await call('click',15,20,{phase:'up'});
   expect(await evaluate('events.map(e=>e.slice(0,5))')).toEqual([
     ['pointerover',true,true,false,false],['pointerdown',true,true,true,true],
     ['pointerup',true,true,false,false],['click',true,true,false,false],
   ]);
   await call('move',10,90);
   expect(await evaluate('state().slice(0,5)')).toEqual([false,false,false,false,'rgba(0, 0, 0, 0)']);
   expect(await evaluate('next.matches(":hover")')).toBe(true);
   expect(await evaluate('child.dispatchEvent(new MouseEvent("mousedown")); child.matches(":active")')).toBe(false);
 });
},30000);

test('keyboard modality restores focus indication after a pointer click',async()=>{
 await pointer(async(call,evaluate)=>{
   await call('click',12,24);
   expect(await evaluate('[box.matches(":focus"),box.matches(":focus-visible")]')).toEqual([true,false]);
   await call('press','a');
   expect(await evaluate('[box.matches(":focus-visible"),getComputedStyle(box).color]')).toEqual([true,'rgb(0, 128, 0)']);
   expect(await evaluate('events.map(e=>[e[0],e[3]])')).toEqual([['pointerdown',true],['pointerup',false],['click',false]]);
 });
},30000);

test('a click on non-focusable text preserves the focus indication for script focus',async()=>{
 await pointer(async(call,evaluate)=>{
   await evaluate("next.addEventListener('click',()=>box.focus())");
   await call('move',14,95);
   await call('click',14,95,{phase:'down'});
   await call('click',14,95,{phase:'up'});
   expect(await evaluate('[box.matches(":focus-visible"),getComputedStyle(box).color]')).toEqual([true,'rgb(0, 128, 0)']);
 });
},30000);

test('links track href without exposing visited history and nonprimary button presses are active',async()=>{
 await pointer(async(call,evaluate)=>{
   expect(await evaluate(`(()=>{
    const a=document.createElement('a');
    const initially=a.matches(':any-link');a.setAttribute('href','');
    return [initially,a.matches(':link'),a.matches(':any-link'),a.matches(':visited')];
   })()`)).toEqual([false,true,true,false]);
   await call('move',15,20);
   for (const button of [1,2]) {
     await call('click',15,20,{phase:'down',button});
     expect(await evaluate('child.matches(":active")')).toBe(true);
     await call('click',15,20,{phase:'up',button});
     expect(await evaluate('child.matches(":active")')).toBe(false);
   }
 });
},30000);

test('focus and blur handlers see the new style and default focus rings stay local', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://focus.test/', source:`<!doctype html>
      <style>
        body {margin:0}
        div {height:40px}
        section:focus-within {color:green}
        #author:focus-visible {outline:5px solid blue}
        #off {outline:none}
      </style>
      <section><div id=author tabindex=0>target</div></section>
      <div id=plain tabindex=0>plain</div><div id=other tabindex=0>other</div>
      <div id=off tabindex=0>opt out</div>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const t=document.getElementById('author'), p=document.getElementById('plain'),
        q=document.getElementById('other'), off=document.getElementById('off');
      const live=getComputedStyle(t), parent=getComputedStyle(t.parentElement), events=[];
      function read(){events.push([t.matches(':focus-visible'),parent.color,live.outlineStyle,live.outlineColor]);}
      t.onfocus=read;t.onblur=read;t.focus();t.blur();
      const ring=x=>getComputedStyle(x).outlineStyle;
      p.focus();events.push([ring(p),getComputedStyle(p).outlineWidth,ring(q)]);
      q.focus();events.push([ring(p),ring(q)]);
      off.focus();events.push([ring(off),ring(q)]);
      return events;
    })()`)).toEqual([[true,'rgb(0, 128, 0)','solid','rgb(0, 0, 255)'],
      [false,'rgb(0, 0, 0)','none','rgb(0, 0, 0)'],['auto','1px','none'],['none','auto'],['none','none']]);
    await host.call('click',20,60);
    expect(await host.call('evaluate',"getComputedStyle(document.getElementById('plain')).outlineStyle")).toBe('none');
    await host.call('press','a');
    expect(await host.call('evaluate',"getComputedStyle(document.getElementById('plain')).outlineStyle")).toBe('auto');
  } finally {host.close();}
},30000);

test('pointer activation through a label preserves the control keyboard indicator policy', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://focus.test/',source:`<!doctype html>
      <style>body{margin:0}label{display:block;height:40px}</style>
      <label for=check>Checkbox</label><label for=text>Text</label>
      <input id=check type=checkbox><input id=text>`});
    await host.call('whenLoaded');
    const read=()=>host.call('evaluate',"[document.activeElement.id, document.activeElement.matches(':focus-visible')]");
    await host.call('click',20,15);
    expect(await read()).toEqual(['check',false]);
    await host.call('click',20,55);
    expect(await read()).toEqual(['text',true]);
    await host.call('press','Escape');
    await host.call('evaluate',"document.querySelector('label').click()");
    expect(await read()).toEqual(['check',true]);
  } finally {host.close();}
},30000);
