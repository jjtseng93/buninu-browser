// Geometry of empty inline elements, vertical-align shifts, ex and absolute units, MathMLElement's
// inline style and SVG text: what MathJax's lazy typesetting (IntersectionObserver on empty
// <mjx-container> elements, MathML token styles, ex-sized SVG with overflow: visible) and
// diagram SVG (text labels) rely on.
import { expect, test } from 'bun:test';
import { parseHTMLDocument } from '../lib/happy-dom/parser.js';
import { StyleEngine } from '../lib/style/computed-style.js';
import { RenderTreeBuilder } from '../lib/render-tree/index.js';
import { layoutText } from '../lib/layout/text-layout.js';
import { elementBounds } from '../lib/input/hit-test.js';
import { extractSvg, svgLength } from '../lib/render-tree/svg.js';
import { RendererHost } from '../lib/renderer/host.js';

test('dynamic accessibility MathML stays unpainted after style changes and scrolling', async () => {
  const host = new RendererHost({ timeout: 20000 });
  try {
    await host.start();
    await host.call('resize', 400, 300, 1);
    await host.call('loadDocument', { url: 'https://math-effects.test/', contentType: 'text/html', source: `<!doctype html>
      <style>body {margin:0;background:white} #space {height:2000px} #copy {position:fixed;top:40px;left:20px}</style>
      <div id="space"></div><span id="copy"></span>` });
    await host.call('whenLoaded');
    const baseline = await host.call('screenshot');
    await host.call('evaluate', `document.getElementById('copy').innerHTML = '<math><mfrac><mi>x</mi><mn>2</mn></mfrac></math>'`);
    expect(await host.call('screenshot')).not.toBe(baseline);
    for (const css of ['opacity:0', 'opacity:0;width:1px;height:1px;overflow:hidden', 'visibility:hidden']) {
      await host.call('evaluate', `document.getElementById('copy').style.cssText = ${JSON.stringify('position:fixed;top:40px;left:20px;')} + ${JSON.stringify(css)}`);
      expect(await host.call('screenshot')).toBe(baseline);
      await host.call('scroll', 0, 250);
      expect(await host.call('screenshot')).toBe(baseline);
    }
  } finally { host.close(); }
}, 60000);

function laidOut(html, width = 400) {
  const { window, document } = parseHTMLDocument(`<!doctype html><body style="margin:0;font:16px sans-serif">${html}`);
  const styles = new StyleEngine().compute(document);
  const tree = new RenderTreeBuilder().build(document, styles);
  const layout = layoutText(tree, { width, height: 600, x: 0, y: 0 });
  const runsOf = (id) => layout.fragments.flatMap((fragment) => fragment.runs)
    .filter((run) => tree.nodesById.get(run.nodeId)?.domNode?.parentElement?.id === id);
  return { window, document, styles, tree, layout, runsOf,
    bounds: (id) => elementBounds(tree, layout, document.getElementById(id)),
    close: () => window.happyDOM.close() };
}

test('an empty inline element has a zero-width place in its line, or at its block when alone', () => {
  const page = laidOut(`<p style="margin:0">before <x-box id=a><x-lazy id=b></x-lazy></x-box> after <span id=c></span>
    end</p><p style="margin:20px 0" id=only><span style="display:none">hidden</span><x-box id=d></x-box></p><p id=after>after</p>`);
  try {
    for (const id of ['a', 'b', 'c']) {
      const rect = page.bounds(id);
      expect(rect.width).toBe(0);
      expect(rect.left).toBeGreaterThan(0);
      expect(rect.height).toBeGreaterThan(0);
    }
    expect(page.bounds('a').left).toBe(page.bounds('b').left);
    expect(page.bounds('c').left).toBeGreaterThan(page.bounds('a').left);
    // Alone in its block it sits at the block's start, and takes no height.
    expect(page.bounds('d')).toMatchObject({ left: 0, width: 0, height: 0 });
  } finally { page.close(); }
});

test('a block holding only empty inlines still collapses margins as before', () => {
  const plain = laidOut(`<p style="margin:20px 0"></p><p id=after style="margin:20px 0">after</p>`);
  const anchored = laidOut(`<p style="margin:20px 0"><x-box></x-box></p><p id=after style="margin:20px 0">after</p>`);
  try { expect(anchored.bounds('after').top).toBe(plain.bounds('after').top); }
  finally { plain.close(); anchored.close(); }
});

test('vertical-align: sub and super shift from the parent font; lengths and percentages raise', () => {
  const page = laidOut(`<p style="margin:0;line-height:20px"><span id=base>x</span><sup id=sup>2</sup><sub id=sub>i</sub>
    <span id=up style="vertical-align:10px">u</span><span id=down style="vertical-align:-0.5em">d</span>
    <span id=pct style="vertical-align:50%;line-height:20px">p</span></p>`);
  try {
    const top = (id) => page.runsOf(id)[0].y;
    const base = top('base');
    expect(page.styles.get(page.document.getElementById('sup')).verticalAlign).toBe('super');
    expect(page.styles.get(page.document.getElementById('sup')).fontSize).toBeCloseTo(16 / 1.2, 5);
    // Blink's shifts: super by font-size/3 + 1, sub by font-size/5 + 1, from the parent's 16px.
    expect(top('sup')).toBeLessThan(base);
    expect(top('sub')).toBeGreaterThan(base);
    expect(page.styles.get(page.document.getElementById('down')).verticalAlign).toBe(-8);
    expect(page.styles.get(page.document.getElementById('pct')).verticalAlign).toBe(10);
    expect(top('up')).toBeCloseTo(base - 10, 5);
    expect(top('down')).toBeCloseTo(base + 8, 5);
    expect(top('pct')).toBeCloseTo(base - 10, 5);
  } finally { page.close(); }
});

test('ex is half an em without a measured x-height, and absolute units convert at 96px per inch', () => {
  const page = laidOut(`<div id=ex style="width:4ex;height:1in;font-size:20px"></div><div id=cm style="width:2.54cm;height:72pt"></div>`);
  try {
    const style = (id) => page.styles.get(page.document.getElementById(id));
    expect(style('ex').width).toBe(40);
    expect(style('ex').height).toBe(96);
    expect(style('cm').width).toBeCloseTo(96, 5);
    expect(style('cm').height).toBeCloseTo(96, 5);
  } finally { page.close(); }
});

test('svg width and height attributes take ex, em and absolute units; overflow decides clipping', () => {
  expect(svgLength('2ex', 20)).toBe(20);
  expect(svgLength('1.5em', 20)).toBe(30);
  expect(svgLength('72pt')).toBe(96);
  expect(svgLength('12')).toBe(12);
  expect(svgLength('50%')).toBeNull();
  const page = laidOut(`<svg id=s width="10ex" height="2ex" viewBox="0 0 100 20" style="font-size:20px"></svg>
    <svg id=v width="10" height="10" style="overflow:visible"></svg><svg id=h width="10" height="10"></svg>`);
  try {
    const node = (id) => [...page.tree.nodesById.values()].find((entry) => entry.domNode?.id === id);
    expect(node('s')).toMatchObject({ widthAttribute: 100, heightAttribute: 20 });
    expect(node('h').svg.clip).toBe(true);
    expect(node('v').svg.clip).toBe(false);
  } finally { page.close(); }
});

test('svg text becomes text runs with inherited fonts, anchors, baselines and tspan offsets', () => {
  const { window, document } = parseHTMLDocument(`<!doctype html><svg id=s viewBox="0 0 200 100" font-family="serif" font-size="10">
    <g fill="#ff0000" font-weight="bold"><text x="100" y="20" text-anchor="middle" dominant-baseline="central">中文 😀</text></g>
    <text x="5" y="50" font-size="200%">first<tspan x="5" dy="12" fill="#00ff00">second</tspan><tspan dx="3">  third  </tspan></text>
    <text x="1" y="1" fill="none">invisible</text></svg>`);
  try {
    const styles = new StyleEngine().compute(document);
    const svg = extractSvg(document.getElementById('s'), 'rgba(0, 0, 0, 1)', styles);
    const texts = svg.shapes.filter((shape) => shape.kind === 'text');
    expect(texts).toHaveLength(2);
    expect(texts[0].runs[0]).toMatchObject({ text: '中文 😀', x: 100, y: 20, anchor: 'middle', baseline: 'central',
      fontSize: 10, fontWeight: 700, fill: 'rgba(255, 0, 0, 1)' });
    expect(texts[0].runs[0].fontFamily).toEqual(['serif']);
    expect(texts[1].runs.map((run) => [run.text, run.x, run.dx, run.dy, run.fontSize])).toEqual([
      ['first', 5, 0, 0, 20], ['second', 5, 0, 12, 20], [' third', null, 3, 0, 20]]);
    expect(texts[1].runs[1].fill).toBe('rgba(0, 255, 0, 1)');
  } finally { window.happyDOM.close(); }
});

test('MathML elements have MathMLElement inline style, and observers see empty inline elements', async () => {
  const host = new RendererHost({ timeout: 20000 });
  try {
    await host.start();
    await host.call('resize', 500, 400, 1);
    await host.call('loadDocument', { url: 'https://inline-geometry.test/', contentType: 'text/html', source: `<!doctype html>
      <body style="margin:0;font:16px sans-serif"><p style="margin-top:100px">before <x-box id=a><x-lazy></x-lazy></x-box> after</p>
      <p><span style="display:none">hidden</span><x-box id=b></x-box></p>
      <math><mtable><mtr><mtd id=cell style="padding-bottom: 3px">x</mtd></mtr></mtable></math></body>` });
    await host.call('whenLoaded');
    const evaluate = (source) => host.call('evaluate', source);
    expect(await evaluate(`(() => { const cell = document.getElementById('cell'); cell.style.removeProperty('padding-bottom');
      return [cell instanceof MathMLElement, cell instanceof Element, Object.getPrototypeOf(cell) === MathMLElement.prototype,
        cell.getAttribute('style') ?? '', typeof cell.dataset, typeof cell.focus, 'onclick' in cell]; })()`))
      .toEqual([true, true, true, '', 'object', 'function', true]);
    expect(await evaluate(`(() => { const r = document.getElementById('a').getBoundingClientRect(); return [r.width, r.top > 90, r.left > 0]; })()`))
      .toEqual([0, true, true]);
    expect(await evaluate(`new Promise((resolve) => { const seen = {};
      const observer = new IntersectionObserver((entries) => { for (const entry of entries) seen[entry.target.id] = [entry.isIntersecting, entry.intersectionRatio];
        if (seen.a && seen.b) { observer.disconnect(); resolve(seen); } });
      observer.observe(document.getElementById('a')); observer.observe(document.getElementById('b')); })`))
      .toEqual({ a: [true, 1], b: [true, 1] });
  } finally { host.close(); }
}, 60000);

test('SVG character geometry, selections and paint follow glyph positions and textPath changes', async () => {
  const host=new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://svg.test/',contentType:'text/html',source:`<!doctype html>
      <style>body{margin:0} text{font:18px sans-serif}</style>
      <svg width="300" height="240">
        <path id="curve" d="M10 35 H210" display="none"/>
        <text><textPath href="#curve" startOffset="25%" id="link">AB</textPath></text>
        <text x="10" y="90" textLength="100" lengthAdjust="spacingAndGlyphs" id="wide">XX</text>
        <text x="60" y="190" style="writing-mode:sideways-lr" id="up">abc</text>
        <text x="130" y="130" rotate="90" id="turn">X</text>
        <text x="100" y="190" id="spaces">   one   two<tspan>!</tspan></text>
      </svg>`});
    await host.call('whenLoaded');
    const before=await host.call('screenshot');
    const result=await host.call('evaluate',`(()=>{
      const byId=id=>document.getElementById(id);
      const link=byId('link'),wide=byId('wide'),up=byId('up'),turn=byId('turn'),spaces=byId('spaces');
      const p=link.getStartPositionOfChar(0);
      byId('curve').setAttribute('d','M10 60 H210');
      const q=link.getStartPositionOfChar(0);
      const start=turn.getStartPositionOfChar(0),end=turn.getEndPositionOfChar(0);
      let error;
      try{link.getStartPositionOfChar(2)}catch(e){error=e.name}
      spaces.selectSubString(4,9);
      const selected=getSelection().toString();
      const r=document.createRange();
      r.setStart(spaces.firstChild,9);
      r.collapse(true);
      const caret=r.getBoundingClientRect();
      return [[p.x,p.y,q.x,q.y],wide.textLength.baseVal.value,wide.getComputedTextLength(),
        wide.getSubStringLength(0,1),wide.getExtentOfChar(1).x,wide.getCharNumAtPosition({x:95,y:88}),
        up.getRotationOfChar(1),up.getStartPositionOfChar(1).y<190,
        start.x===end.x&&end.y>start.y,error,spaces.getNumberOfChars(),selected,
        caret.width===0&&caret.height>0&&caret.x>100];
    })()`);
    const [positions,...metrics]=result;
    for(const [i,n] of [60,35,60,60].entries())expect(positions[i]).toBeCloseTo(n,4);
    expect(metrics).toEqual([100,100,50,60,1,-90,true,true,'IndexSizeError',8,'two!',true]);
    expect(await host.call('screenshot')).not.toBe(before);
  } finally {host.close();}
},30000);

test('decorated inline fragments keep their order, sliced corners and bounds after a transform',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.start();
    await host.call('resize',500,568,1);
    await host.call('loadDocument',{url:'https://inline.test/',contentType:'text/html',source:`<!doctype html>
      <style>body{margin:0}div{margin:15px}span{font:36px/90px sans-serif;padding:18px;
        border-radius:38px;background:blue}#lr{writing-mode:vertical-lr}#rl{writing-mode:vertical-rl}</style>
      <div><span>AA<br>BB</span></div><div id=lr><span>AA<br>BB</span></div><div id=rl><span>AA<br>BB</span></div>`});
    await host.call('whenLoaded');
    const entries=await host.call('evaluate',`[...document.querySelectorAll('span')].map(span=>{
      const parent=span.parentNode,rects=span.getClientRects(),[a,b]=rects,all=span.getBoundingClientRect();
      const vertical=!!parent.id;
      const hit=(x,y)=>document.elementFromPoint(x,y)===span;
      const corners=[hit(a.left+3,a.top+3),hit(b.right-3,b.bottom-3),
        hit(a.right-3,a.bottom-3),hit(b.left+3,b.top+3)];
      parent.style.transform='translateX(5px)';
      const shifted=span.getClientRects();
      return [rects.length,vertical?Math.round(b.left-a.left):Math.round(b.top-a.top),
        all.left===Math.min(a.left,b.left),all.bottom===Math.max(a.bottom,b.bottom),
        ...corners,Math.round(shifted[0].left-a.left),Math.round(shifted[1].left-b.left)];
    })`);
    for(const [i,entry] of entries.entries())expect(entry).toEqual([2,i===2?-90:90,true,true,false,false,true,true,5,5]);
  }finally{await host.close();}
});

test('forced breaks keep their own line geometry including RTL vertical columns',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.start();
    await host.call('loadDocument',{url:'https://inline.test/',contentType:'text/html',source:`<!doctype html>
      <style>body{margin:0}div{width:200px;height:120px;font:20px/32px sans-serif}#v{direction:rtl;writing-mode:vertical-rl}</style>
      <div><span>A<br>B<br><br>C</span></div><div id=v><br><br></div><span id=s><section style="height:30px"></section></span>`});
    await host.call('whenLoaded');
    const result=await host.call('evaluate',`(()=>{
      const [a,b,c,d,e]=[...document.querySelectorAll('br')].map(el=>el.getClientRects()[0]);
      const parts=document.querySelector('#s').getClientRects();
      return [a.width,b.top-a.top,c.top-b.top,d.height,d.left-e.left,d.top,e.top,parts.length,parts[parts.length-1].top-parts[0].top];
    })()`);
    expect(result).toEqual([0,32,32,0,32,240,240,2,30]);
  }finally{await host.close();}
});
