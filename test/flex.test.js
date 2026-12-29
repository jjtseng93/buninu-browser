import { expect, test } from "bun:test";
import { parseHTMLDocument } from "../lib/happy-dom/parser.js";
import { layoutText } from "../lib/layout/text-layout.js";
import { RenderTreeBuilder } from "../lib/render-tree/index.js";
import { StyleEngine } from "../lib/style/computed-style.js";

/**
 * Flexbox cases ported from TermDOM tests/flex.test.ts
 * (bikeshaving/termdom@b92f36d5f3d83770f3ea8c38fdeae0a192dc235e, MIT).
 * TermDOM's expectations are hand-derived from css-flexbox-1; they are kept
 * as-is and re-expressed as HTML/CSS fixtures in CSS pixels.
 */
function flex(html, css, viewport) {
  const { document, window } = parseHTMLDocument(`<body style="margin:0">${html}</body>`);
  const styles = new StyleEngine().compute(document, [`div { box-sizing: border-box } ${css}`], viewport);
  const tree = new RenderTreeBuilder().build(document, styles);
  const layout = layoutText(tree, {
    x: 0,
    y: 0,
    width: viewport?.width ?? 400,
    lineHeight: 10,
    measureText: (text) => text.length * 10,
    fontMetrics: () => ({ ascent: 8, height: 10 }),
  });
  const rect = (selector) => {
    const element = document.querySelector(selector);
    const box = layout.boxes.find((candidate) => tree.nodesById.get(candidate.nodeId)?.domNode === element);
    return { left: box.x, top: box.y, width: box.width, height: box.height };
  };
  return { rect, done: () => window.happyDOM.abort() };
}

const ROOT = `#root { display:flex; width:100px; height:20px }`;

test("row flex alignment measures fixed height with percentage padding and overflowing children", () => {
  const { rect, done } = flex('<div id="root"><div id="a"><p></p></div><div id="b"></div></div>',
    `#root { display:flex; width:200px; height:100px; align-items:end }
     #a, #b { height:5px; padding:5% 0; border:2px solid; width:40px }
     #a { box-sizing:content-box } p { height:150px }`);
  expect([rect("#a").height, rect("#a").top]).toEqual([29, 71]);
  expect([rect("#b").height, rect("#b").top]).toEqual([24, 76]);
  done();
});

test("row alignment measures percentage heights after applying max then min", () => {
  const { rect, done } = flex('<div id="root"><div id="a"></div><div id="b"></div></div>',
    `#root { display:flex; width:200px; height:100px; align-items:end }
     #a, #b { height:80%; max-height:50%; padding:5px 0; width:40px }
     #a { min-height:65% } #b { box-sizing:content-box }`);
  try {
    expect([rect("#a").height, rect("#a").top]).toEqual([65, 35]);
    expect([rect("#b").height, rect("#b").top]).toEqual([60, 40]);
  } finally { done(); }
});

test("definite row places cross-start contents without changing the aligned siblings", () => {
  const { rect, done } = flex(
    '<div id="root"><div id="start"><p id="text">word</p><p id="overlay"></p></div><div id="auto"></div><div id="end"></div></div>',
    `#root { position:relative; width:300px; height:100px; display:flex; align-items:start }
     #start,#auto,#end { width:50px; flex-shrink:0 }
     #start { position:relative; margin-top:10px; padding:5px }
     #text { height:20px; margin:0 }
     #overlay { position:absolute; left:0; bottom:0; margin:0; height:5px; width:5px }
     #auto { margin:auto 0; height:20px }
     #end { align-self:end; height:10px }`);
  try {
    expect([rect("#start").top, rect("#start").height, rect("#text").top, rect("#overlay").top]).toEqual([10, 30, 15, 35]);
    expect([rect("#auto").top, rect("#end").top]).toEqual([40, 90]);
  } finally { done(); }
});

test("flex-basis auto falls back to the main size property (§7.2.3)", () => {
  const { rect, done } = flex(`<div id="root"><div id="a"></div></div>`,
    `${ROOT} #a { width:30px; height:10px; flex:0 0 auto }`);
  expect(rect("#a").width).toBe(30);
  done();
});

test("a definite flex-basis wins over the width property (§7.2.3)", () => {
  const { rect, done } = flex(`<div id="root"><div id="a"></div></div>`,
    `${ROOT} #a { width:30px; height:10px; flex:0 0 50px }`);
  expect(rect("#a").width).toBe(50);
  done();
});

test("flex-basis auto with width auto sizes to max-content (§7.2.3)", () => {
  const { rect, done } = flex(`<div id="root"><div id="a"><div id="c"></div></div></div>`,
    `${ROOT} #a { display:flex; flex:0 0 auto } #c { width:25px; height:10px }`);
  expect(rect("#a").width).toBe(25);
  done();
});

test("max-width freezes a growing item and its surplus goes to the others (§9.7)", () => {
  const { rect, done } = flex(`<div id="root"><div id="a"></div><div id="b"></div></div>`,
    `${ROOT} #a, #b { flex:1 1 0; height:10px } #a { max-width:30px }`);
  expect([rect("#a").width, rect("#b").width, rect("#a").left, rect("#b").left]).toEqual([30, 70, 0, 30]);
  done();
});

test("min-width freezes a growing item and the rest share what is left (§9.7)", () => {
  const { rect, done } = flex(`<div id="root"><div id="a"></div><div id="b"></div></div>`,
    `${ROOT} #a, #b { flex-grow:1; flex-basis:0; height:10px } #a { min-width:80px }`);
  expect([rect("#a").width, rect("#b").width]).toEqual([80, 20]);
  done();
});

test("min-width freezes a shrinking item and the rest absorb the overflow (§9.7)", () => {
  const { rect, done } = flex(`<div id="root"><div id="a"></div><div id="b"></div></div>`,
    `${ROOT} #a, #b { flex-basis:80px; flex-shrink:1; height:10px } #a { min-width:60px }`);
  expect([rect("#a").width, rect("#b").width, rect("#b").left]).toEqual([60, 40, 60]);
  done();
});

test("auto margins center an item on the main axis and a single one absorbs free space (§9.5)", () => {
  const both = flex(`<div id="root"><div id="a"></div></div>`,
    `${ROOT} #a { width:20px; height:10px; flex-shrink:0; margin:0 auto }`);
  expect(both.rect("#a").left).toBe(40);
  both.done();
  const single = flex(`<div id="root"><div id="a"></div></div>`,
    `${ROOT} #a { width:20px; height:10px; flex-shrink:0; margin-left:auto }`);
  expect(single.rect("#a").left).toBe(80);
  single.done();
});

test("auto margins center an item on the cross axis (§9.5)", () => {
  const { rect, done } = flex(`<div id="root"><div id="a"></div></div>`,
    `${ROOT} #a { width:20px; height:10px; margin:auto 0 }`);
  expect(rect("#a").top).toBe(5);
  done();
});

test("auto margins take priority over justify-content (§9.5)", () => {
  const { rect, done } = flex(`<div id="root"><div id="a"></div></div>`,
    `${ROOT} #root { justify-content:flex-end } #a { width:20px; height:10px; flex-shrink:0; margin-right:auto }`);
  expect(rect("#a").left).toBe(0);
  done();
});

test("column-gap separates items and is removed before flexible lengths (css-align-3)", () => {
  const fixed = flex(`<div id="root"><div id="a"></div><div id="b"></div><div id="c"></div></div>`,
    `#root { display:flex; width:40px; column-gap:3px } #a, #b, #c { width:6px; height:1px; flex-shrink:0 }`);
  expect(["#a", "#b", "#c"].map((selector) => fixed.rect(selector).left)).toEqual([0, 9, 18]);
  fixed.done();
  const flexible = flex(`<div id="root"><div id="a"></div><div id="b"></div><div id="c"></div></div>`,
    `#root { display:flex; width:32px; column-gap:2px } #a, #b, #c { flex:1 1 0; height:1px }`);
  const widths = ["#a", "#b", "#c"].map((selector) => flexible.rect(selector).width);
  expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(28);
  flexible.done();
});

test("a gap counts against the line when deciding where to wrap (css-align-3)", () => {
  const { rect, done } = flex(`<div id="root"><div id="a"></div><div id="b"></div><div id="c"></div></div>`,
    `#root { display:flex; flex-wrap:wrap; align-items:flex-start; width:20px; gap:1px 2px }
     #a, #b, #c { width:8px; height:1px; flex-shrink:0 }`);
  expect([rect("#b").left, rect("#b").top, rect("#c").left, rect("#c").top]).toEqual([10, 0, 0, 2]);
  done();
});

test("the automatic minimum size floors shrinking at min-content (§4.5)", () => {
  // TermDOM uses 15/4-cell words in a 12-cell row; here 10px per character.
  const floored = flex(`<div id="root"><div id="a">aaaaaaaaaaaaaaa</div><div id="b">aaaa</div></div>`,
    `#root { display:flex; width:120px }`);
  expect([floored.rect("#a").width, floored.rect("#b").width, floored.rect("#b").left]).toEqual([150, 40, 150]);
  floored.done();
  const wrappable = flex(`<div id="root"><div id="a">aaaaa aaaaa aaaa</div><div id="b">aaaa</div></div>`,
    `#root { display:flex; width:120px }`);
  expect(wrappable.rect("#a").width).toBeLessThan(160);
  expect(wrappable.rect("#a").width).toBeGreaterThanOrEqual(50);
  expect(wrappable.rect("#a").width + wrappable.rect("#b").width).toBeLessThanOrEqual(120);
  wrappable.done();
  const optedOut = flex(`<div id="root"><div id="a">aaaaaaaaaaaaaaa</div><div id="b">aaaa</div></div>`,
    `#root { display:flex; width:120px } #a { min-width:0 }`);
  expect(optedOut.rect("#a").width).toBeLessThan(150);
  optedOut.done();
  const rigid = flex(`<div id="root"><div id="a">aaaaaaaaaaaaaaa</div></div>`,
    `#root { display:flex; width:120px } #a { flex-shrink:0 }`);
  expect(rigid.rect("#a").width).toBe(150);
  rigid.done();
});

test("percentage fields contribute their fixed minimum to nested flex rows", () => {
  const width = (element, rule) => {
    const f = flex(`<div id="root"><div id="field"><div id="wrap">${element}</div></div><div id="action"></div></div>`,
      `#root{display:flex;width:100px}#field{display:flex;flex:1}#wrap{display:flex;width:100%}
       #action{flex:0 0 90px}#wrap>*{white-space:pre;box-sizing:content-box;border:1px solid;padding:0 3px;${rule}}`);
    try { return f.rect('#field').width; }
    finally { f.done(); }
  };
  for (const element of ['<textarea wrap="off" placeholder="long placeholder"></textarea>',
    '<textarea>long value</textarea>', '<input value="long value">', '<select><option>long option</option></select>']) {
    expect(width(element, 'width:100%')).toBe(10);
    expect(width(element, 'width:calc(25% + 30px)')).toBe(38);
    expect(width(element, 'width:calc(25% + 30px);box-sizing:border-box')).toBe(30);
    expect(width(element, 'width:100%;min-width:36px')).toBe(44);
    expect(width(element, 'width:80px')).toBe(88);
  }
  expect(width('<textarea>long value</textarea>', 'width:calc(25% + 70px);max-width:50px')).toBe(58);
  expect(width('<input value="long value">', 'width:100%;min-height:20px;aspect-ratio:2')).toBe(48);
  expect(width('<input type="button" value="long value">', 'width:100%')).toBe(108);
  expect(width('<span>long value</span>', 'width:100%')).toBe(108);
});

test("a single-line editor scrolls internally without discarding its flex minimum", () => {
  for (const [rule, expected] of [['width:80px', 88], ['width:calc(25% + 30px)', 38],
    ['width:100%', 10], ['width:80px;min-width:0', 10]]) {
    const f = flex('<div id="root"><input id="a" value="long value"><div id="b"></div></div>',
      `#root{display:flex;width:100px}#b{flex:0 0 90px}
       #a{box-sizing:content-box;border:1px solid;padding:0 3px;${rule}}`);
    try { expect(f.rect('#a').width).toBe(expected); }
    finally { f.done(); }
  }
});

test("row flex automatic minimum follows the computed main-axis overflow", () => {
  for (const [overflow, min, width] of [
    ["visible", "auto", 300], ["clip", "auto", 300], ["clip hidden", "auto", 300],
    ["auto", "auto", 100], ["scroll", "auto", 100], ["hidden", "auto", 100],
    ["visible hidden", "auto", 100], ["hidden clip", "auto", 100],
    ["hidden", "140px", 140], ["hidden", "min-content", 300],
  ]) {
    const f = flex('<div id="root"><div id="a"><div style="width:300px"></div></div></div>',
      `${ROOT} #a {flex:1 1 0%;overflow:${overflow};min-width:${min}}`);
    try { expect(f.rect("#a").width).toBe(width); } finally { f.done(); }
  }
});

test("a calc() max-width with a percentage caps a flex item's automatic minimum size", () => {
  // GitHub's README box: a column flex item holding a wide <pre>, capped at calc(100% + 32px)
  const { rect, done } = flex(`<div id="root"><div id="a"><div style="overflow:auto"><pre>${"x".repeat(100)}</pre></div></div></div>`,
    `#root { display:flex; width:200px; padding:0 16px } #a { display:flex; flex-direction:column; flex-grow:1; max-width:calc(100% + 32px); margin:0 -16px }`);
  expect(rect("#a")).toMatchObject({ left: 0, width: 200 });
  done();
});

test("justify-content distributes a column container's extra height (min-height taller than the items)", () => {
  const cases = { center: [40, 50], "flex-end": [80, 90], "space-between": [0, 90], "space-evenly": [26.666, 63.333], normal: [0, 10] };
  for (const [justify, [first, second]] of Object.entries(cases)) {
    const { rect, done } = flex(`<div id="root"><div id="a"></div><div id="b"></div></div>`,
      `#root { display:flex; flex-direction:column; min-height:100px; justify-content:${justify} } #a, #b { height:10px }`);
    expect(rect("#a").top).toBeCloseTo(first, 2);
    expect(rect("#b").top).toBeCloseTo(second, 2);
    done();
  }
});

test('reverse flex directions reflect items without reversing descendants',()=>{
 for(const direction of ['row-reverse','column-reverse']){
  const column=direction.startsWith('column');
  const f=flex('<div id="root"><div id="a"><div id="nested"></div></div><div id="b"></div></div>',
   `#root{display:flex;flex-flow:${direction} nowrap;width:100px;height:100px;gap:5px} #a,#b{width:20px;height:20px;flex-shrink:0} #nested{width:5px;height:5px}`);
  try{
   const a=f.rect('#a'),b=f.rect('#b'),n=f.rect('#nested');
   expect(column?a.top:a.left).toBe(80);
   expect(column?b.top:b.left).toBe(55);
   expect(n.top).toBe(a.top);expect(n.left).toBe(a.left);
  }finally{f.done()}
 }
});

test('column-reverse resolves intrinsic height, spacing and physical margins',()=>{
 const f=flex('<div id="root"><div id="a"></div><div id="b"></div></div>',
 '#root{display:flex;flex-direction:column-reverse;width:30px;gap:5px} #a{height:10px;margin-top:3px;margin-bottom:7px} #b{height:20px}');
 try{expect(f.rect('#root').height).toBe(45);expect(f.rect('#a').top).toBe(28);expect(f.rect('#b').top).toBe(0)}finally{f.done()}
});

test('column-reverse preserves the sign of child transform translations',()=>{
 const f=flex('<div id="root"><div id="a"></div><div id="b"></div></div>',
 '#root{display:flex;flex-direction:column-reverse;width:40px;height:100px} #a,#b{height:20px} #a{transform:translateY(-30px)}');
 try{expect(f.rect('#a').top).toBe(50);expect(f.rect('#b').top).toBe(60)}finally{f.done()}
});

test("a row stretches its player and positions controls using the constrained height", () => {
  const {rect, done} = flex('<div id="stage"><div id="player"><div id="controls"></div></div></div>',
    '#stage { display:flex; width:352px; height:198px; min-height:240px; max-height:232px } ' +
    '#player { flex:1; position:relative } #controls { position:absolute; bottom:0; height:20px; width:100% }');
  expect(rect("#stage").height).toBe(240);
  expect(rect("#player").height).toBe(240);
  expect(rect("#controls").top).toBe(220);
  done();
});

test("intrinsic flex bases use the text contribution instead of a separate specified width", () => {
  const { rect, done } = flex('<div id="root"><div id="a">aa bbb</div><div id="b">aa bbb</div></div>',
    '#root{display:flex;width:300px} #a,#b{flex-grow:0;flex-shrink:0;width:100px;min-width:0} #a{flex-basis:min-content} #b{flex-basis:max-content}');
  try{
    expect(rect('#a').width).toBe(30);
    expect(rect('#b').width).toBe(60);
  }finally{done()}
});

test('a wrapping container distributes its cross axis even with just one line',()=>{
  for (const [flow,align,expected] of [
    ['row nowrap','end',0],['row wrap','end',60],
    ['row wrap-reverse','flex-start',60],['row wrap-reverse','flex-end',0],
    ['column wrap-reverse','flex-start',60],['column wrap','center',30],
  ]) {
    const f=flex('<div id="root"><div id="a"></div></div>',
      `#root{display:flex;width:80px;height:80px;align-items:flex-start;flex-flow:${flow};align-content:${align}}
      #a{width:20px;height:20px}`);
    try {expect(f.rect('#a')[flow.startsWith('column')?'left':'top']).toBe(expected)}
    finally{f.done()}
  }
});

test('balanced lines distribute unequal sizes and honor minimum line count and ties',()=>{
  const html='<div id="root">'+['a','b','c','d'].map(id=>'<div id="'+id+'"></div>').join('')+'</div>';
  for (const [css,tops] of [
    ['#root{width:105px} #d{width:40px}',[0,0,10,10]],
    ['#root{width:130px;flex-line-count:3}',[0,0,10,20]],
    ['#root{width:130px;flex-wrap:wrap;flex-line-count:3}',[0,0,0,0]],
  ]) {
    const f=flex(html,'#root{display:flex;flex-wrap:balance}#root>div{width:30px;height:10px}'+css);
    try {expect(['a','b','c','d'].map(id=>f.rect('#'+id).top)).toEqual(tops)}
    finally {f.done()}
  }
});

test('wrapped columns distribute space independently and reverse in both dimensions',()=>{
  const f=flex('<div id="root"><div id="a"></div><div id="b"></div><div id="c"></div></div>',
    '#root{width:90px;height:55px;display:flex;flex-flow:column-reverse wrap-reverse;gap:5px 10px;justify-content:space-between}#root>div{height:20px;flex:none}');
  try {
    expect(['a','b','c'].map(id=>f.rect('#'+id))).toEqual([
      {left:50,top:35,width:40,height:20},{left:50,top:0,width:40,height:20},{left:0,top:35,width:40,height:20}]);
  }finally{f.done()}
});

test('absolute flex children align in the content box independently of explicit insets',()=>{
  const f=flex('<div id="root"><div id="a"></div><div id="b"></div><div id="c"></div></div>',
    '#root{display:flex;position:relative;width:100px;height:70px;padding:5px 10px;justify-content:end;align-items:center}'+
    '#root>div{position:absolute;width:20px;height:10px}#b{top:4px}#c{right:3px;align-self:flex-end}');
  try {
    expect(['a','b','c'].map(id=>{const {left,top}=f.rect('#'+id);return [left,top]}))
      .toEqual([[70,30],[70,4],[77,55]]);
  }finally{f.done()}
});

test('reversed static positions follow the flex parent across ancestor containing blocks',()=>{
  const f=flex('<div style="position:relative"><div id="root"><div id="a"></div><div id="b"></div></div></div>',
    '#root{display:flex;flex-flow:row-reverse wrap-reverse;margin-left:11px;width:100px;height:70px}'+
    '#root>div{position:absolute;width:20px;height:10px}#b{align-self:start}');
  try {
    expect(f.rect('#a')).toEqual({left:91,top:60,width:20,height:10});
    expect(f.rect('#b')).toEqual({left:91,top:0,width:20,height:10});
  }finally{f.done()}
});

test('cross-axis stretch honors borders, padding and explicit limits instead of growing to fit content',()=>{
 const f=flex('<div id="root"><div id="a"><div id="child"></div></div><div id="b"></div><div id="c"></div></div>',
   '#root{display:flex;height:100px}#a{overflow:auto;padding-bottom:100px}#child{height:100px}'+
   '#b{height:auto;min-height:120px}#c{box-sizing:content-box;max-height:50px;padding:5px}');
 try{expect(['a','child','b','c'].map(id=>f.rect('#'+id).height)).toEqual([100,100,120,60])}
 finally{f.done()}
});

test('images use their flexed width when computing the line height and stretch to that line',()=>{
 const f=flex('<div id="root"><img id="a" width="100" height="100"><img id="b" width="10" height="10"></div>',
  '#root{display:flex;width:600px}img{flex:1 0 auto;height:auto;aspect-ratio:1}');
 try{expect(['a','b'].map(id=>[f.rect('#'+id).width,f.rect('#'+id).height])).toEqual([[345,345],[255,345]])}
 finally{f.done()}
});

test("an inline flex row synthesizes its baseline from a centered empty item", () => {
  const {rect, done} = flex('<div id="line"><span><i></i></span></div>',
    'span{display:inline-flex;height:28px;align-items:center}i{width:16px;height:16px}');
  try {
    expect(rect("i").top).toBe(6);
    expect(rect("#line").height).toBe(28);
  } finally { done(); }
});

test("a calculated narrow breakpoint reorders the pane after the main flex item", () => {
  const {rect, done} = flex('<div class="root"><div class="main"></div><div class="pane"></div></div>',
    `.root {display:flex;flex-wrap:wrap}
     .main {flex:1 1 0;min-width:1px;order:2;height:70px}
     .pane {width:100%;height:30px}
     @media (width<=calc(48rem - .02px)) {
       .root {flex-direction:column}
       .pane {order:3}
     }`, {width:720,height:836});
  try {
    expect(rect(".main").top).toBe(0);
    expect(rect(".pane").top).toBe(70);
  } finally { done(); }
});

test("auto-height flex buttons center icons within the minimum border box, including inline wrappers", () => {
  const f = flex(
    '<div id="row"><button><i id="direct"></i></button><div><button><i id="wrapped"></i></button></div></div>',
    '#row{display:flex;align-items:center;height:32px;gap:4px}' +
    'button{display:inline-flex;appearance:none;box-sizing:border-box;min-height:44px;min-width:44px;' +
    'align-items:center;justify-content:center;vertical-align:middle;margin:-6px;padding:0;border:1px solid transparent}' +
    'i{width:20px;height:20px}');
  try {
    expect(f.rect("#direct").top).toBe(6);
    expect(f.rect("#wrapped").top).toBe(6);
  } finally { f.done(); }
});

test("a single flex line uses max-height before centering an oversized item", () => {
  const f = flex('<div id="row"><div id="child"></div></div>',
    '#row{display:flex;align-items:center;max-height:40px}#child{height:60px;width:10px}');
  try {
    expect(f.rect("#row").height).toBe(40);
    expect(f.rect("#child").top).toBe(-10);
  } finally { f.done(); }
});

test("flex baseline groups share ascents and reserve space for descents", () => {
  const {rect, done} = flex(
    '<div id="row"><div id="a">x</div><div id="b">y</div></div>',
    '#row {display:flex;align-items:baseline;font:10px/10px monospace} #a {padding-top:8px} #b {padding-bottom:14px}');
  try {
    expect(rect("#a").top).toBe(0);
    expect(rect("#b").top).toBe(8);
    expect(rect("#row").height).toBe(32);
  } finally { done(); }
});

test("vertical rows align column baselines and advance along the inline axis", () => {
  const {rect, done} = flex(
    '<div id="row"><div id="a">x</div><div id="b">y</div></div>',
    '#row {display:flex;writing-mode:vertical-lr;align-items:baseline;width:100px;font:10px/10px monospace;gap:4px 8px} #a {padding-left:12px}');
  try {
    expect(rect("#a").left).toBe(0);
    expect(rect("#b").left).toBe(12);
    expect(rect("#b").top).toBe(rect("#a").height+8);
  } finally { done(); }
});
