import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function exercise(html,run) {
  const host=new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument',{url:'https://focus.test/',source:'<!doctype html><body>'+html});
    const evaluate=code=>host.call('evaluate',code);
    const focus=id=>evaluate('document.getElementById('+JSON.stringify(id)+').focus()');
    const key=async (key,modifiers=0)=>{
      await host.call('press',key,{modifiers});
      return evaluate('document.activeElement.id');
    };
    await run({evaluate,key,focus});
  }finally{await host.close()}
}
test('focus group navigation observes live tokens, logical axes, cancellation, hidden and negative stops',async()=>{
 await exercise(`<div focusgroup="toolbar" id="group" dir="rtl">
   <button id="a">first</button><button disabled>disabled</button>
   <button style="display:none">hidden</button><div tabindex="-1" id="neg">negative</div>
   <div><button id="b">second</button></div>
  </div>`,async({evaluate,key,focus})=>{
   await focus('a');
   expect(await key('ArrowRight')).toBe('a');
   expect(await key('ArrowLeft')).toBe('b');
   expect(await key('ArrowDown')).toBe('b');
   expect(await evaluate(`(()=>{
     const list=group.focusGroup;
     group.focusGroup='wrap menu'; b.focusGroupStart=true;
     return [list===group.focusGroup,list.value,list.supports('grid'),b.hasAttribute('focusgroupstart')];
   })()`)).toEqual([true,'wrap menu',true,true]);
   expect(await key('ArrowDown')).toBe('a');
   await focus('neg');
   expect(await key('ArrowDown')).toBe('b');
   await evaluate("b.addEventListener('keydown',e=>e.preventDefault(),{once:true})");
   expect(await key('ArrowDown')).toBe('b');
 });
},20000);

test('Tab uses a remembered entry or focusgroupstart and preserves independent stops',async()=>{
 await exercise(`<button id="before">before</button>
   <div focusgroup="toolbar" id="toolbar"><button id="a">a</button><button id="b" focusgroupstart>b</button>
    <button id="opt" focusgroup="none">independent</button>
    <button id="c">c</button><button id="d">d</button>
   </div><button id="after">after</button>`,async({key,focus,evaluate})=>{
   await focus('before');
   expect(await key('Tab')).toBe('b');
   expect(await key('ArrowLeft')).toBe('a');
   expect(await key('Tab')).toBe('opt');
   expect(await key('Tab',8)).toBe('a');
   await evaluate("document.getElementById('toolbar').focusGroup.add('nomemory')");
   expect(await key('Tab')).toBe('opt');
   expect(await key('Tab',8)).toBe('b');
   expect(await key('ArrowRight')).toBe('c');
   expect(await key('Tab')).toBe('after');
 });
},20000);
