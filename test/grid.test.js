import { expect, test } from "bun:test";
import { parseHTMLDocument } from "../lib/happy-dom/parser.js";
import { layoutText } from "../lib/layout/text-layout.js";
import { RenderTreeBuilder } from "../lib/render-tree/index.js";
import { StyleEngine } from "../lib/style/computed-style.js";

/**
 * Grid cases ported from TermDOM tests/grid.test.ts
 * (bikeshaving/termdom@b92f36d5f3d83770f3ea8c38fdeae0a192dc235e, MIT).
 * TermDOM renders into a 30-cell terminal where one cell is 1px and every
 * character one cell wide and one line tall; the fixture reproduces that, and
 * the hand-derived expected values are kept as they are upstream.
 */
function render(html, width = 30) {
  const { document, window } = parseHTMLDocument(`<body style="margin:0">${html}</body>`);
  const styles = new StyleEngine().compute(document);
  const tree = new RenderTreeBuilder().build(document, styles);
  const layout = layoutText(tree, {
    x: 0,
    y: 0,
    width,
    lineHeight: 1,
    measureText: (text) => text.length,
    fontMetrics: () => ({ ascent: 0.8, height: 1 }),
  });
  const boxOf = (element) => {
    const box = layout.boxes.find((candidate) => tree.nodesById.get(candidate.nodeId)?.domNode === element);
    return { left: box.x, top: box.y, width: box.width, height: box.height };
  };
  window.happyDOM.abort();
  return {
    item: (index) => boxOf(document.querySelectorAll("i")[index]),
    items: () => [...document.querySelectorAll("i")].map(boxOf),
  };
}

const grid = (styles, items) => `<div id="g" style='display:grid;${styles}'>${items}</div>`;
const letters = (count, styles = "") => Array.from({ length: count },
  (_, index) => `<i style='${styles}'>${String.fromCharCode(97 + index)}</i>`).join("");

// Explicit tracks (css-grid-2 §7.2)

test("a length track list places items at the lengths it states", () => {
  const { item } = render(grid("grid-template-columns: 6px 4px", letters(2)));
  expect(item(0)).toEqual({ left: 0, top: 0, width: 6, height: 1 });
  expect(item(1)).toEqual({ left: 6, top: 0, width: 4, height: 1 });
});

test("a percentage track resolves against the container's content box", () => {
  const { item } = render(grid("grid-template-columns: 50% 50%; width: 20px", letters(2)));
  expect(item(0)).toEqual({ left: 0, top: 0, width: 10, height: 1 });
  expect(item(1)).toEqual({ left: 10, top: 0, width: 10, height: 1 });
});

test("fr shares the leftover space in proportion to its factor", () => {
  const { item } = render(grid("grid-template-columns: 6px 1fr 2fr", letters(3)));
  expect(item(0)).toEqual({ left: 0, top: 0, width: 6, height: 1 });
  expect(item(1)).toEqual({ left: 6, top: 0, width: 8, height: 1 });
  expect(item(2)).toEqual({ left: 14, top: 0, width: 16, height: 1 });
});

test("a flex factor below one leaves part of the free space unclaimed", () => {
  const { item } = render(grid("grid-template-columns: 0.5fr; width: 20px", letters(1)));
  expect(item(0).width).toBe(10);
});

test("auto tracks size to their content and share what is left", () => {
  const { item } = render(grid("grid-template-columns: auto auto", letters(2)));
  expect(item(0).width).toBe(15);
  expect(item(1)).toEqual({ left: 15, top: 0, width: 15, height: 1 });
});

test("min-content and max-content size a track to its content", () => {
  for (const keyword of ["min-content", "max-content"]) {
    const { item } = render(grid(`grid-template-columns: ${keyword} auto`, "<i>unbreakab</i><i>x</i>"));
    expect(`${keyword}: ${item(0).width} ${item(1).width}`).toBe(`${keyword}: 9 21`);
  }
});

test("minmax clamps a track between its two breadths", () => {
  const { item } = render(grid("grid-template-columns: minmax(4px, 8px) minmax(2px, 1fr)", letters(2)));
  expect(item(0).width).toBe(8);
  expect(item(1)).toEqual({ left: 8, top: 0, width: 22, height: 1 });
});

test("minmax with an intrinsic minimum floors the track at its content", () => {
  const { item } = render(grid("grid-template-columns: minmax(min-content, 4px) 5px", "<i>unbreakab</i><i>x</i>"));
  expect(item(0).width).toBe(9);
  expect(item(1).left).toBe(9);
});

test("fit-content caps a track at its argument", () => {
  const { item } = render(grid("grid-template-columns: fit-content(6px) 5px", "<i>aaa bbb</i><i>x</i>"));
  expect(item(0).width).toBe(6);
  expect(item(0).height).toBe(2);
});

test("fit-content never clamps below the content's own minimum", () => {
  const { item } = render(grid("grid-template-columns: fit-content(4px) 5px", "<i>unbreakab</i><i>x</i>"));
  expect(item(0).width).toBe(9);
});

test("repeat(N) states the same track N times", () => {
  const { items } = render(grid("grid-template-columns: repeat(3, 6px)", letters(3)));
  expect(items().map((box) => box.left)).toEqual([0, 6, 12]);
});

test("repeat(auto-fill) fits as many tracks as the container holds", () => {
  // Four 7-cell tracks fit in 30; a fifth item therefore starts row two.
  const { items } = render(grid("grid-template-columns: repeat(auto-fill, 7px)", letters(5)));
  expect(items().map((box) => [box.left, box.top])).toEqual([[0, 0], [7, 0], [14, 0], [21, 0], [0, 1]]);
});

test("repeat(auto-fill) counts the gaps between its tracks", () => {
  // 7 + 2 per repetition: three tracks fit, so the fourth item wraps.
  const { items } = render(grid("grid-template-columns: repeat(auto-fill, 7px); column-gap: 2px", letters(4)));
  expect(items().map((box) => [box.left, box.top])).toEqual([[0, 0], [9, 0], [18, 0], [0, 1]]);
});

test("repeat(auto-fit) collapses the tracks no item landed in", () => {
  const { items } = render(grid("grid-template-columns: repeat(auto-fit, 7px)", letters(2)));
  expect(items().map((box) => box.left)).toEqual([0, 7]);
  // Collapsed tracks and their gutters take no space, so centering sees 14px of tracks.
  const centered = render(grid("grid-template-columns: repeat(auto-fit, 7px); column-gap: 2px; justify-content: center", letters(2)));
  expect(centered.items().map((box) => [box.left, box.width])).toEqual([[7, 7], [16, 7]]);
});

test("grid-template-rows sizes the rows", () => {
  const { item } = render(grid("grid-template-columns: 5px; grid-template-rows: 2px 3px", letters(2)));
  expect(item(0)).toEqual({ left: 0, top: 0, width: 5, height: 2 });
  expect(item(1)).toEqual({ left: 0, top: 2, width: 5, height: 3 });
});

test("a row sized auto takes the height of the tallest item in it", () => {
  const { item } = render(grid("grid-template-columns: 4px 4px", "<i>aa bb cc</i><i>x</i>"));
  expect(item(0).height).toBe(3);
  expect(item(1).height).toBe(3);
});

// Line-based placement (css-grid-2 §8.3)

test("line numbers place an item between them", () => {
  const { item } = render(grid("grid-template-columns: 5px 5px 5px", `<i style="grid-column: 2 / 3">a</i>`));
  expect(item(0)).toEqual({ left: 5, top: 0, width: 5, height: 1 });
});

test("a negative line number counts back from the explicit grid's end", () => {
  const { item } = render(grid("grid-template-columns: 5px 5px 5px", `<i style="grid-column: 2 / -1">a</i>`));
  expect(item(0)).toEqual({ left: 5, top: 0, width: 10, height: 1 });
});

test("two negative lines place an item at the end of the grid", () => {
  const { item } = render(grid("grid-template-columns: 5px 5px 5px", `<i style="grid-column: -3 / -2">a</i>`));
  expect(item(0)).toEqual({ left: 5, top: 0, width: 5, height: 1 });
});

test("lines given out of order are swapped", () => {
  const { item } = render(grid("grid-template-columns: 5px 5px 5px", `<i style="grid-column: 3 / 1">a</i>`));
  expect(item(0)).toEqual({ left: 0, top: 0, width: 10, height: 1 });
});

test("a start and end on the same line span one track", () => {
  const { item } = render(grid("grid-template-columns: 5px 5px", `<i style="grid-column: 2 / 2">a</i>`));
  expect(item(0)).toEqual({ left: 5, top: 0, width: 5, height: 1 });
});

test("span N widens an item from its start line", () => {
  const { item } = render(grid("grid-template-columns: 4px 4px 4px", `<i style="grid-column: 1 / span 2">a</i>`));
  expect(item(0).width).toBe(8);
});

test("span N before a definite end line places the start", () => {
  const { item } = render(grid("grid-template-columns: 4px 4px 4px", `<i style="grid-column: span 2 / 4">a</i>`));
  expect(item(0)).toEqual({ left: 4, top: 0, width: 8, height: 1 });
});

test("an end line alone spans the one track before it", () => {
  const { item } = render(grid("grid-template-columns: 4px 4px 4px", `<i style="grid-column-end: 3">a</i>`));
  expect(item(0)).toEqual({ left: 4, top: 0, width: 4, height: 1 });
});

test("two spans discard the end one", () => {
  const { item } = render(grid("grid-template-columns: 4px 4px 4px", `<i style="grid-column: span 2 / span 3">a</i>`));
  expect(item(0)).toEqual({ left: 0, top: 0, width: 8, height: 1 });
});

// Auto-placement (css-grid-2 §8.5)

test("items fill the rows in order", () => {
  const { items } = render(grid("grid-template-columns: 4px 4px", letters(5)));
  expect(items().map((box) => [box.left, box.top])).toEqual([[0, 0], [4, 0], [0, 1], [4, 1], [0, 2]]);
});

test("an item too wide for the row left starts the next one", () => {
  const { items } = render(grid("grid-template-columns: repeat(3, 4px)", `<i>a</i><i style="grid-column: span 3">b</i><i>c</i>`));
  expect(items().map((box) => [box.left, box.top])).toEqual([[0, 0], [0, 1], [0, 2]]);
});

test("sparse packing never goes back for a hole it left", () => {
  const { items } = render(grid("grid-template-columns: repeat(3, 4px)",
    `<i style="grid-column: 2 / 4">a</i><i style="grid-column: span 2">b</i><i>c</i>`));
  expect(items().map((box) => [box.left, box.top])).toEqual([[4, 0], [0, 1], [8, 1]]);
});

test("dense packing goes back and fills the hole", () => {
  const { items } = render(grid("grid-template-columns: repeat(3, 4px); grid-auto-flow: row dense",
    `<i style="grid-column: 2 / 4">a</i><i style="grid-column: span 2">b</i><i>c</i>`));
  expect(items().map((box) => [box.left, box.top])).toEqual([[4, 0], [0, 1], [0, 0]]);
});

test("implicit rows take their size from grid-auto-rows, cycling", () => {
  const { items } = render(grid("grid-template-columns: 4px 4px; grid-auto-rows: 2px", letters(3)));
  expect(items()[2]).toEqual({ left: 0, top: 2, width: 4, height: 2 });
  const cycling = render(grid("grid-template-columns: 4px; grid-auto-rows: 1px 3px", letters(4)));
  expect(cycling.items().map((box) => [box.top, box.height])).toEqual([[0, 1], [1, 3], [4, 1], [5, 3]]);
});

test("implicit columns are created past the explicit grid", () => {
  const { item } = render(grid("grid-template-columns: 4px; grid-auto-columns: 6px", `<i style="grid-column: 2">a</i>`));
  expect(item(0)).toEqual({ left: 4, top: 0, width: 6, height: 1 });
});

test("column auto-flow fills each explicit row before adding a column", () => {
  const { items } = render(grid("grid-template-rows: 2px 3px; grid-auto-columns: 4px; grid-auto-flow: column", letters(5)));
  expect(items().map((box) => [box.left, box.top, box.width, box.height])).toEqual([
    [0, 0, 4, 2], [0, 2, 4, 3], [4, 0, 4, 2], [4, 2, 4, 3], [8, 0, 4, 2],
  ]);
});

test("column auto-flow honors row spans and dense packing", () => {
  const content = `<i style="grid-row: 2 / 4">a</i><i style="grid-row: span 2">b</i><i>c</i>`;
  const sparse = render(grid("grid-template-rows: repeat(3, 2px); grid-auto-columns: 4px; grid-auto-flow: column", content));
  const dense = render(grid("grid-template-rows: repeat(3, 2px); grid-auto-columns: 4px; grid-auto-flow: column dense", content));
  expect(sparse.items().map((box) => [box.left, box.top])).toEqual([[0, 2], [4, 0], [4, 4]]);
  expect(dense.items().map((box) => [box.left, box.top])).toEqual([[0, 2], [4, 0], [0, 0]]);
});

test("named areas place source-order-independent content and spanning cells", () => {
  const { items } = render(grid('grid-template-columns: 4px 20px 6px; grid-template-rows: 2px 3px; grid-template-areas: "icon title meta" "icon body meta"',
    '<i style="grid-area: title">title</i><i style="grid-area: meta">m</i><i style="grid-area: icon">i</i><i style="grid-area: body">body</i>'));
  expect(items()).toEqual([
    { left: 4, top: 0, width: 20, height: 2 }, { left: 24, top: 0, width: 6, height: 5 },
    { left: 0, top: 0, width: 4, height: 5 }, { left: 4, top: 2, width: 20, height: 3 },
  ]);
});

test("named areas create explicit tracks and implicit start/end line names", () => {
  const { items } = render(grid('grid-template-areas: "a a ." "b b ."; grid-auto-columns: 4px; grid-auto-rows: 2px',
    '<i style="grid-column: a; grid-row: 1">a</i><i style="grid-column: b-start / b-end; grid-row: b">b</i><i style="grid-column: -2 / -1; grid-row: 1">c</i>'));
  expect(items()).toEqual([
    { left: 0, top: 0, width: 8, height: 2 }, { left: 0, top: 2, width: 8, height: 2 },
    { left: 8, top: 0, width: 4, height: 2 },
  ]);
});

test("grid-template shorthand combines area strings, row sizes and columns", () => {
  const { items } = render(grid('grid-template:"icon title"2px"icon body"3px/4px 20px',
    '<i style="grid-area: title">title</i><i style="grid-area: icon">i</i><i style="grid-area: body">body</i>'));
  expect(items()).toEqual([
    { left: 4, top: 0, width: 20, height: 2 }, { left: 0, top: 0, width: 4, height: 5 },
    { left: 4, top: 2, width: 20, height: 3 },
  ]);
  const defaults = render(grid('grid-template: "a b" / 4px 6px', '<i style="grid-area:b">b</i>'));
  expect(defaults.item(0)).toEqual({ left: 4, top: 0, width: 6, height: 1 });
});

test("grid-template track shorthand resets old area placement", () => {
  const { items } = render(grid('grid-template-areas:"b a";grid-template:2px / 4px 6px', letters(2)));
  expect(items()).toEqual([
    { left: 0, top: 0, width: 4, height: 2 }, { left: 4, top: 0, width: 6, height: 2 },
  ]);
});

test("nonrectangular or unequal-width area declarations are discarded", () => {
  for (const invalid of ['"a a" "a b"', '"a a" "b"', '"a ?"']) {
    const { items } = render(grid(`grid-template-columns: 4px 6px; grid-template-areas: ${invalid}`, letters(2)));
    expect(items().map((box) => box.width)).toEqual([4, 6]);
  }
});

// Gaps (css-align-3)

test("column-gap separates the columns and comes off the free space", () => {
  const { items } = render(grid("grid-template-columns: 1fr 1fr; column-gap: 2px", letters(2)));
  expect(items()[0].width).toBe(14);
  expect(items()[1].left).toBe(16);
});

test("row-gap and the gap shorthands separate rows and columns", () => {
  expect(render(grid("grid-template-columns: 4px; grid-auto-rows: 1px; row-gap: 1px", letters(2))).items()[1].top).toBe(2);
  for (const property of ["gap", "grid-gap"]) {
    const { items } = render(grid(`grid-template-columns: 4px 4px; grid-auto-rows: 1px; ${property}: 1px 2px`, letters(4)));
    expect(`${property}: ${items()[1].left} ${items()[2].top}`).toBe(`${property}: 6 2`);
  }
});

test("a gap is outside every area unless an item spans it", () => {
  const { items } = render(grid("grid-template-columns: 4px 4px; column-gap: 3px", letters(2)));
  expect([items()[0].width, items()[1].left]).toEqual([4, 7]);
  const spanning = render(grid("grid-template-columns: 4px 4px; column-gap: 3px", `<i style="grid-column: 1 / 3">a</i>`));
  expect(spanning.item(0).width).toBe(11);
});

// Alignment (css-grid-2 §10)

test("an item stretches to its area by default and justify-items can center it", () => {
  expect(render(grid("grid-template-columns: 10px; grid-template-rows: 4px", letters(1))).item(0))
    .toEqual({ left: 0, top: 0, width: 10, height: 4 });
  expect(render(grid("grid-template-columns: 8px; justify-items: center", "<i>ab</i>")).item(0))
    .toEqual({ left: 3, top: 0, width: 2, height: 1 });
});

test('fractional rows fill a definite aspect-ratio grid even when cells are empty',()=>{
 const {items}=render(grid('width:100px;aspect-ratio:1;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:8px', '<i></i><i></i><i></i><i></i>'),100);
 expect(items()).toEqual([
  {left:0,top:0,width:46,height:46},{left:54,top:0,width:46,height:46},
  {left:0,top:54,width:46,height:46},{left:54,top:54,width:46,height:46},
 ]);
});

test('fractional row sizing respects fixed tracks and intrinsic minimum heights',()=>{
 const {items}=render(grid('width:40px;height:100px;grid-template-columns:40px;grid-template-rows:20px 1fr 2fr;row-gap:10px','<i></i><i></i><i></i>'),40);
 expect(items().map(item=>item.height)).toEqual([20,20,40]);
});

test('a closing track function separates the next auto track without whitespace', () => {
  const {items} = render(grid('grid-template-columns:auto minmax(0,1fr)auto', letters(3)));
  expect(items().map(item => item.width)).toEqual([1,28,1]);
});

test("RTL grids count columns from the right within the aligned tracks", () => {
  const tracks = "direction:rtl;width:100px;grid-template-columns:10px 20px 30px;column-gap:5px;";
  const items = '<i style="grid-column:1 / span 2">A</i><i>B</i>';
  for (const [align, left, width, last] of [
    ["normal",65,35,30], ["left",35,35,0], ["center",50,35,15], ["space-between",50,50,0],
  ]) {
    const page = render(grid(tracks + "justify-content:" + align, items), 120);
    expect(page.item(0)).toMatchObject({left, width});
    expect(page.item(1)).toMatchObject({left:last, width:30});
  }
});

test("grid placement expands only bare names, rejects invalid spans and retains the cascade", () => {
  const {document,window}=parseHTMLDocument('<div style="grid-area: Main / 2 / Main / span 2"></div>');
  try {
    const item=document.querySelector('div'), style=item.style;
    expect(style.gridRow).toBe("Main");
    expect(style.gridColumn).toBe("2 / span 2");
    style.gridColumn="3 / span -1";
    expect(style.gridColumnEnd).toBe("span 2");
    style.gridColumn="Edge 2 / span 1 Tail";
    expect(style.gridColumn).toBe("2 Edge / span Tail");
    style.gridArea="var(--place)";
    style.setProperty("--place","Head / 3");
    style.gridRowEnd="span calc(-1)";
    const computed=new StyleEngine().compute(document).get(item);
    expect(computed.gridRowStart).toEqual({name:"Head"});
    expect(computed.gridColumnStart).toEqual({line:3});
    expect(computed.gridColumnEnd).toBe("auto");
    expect(computed.gridRowEnd).toEqual({span:1});
    style.removeProperty("grid-area");
    expect(style.gridRowStart).toBe("");
  } finally { window.happyDOM.abort(); }
});

test("large grid placements bound implicit tracks and keep spanned cells occupied", () => {
  const {item}=render(grid("grid-auto-columns:1px;grid-auto-rows:1px",
    '<i style="grid-area:1 / 1 / span 65 / span 65"></i><i></i><i style="grid-column:calc(1e8)"></i>'));
  expect(item(1).left).toBe(65);
  expect(item(2).left).toBe(9999);
});

test("grid shorthand replaces template and implicit tracks without resetting gutters",()=>{
  const {items}=render(grid("grid-auto-columns:12px;gap:1px;grid:3px 5px / 7px 9px",letters(4)));
  expect(items()).toEqual([
    {left:0,top:0,width:7,height:3},{left:8,top:0,width:9,height:3},
    {left:0,top:4,width:7,height:5},{left:8,top:4,width:9,height:5},
  ]);
  expect(render(grid("grid:auto-flow dense 4px / 6px",letters(2))).item(1))
    .toEqual({left:0,top:4,width:6,height:4});
  expect(render(grid("grid:4px / dense auto-flow 6px",letters(2))).item(1))
    .toEqual({left:6,top:0,width:6,height:4});
  expect(render(grid("grid:3px / 8px;grid:4px / auto-flow dense dense",letters(1))).item(0))
    .toEqual({left:0,top:0,width:8,height:3});
});

test("positioned grid lines use each side of gutters and keep auto edges at the padding box",()=>{
  const absolute=area=>`<i style="position:absolute;inset:0;grid-area:${area}"></i>`;
  const style="position:relative;width:30px;height:15px;padding:1px;grid:4px 5px / 6px 10px;gap:2px";
  const {items}=render(grid(style,absolute("2 / 2 / 3 / 3")+absolute("1 / 1 / 2 / 2")+
    absolute("auto / -2 / auto / 10")+absolute("1 / 1 / span 2 / span 2")));
  expect(items()).toEqual([
    {left:9,top:7,width:10,height:5},{left:1,top:1,width:6,height:4},
    {left:9,top:0,width:23,height:17},{left:1,top:1,width:18,height:11},
  ]);
  expect(render(grid(style+";direction:rtl",absolute("2 / 2 / 3 / 3"))).item(0))
    .toEqual({left:13,top:7,width:10,height:5});
});

test("static positions follow preceding inline text in a grid descendant even outside its area",()=>{
  const {item}=render(grid("position:relative;width:30px;grid:4px 5px / 6px 10px;padding:1px;gap:2px",
    '<div style="grid-area:2 / 2">a<br>bc<i style="position:absolute;display:inline;grid-area:auto / auto / 1 / 1">word</i></div>'));
  expect(item(0)).toEqual({left:11,top:8,width:4,height:1});
});

test("leading implicit grid tracks retain explicit lines for in-flow and absolute items", () => {
  const {items} = render(grid("position:relative;grid:4px 8px / 3px 5px;grid-auto-columns:2px 1px;grid-auto-rows:3px",
    '<i style="grid-area:-5/-5/4/4"></i><i style="grid-area:1/1/2/2;position:absolute;inset:0"></i>'));
  expect(items()).toEqual([
    {left:0,top:0,width:13,height:21},
    {left:3,top:6,width:3,height:4},
  ]);
});

test("empty auto-fit rows and columns collapse with their gaps at the grid start", () => {
  const css = "position:relative;width:24px;height:24px;padding:2px;gap:1px;grid:repeat(auto-fit,5px) / repeat(auto-fit,5px)";
  const item = '<i style="position:absolute;inset:0;grid-area:auto/auto/2/2"></i>';
  expect(render(grid(css,item)).item(0)).toEqual({left:0,top:0,width:2,height:2});
  expect(render(grid(css+";direction:rtl",item)).item(0)).toEqual({left:26,top:0,width:2,height:2});
});

test("a grid supplies its static origin separately from its absolute containing block", () => {
  const {items} = render('<div style="position:relative;width:30px;height:12px">' +
    grid("width:20px;height:8px;direction:rtl;padding:2px;grid:4px / 10px",
      '<i style="position:absolute;width:100%;height:100%"></i><i style="width:100%;height:100%"></i>')+'</div>');
  expect(items()).toEqual([
    {left:-8,top:2,width:30,height:12},
    {left:12,top:2,width:10,height:4},
  ]);
});

test("a capped grid item does not inflate its auto minimum or stretch past max-height", () => {
  const {item}=render(grid('grid-template-columns:10px 1fr;width:40px',
    '<i style="height:24px"></i><i style="width:50px;max-width:30px;max-height:12px;margin-inline:auto"></i>'),40);
  expect(item(1)).toEqual({left:10,top:0,width:30,height:12});
});

test("scrollable items shrink to their grid row before resolving percentage heights", () => {
  const tall = '<div style="height:200px"></div>';
  const height = (css, row = "auto", size = "height:100px") =>
    render(grid(`grid-template-rows:${row};${size}`, `<i style="${css}">${tall}</i>`)).item(0).height;
  for (const row of ["auto", "1fr"]) {
    expect(height("overflow:hidden;height:100%", row)).toBe(100);
    expect(height("overflow:auto", row)).toBe(100);
    expect(height("overflow:clip", row)).toBe(200);
    expect(height("overflow:hidden;min-height:130px", row)).toBe(130);
    expect(height("overflow:hidden;height:150px", row)).toBe(150);
    expect(height("overflow:hidden", row, "height:auto")).toBe(200);
  }
  expect(height("overflow:hidden;padding:4px;border:1px solid;margin:5px")).toBe(90);
  expect(height("overflow:hidden", "min-content")).toBe(200);
  expect(height("overflow:visible", "minmax(0, 1fr)")).toBe(100);
});

test("auto rows distribute space up to each content limit and preserve gaps", () => {
  const {items} = render(grid("height:100px;row-gap:10px;align-content:start",
    '<i style="overflow:hidden"><div style="height:20px"></div></i>' +
    '<i style="overflow:hidden"><div style="height:200px"></div></i>'));
  expect(items().map(box => [box.top, box.height])).toEqual([[0, 20], [30, 70]]);
});

test("fixed track maxima clamp automatic minima but preserve specified sizes across spans", () => {
  const row = (css) => render(grid("grid-auto-rows:minmax(auto,40px);row-gap:10px",
    `<i style="${css}"><div style="height:200px"></div></i>`)).item(0);
  expect(row("margin:5px").height).toBe(30);
  expect(row("min-height:100px").height).toBe(100);
  expect(row("grid-row:span 2").height).toBe(90);
  const {item} = render(grid("width:30px;grid-template-columns:auto auto",
    '<i style="grid-column:2;grid-row:1">1234</i>' +
    '<i style="grid-column:span 2;min-width:60px">1234567890</i>'));
  expect(item(0)).toMatchObject({ left:56, width:4 });
  expect(item(1).width).toBe(60);
});
