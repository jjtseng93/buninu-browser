import {expect, test} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {computeElementStyle} from '../lib/style/computed-style.js';
import {RendererHost} from '../lib/renderer/host.js';
import {loadGraphics} from '../lib/renderer/page-renderer.js';
import {inputPresentation, textInputSelection} from '../lib/renderer/text-input-paint.js';

test('caret-color respects a frontend override and hides the caret during selection', () => {
  const {document, window} = parseHTMLDocument('<input value="a" style="color:blue;caret-color:red green">');
  try {
    const el = document.querySelector('input');
    el.focus();
    el.setSelectionRange(1, 1);
    const style = computeElementStyle(el);
    const read = () => textInputSelection(el, el.value, style, (part, type, props) =>
      part === 'caret' ? props.style.borderColors[3] : null)?.find(Boolean);
    expect(read()).toBe('rgba(255, 0, 0, 1)');
    inputPresentation.set(el, {color:'lime'});
    expect(read()).toBe('rgba(0, 255, 0, 1)');
    el.setSelectionRange(0, 1);
    expect(read()).toBe('rgba(0, 0, 0, 0)');
    el.setSelectionRange(1, 1);
    inputPresentation.set(el, {visible:false});
    expect(read()).toBeUndefined();
  } finally { window.happyDOM.abort(); }
});

test('caret-color validates paired colors and resolves inherited keywords at the control', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://caret.test/', source:`<!doctype html>
      <style>body{color:red;caret-color:currentcolor green}textarea{color:blue;caret-color:auto lime}</style>
      <textarea></textarea>`});
    const result = await host.call('evaluate', `(() => {
      const el = document.querySelector('textarea'), s = el.style, css = getComputedStyle(el);
      const map = el.computedStyleMap(), read = () => [css.caretColor, String(map.get('caret-color'))];
      const inherited = read();
      s.caretColor = 'red auto';
      s.caretColor = 'auto lime';
      const kept = [s.caretColor, css.caretColor];
      s.caretColor = 'var(--ink, auto red)';
      const invalid = read();
      s.setProperty('--ink', 'rgb(128 0 128) currentColor');
      const substituted = read();
      s.caretColor = 'initial';
      const initial = read();
      s.caretColor = 'light-dark(red, blue) light-dark(lime, purple)';
      s.colorScheme = 'light';
      const light = css.caretColor;
      s.colorScheme = 'dark';
      return [CSS.supports('caret-color', 'red blue'), CSS.supports('caret-color', 'auto blue'),
        inherited, kept, invalid, substituted, initial, light, css.caretColor,
        CSS.supports('caret-color', 'red marK'), CSS.supports('caret-color', 'light-dark(red, none)')];
    })()`);
    const inherited = ['rgb(0, 0, 255) rgb(0, 128, 0)', 'currentcolor rgb(0, 128, 0)'];
    expect(result).toEqual([true, false, inherited, ['red auto', 'rgb(255, 0, 0)'], inherited,
      ['rgb(128, 0, 128) rgb(0, 0, 255)', 'rgb(128, 0, 128) currentcolor'], ['rgb(0, 0, 255)', 'auto'],
      'rgb(255, 0, 0) rgb(0, 255, 0)', 'rgb(0, 0, 255) rgb(128, 0, 128)', false, false]);
  } finally { await host.close(); }
}, 25000);

test('caret-shape inherits, preserves native input advance and paints distinct block and underscore ink', async () => {
  const {CanvasKit:kit} = await loadGraphics();
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('resize', 200, 75, 1);
    await host.call('loadDocument', {url:'https://caret.test/', source:`<!doctype html>
      <style>body{background:white;caret-color:red;caret-shape:block}
      input{width:160px;border:none;outline:none;background:white;color:black;padding:5px;font:20px monospace}</style>
      <input value="00">`});
    await host.call('whenLoaded');
    const evaluate = expression => host.call('evaluate', `(()=>{const el=document.querySelector('input');${expression}})()`);
    expect(await evaluate(`el.focus();el.setSelectionRange(0,0);return [getComputedStyle(el).caretShape,
      CSS.supports('caret-shape','bar'), CSS.supports('caret-shape','box')]`)).toEqual(['block',true,false]);
    async function ink() {
      for (let frame=0; frame<9; frame++) {
        const image=kit.MakeImageFromEncoded(Buffer.from(await host.call('screenshot'),'base64'));
        try {
          const pixels=image.readPixels(0,0,{width:image.width(),height:image.height(),
            colorType:kit.ColorType.RGBA_8888,alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB});
          const xs=new Set(), ys=new Set();
          let last=-1;
          for(let i=0;i<pixels.length;i+=4) {
            const x=(i/4)%image.width();
            if(pixels[i]<80)last=Math.max(last,x);
            if(pixels[i]>pixels[i+1]+55) { xs.add(x); ys.add(Math.floor(i/4/image.width())); }
          }
          if(xs.size)return [xs.size,ys.size,last];
        } finally { image.delete(); }
        await Bun.sleep(100);
      }
      throw Error('caret did not appear');
    }
    const [width,height,right]=await ink();
    expect(width).toBeGreaterThan(5);
    expect(height).toBeGreaterThan(10);
    await evaluate("el.style.caretShape='underscore'");
    const [lineWidth,lineHeight,end]=await ink();
    expect(lineWidth).toBeGreaterThan(5);
    expect(lineHeight).toBeLessThan(4);
    expect(end).toBe(right);
    await evaluate("el.style.caretShape='initial'");
    const [barWidth,barHeight,barEnd]=await ink();
    expect(barWidth).toBeLessThan(3);
    expect(barHeight).toBeGreaterThan(10);
    expect(barEnd).toBe(right);
  } finally { await host.close(); }
}, 25000);

test('a focused input paints its caret color through style and animation changes', async () => {
  const {CanvasKit:kit} = await loadGraphics();
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('resize', 200, 75, 1);
    await host.call('loadDocument', {url:'https://caret.test/', source:`<!doctype html>
      <style>body{background:white;caret-color:red green}
      input{width:160px;border:none;outline:none;background:white;color:blue;padding:5px;font:20px monospace}</style>
      <input placeholder="placeholder">`});
    await host.call('whenLoaded');
    const evaluate = expression => host.call('evaluate', `(() => {const el=document.querySelector('input');${expression}
      return getComputedStyle(el).caretColor;})()`);
    async function checkInk(channel) {
      // A loaded worker may capture the first frame during the blink's off phase.
      for (let frame = 0; frame < 9; ++frame) {
        const image = kit.MakeImageFromEncoded(Buffer.from(await host.call('screenshot'), 'base64'));
        try {
          const pixels = image.readPixels(0, 0, {width:image.width(), height:image.height(),
            colorType:kit.ColorType.RGBA_8888, alphaType:kit.AlphaType.Unpremul, colorSpace:kit.ColorSpace.SRGB});
          const counts = [0, 0, 0];
          for (let i = 0; i < pixels.length; i += 4)
            for (let c = 0; c < 3; ++c)
              if (pixels[i+c] > Math.max(pixels[i+(c+1)%3], pixels[i+(c+2)%3]) + 80) counts[c]++;
          if (counts.some(Boolean) || frame === 8) {
            expect(counts[channel]).toBeGreaterThan(8);
            expect(counts[(channel+1)%3] + counts[(channel+2)%3]).toBe(0);
            return;
          }
        } finally { image.delete(); }
        await Bun.sleep(100);
      }
    }
    expect(await evaluate('el.focus();')).toBe('rgb(255, 0, 0) rgb(0, 128, 0)');
    await checkInk(0);
    expect(await evaluate("el.style.caretColor='currentcolor';")).toBe('rgb(0, 0, 255)');
    await checkInk(2);
    expect(await evaluate(`const a=el.animate({caretColor:['rgba(0,255,0,.2) red','lime blue']},
      {duration:1000,fill:'both'});a.pause();a.currentTime=500;`)).toBe('rgba(0, 255, 0, 0.6) rgb(128, 0, 128)');
    await checkInk(1);
  } finally { await host.close(); }
}, 30000);
