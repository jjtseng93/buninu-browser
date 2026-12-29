import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const url = 'https://timing.test/';

test('parser paint groups inline text, captures IDs and reports the first text candidate with FCP', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument', {url, source:`<!doctype html>
      <style>body { margin:0 } p { margin:10px; font-size:20px }</style>
      <script>
        window.before = performance.now();
        window.first = new Promise(resolve => {
          const observer = new PerformanceObserver(entries => resolve(entries.getEntries()[0]));
          observer.observe({type:'element'});
        });
      </script>
      <p id="lead" elementtiming="title">Hello <b>world!</b></p>`});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `(async () => {
      const entry = await first, element = document.querySelector('p');
      const observer = new PerformanceObserver(() => {});
      observer.observe({type:'largest-contentful-paint', buffered:true});
      const [lcp] = observer.takeRecords();
      observer.disconnect();
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const json = entry.toJSON();
      const output = [
        entry instanceof PerformanceElementTiming, entry instanceof PerformanceEntry,
        entry.name, entry.identifier === element.elementTiming, entry.id, entry.loadTime,
        entry.intersectionRect instanceof DOMRectReadOnly, entry.intersectionRect.x,
        entry.intersectionRect.width > 80, json.intersectionRect === entry.intersectionRect,
        entry.paintTime >= before, entry.startTime === entry.renderTime,
        entry.presentationTime === entry.startTime, entry.startTime <= performance.now(),
        lcp instanceof LargestContentfulPaint, lcp.startTime === fcp.startTime, lcp.element === element,
        lcp.toJSON().id, lcp.url, lcp.loadTime, performance.getEntries().includes(entry), 'element' in json,
      ];
      element.id = 'changed';
      element.elementTiming = 'new';
      output.push(entry.identifier, entry.id, element.getAttribute('elementtiming'));
      element.remove();
      output.push(entry.element, lcp.element);
      return output;
    })()`);
    expect(result).toEqual([true,true,'text-paint',true,'lead',0,true,10,true,true,true,true,true,true,
      true,true,true,'lead','',0,false,false,'title','lead','new',null,null]);
  } finally { host.close(); }
}, 25000);

test('visible image area drives container and element entries, LCP discounts upscaling', async () => {
  const host = new RendererHost({timeout:15000});
  const image = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="40"><rect width="50" height="40" fill="red"/></svg>');
  try {
    await host.call('loadDocument', {url, source:`<!doctype html>
      <style>body{margin:0} img{position:absolute;top:0;left:0;width:100px;height:80px}</style>
      <section containertiming="gallery">
        <img id="image" elementtiming="poster" src="${image}">
        <img id="right" style="left:50px" src="${image}">
        <div containertimingignore><img style="left:200px" src="${image}"></div>
      </section>`});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `(async () => {
      const last = type => new Promise(resolve => {
        const observer = new PerformanceObserver(entries => {
          const data = entries.getEntries();
          const entry = data[data.length - 1];
          if (type === 'container' && entry.intersectionRect.right < 150) return;
          observer.disconnect();
          resolve(entry);
        });
        observer.observe({type, buffered:true});
      });
      const [entry, candidate, container] = await Promise.all(
        ['element','largest-contentful-paint','container'].map(last));
      const root = document.querySelector('section');
      const image = document.getElementById('image');
      const result = [entry.name, entry.url === image.src.slice(0,100),
        entry.naturalWidth, entry.naturalHeight, entry.intersectionRect.width, entry.intersectionRect.height,
        entry.loadTime > 0, entry.loadTime <= entry.renderTime, candidate.size,
        container instanceof PerformanceContainerTiming, container.rootElement === root, container.size,
        container.intersectionRect.width, container.firstRenderTime <= container.startTime,
        root.containerTiming, root.querySelector('div').containerTimingIgnore];
      root.containerTiming = 'new';
      root.containerTimingIgnore = true;
      result.push(container.identifier, root.getAttribute('containertiming'), root.hasAttribute('containertimingignore'));
      root.remove();
      result.push(container.rootElement, container.lastPaintedElement);
      return result;
    })()`);
    expect(result).toEqual(['image-paint',true,50,40,100,80,true,true,2000,true,true,12000,150,true,
      'gallery',true,'gallery','new',true,null,null]);
  } finally { host.close(); }
}, 25000);
