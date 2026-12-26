import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {loadGraphics} from '../lib/renderer/page-renderer.js';

async function page(source, verify) {
  const host=new RendererHost({timeout:20000});
  try {
    const {CanvasKit:kit}=await loadGraphics();
    await host.call('resize',340,110,1);
    await host.call('loadDocument',{url:'https://selection.test/',source:'<!doctype html>'+source});
    const colors=async()=>{
      const image=kit.MakeImageFromEncoded(Buffer.from(await host.call('screenshot'),'base64'));
      try {
        const pixels=image.readPixels(0,0,{width:image.width(),height:image.height(),colorType:kit.ColorType.RGBA_8888,
          alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB});
        const counts=new Map();
        for(let i=0;i<pixels.length;i+=4) {
          const rgb=(pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2];
          counts.set(rgb,(counts.get(rgb)??0)+1);
        }
        return rgb=>counts.get(rgb)??0;
      } finally {image.delete();}
    };
    await verify(script=>host.call('evaluate',script),colors);
  } finally {host.close();}
}

test('selection paints inherited colors, custom properties and highlight-only mutations',async()=>{
  await page(`<style>
    body{font:bold 32px/1.5 monospace;background:white;color:black}
    .on{--ink:#ca1944;--paint:#fbe031}
    .on::selection{color:var(--ink);background:var(--paint)}
    .on span::selection{background-color:#6fce54}
    .on span{--ink:blue;color:#286f98}
    </style><div class=on id=box>MMMM<span>MMMM</span></div>`,async(run,colors)=>{
    await run("getSelection().selectAllChildren(document.getElementById('box'))");
    const read=`(()=>{const s=getComputedStyle(document.querySelector('span'),'::selection');
      return [s.color,s.backgroundColor,s.getPropertyValue('--ink'),getSelection().toString()]})()`;
    expect(await run(read)).toEqual(['rgb(202, 25, 68)','rgb(111, 206, 84)','blue','MMMMMMMM']);
    let count=await colors();
    for(const rgb of [0xfbe031,0xca1944,0x6fce54]) expect(count(rgb)).toBeGreaterThan(50);
    expect(count(0x3874f2)).toBe(0);
    await run("document.getElementById('box').style.setProperty('--paint','#1a348a')");
    count=await colors();
    expect(count(0x1a348a)).toBeGreaterThan(100);
    expect(count(0xfbe031)).toBe(0);
    await run("document.getElementById('box').className=''");
    count=await colors();
    expect(count(0x3874f2)).toBeGreaterThan(100);
    expect(count(0x6fce54)).toBe(0);
  });
},30000);

test('one author color disables both UA colors and transparent selection removes the underlying ink',async()=>{
  await page(`<style>body{background:white;color:black;font:bold 32px monospace}
    p{margin:0}p::selection{color:#cc2255}
    .hide::selection{color:transparent;background:rgba(0,0,255,.5)}
    .bg::selection{background:#ddffaa}</style><p>MMMM</p>`,async(run,colors)=>{
    await run("getSelection().selectAllChildren(document.querySelector('p'))");
    let count=await colors();
    expect(count(0xcc2255)).toBeGreaterThan(50);
    expect(count(0x3874f2)).toBe(0);
    await run("document.querySelector('p').className='hide'");
    count=await colors();
    expect(count(0)).toBe(0);
    expect(count(0x7f7fff)+count(0x8080ff)).toBeGreaterThan(500);
    await run("document.querySelector('p').className='bg'; document.styleSheets[0].deleteRule(2)");
    count=await colors();
    expect(count(0xddffaa)).toBeGreaterThan(500);
    expect(count(0)).toBeGreaterThan(50);
  });
},30000);

test('text controls share selection ink and repaint without changing their value or range',async()=>{
  await page(`<style>input,textarea{font:bold 28px monospace;width:280px;height:40px;display:block}
    :root::selection{background:#11aabb;color:#bc3489}
    .change::selection{background:#f173ab;color:#228939}</style>
    <input value=MMMMMM><textarea>MMMMMM</textarea>`,async(run,colors)=>{
    for(const tag of ['input','textarea']) {
      await run("(()=>{const e=document.querySelector('"+tag+"');e.focus();e.setSelectionRange(1,5)})()");
      let count=await colors();
      expect(count(0x11aabb)).toBeGreaterThan(100);
      expect(count(0xbc3489)).toBeGreaterThan(50);
      await run("document.activeElement.className='change'");
      count=await colors();
      expect(count(0x11aabb)).toBe(0);
      expect(count(0xf173ab)).toBeGreaterThan(100);
      expect(count(0x228939)).toBeGreaterThan(50);
      expect(await run("(()=>{const e=document.activeElement;return [e.value,e.selectionStart,e.selectionEnd]})()")).toEqual(['MMMMMM',1,5]);
    }
  });
},30000);

test('selection can reveal transparent text and cover preserved spaces after an unselected paint',async()=>{
  await page(`<style>body{background:white;font:bold 32px/1.25 monospace}
    div{white-space:pre;color:transparent}
    div::selection{color:#ab3519;background-color:#60c6e0}</style><div>MMMM</div><div>    </div>`,async(run,colors)=>{
    const select=i=>run("getSelection().selectAllChildren(document.querySelectorAll('div')["+i+"])");
    let count=await colors();
    expect(count(0x60c6e0)+count(0xab3519)).toBe(0);
    await select(0);
    count=await colors();
    expect(count(0xab3519)).toBeGreaterThan(50);
    expect(count(0x60c6e0)).toBeGreaterThan(500);
    await select(1);
    count=await colors();
    expect(count(0xab3519)).toBe(0);
    expect(count(0x60c6e0)).toBeGreaterThan(500);
    await run("getSelection().removeAllRanges()");
    count=await colors();
    expect(count(0x60c6e0)+count(0xab3519)).toBe(0);
  });
},30000);
