import {expect,test} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';
import {NetworkService} from '../lib/network/network-service.js';

async function fixture(tabControls=false) {
  const network = new NetworkService({fetch:async url=>new Response(`<!doctype html>
    <script>
      window.events = [];
      addEventListener("move",e=>events.push([e.type,e.isTrusted,screenX,screenTop]));
      addEventListener("resize",e=>events.push([e.type,e.isTrusted,outerWidth,outerHeight]));
      document.addEventListener("visibilitychange",e=>events.push([e.type,e.isTrusted,document.visibilityState]));
    </script>
    ${new URL(url).pathname === '/frame' ? '<iframe srcdoc="Hello"></iframe>' : ''}`,
    {headers:{'content-type':'text/html'}})});
  return createBrowser({network,spareRenderer:false,persistent:false,tabControls,
    initialViewport:{width:480,height:320},rendererTimeout:15000});
}

test('minimizing preserves the viewport and changes the active document tree exactly once',async()=>{
  const browser = await fixture(), c = browser.context;
  try {
    await c.navigate('https://visible.test/frame');
    const rect = await c.minimizeWindow(c.url);
    expect(rect).toEqual({x:0,y:0,width:480,height:320});
    await c.minimizeWindow();
    expect(await c.evaluate('[document.hidden,frames[0].document.hidden,innerWidth,innerHeight]'))
      .toEqual([true,true,480,320]);
    await c.setWindowRect(rect);
    expect(await c.evaluate('[document.hidden,frames[0].document.hidden,events]'))
      .toEqual([false,false,[['visibilitychange',true,'hidden'],['visibilitychange',true,'visible']]]);
    await c.minimizeWindow();
    await c.navigate('https://other.test/destination');
    expect(await c.evaluate("performance.getEntriesByType('visibility-state').map(e=>e.name)")).toEqual(['hidden']);
    expect(await c.setWindowRect(null)).toEqual(rect);
    expect(await c.evaluate('document.visibilityState')).toBe('visible');
  } finally { await browser.close(); }
},30000);

test('the tabbed shell reports and replays real viewport size and position',async()=>{
  const browser = await fixture(true), c = browser.context;
  try {
    await c.navigate('https://visible.test/');
    const position = {x:50,y:-12,width:570,height:385};
    expect(await c.setWindowRect(position)).toEqual(position);
    await c.setWindowRect(position);
    expect(await c.evaluate('[screenLeft,screenY,innerWidth,innerHeight,events]'))
      .toEqual([50,-12,570,385,[['move',true,50,-12],['resize',true,570,385]]]);
    await c.evaluate('addEventListener("pointermove",e=>events.push([e.screenX,e.screenY]))');
    await c.move(55,47);
    expect(await c.evaluate('events.at(-1)')).toEqual([105,35]);
    await expect(c.setWindowRect({width:-1})).rejects.toThrow('Invalid window width');
    expect(await c.getWindowRect()).toEqual(position);
    await c.navigate('https://other.test/');
    expect(await c.evaluate('[screenX,screenTop,outerWidth,outerHeight]')).toEqual([50,-12,570,385]);
  } finally { await browser.close(); }
},30000);
