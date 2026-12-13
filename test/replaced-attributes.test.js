import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('foreign dimension attributes neither size replaced content nor mask HTML hints', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://size.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate', `(() => {
      const out = [];
      for (const name of ['img','video','iframe']) {
        const el = document.createElement(name);
        document.body.append(el);
        const read = () => [el.offsetWidth, el.offsetHeight];
        const before = read();
        el.setAttributeNS('urn:other','width','147');
        el.setAttributeNS('urn:other','height','83');
        el.setAttributeNS('urn:other','frameborder','0');
        const after = read();
        el.setAttributeNS(null,'width','119');
        el.setAttributeNS(null,'height','87');
        out.push([before.join() === after.join(), ...read()]);
        el.remove();
      }
      return out;
    })()`)).toEqual([[true,119,87],[true,119,87],[true,123,91]]);
  } finally { host.close(); }
});

test('inline replaced content exposes its border box and the computed content size before and after scrolling', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://size.test/', source:`<!doctype html>
      <style>body{height:2400px;padding-top:300px}img,iframe,video,canvas{padding:3px;border:2px solid}</style>
      <img width=119 height=87><iframe width=119 height=87></iframe>
      <video width=119 height=87></video><canvas width=119 height=87></canvas>`});
    expect(await host.call('evaluate', `(() => {
      const items = Array.from(document.querySelectorAll('img, iframe, video, canvas'));
      const read = el => {
        const s = getComputedStyle(el), r = el.getBoundingClientRect();
        return [s.width,s.height,r.width,r.height,el.clientWidth,el.offsetWidth];
      };
      const top = items[0].getBoundingClientRect().top;
      const first = items.map(read);
      window.scrollTo(0,100);
      return [top - items[0].getBoundingClientRect().top, ...first, ...items.map(read)];
    })()`)).toEqual([100, ...Array.from({length:8}, () => ['119px','87px',129,97,125,129])]);
  } finally { host.close(); }
});

test('images without intrinsic dimensions use zero auto sizes and honor explicit ratios', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://size.test/', source:'<!doctype html><body>'});
    expect(await host.call('evaluate', `(() => {
      const sizes = [];
      for (const attrs of ['', 'alt=""', 'width=40', 'height=20', 'width=0 height=0',
        'width=40 height=0', 'style="width:40px"', 'style="height:20px"',
        'style="aspect-ratio:2;width:40px"', 'width=40 height=20 style="width:auto"',
        'width=40 height=20 style="width:auto;height:auto"', 'src="about:blank" width=40']) {
        document.body.innerHTML = '<img ' + attrs + '>';
        const img = document.body.firstChild;
        const rect = img.getBoundingClientRect();
        sizes.push([rect.width, rect.height]);
      }
      return sizes;
    })()`)).toEqual([[0,0],[0,0],[40,0],[0,20],[0,0],[40,0],[40,0],[0,20],[40,20],[40,20],[0,0],[40,0]]);
  } finally { host.close(); }
});

test('empty image source uses inline fallback until both dimensions are available', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://size.test/', source:'<!doctype html><body>'});
    expect(await host.call('evaluate', `(() => {
      const out = [], el = document.body.appendChild(document.createElement('img'));
      const read = () => out.push([el.offsetWidth,el.offsetHeight]);
      el.width = 40;
      read();
      el.setAttribute('src','');
      read();
      el.style.display = 'inline-block';
      read();
      el.style.display = 'inline';
      el.height = 23;
      read();
      el.removeAttribute('height');
      read();
      el.style.aspectRatio = '2';
      read();
      el.style.aspectRatio = '';
      el.src = 'about:blank';
      read();
      return out;
    })()`)).toEqual([[40,0],[0,0],[40,0],[40,23],[0,0],[40,20],[40,0]]);
  } finally { host.close(); }
});
