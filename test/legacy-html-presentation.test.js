import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source, code) {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://legacy.test/', contentType:'text/html', source:'<!doctype html>' + source});
    await host.call('whenLoaded');
    return await host.call('evaluate', '(() => {' + code + '})()');
  } finally { await host.close(); }
}

test('center positions inline and fixed-width block children until CSS overrides alignment', async () => {
  expect(await page('<center style="width:300px"><div style="width:80px;height:10px"></div><span style="display:inline-block;width:60px;height:10px"></span></center>', `
    const c=document.querySelector("center"), s=getComputedStyle(c);
    const offsets=()=>[...c.children].map(child=>child.getBoundingClientRect().x-c.getBoundingClientRect().x);
    const result=[s.display,s.textAlign,offsets()];
    c.style.textAlign="left";
    return [...result,offsets()];
  `)).toEqual(['block','-webkit-center',[110,120],[0,0]]);
});

test('font hints use legacy colors, sizes and face below author rules and update after mutations', async () => {
  expect(await page('<style>.override {font:20px serif;color:green}</style><font color=red size=+2 face=monospace>X</font>', `
    const f=document.querySelector("font");
    function read(){const s=getComputedStyle(f);return [s.color,s.fontSize,s.fontFamily]}
    const result=[read()];
    f.color='chucknorris'; f.size='-5'; f.face='sans-serif'; result.push(read());
    f.color='00ff00'; f.size='9'; result.push(read());
    f.className='override'; result.push(read());
    return result;
  `)).toEqual([['rgb(255, 0, 0)','24px','monospace'],['rgb(192, 0, 0)','10px','sans-serif'],
    ['rgb(0, 255, 0)','48px','sans-serif'],['rgb(0, 128, 0)','20px','serif']]);
});
