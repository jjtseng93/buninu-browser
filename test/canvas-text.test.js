import { expect, test } from "bun:test";
import { parseCanvasFont, createCanvasTextRenderer } from "../lib/renderer/canvas-text.js";
import { loadGraphics } from "../lib/renderer/page-renderer.js";

test("canvas fonts share shorthand parsing, font units, styles and quoted fallback families", () => {
  expect(parseCanvasFont('italic bold 1.5em "A, B", sans-serif', 20)).toEqual({
    fontSize: 30, fontFamily: ['"A, B"', "sans-serif"], fontWeight: 700, fontStyle: "italic", fontStretch: 100,
  });
  expect(parseCanvasFont("condensed 2rem monospace", 20, 15).fontSize).toBe(30);
  expect(parseCanvasFont("condensed 12pt monospace").fontStretch).toBe(75);
  expect(parseCanvasFont("condensed 12pt monospace").fontSize).toBe(16);
  expect(parseCanvasFont("invalid")).toBeNull();
  expect(parseCanvasFont("0px serif")).toBeNull();
});

test("canvas text reuses bounded native paragraphs and releases them at document teardown", async () => {
  const { CanvasKit } = await loadGraphics();
  let made = 0, deleted = 0;
  const render = createCanvasTextRenderer(CanvasKit, () => {
    made++;
    return { layout() {}, getMaxIntrinsicWidth: () => 12, getLineMetrics: () => [{ ascent: 8, descent: 2 }],
      getAlphabeticBaseline: () => 8, getIdeographicBaseline: () => 10, getHeight: () => 10,
      delete() { deleted++; } };
  });
  const request = { operation: "measureText", args: ["hello"], style: parseCanvasFont("10px sans-serif"),
    context: {}, settings: { textAlign: "left", textBaseline: "alphabetic", direction: "ltr" } };
  expect(render(request).width).toBe(12);
  render(request);
  expect(made).toBe(1);
  for (let i = 0; i < 200; i++) render({ ...request, args: [String(i)] });
  expect(made - deleted).toBe(128);
  render.clear();
  expect(made).toBe(deleted);
});

test("canvas text uses real shared fonts, aligns and scales glyphs, and saves its text state", async () => {
  // Page scripting runs in its own host process to keep the runner's globals.
  const process = Bun.spawn([Bun.which("bun"), new URL("fixtures/canvas-text.js", import.meta.url).pathname], { stdout: "pipe", stderr: "pipe" });
  const [status, stderr] = await Promise.all([process.exited, new Response(process.stderr).text()]);
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
});

test("font, em and glyph bounds have distinct metrics relative to the selected anchor",async()=>{
  const fonts=await loadGraphics();
  const {createParagraphFactory}=await import('../lib/renderer/paragraphs.js');
  const {makeParagraph,primaryTypeface}=createParagraphFactory(fonts);
  const render=createCanvasTextRenderer(fonts.CanvasKit,makeParagraph,primaryTypeface);
  function measure(text,baseline="alphabetic",align="left",size=40) {
    return render({operation:"measureText",args:[text],style:parseCanvasFont(size+"px sans-serif"),context:{},
      settings:{textAlign:align,textBaseline:baseline,direction:"ltr"}});
  }
  try {
    const regular=measure("A"),space=measure(" A"),right=measure("A","alphabetic","right");
    expect(regular.emHeightAscent+regular.emHeightDescent).toBeCloseTo(40);
    expect(regular.actualBoundingBoxAscent).toBeLessThan(regular.fontBoundingBoxAscent);
    expect(space.actualBoundingBoxLeft).toBeLessThan(regular.actualBoundingBoxLeft);
    expect(right.actualBoundingBoxLeft-regular.actualBoundingBoxLeft).toBeCloseTo(regular.width);
    expect(measure("A","top").emHeightAscent).toBe(0);
    expect(measure("A","hanging").hangingBaseline).toBe(0);
    expect(measure("A","ideographic").ideographicBaseline).toBe(0);
    expect(measure("").width).toBe(0);
    expect(measure("a\0b").width).toBe(measure("ab").width);
    const tiny=measure("A","alphabetic","left",1.5);
    expect(tiny.actualBoundingBoxAscent).toBeCloseTo(regular.actualBoundingBoxAscent*1.5/40,1);
  }finally{render.clear()}
});

test('extended text metrics retain UTF-16 ranges and numeric geometry after reusing the canvas',async()=>{
  const {RendererHost}=await import('../lib/renderer/host.js');
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://canvas.test/',source:'<!doctype html><canvas></canvas>'});
    await host.call('whenLoaded');
    const result=await host.call('evaluate',`(()=>{
      const ctx=document.querySelector('canvas').getContext('2d');
      ctx.font='24px sans-serif';
      ctx.textAlign='center';
      ctx.textBaseline='top';
      const tm=ctx.measureText('a😀中b'), first=tm.getActualBoundingBox(1,3);
      ctx.font='10px serif';
      ctx.textAlign='right';
      for(let i=0;i<140;i++)ctx.measureText('word'+i);
      const parts=tm.getTextClusters(), rect=tm.getActualBoundingBox(1,3);
      const errors=[];
      for(const f of [()=>tm.getSelectionRects(-1,0),()=>tm.getActualBoundingBox(5,5),
        ()=>tm.getTextClusters(1,6),()=>ctx.fillTextCluster({},0,0)]) {
        try{f()}catch(e){errors.push([e.name,e instanceof TypeError||e instanceof DOMException])}
      }
      ctx.fillTextCluster(parts[0],20,20);
      return [tm instanceof TextMetrics,parts instanceof Array,parts[1] instanceof TextCluster,
        parts.map(c=>[c.start,c.end]),rect instanceof DOMRectReadOnly,first.x===rect.x,
        tm.getIndexFromOffset(-tm.width),tm.getIndexFromOffset(tm.width),errors,
        tm.getSelectionRects(0,5)[0].bottom===tm.fontBoundingBoxDescent,ctx.textAlign];
    })()`);
    expect(result).toEqual([true,true,true,[[0,1],[1,3],[3,4],[4,5]],true,true,0,5,
      [['TypeError',true],['IndexSizeError',true],['IndexSizeError',true],['TypeError',true]],true,'right']);
  }finally{host.close()}
},25000);
