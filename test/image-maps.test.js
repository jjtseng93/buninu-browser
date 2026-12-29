import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {areaAtPoint, imageForArea} from '../lib/happy-dom/image-maps.js';
import {RendererHost} from '../lib/renderer/host.js';

test('map references are literal, tree scoped and resolved in tree order', () => {
  const {window, document} = parseHTMLDocument(`<img usemap="prefix#%30"><div id="%30"></div>
    <map name="%30"><area shape=default></map><map id="%30"><area shape=default></map>`);
  try {
    const image = document.querySelector('img');
    const [first, second] = document.querySelectorAll('area');
    expect(areaAtPoint(image, 1, 1)).toBe(first);
    expect(imageForArea(second)).toBe(null);
    first.parentNode.removeAttribute('name');
    expect(areaAtPoint(image, 1, 1)).toBe(second);
    const root = document.querySelector('div').attachShadow({mode:'open'});
    root.appendChild(second.parentNode);
    expect(areaAtPoint(image, 1, 1)).toBe(null);
    root.appendChild(image);
    expect(imageForArea(second)).toBe(image);
  } finally { window.happyDOM.abort(); }
});

test('map geometry includes boundaries, ignores an extra polygon coordinate and preserves the default', () => {
  const {window, document} = parseHTMLDocument(`<img usemap="#m"><map id=m>
    <area shape=default><area shape=polygon coords="10;10,20 10,10 20 99">
    <area shape=circ coords="25, 25, 5"><area coords="50,50,40,40"></map>`);
  try {
    const image = document.querySelector('img');
    const [fallback, polygon, circle, rect] = document.querySelectorAll('area');
    expect(areaAtPoint(image, 12, 18)).toBe(polygon);
    expect(areaAtPoint(image, 19, 18)).toBe(fallback);
    expect(areaAtPoint(image, 25, 29)).toBe(circle);
    expect(areaAtPoint(image, 45, 45)).toBe(rect);
    circle.coords = '25,25,-1';
    expect(areaAtPoint(image, 25, 25)).toBe(fallback);
  } finally { window.happyDOM.abort(); }
});

test('an area accepts focus through the image and follows its transform during hit testing', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://maps.test/', contentType:'text/html', source:`<!doctype html>
      <style>body{margin:0}img{display:block;transform:translate(100px,40px)}</style>
      <img width=90 height=50 usemap="#m" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E">
      <map id=m><area href="#link" coords="0,0,20,20"></map>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate', `(async()=>{
      const image=document.querySelector('img'),area=document.querySelector('area');
      area.focus();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const result=[document.activeElement===area,getComputedStyle(area).display,
        document.elementFromPoint(110,50)===area,document.elementFromPoint(130,50)===image];
      area.blur(); image.removeAttribute('usemap'); area.focus();
      return [...result,document.activeElement===area,document.elementFromPoint(110,50)===image];
    })()`)).toEqual([true,'none',true,true,false,true]);
  } finally { await host.close(); }
}, 30000);
