import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('offset dimensions match Chromium under transforms, overrides, layout changes and foreign receivers', async () => {
  const source = readFileSync(new URL('./fixtures/offset-dimensions-cases.js', import.meta.url), 'utf8');
  const expected = JSON.parse(readFileSync(new URL('./fixtures/offset-dimensions-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://offset-dimensions.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    expect(await host.call('evaluate', 'window.probeResult')).toEqual(expected);
  } finally { host.close(); }
}, 15000);

test('offset dimensions stay untransformed while client rectangles reflect the transform', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://offset-dimensions.test/', source:'<!doctype html><div style="width:40px;height:20px;padding:3px;border:2px solid;transform:scale(2,3)"></div>'});
    expect(await host.call('evaluate', `(()=>{
      const e=document.querySelector('div'),r=e.getBoundingClientRect();
      return [e.offsetWidth,e.offsetHeight,r.width,r.height,e.clientWidth,e.clientHeight];
    })()`)).toEqual([50,30,100,90,46,26]);
  } finally { host.close(); }
}, 10000);

test('offset coordinates ignore transformed and scrolled ancestors between a box and its offsetParent',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://offset-dimensions.test/',source:`<!doctype html>
      <style>body{margin:0}#holder{position:relative;padding:5px;border:2px solid;transform:scale(1.5)}
        #scroller{width:100px;height:80px;overflow:auto}
        #item{margin-left:150px;width:100px;height:90px;transform:translate(30px,20px)}</style>
      <div id=holder><div id=scroller><div style="height:120px"></div><div id=item></div></div></div>`});
    expect(await host.call('evaluate',`(()=>{
      const result=[item.offsetParent===holder,item.offsetLeft,item.offsetTop];
      scroller.scrollTo(110,90);
      return result.concat(scroller.scrollLeft,scroller.scrollTop,item.offsetLeft,item.offsetTop);
    })()`)).toEqual([true,155,125,110,90,155,125]);
  } finally {host.close();}
},20000);
