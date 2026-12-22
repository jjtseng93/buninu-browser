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
