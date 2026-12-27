import {afterAll, expect, test} from 'bun:test';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
import {RenderTreeBuilder} from '../lib/render-tree/index.js';
import {LayoutEngine} from '../lib/layout/text-layout.js';
import {buildDisplayList, hitTarget, scrollExtentFor} from '../lib/paint/display-list.js';

// Run the complete paint pipeline with its former node/kind cache keys as an
// oracle, without reusing a parent’s content effects. Clip, transform and stacking calculations
// remain the same, including non-enumerable hit/scroll metadata.
const moduleURL = new URL('../lib/paint/display-list.js', import.meta.url);
const source = readFileSync(moduleURL, 'utf8');
const sharedKey = 'const key = `${cacheKind}:${owner?.id ?? nodeId}`;';
const parentLookup = "const inherited = contentEffects.get(parent);";
if (!source.includes(sharedKey) || !source.includes(parentLookup)) throw new Error('The effect-cache oracle needs updating');
const referenceSource = source.replace(sharedKey, 'const key = `${kind}:${nodeId}`;')
  .replace(parentLookup, "const inherited = undefined;")
  .replace(/from\s+(["'])(\.[^"']+)\1/g, (_match, _quote, specifier) =>
    `from ${JSON.stringify(new URL(specifier, moduleURL).href)}`);
const directory = mkdtempSync(join(tmpdir(), 'buninu-effect-cache-'));
const referencePath = join(directory, 'display-list-reference.mjs');
writeFileSync(referencePath, referenceSource);
const {buildDisplayList: referenceList} = await import(pathToFileURL(referencePath).href);
afterAll(() => rmSync(directory, {recursive:true, force:true}));

function fixture(content) {
  const f = parseHTMLDocument(`<!doctype html><body style="margin:0">${content}</body>`);
  const owner = f.document.getElementById('owner');
  if (owner) for (const text of ['FIRST ', 'SECOND ', 'THIRD']) owner.appendChild(f.document.createTextNode(text));
  const engine = new StyleEngine(), builder = new RenderTreeBuilder();
  const layoutEngine = new LayoutEngine({measureText:text => text.length * 8,
    fontMetrics:() => ({ascent:12, height:16})});
  const build = () => {
    const tree = builder.build(f.document, engine.compute(f.document));
    const layout = layoutEngine.layout(tree, {width:320, viewportHeight:240});
    return {tree, layout};
  };
  return {...f, owner, build};
}

function compare({tree, layout}, scrollOffsetOf = null) {
  const actual = buildDisplayList(layout, tree, null, null, scrollOffsetOf);
  const expected = referenceList(layout, tree, null, null, scrollOffsetOf);
  expect(actual).toEqual(expected);
  expect(actual.hits).toEqual(expected.hits);
  expect(actual.scrollers).toEqual(expected.scrollers);
  expect(actual.extent).toEqual(expected.extent);
  expect(actual.images).toEqual(expected.images);
  for (const hit of expected.hits) {
    const x = hit.rect.x + hit.rect.width / 2, y = hit.rect.y + hit.rect.height / 2;
    expect(hitTarget(actual, x, y, {x:0,y:0})).toBe(hitTarget(expected, x, y, {x:0,y:0}));
  }
  return actual;
}

test('deferred scroll geometry agrees with painted overflow for nested containers', () => {
  const f = fixture(`<div id="outer" style="position:relative;overflow:auto;width:120px;height:60px;padding:8px">
    <div id="inner" style="overflow:auto;width:100px;height:40px">
      <span style="visibility:hidden">wrapped text spanning several lines</span>
      <img width="170" height="35"><div style="position:absolute;left:155px;top:70px">absolute</div>
    </div><div style="position:fixed;left:500px">fixed</div>
    <div id="empty" style="overflow:auto"></div></div>`);
  try {
    const {layout, tree} = f.build();
    const list = buildDisplayList(layout, tree);
    for (const id of ['outer', 'inner', 'empty']) {
      const node = [...tree.nodesById.values()].find(n => n.domNode === f.document.getElementById(id));
      expect(scrollExtentFor(layout, tree, node)).toEqual(list.scrollers.get(node.id) ?? null);
    }
  } finally { f.window.happyDOM.close(); }
});

test('multiple text nodes share their ordinary owner effects without changing paint or hit output', () => {
  const f = fixture('<main id="scroll" style="width:180px;height:60px;overflow:auto;transform:translate(-7px,3px)"><div id="owner" style="height:180px;background:red;opacity:.7;transform:scale(.9);transform-origin:0 0"></div></main>');
  try {
    const frame = f.build(), scroller = f.document.getElementById('scroll');
    let actualReads = 0, referenceReads = 0;
    const actual = buildDisplayList(frame.layout, frame.tree, null, null, element => {
      actualReads++;return element === scroller ? {x:5,y:13} : null;
    });
    const reference = referenceList(frame.layout, frame.tree, null, null, element => {
      referenceReads++;return element === scroller ? {x:5,y:13} : null;
    });
    expect(actual.items.filter(item => item.op === 'drawText')).toHaveLength(3);
    expect(actual).toEqual(reference);
    expect(actual.hits).toEqual(reference.hits);
    expect(actualReads).toBeLessThan(referenceReads);
    compare(frame, element => element === scroller ? {x:5,y:13} : null);
  } finally {f.window.happyDOM.close();}
});

test('an owner clips and scrolls text independently from its background', () => {
  for (const overflow of ['clip', 'hidden', 'auto', 'scroll']) {
    const f = fixture(`<div id="owner" style="width:90px;height:20px;overflow:${overflow};border:3px solid black;border-radius:7px;background:red;transform:translate(-11px,-5px) scale(1.2);transform-origin:0 0"></div>`);
    try {
      const frame = f.build();
      const list = compare(frame, element => element === f.owner ? {x:17,y:9} : null);
      const box = list.items.find(item => item.op === 'fillRect');
      const text = list.items.find(item => item.op === 'drawText');
      expect(box).toBeDefined();expect(text).toBeDefined();
      expect(box.clipRect).toBeUndefined();
      expect(text.clipRect).toBeDefined();
      if (overflow === 'clip') expect(text.transform).toEqual(box.transform);
      else expect(text.transform).not.toEqual(box.transform);
    } finally {f.window.happyDOM.close();}
  }
});

test('effect owner reuse preserves controls, table boxes and positioned clipping chains', () => {
  const fixtures = [
    '<div style="overflow:hidden;width:180px;height:80px;transform:translate(-20px,12px)"><div id="owner" style="position:absolute;left:-10px;top:3px;background:red;clip:rect(0px,120px,40px,0px)"></div></div>',
    '<div style="overflow:auto;width:180px;height:80px;transform:scale(.8)"><div id="owner" style="position:fixed;left:-9px;top:-4px;background:red"></div></div>',
    '<div style="overflow:hidden;width:180px;height:80px"><div id="owner" style="position:fixed;left:-9px;top:-4px;background:red;clip-path:inset(1px 2px)"></div></div>',
    '<table style="border-collapse:collapse;transform:translate(-3px,5px)"><tr><td id="owner" style="background:red;border:2px solid blue"></td><td>Other</td></tr></table>',
    '<div style="opacity:.6;transform:translate(-2px,3px)"><input value="An overlong input value" style="width:70px"><textarea style="width:70px;height:30px">Overlong textarea content</textarea><button id="owner"></button></div>',
    '<div style="transform-style:preserve-3d;transform:rotateY(180deg)"><div id="owner" style="backface-visibility:hidden;background:red"></div></div>',
    '<div style="visibility:hidden"><div id="owner" style="visibility:visible;background:red"></div></div>',
  ];
  for (const content of fixtures) {
    const f = fixture(content);
    try {compare(f.build(), () => ({x:8,y:12}));}
    finally {f.window.happyDOM.close();}
  }
});

test('effect caches expire between paints and replacement geometry without mutating earlier frames', () => {
  const f = fixture('<main id="scroll" style="overflow:auto;width:180px;height:40px"><div id="owner" style="height:180px;background:red;transform:translate(-3px,2px)"></div></main>');
  try {
    const frame = f.build(), scroller = f.document.getElementById('scroll');
    let offset = {x:0,y:0};
    const scroll = element => element === scroller ? offset : null;
    const first = compare(frame, scroll), before = JSON.stringify(first);
    offset = {x:9,y:27};
    const second = compare(frame, scroll);
    expect(second.hits).not.toEqual(first.hits);
    expect(JSON.stringify(first)).toBe(before);
    f.owner.style.transform = 'translate(-17px,8px) scale(.5)';
    f.owner.style.opacity = '.3';
    const third = compare(f.build(), scroll);
    expect(third.items).not.toEqual(second.items);
    expect(JSON.stringify(first)).toBe(before);
  } finally {f.window.happyDOM.close();}
});

test('plain descendants inherit parent content effects across scroll, clip and filter boundaries', () => {
  const f = fixture(`<main style="overflow:auto;width:120px;height:50px;transform:translate(2px,3px)">
    <section style="opacity:.6;clip-path:inset(2px);background:red">
      <div style="background:blue"><div id="owner" style="height:80px;background:yellow"></div></div>
      <div style="position:fixed;left:2px;background:purple">fixed</div>
    </section></main>`);
  try {
    compare(f.build(), element => element.localName === 'main' ? {x:3,y:11} : null);
  } finally { f.window.happyDOM.close(); }
});

test('absolute descendants reuse only a direct containing block with matching scroll effects',()=>{
  const f=fixture(`<main style="position:relative;overflow:auto;width:120px;height:50px;transform:translate(4px,5px)">
    <section style="position:relative;opacity:.7;background:red;width:190px;height:160px">
      <div id="owner" style="position:absolute;left:7px;top:30px;background:blue;width:110px;height:80px">
        <div style="position:absolute;left:20px;top:10px;background:green">child</div>
      </div>
      <div style="overflow:clip;background:orange;width:24px;height:16px">
        <div style="position:absolute;top:38px;width:10px;height:10px;background:purple"></div>
      </div>
    </section></main>`);
  try{
    const frame=f.build();
    compare(frame,element=>element.localName==='main'?{x:4,y:12}:null);
    f.owner.style.positionVisibility='no-overflow';
    f.owner.style.left='-200px';
    compare(f.build());
  }finally{f.window.happyDOM.close();}
});

test('sibling boxes share a container content clip even without a direct text run', () => {
  const children = Array.from({length:16}, (_, i) => `
    <div style="position:absolute;top:${i * 18}px;left:4px;width:160px;height:16px;
        background:orange;overflow:${['hidden','clip','visible','auto'][i % 4]};border-radius:3px">
      <span style="position:absolute;left:7px;width:220px;height:18px;background:blue"></span>
    </div>`).join('');
  const f = fixture(`<main style="width:172px;height:55px;overflow:auto;transform:translate(8px,-3px)">
    <div id="box" style="position:relative;width:140px;height:80px;overflow:hidden;
        border-radius:8px;background:green">${children}</div></main>`);
  try {
    const frame = f.build();
    const box = f.document.getElementById('box');
    const measure = build => {
      let reads = 0;
      const list = build(frame.layout, frame.tree, null, null, element => {
        if (element === box) { reads++; return {x:6,y:29}; }
        return {x:1,y:4};
      });
      return {list, reads};
    };
    const actual = measure(buildDisplayList), reference = measure(referenceList);
    expect(actual.list).toEqual(reference.list);
    expect(actual.list.hits).toEqual(reference.list.hits);
    expect(actual.list.scrollers).toEqual(reference.list.scrollers);
    expect(actual.reads).toBeGreaterThan(0);
    // Each outer sibling should hit the same content cache. Nested clips
    // may still require individual scroll queries for their own contents.
    expect(actual.reads).toBeLessThan(reference.reads / 2);
    compare(frame, element => element === box ? {x:0,y:62} : null);
  } finally { f.window.happyDOM.close(); }
});
