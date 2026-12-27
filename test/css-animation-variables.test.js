import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function sample(source, script) {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument',{url:'https://animation-vars.test/',source:'<!doctype html>'+source});
    return await host.call('evaluate','(() => {'+script+'})()');
  } finally { await host.close(); }
}

test('keyframe shorthands resolve variables separately per target and update on inheritance changes', async () => {
  const result = await sample(`<style>
    @keyframes outlineBox {
      from { border:1px solid black; width:10px }
      to { border:var(--edge, 3px solid red); width:var(--size, 20px) }
    }
    div { animation:outlineBox 1s linear -1s both paused; border:2px solid gray }
  </style><main><div></div><div style="--edge:5px solid blue; --size:40px"></div></main>`,`
    const [a,b] = document.querySelectorAll('div');
    const values = e => {
      const c = getComputedStyle(e);
      return [c.borderTopColor,c.borderRightWidth,c.width];
    };
    const data = [values(a),values(b)];
    a.parentElement.style.setProperty('--edge','7px solid lime');
    a.parentElement.style.setProperty('--size','30px');
    data.push(values(a),values(b));
    b.style.removeProperty('--edge');
    data.push(values(b));
    return data;
  `);
  expect(result).toEqual([
    ['rgb(255, 0, 0)','3px','20px'], ['rgb(0, 0, 255)','5px','40px'],
    ['rgb(0, 255, 0)','7px','30px'], ['rgb(0, 0, 255)','5px','40px'],
    ['rgb(0, 255, 0)','7px','40px']
  ]);
});

test('border color keyframes interpolate independent sides, currentColor and inherited colors',async () => {
  expect(await sample('<main style="border-color:red"><div style="color:blue;border:1px solid"></div></main>',`
    const e = document.querySelector('div');
    const a = e.animate([
      {borderColor:'currentcolor',borderLeftColor:'inherit'},
      {borderColor:'red blue lime black'}
    ],1000);
    a.pause();
    a.currentTime = 500;
    const s = getComputedStyle(e);
    return [s.borderTopColor,s.borderRightColor,s.borderBottomColor,s.borderLeftColor];
  `)).toEqual(['rgb(128, 0, 128)','rgb(0, 0, 255)','rgb(0, 128, 128)','rgb(128, 0, 0)']);
});
