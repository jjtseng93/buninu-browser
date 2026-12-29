import {test, expect} from 'bun:test';
import {cursorValue} from '../lib/style/cursor.js';
import {RendererHost} from '../lib/renderer/host.js';

test('cursor candidates require a keyword fallback and exactly two unitless hotspot coordinates', () => {
  expect(cursorValue('url(hand) 2 calc(4 - 7), POINTER')).toBe('url("hand") 2 -3, pointer');
  const choice = 'light-dark(image-set("one" 1x, "two" 2x), url(dark)) 4 0, grab';
  expect(cursorValue(choice)).toBe('light-dark(image-set(url("one") 1x, url("two") 2x), url("dark")) 4 0, grab');
  expect(cursorValue(choice, false, 'dark')).toBe('url("dark") 4 0, grab');
  for (const value of ['url(hand)', 'url(hand), inherit', 'url(hand) 2, text',
    'url(hand) 1px 4px, move', 'url(hand) 0 0 default', 'light-dark(url(a), linear-gradient(red, blue)), auto']) {
    expect(cursorValue(value)).toBe(null);
  }
});

test('cursor readback inherits resolved hotspots and switches discretely on keyframes', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://cursor.test/page/', contentType:'text/html', source:`<!doctype html>
      <style>body{font-size:20px;cursor:url(hand.cur) calc(7 * sign(1em - 18px)) 0, auto}
      div{font-size:10px}button{appearance:base}</style>
      <div></div><button>OK</button><a href="#">Link</a>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate', `(()=>{
      const box=document.querySelector('div'),button=document.querySelector('button');
      const read=node=>getComputedStyle(node).cursor;
      const values=[read(box),read(button),read(document.querySelector('a'))];
      button.disabled=true;
      values.push(read(button));
      const effect=box.animate({cursor:['default','none']},{duration:1000,fill:'both'});
      effect.pause();effect.currentTime=499;
      values.push(read(box));effect.currentTime=500;
      return [...values, read(box)];
    })()`)).toEqual(['url("https://cursor.test/page/hand.cur") 7 0, auto','default','pointer','not-allowed','default','none']);
  } finally { await host.close(); }
},30000);
