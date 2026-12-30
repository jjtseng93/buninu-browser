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
test('CSS directional targets follow IDs without altering tab order or overriding native editing',async()=>{
 await exercise(`<button id="a" style="nav-right:#Dest;nav-left:#disabled;nav-up:#hidden;nav-down:#a">go</button>
   <button disabled id="disabled">no</button><div id="hidden" hidden>no</div>
   <div id="Dest" style="nav-left:#a CURRENT">there</div>
   <input id="field" style="nav-right:#a" value="edit">`,async({evaluate,key,focus})=>{
   await focus('a');
   for(const arrow of ['ArrowLeft','ArrowUp','ArrowDown']) expect(await key(arrow)).toBe('a');
   await evaluate("a.addEventListener('keydown',e=>e.preventDefault(),{once:true})");
   expect(await key('ArrowRight')).toBe('a');
   expect(await key('ArrowRight',8)).toBe('a');
   expect(await key('ArrowRight')).toBe('Dest');
   expect(await evaluate('document.activeElement.tabIndex')).toBe(-1);
   expect(await key('ArrowLeft')).toBe('a');
   await focus('Dest');
   expect(await key('Tab')).toBe('field');
   expect(await key('ArrowRight')).toBe('field');
 });
},25000);

test('a named local frame can receive directional focus and return it to the root',async()=>{
 await exercise(`<button id="here" style='nav-down:#there "Panel"'>here</button>
   <iframe id="child" name="Panel" srcdoc="<button id='there' style='nav-up:#here root'>there</button>"></iframe>`,
   async({evaluate,key,focus})=>{
     await evaluate(`new Promise(resolve=>{
       const panel=document.getElementById('child');
       if(panel.contentDocument?.getElementById('there'))resolve();
       else panel.addEventListener('load',()=>resolve(),{once:true});
     })`);
     await focus('here');
     expect(await key('ArrowDown')).toBe('child');
     expect(await evaluate("document.getElementById('child').contentDocument.activeElement.id")).toBe('there');
     expect(await key('ArrowUp')).toBe('here');
   });
},25000);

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

test('grid focus follows table spans and live row placement with independent flow and wrap',async()=>{
 await exercise(`<table id="grid" focusgroup="grid rowflow colwrap">
  <tbody>
   <tr><td id="a" tabindex="0" rowspan="2">a</td><td id="b" tabindex="0" colspan="2">b</td></tr>
   <tr id="middle"><td id="c" tabindex="0">c</td><td id="d" tabindex="0">d</td></tr>
   <tr><td id="e" tabindex="0">e</td><td>skip</td><td id="f" tabindex="0">f</td></tr>
  </tbody></table>`,async({key,focus,evaluate})=>{
   await focus('a');
   expect(await key('ArrowDown')).toBe('e');
   expect(await key('ArrowRight')).toBe('f');
   expect(await key('ArrowDown')).toBe('b');
   expect(await key('ArrowDown')).toBe('c');
   expect(await key('ArrowLeft')).toBe('a');
   await focus('f');
   expect(await key('ArrowRight')).toBe('a');
   await focus('e');
   await evaluate("e.addEventListener('keydown',()=>middle.remove(),{once:true})");
   expect(await key('ArrowUp')).toBe('b');
   await evaluate("grid.focusGroup='grid wrap rowflow'");
   await focus('b');
   expect(await key('ArrowRight')).toBe('b');
 });
},20000);

test('reading flow follows logical grid tracks and keeps invoked popovers next to their trigger',async()=>{
 await exercise(`<style>
    #grid{display:grid;grid-template-areas:'d b' 'c a';writing-mode:vertical-lr;reading-flow:grid-rows}
    #panel{reading-flow:source-order}
  </style>
  <button id="before">Before</button>
  <div id="grid">
    <button id="a" style="grid-area:a" tabindex="1">A</button>
    <button id="b" style="grid-area:b" popovertarget="panel">B</button>
    <button id="c" style="grid-area:c">C</button>
    <button id="d" style="grid-area:d">D</button>
  </div>
  <div popover id="panel"><button id="x">X</button><button id="y" style="reading-order:-1">Y</button></div>`,
 async({key,focus,evaluate})=>{
   await evaluate("document.getElementById('b').click()");
   await focus('before');
   for(const id of ['d','b','y','x','c','a'])expect(await key('Tab')).toBe(id);
   expect(await key('Tab',8)).toBe('c');
   await evaluate("document.getElementById('panel').hidePopover();document.getElementById('grid').style.readingFlow='grid-columns'");
   await focus('before');
   for(const id of ['d','c','b','a'])expect(await key('Tab')).toBe(id);
 });
},30000);
