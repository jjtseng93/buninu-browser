import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('sampling a registered string keeps attribute provenance through keyframes and aliases',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://attribute.test/',source:`<!doctype html>
      <style>
        @property --path { syntax:"<string>"; inherits:false; initial-value:"none" }
        @keyframes swap { from { --path:"empty" } to { --path:attr(data-path) } }
        #box { animation: swap 2s -1.5s linear paused; --alias:var(--path); background-image:image-set(var(--alias)) }
      </style>
      <div id="box" data-path="secret.png"></div>`});
    expect(await host.call('evaluate',`(()=>{
      const read=()=>[getComputedStyle(box).getPropertyValue("--path"),getComputedStyle(box).backgroundImage];
      const before=read();
      box.setAttribute("data-path","other.png");
      return [before,read()];
    })()`)).toEqual([['"secret.png"','none'],['"other.png"','none']]);
  }finally{await host.close();}
},30000);
