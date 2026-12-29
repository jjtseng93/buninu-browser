import { expect, test } from "bun:test";
import { parseHTMLDocument } from "../lib/happy-dom/parser.js";
import { layoutText } from "../lib/layout/text-layout.js";
import { buildDisplayList, hitTarget, sameVisiblePaint, snapshotVideoFrames, visibleItems } from "../lib/paint/display-list.js";
import { RenderTreeBuilder } from "../lib/render-tree/index.js";
import { StyleEngine } from "../lib/style/computed-style.js";

function displayListFor(html, css, resources = new WeakMap()) {
  const { document, window } = parseHTMLDocument(`<body style="margin:0">${html}</body>`);
  const styles = new StyleEngine().compute(document, [css]);
  const tree = new RenderTreeBuilder().build(document, styles, resources);
  const layout = layoutText(tree, {
    x: 0,
    y: 0,
    width: 200,
    lineHeight: 20,
    measureText: (text) => text.length * 10,
    fontMetrics: () => ({ ascent: 16, height: 20 }),
  });
  return { document, window, tree, displayList: buildDisplayList(layout, tree) };
}

test("table backgrounds follow track order and stop at cell edges, including spanning cells", () => {
  const {window, tree, displayList} = displayListFor(
    '<table><colgroup><col width=30><col span=2 width=40></colgroup><tbody><tr><td colspan=2>A<td>B</table>',
    'table{width:130px;border-spacing:5px;table-layout:fixed}colgroup{background:yellow}col{background:red}tbody{background:blue}tr{background:lime}td{background:black}');
  const backgrounds = displayList.items.filter(item => item.op === "fillRect")
    .map(item => [tree.nodesById.get(item.nodeId)?.tagName, item.rect.x, item.rect.width]);
  expect(backgrounds).toEqual(["COLGROUP","COL","TBODY","TR","TD"].flatMap(tag =>
    [[tag,5,75],[tag,85,40]]));
  expect(tree.nodesById.get(hitTarget(displayList, 82, 12, {x:0,y:0}))?.tagName).toBe("TABLE");
  window.happyDOM.abort();
});

test("native video controls are opt-in and do not cover a site's own player UI", () => {
  const { window, displayList } = displayListFor('<video></video><video controls></video>', 'video { width:100px; height:60px }');
  expect(displayList.items.filter(item => item.op === 'drawVideo').map(item => item.controls)).toEqual([false, true]);
  window.happyDOM.abort();
});

test("rounded overflow containers clip descendant media, including transformed clips", () => {
  const { window, displayList } = displayListFor('<div><video></video></div>',
    'div { width:100px;height:60px;overflow:hidden;border-radius:12px;transform:scale(2);transform-origin:0 0 } video {width:100px;height:60px}');
  const video = displayList.items.find(item => item.op === 'drawVideo');
  expect(video.roundedClips).toEqual([{rect:{x:0,y:0,width:200,height:120},radii:{x:24,y:24}}]);
  window.happyDOM.abort();
});

test("a calculated transform origin anchors the painted clip to the border box", () => {
  const {window, displayList} = displayListFor('<div><video></video></div>',
    'div {width:100px;height:60px;overflow:hidden;border-radius:4px;transform:scale(2);transform-origin:calc(50% - 2px) bottom} video {width:100px;height:60px}');
  const video = displayList.items.find(item => item.op === 'drawVideo');
  expect(video.roundedClips[0].rect).toEqual({x:-48,y:-60,width:200,height:120});
  window.happyDOM.abort();
});

test("paints box decorations in tree order before inline content", () => {
  const { window, displayList } = displayListFor(
    `<div class="card"><p>hi <code>x</code></p></div>`,
    `.card { background:#111; border:2px solid #f00; border-radius:6px; padding:4px }
     p { margin:0; color:#0f0 } code { background:#333 }`,
  );

  expect(displayList.items.map((item) => item.op)).toEqual([
    "fillRect", "border", "fillRect", "drawText", "drawText",
  ]);
  const [background, border, code, text] = displayList.items;
  expect(background).toMatchObject({ rect: { x: 0, y: 0, width: 200, height: 32 }, radii: { x: 6, y: 6 }, color: "rgba(17, 17, 17, 1)" });
  expect(border).toMatchObject({ rect: { x: 0, y: 0, width: 200, height: 32 }, widths: [2, 2, 2, 2] });
  expect(border.colors).toEqual(Array(4).fill("rgba(255, 0, 0, 1)"));
  expect(code).toMatchObject({ rect: { x: 36, width: 10 } });
  expect(text).toMatchObject({ text: "hi ", x: 6, font: { size: 16, weight: 400 }, color: "rgba(0, 255, 0, 1)" });
  expect(Object.isFrozen(displayList.items[0].rect)).toBeTrue();
  window.happyDOM.abort();
});

test("serializes without image resources and culls by bounds", () => {
  const { document, window } = parseHTMLDocument(`<body style="margin:0"><img src="a.png" width="20" height="10"><div style="height:500px"></div><p>far</p></body>`);
  const image = document.querySelector("img");
  const resource = { width: 20, height: 10, image: { canvasKitImage: true } };
  const styles = new StyleEngine().compute(document);
  const tree = new RenderTreeBuilder().build(document, styles, new WeakMap([[image, resource]]));
  const displayList = buildDisplayList(layoutText(tree, {
    x: 0, y: 0, width: 200, measureText: (text) => text.length * 10,
  }));

  const draw = displayList.items.find((item) => item.op === "drawImage");
  expect(displayList.images[draw.image]).toBe(resource);
  expect(JSON.stringify(displayList)).not.toContain("canvasKitImage");
  expect(visibleItems(displayList, { x: 0, y: 0, width: 200, height: 100 }).map((item) => item.op)).toEqual(["drawImage"]);
  expect(visibleItems(displayList, { x: 0, y: 500, width: 200, height: 100 }).map((item) => item.text)).toEqual(["far"]);
  window.happyDOM.abort();
});

test("emits box shadows, gradient layers, rounded images and gradient text", () => {
  const { document, window } = parseHTMLDocument(`<body style="margin:0">
    <div class="hero"><img class="logo" src="a.png" width="40" height="40"><h1 class="slogan">Hi</h1></div></body>`);
  const image = document.querySelector("img");
  const resource = { width: 40, height: 40, image: {} };
  const styles = new StyleEngine().compute(document, [`
    .hero { background: radial-gradient(100px 50px at 50% 0%, red, transparent 60%), linear-gradient(180deg, #111, #222) }
    .logo { display:block; border-radius:8px; box-shadow: 0 20px 60px #ffb70340 }
    .slogan { margin:0; background: linear-gradient(90deg, #ffb703, #ff6b6b); -webkit-background-clip:text; background-clip:text; color:transparent }
  `]);
  const tree = new RenderTreeBuilder().build(document, styles, new WeakMap([[image, resource]]));
  const displayList = buildDisplayList(layoutText(tree, {
    x: 0, y: 0, width: 200, measureText: (text) => text.length * 10,
  }));
  const ops = displayList.items.map((item) => item.op + (item.gradient ? `:${item.gradient.type}` : ""));

  // Background layers paint bottom-up; the clipped-text gradient is not a box fill.
  expect(ops).toEqual(["fillRect:linear", "fillRect:radial", "drawShadow", "drawImage", "drawText:linear"]);
  const shadow = displayList.items.find((item) => item.op === "drawShadow");
  expect(shadow).toMatchObject({ rect: { x: 0, y: 20, width: 40, height: 40 }, blur: 60, radii: { x: 8, y: 8 }, clip: { y: 0 } });
  expect(shadow.color).toBe("rgba(255, 183, 3, 0.2509804)");
  expect(displayList.items.find((item) => item.op === "drawImage").radii).toEqual({ x: 8, y: 8 });
  const text = displayList.items.find((item) => item.op === "drawText");
  expect(text.gradient.stops.map((stop) => stop.color)).toEqual(["rgba(255, 183, 3, 1)", "rgba(255, 107, 107, 1)"]);
  window.happyDOM.abort();
});

test("resolves percentage radii per axis and scales overlapping radii down", () => {
  const { window, displayList } = displayListFor(
    `<div class="pill">x</div><div class="huge">y</div>`,
    `.pill { width:100px; height:40px; background:#111; border-radius:50% }
     .huge { width:100px; height:40px; background:#222; border-radius:60px }`,
  );
  const [pill, huge] = displayList.items.filter((item) => item.op === "fillRect");
  expect(pill.radii).toEqual({ x: 50, y: 20 });
  // 60px corners would overlap on a 40px-tall box: scale by 40 / 120.
  expect(huge.radii.x).toBeCloseTo(20);
  expect(huge.radii.y).toBeCloseTo(20);
  window.happyDOM.abort();
});

test("independent elliptical corners share the CSS overlap factor and inset clipping per side", () => {
  const { window, displayList } = displayListFor(
    '<div style="width:100px;height:80px;border:10px solid black;border-left-width:20px;overflow:hidden;background:red;border-radius:80px 40px 20px 0 / 20px 40px 60px 0"><span>clipped</span></div>',
    'body {margin:0}');
  const fill = displayList.items.find(item => item.op === 'fillRect');
  // Border box130x100: no radii overlap. Each clip subtracts its adjacent borders.
  expect(fill.radii.corners).toEqual([[80,20],[40,40],[20,60],[0,0]]);
  const text = displayList.items.find(item => item.op === 'drawText');
  expect(text.roundedClips[0].radii.corners).toEqual([[60,10],[30,30],[10,50],[0,0]]);
  window.happyDOM.close();
});

test("single-axis overflow clips leave the other axis visible without rounded corners", () => {
  for (const axis of ["x", "y"]) {
    const {window, tree, displayList} = displayListFor('<div><section></section></div>',
      `div {width:50px;height:40px;border-radius:25px;overflow-${axis}:clip}
       section {width:150px;height:120px;background:green}`);
    try {
      const section = displayList.items.find(item => tree.nodesById.get(item.nodeId)?.tagName === "SECTION");
      expect(section.bounds).toEqual({x:0,y:0,width:axis === 'x' ? 50 : 150,height:axis === 'y' ? 40 : 120});
      expect(section.roundedClips).toBeUndefined();
      const hit = (x,y) => tree.nodesById.get(hitTarget(displayList, x, y, {x:0,y:0}))?.tagName;
      expect(hit(1,1)).toBe("SECTION");
      expect(hit(axis === 'x' ? 10 : 100, axis === 'y' ? 10 : 100)).toBe("SECTION");
      expect(hit(100,100)).not.toBe("SECTION");
    } finally {window.happyDOM.abort();}
  }
});

test("visibility, opacity and overflow/clip clipping apply to descendants", () => {
  const { window, displayList } = displayListFor(`
    <div id="hidden" style="visibility:hidden"><span>gone</span><b style="visibility:visible">shown</b></div>
    <div style="opacity:0"><p>invisible</p></div>
    <div style="opacity:0.5"><p style="opacity:0.5">faint</p></div>
    <div style="overflow:hidden;width:30px;height:20px;white-space:nowrap"><p style="margin:0">clipped</p><p style="margin:0">below</p></div>
    <div style="position:relative"><div style="overflow:hidden;height:5px"><p style="position:absolute">escapes</p></div></div>
    <p style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">screen reader only</p>
    <p style="clip-path:inset(50%)">also sr-only</p>`, "");
  const texts = displayList.items.filter((item) => item.op === "drawText");
  const byText = (text) => texts.find((item) => item.text.includes(text));
  expect(byText("gone")).toBeUndefined();
  expect(byText("shown")).toBeDefined();
  expect(byText("invisible")).toBeUndefined();
  expect(byText("faint").opacity).toBeCloseTo(0.25);
  expect(byText("faint").filters.map(group => group.opacity)).toEqual([0.5, 0.5]);
  expect(byText("clipped").clipRect).toMatchObject({ width: 30, height: 20 });
  expect(byText("clipped").bounds.width).toBe(30);
  // Entirely outside the clip: not in the list at all.
  expect(byText("below")).toBeUndefined();
  // An absolutely positioned box is not clipped by a non-positioned ancestor
  // between it and its containing block.
  expect(byText("escapes").clipRect ?? null).toBeNull();
  expect(byText("screen reader only")).toBeUndefined();
  expect(byText("also sr-only")).toBeUndefined();
  window.happyDOM.abort();
});


function backgroundList(html, css, resources) {
  const { document, window } = parseHTMLDocument(`<body style="margin:0">${html}</body>`);
  const styles = new StyleEngine().compute(document, [css]);
  const tree = new RenderTreeBuilder().build(document, styles);
  const layout = layoutText(tree, {
    x: 0, y: 0, width: 200, lineHeight: 20, measureText: (text) => text.length * 10, fontMetrics: () => ({ ascent: 16, height: 20 }),
  });
  const displayList = buildDisplayList(layout, tree, null, (url) => resources[url] ?? null);
  window.happyDOM.abort();
  return displayList;
}

test("background images are sized, positioned and repeated in the padding box, painted in the border box", () => {
  const icon = { width: 48, height: 24, image: {} };
  const items = backgroundList(
    `<div class="a"></div><div class="b"></div><div class="c"></div><div class="missing"></div>`,
    `div { height:60px; width:100px }
     .a { background: url(icon.png) no-repeat center / 32px; border: 2px solid black }
     .b { background-image: url(icon.png); background-size: cover; background-repeat: repeat-x }
     .c { background: url(icon.png) no-repeat right 5px bottom 10px }
     .missing { background: url(none.png) }`,
    { "icon.png": icon },
  ).items.filter((item) => item.op === "drawBackgroundImage");
  // The image that has not arrived paints nothing.
  expect(items).toHaveLength(3);
  const [a, b, c] = items;
  // 32px wide keeps the 2:1 ratio, centered in the 100x60 padding box inside the border.
  expect(a).toMatchObject({ tile: { x: 2 + 34, y: 2 + 22, width: 32, height: 16 }, repeatX: false, repeatY: false });
  expect(a.bounds).toEqual({ x: 36, y: 24, width: 32, height: 16 });
  // cover: scaled to fill both sides; repeat-x spans the box horizontally only.
  expect(b).toMatchObject({ tile: { x: 0, y: 64, width: 120, height: 60 }, repeatX: true, repeatY: false });
  expect(b.bounds).toEqual({ x: 0, y: 64, width: 100, height: 60 });
  // Edge offsets: 5px from the right, 10px from the bottom.
  expect(c.tile).toEqual({ x: 100 - 5 - 48, y: 124 + 60 - 10 - 24, width: 48, height: 24 });
});

test("transform: scale paints and hit-tests a box and its contents about its origin", () => {
  const displayList = backgroundList(
    `<div class="tile"><span>x</span></div>`,
    `.tile { width:100px; height:100px; background:#123; transform: scale(.5); overflow: hidden }`,
    {},
  );
  const fill = displayList.items.find((item) => item.op === "fillRect");
  expect(fill.transform).toEqual({ a: 0.5, d: 0.5, e: 25, f: 25 });
  expect(fill.bounds).toEqual({ x: 25, y: 25, width: 50, height: 50 });
  // Its overflow clip shrinks with it.
  const text = displayList.items.find((item) => item.op === "drawText");
  expect(text.clipRect).toEqual({ x: 25, y: 25, width: 50, height: 50 });
  expect(hitTarget(displayList, 10, 10, { x: 0, y: 0 })).not.toBe(fill.nodeId);
  expect(hitTarget(displayList, 30, 30, { x: 0, y: 0 })).toBe(fill.nodeId);
});

test("a scroll container moves its content by its scroll offset and reports how far the content reaches", () => {
  const { document, window } = parseHTMLDocument(`<body style="margin:0"><div id="box"><p>a</p><p>b</p><p>c</p></div></body>`);
  const styles = new StyleEngine().compute(document, [`#box { height:40px; overflow:auto; background:#123 } p { margin:0; height:20px }`]);
  const tree = new RenderTreeBuilder().build(document, styles);
  const layout = layoutText(tree, {
    x: 0, y: 0, width: 200, lineHeight: 20, measureText: (text) => text.length * 10, fontMetrics: () => ({ ascent: 16, height: 20 }),
  });
  const box = document.getElementById("box");
  const displayList = buildDisplayList(layout, tree, null, null, (element) => element === box ? { x: 0, y: 15 } : null);
  window.happyDOM.abort();
  const background = displayList.items.find((item) => item.op === "fillRect");
  // The container itself stays; its text moves up by the offset, clipped to it.
  expect(background.transform).toBeUndefined();
  const second = displayList.items.find((item) => item.op === "drawText" && item.text === "b");
  expect(second.transform).toEqual({ a: 1, d: 1, e: 0, f: -15 });
  expect(second.clipRect).toEqual({ x: 0, y: 0, width: 200, height: 40 });
  const boxId = [...tree.nodesById.values()].find((node) => node.domNode === box).id;
  expect(displayList.scrollers.get(boxId)).toMatchObject({ bottom: 60 });
  expect(hitTarget(displayList, 5, 10, { x: 0, y: 0 })).toBe(second.nodeId);
});

test("content visibility hides block descendants and pseudo content but paints the container", () => {
  const {window,displayList} = displayListFor('<div><b>hidden</b></div><span>shown</span>',
    'div,span{content-visibility:hidden}div{background:red;height:20px}div::before{content:"before"}');
  try {
    expect(displayList.items.some(item=>item.op==='fillRect')).toBe(true);
    expect(displayList.items.filter(item=>item.op==='drawText').map(item=>item.text)).toEqual(['shown']);
  } finally { window.happyDOM.abort(); }
});

test("appearance none suppresses the built-in checkmark and select arrow", () => {
  const {window,displayList} = displayListFor('<input type="checkbox" checked><input type="checkbox" checked class="custom"><select class="custom"><option selected>One</option></select>',
    '.custom{appearance:none;width:50px}');
  try {
    const text=displayList.items.filter(item=>item.op==='drawText').map(item=>item.text);
    expect(text.filter(value=>value==='✓')).toHaveLength(1);
    expect(text.join('')).toContain('One');
    expect(text.join('')).not.toContain('▾');
  } finally { window.happyDOM.abort(); }
});

test("text fill inherits independently of color and currentColor uses the descendant color", () => {
  const {window,displayList} = displayListFor('<div><b>A</b><i>B</i></div>',
    'div{-webkit-text-fill-color:red}b,i{color:blue}i{-webkit-text-fill-color:currentColor}');
  try {
    expect(displayList.items.filter(item=>item.op==='drawText').map(item=>item.color))
      .toEqual(['rgba(255, 0, 0, 1)','rgba(0, 0, 255, 1)']);
  } finally { window.happyDOM.abort(); }
});

test("a transparent glyph fill retains the independently colored stroke", () => {
  const {window,displayList} = displayListFor('<div><b>A</b></div>',
    'div{color:red;-webkit-text-fill-color:transparent;-webkit-text-stroke-width:2px}b{color:blue}');
  try {
    const text=displayList.items.find(item=>item.op==='drawText');
    expect([text.strokeWidth,text.strokeColor]).toEqual([2,'rgba(0, 0, 255, 1)']);
  } finally { window.happyDOM.abort(); }
});

test("paint containment clips a fixed descendant to the padding box for drawing and hit testing", () => {
  const {window,displayList} = displayListFor('<div><b></b></div>',
    'div{contain:paint;border-radius:10px;margin-left:10px;width:30px;height:20px;border:2px solid black}b{position:fixed;left:0;top:0;width:90px;height:50px;background:red}');
  try {
    const fill=displayList.items.find(item=>item.op==='fillRect' && item.color==='rgba(255, 0, 0, 1)');
    expect(fill.clipRect).toEqual({x:12,y:2,width:30,height:20});
    expect(hitTarget(displayList,12,2,{x:0,y:0})).not.toBe(fill.nodeId);
    expect(hitTarget(displayList,22,10,{x:0,y:0})).toBe(fill.nodeId);
    expect(hitTarget(displayList,55,5,{x:0,y:0})).not.toBe(fill.nodeId);
  } finally { window.happyDOM.abort(); }
});

test("style containment inherits quote depth and isolates changes made inside", () => {
  const {window,displayList}=displayListFor('<b></b><div><i></i></div><em></em>',
    'body{quotes:"A" "a" "B" "b"}b::before,i::before{content:open-quote}em::after{content:close-quote}div{contain:style}');
  try {
    expect(displayList.items.filter(item=>item.op==='drawText').map(item=>item.text).join('')).toBe('ABa');
  } finally { window.happyDOM.abort(); }
});

test("automatic quote pairs follow the local content language at each nesting level", () => {
  const {window,displayList}=displayListFor('<div lang="zh-TW"><i><b></b></i><i lang="de"><b></b></i></div>',
    'i::before,b::before{content:open-quote}i::after,b::after{content:close-quote}');
  try {
    expect(displayList.items.filter(item=>item.op==='drawText').map(item=>item.text).join('')).toBe('「『』」„‚‘“');
  } finally { window.happyDOM.abort(); }
});

test("generated counters isolate descendant changes within style containment", () => {
  const {window,displayList}=displayListFor('<i></i><section><b></b></section><i></i>',
    'body{counter-reset:chapter 5}i::before,b::before{counter-increment:chapter;content:counter(chapter)}section{contain:style}');
  try {
    expect(displayList.items.filter(item=>item.op==='drawText').map(item=>item.text)).toEqual(['6','7','7']);
  } finally {window.happyDOM.abort();}
});

test("counters() joins nested levels while sibling resets replace the same level", () => {
  const {window,displayList}=displayListFor('<section><b></b></section><section><b></b></section><em></em>',
    'body{counter-reset:n 7}section{counter-reset:n 2}b{counter-reset:n 3}b::before,em::before{content:counters(n,".")}');
  try {
    expect(displayList.items.filter(item=>item.op==='drawText').map(item=>item.text)).toEqual(['7.2.3','7.2.3','7.2']);
  } finally {window.happyDOM.abort();}
});

test("generated counters format each level independently of marker suffixes", () => {
  const {window,displayList}=displayListFor('<i><b></b></i><em></em>',
    'body{counter-reset:n 4}i{counter-reset:n 27}b::after{content:counters(n,"/",upper-alpha) ":" counter(n,lower-roman)}em{counter-set:n -1}em::after{content:counter(n,decimal-leading-zero)}');
  try {
    expect(displayList.items.filter(item=>item.op==='drawText').map(item=>item.text)).toEqual(['D/AA:xxvii','-1']);
  } finally {window.happyDOM.abort();}
});

test("blur extends paint culling bounds without enlarging pointer targets", () => {
  const {window,displayList}=displayListFor('<div></div>',
    'div{width:20px;height:20px;margin-left:20px;background:red;filter:blur(4px)}');
  try {
    const area={x:12,y:5,width:3,height:3};
    const item=visibleItems(displayList,area).find(item=>item.op==='fillRect');
    expect(item.bounds.x).toBe(8);
    expect(hitTarget(displayList,13,6,{x:0,y:0})).not.toBe(item.nodeId);
  } finally {window.happyDOM.abort();}
});

test('paint backdrop filters before the element background within its rounded border box', () => {
  const {window, displayList} = displayListFor('<div></div>',
    'div{width:50px;height:50px;border-radius:8px;background:red;backdrop-filter:blur(2px) invert(1)}');
  const index = displayList.items.findIndex(item => item.op === 'backdropFilter');
  const item = displayList.items[index];
  expect(item).toMatchObject({radii:{x:8,y:8},operations:[{name:'blur',amount:2},{name:'invert',amount:1}]});
  expect(displayList.items[index+1]).toMatchObject({op:'fillRect',nodeId:item.nodeId});
  window.happyDOM.abort();
});

test('isolation encloses the blend layer for a descendant', () => {
  const {window, displayList} = displayListFor('<div><b>Text</b></div>',
    'div{isolation:isolate}b{mix-blend-mode:color-dodge}');
  const text = displayList.items.find(item => item.op === 'drawText');
  expect(text.filters.map(group => [group.isolated,group.blend])).toEqual([[true,undefined],[false,'ColorDodge']]);
  window.happyDOM.abort();
});

test('background blend modes repeat from the topmost image and isolate only backgrounds', () => {
  const {window, displayList} = displayListFor('<div></div>',
    'div{width:20px;height:20px;border:1px solid;background:red;background-image:linear-gradient(red,red),linear-gradient(blue,blue),linear-gradient(green,green);background-blend-mode:screen,multiply}');
  const layers = displayList.items.filter(item => item.gradient);
  expect(layers.map(item => item.backgroundBlend)).toEqual(['Screen','Multiply','Screen']);
  expect(layers.every(item => item.filters.at(-1).isolated)).toBe(true);
  expect(displayList.items.find(item => item.op === 'border').filters).toBeUndefined();
  window.happyDOM.abort();
});

test('gradient background auto dimensions use the positioning area independently', () => {
  const {window,displayList}=displayListFor('<div></div>',
    'div{width:100px;height:50px;background:linear-gradient(red,blue) center / 20px auto no-repeat}');
  const layer=displayList.items.find(item=>item.gradient);
  expect(layer.tile).toEqual({x:40,y:0,width:20,height:50});
  expect(layer.bounds).toEqual(layer.tile);
  window.happyDOM.abort();
});

test('each background layer positions its tile in the requested origin box', () => {
  const {window,displayList}=displayListFor('<div></div>',
    'div{width:50px;height:40px;border:3px solid transparent;padding:6px 8px;background-image:linear-gradient(red,red),linear-gradient(blue,blue),linear-gradient(green,green);background-origin:content-box,padding-box,border-box;background-size:10px 12px;background-repeat:no-repeat}');
  expect(displayList.items.filter(item=>item.gradient).map(item=>[item.tile.x,item.tile.y])).toEqual([[0,0],[3,3],[11,9]]);
  window.happyDOM.abort();
});

test('round repeat preserves the background phase while resizing the selected axis', () => {
  const {window,displayList}=displayListFor('<div></div>',
    'div{width:100px;height:77px;background:linear-gradient(red,blue) center / 27px 30px round no-repeat}');
  expect(displayList.items.find(item=>item.gradient).tile).toEqual({x:36.5,y:23.5,width:25,height:30});
  window.happyDOM.abort();
});

test('space repeat distributes spare width and positions a single tile vertically', () => {
  const {window,displayList}=displayListFor('<div></div>',
    'div{width:70px;height:30px;background:linear-gradient(red,blue) right bottom / 20px 18px space}');
  const layer=displayList.items.find(item=>item.gradient);
  expect(layer).toMatchObject({tile:{x:0,y:12,width:20,height:18},gapX:5,gapY:0,repeatX:true,repeatY:false});
  window.happyDOM.abort();
});

test('background color uses the last layer clip while the top gradient keeps its own', () => {
  const {window,displayList}=displayListFor('<div></div>',
    'div{width:40px;height:40px;border:4px solid transparent;padding:8px;background:linear-gradient(red,red),blue;background-clip:content-box,padding-box}');
  const fills=displayList.items.filter(item=>item.op==='fillRect');
  expect(fills.slice(-2).map(item=>item.rect)).toEqual([
    {x:4,y:4,width:56,height:56},{x:12,y:12,width:40,height:40}]);
  window.happyDOM.abort();
});

test('background image raster bounds remain local when the element is transformed', () => {
  const list = backgroundList('<div></div>',
    'div{width:40px;height:40px;transform:scale(2);transform-origin:0 0;background:url(tile.png) no-repeat center / 12px 12px}',
    {'tile.png':{width:8,height:8,image:{}}});
  const item = list.items.find(item => item.op === 'drawBackgroundImage');
  expect(item.paintRect).toEqual({x:14,y:14,width:12,height:12});
  expect(item.bounds).toEqual({x:28,y:28,width:24,height:24});
});

test('retained paint compares the entire device tile and its visible resources', () => {
  const tile = {x:0, y:10, width:80, height:100, scale:1.25, pixelWidth:100, pixelHeight:125};
  const viewport = {x:0, y:10};
  const rect = {x:0, y:0, width:80, height:180};
  function fill(bounds, extra) {
    return {op:'fillRect', rect:bounds, bounds, color:'white', ...extra};
  }
  const a = fill(rect), b = fill({...rect, height:240});
  const pixels = {};
  const img = {op:'drawImage', image:0, bounds:{x:10,y:95,width:30,height:15}};
  const before = {items:[a,img], images:[pixels]};
  function matches(items, images=[pixels]) {
    return sameVisiblePaint(before, {items,images}, tile, viewport, false);
  }
  expect(matches([b,img,fill({...rect,y:112})])).toBe(true);
  expect(matches([b,img,fill({...rect,y:109})])).toBe(false);
  expect(matches([b,img],[{}])).toBe(false);
  expect(matches([b,{...img,image:1}],[{},pixels])).toBe(true);
  expect(matches([b,{...img,image:1}],[pixels,{}])).toBe(false);
  expect(matches([b,img,{op:'drawVideo',bounds:{...rect,y:112}}])).toBe(true);
  const video = {...img,op:'drawVideo'};
  expect(sameVisiblePaint({items:[video]}, {items:[video]}, tile, viewport, true)).toBe(false);
  const media = {playing:false, image:{}, width:64, height:64};
  const list = {items:[video], images:[media]};
  const frames = snapshotVideoFrames(list);
  const reusable = () => sameVisiblePaint(list, list, tile, viewport, true, frames);
  expect(reusable()).toBe(true);
  for (const change of [{playing:true}, {image:{}}, {bitmapWidth:128}, {captions:['cue']}]) {
    const saved = {...media};
    Object.assign(media, change);
    expect(reusable()).toBe(false);
    for (const key of Object.keys(change)) delete media[key];
    Object.assign(media, saved);
  }
  video.controls = true;
  expect(reusable()).toBe(false);
  expect(matches([fill({...rect,height:109}),img])).toBe(false);
  expect(matches([fill(rect,{color:'red'}),img])).toBe(false);
  expect(matches([fill(rect,{clipRect:rect}),img])).toBe(false);
  expect(matches([fill(rect,{radii:{x:4,y:4}}),img])).toBe(false);
  const masked = {...img, filters:[{mask:{layers:[{image:1}]}}]};
  expect(sameVisiblePaint({items:[masked],images:[pixels,{}]}, {items:[masked],images:[pixels,{}]},
    tile,viewport,false)).toBe(false);
});

test("radio dot stays centered and native decorations follow appearance and disabled state",()=>{
  const {window,displayList}=displayListFor('<input type=radio checked><input type=radio checked class=custom><input type=search value=abc disabled>', '.custom{appearance:none}');
  try{
    const dots=displayList.items.filter(i=>i.op==='fillRect'&&i.radii?.x===3.25);
    expect(dots).toHaveLength(1);
    const dot=dots[0],edge=displayList.items.find(i=>i.op==='border'&&i.nodeId===dot.nodeId);
    expect(dot.rect.x+dot.rect.width/2).toBeCloseTo(edge.rect.x+edge.rect.width/2);
    expect(dot.rect.y+dot.rect.height/2).toBeCloseTo(edge.rect.y+edge.rect.height/2);
    expect(displayList.items.some(i=>i.op==='fillRect'&&i.rect.width===2&&i.rect.height===2)).toBeFalse();
  }finally{window.happyDOM.abort()}
});

test("rect and xywh basic shapes clip against each painted box's final size", () => {
  for(const shape of ['xywh(10% 5px 60px 15px)','rect(5px 80px 20px 10%)']) {
    const {window,displayList} = displayListFor('<div>clipped</div>', 'div{width:200px;height:60px;clip-path:'+shape+'}');
    try {
      const text=displayList.items.find(item=>item.op==='drawText');
      expect(text.clipRect).toMatchObject({x:20,y:5,width:60,height:15});
    } finally {window.happyDOM.close();}
  }
});
