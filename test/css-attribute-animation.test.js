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

test('CSS animation composition combines the underlying value with each keyframe independently',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://attribute.test/',source:`<!doctype html>
      <style>
        @property --level { syntax:"<number>"; inherits:false; initial-value:0 }
        @keyframes mixed {
          from { --level:4; width:10px }
          to { animation-composition:replace; --level:8; width:20px }
        }
        div { --level:attr(data-level type(<number>)); width:50px; animation:mixed 2s -1s linear paused }
        #a { animation-composition:add }
      </style>
      <div id="a" data-level="2"></div><div id="b" data-level="2"></div>`});
    expect(await host.call('evaluate',`(()=>{
      const read=element=>{ const style=getComputedStyle(element);
        return [style.animationComposition,style.width,style.getPropertyValue('--level')]; };
      const initial=[read(a),read(b)];
      b.style.animationComposition='accumulate';
      a.style.animationComposition='replace';
      return [...initial,read(a),read(b)];
    })()`)).toEqual([['add','40px','7'],['replace','15px','6'],['replace','15px','6'],['accumulate','40px','7']]);
  }finally{await host.close();}
},30000);
