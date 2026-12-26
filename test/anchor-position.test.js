import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('named anchors position adjacent boxes, update after movement and flip on overflow', async () => {
  const host = new RendererHost();
  try {
    await host.call('resize',320,200,1);
    await host.call('loadDocument',{url:'https://example.test/',contentType:'text/html',source:`
      <style>
        body { margin:0 }
        main { position:relative; width:250px; height:150px; margin:10px }
        #anchor { margin-left:70px; width:60px; height:25px; anchor-name:--menu }
        aside { position:absolute; width:30px; height:20px; position-anchor:--menu }
        #area { position-area:top center; position-try-fallbacks:flip-block }
        #edges { top:anchor(bottom); left:anchor(--menu right) }
        @position-try --below { top:anchor(bottom); bottom:auto }
        #named { left:anchor(50%); bottom:anchor(top); position-try-fallbacks:--absent, --below }
        #missing { top:anchor(--unknown bottom, 12px); left:0 }
      </style>
      <main><div id="anchor"></div><aside id="area"></aside><aside id="edges"></aside><aside id="missing"></aside><aside id="named"></aside></main>`});
    const coordinates = () => host.call('evaluate', `['anchor','area','edges','missing','named'].map(id=>{
      const r=document.getElementById(id).getBoundingClientRect();return [r.x,r.y];
    })`);
    expect(await coordinates()).toEqual([[80,10],[95,35],[140,35],[10,22],[110,35]]);
    await host.call('evaluate', "document.getElementById('anchor').style.marginLeft='100px'");
    expect(await coordinates()).toEqual([[110,10],[125,35],[170,35],[10,22],[140,35]]);
    await host.call('evaluate', "document.getElementById('edges').style.left='calc(anchor(--menu right) + 0.5rem)'");
    expect((await coordinates())[2]).toEqual([178,35]);
    expect(await host.call('evaluate', `[
      CSS.supports('anchor-name','--menu'),CSS.supports('position-anchor','--menu'),
      CSS.supports('top','anchor(bottom)'),CSS.supports('position-area','top center'),
      CSS.supports('position-try-fallbacks','flip-block'),CSS.supports('position-area','top bottom'),
      CSS.supports('left','anchor(--menu bogus)')]`)).toEqual([true,true,true,true,true,false,false]);
  } finally { await host.close(); }
},20000);

test('a flipped anchor percentage exposes the selected opposite inset and follows DOM reordering', async () => {
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://example.test/',source:`<!doctype html><style>
      body{margin:0}section{width:100px;height:100px;anchor-name:--ref}
      aside{position:absolute;position-anchor:--ref;position-try-fallbacks:flip-block;width:100px;height:100px;
        bottom:anchor(calc(20% * sibling-index()))}
    </style><main><section></section><aside id=tip></aside></main>`});
    const read = '[getComputedStyle(tip).top,tip.getBoundingClientRect().top]';
    expect(await host.call('evaluate',read)).toEqual(['60px',60]);
    expect(await host.call('evaluate','tip.before(document.createElement("span"));'+read)).toEqual(['40px',40]);
  } finally {host.close();}
},15000);

test('fixed overlays choose a fitting side in viewport coordinates after scrolling', async () => {
  const host = new RendererHost();
  try {
    await host.call('resize',320,200,1);
    await host.call('loadDocument',{url:'https://example.test/',contentType:'text/html',source:`
      <style>
        body {margin:0;height:1200px;padding-top:400px}
        main {width:80px;height:20px;anchor-name:--button}
        aside {position:fixed;position-anchor:--button;left:anchor(left);
          top:calc(anchor(bottom) + 4px);width:120px;height:70px;position-try-fallbacks:flip-block}
        nav {position:fixed;top:10px;height:10px;width:60px;anchor-name:--fixed}
        footer {position:fixed;position-anchor:--fixed;top:anchor(bottom);width:60px;height:10px}
      </style>
      <main></main><nav></nav><aside></aside><footer></footer>`});
    const read = y => host.call('evaluate', `scrollTo(0,${y});['main','aside','footer'].map(tag=>document.querySelector(tag).getBoundingClientRect().top)`);
    expect(await read(320)).toEqual([80,104,20]);
    expect(await read(250)).toEqual([150,76,20]);
    expect(await read(340)).toEqual([60,84,20]);
  } finally {host.close();}
},15000);
