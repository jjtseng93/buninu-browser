import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function actions(source, run) {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('setUserAgent','Mozilla/5.0 (X11; Linux aarch64)');
    await host.call('loadDocument',{url:'https://keys.test/',source:'<!doctype html>'+source});
    await host.call('whenLoaded');
    await run(js=>host.call('evaluate',js), (key,modifiers=9)=>host.call('press',key,{modifiers}));
  } finally {host.close();}
}

test('access keys honor modifiers, cancellation, disabled and inert state, shadow trees and live attributes', async () => {
  await actions(`<div hidden><button accesskey=g></button></div>
    <button disabled accesskey=g></button><div inert><button accesskey=g></button></div>
    <div id=host></div><button id=next accesskey=n>Next</button>`, async (js,press)=>{
    expect(await js(`globalThis.calls=[];globalThis.inner=document.getElementById('host').attachShadow({mode:'closed'});
      inner.innerHTML='<button accesskey="bad g x" id="key">Go</button>';
      globalThis.button=inner.firstElementChild;
      button.addEventListener('click',e=>calls.push([inner.activeElement===button,button.matches(':focus-visible'),
        e.isTrusted,e.pointerId,e.pointerType,e.detail,e.clientX,e.offsetX,e.offsetY]));
      document.addEventListener('keydown',e=>{if(e.key==='n')e.preventDefault()});
      document.getElementById('next').onclick=()=>calls.push('next');
      button.accessKeyLabel`)).toBe('Alt+Shift+g');
    await press('g',1);await press('g',3);await press('x');await press('n');
    expect(await js('calls')).toEqual([]);
    await press('G');
    expect(await js('calls')).toEqual([[true,true,true,-1,'',0,0,0,0]]);
    await js("button.accessKey='x';button.disabled=true");
    await press('x');
    await js('button.disabled=false');
    await press('g');await press('x');
    expect(await js('[button.accessKeyLabel,calls.length]')).toEqual(['Alt+Shift+x',2]);
  });
},30000);

test('access keys select or toggle options with input, change and selectedness dirtiness', async () => {
  await actions(`<select><option>A</option><option accesskey=b>B</option></select>
    <select multiple><option selected>C</option><option accesskey=d>D</option></select>`,async (js,press)=>{
    await js(`globalThis.log=[];globalThis.groups=document.querySelectorAll('select');
      for(const type of ['input','change'])document.addEventListener(type,e=>log.push(e.type+':'+e.target.selectedOptions.length));
    `);
    await press('b');await press('b');await press('d');
    expect(await js(`groups[0].options[1].defaultSelected=true;
      groups[0].options[1].defaultSelected=false;
      [groups[0].value,Array.from(groups[1].selectedOptions,o=>o.value),log]`))
      .toEqual(['B',['C','D'],['input:1','change:1','input:2','change:2']]);
    await press('d');
    expect(await js('log.slice(-2)')).toEqual(['input:1','change:1']);
  });
},30000);
