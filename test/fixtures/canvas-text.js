import { strict as assert } from "node:assert";
import { createPageRenderer } from "../../lib/renderer/page-renderer.js";
const renderer = await createPageRenderer({});
try {
  renderer.resize(500, 200, 1);
  renderer.setScripting("host");
  await renderer.loadDocument({ url: "https://text.test/", contentType: "text/html",
    source: `<body style="margin:0"><canvas width=500 height=200 id=c></canvas><script>
      window.c=document.getElementById('c');window.ctx=c.getContext('2d');
      window.ink=()=>{const data=ctx.getImageData(0,0,500,200).data;let left=500,right=-1,top=200,bottom=-1;
        for(let y=0;y<200;y++)for(let x=0;x<500;x++)if(data[(y*500+x)*4+3]){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)}
        return {left,right,top,bottom};};
    </script>` });
  await renderer.whenLoaded();
  assert.equal(await renderer.evaluate("ctx.font"), "10px sans-serif");
  assert.deepEqual(await renderer.evaluate(`(()=>{
    const canvas=document.createElement('canvas'), measure=canvas.getContext('2d');
    document.documentElement.style.fontSize='17px';
    measure.font='2Rem serif';
    const root=measure.font;
    canvas.style.fontSize='13px';document.body.append(canvas);
    measure.font='2em serif';
    const connected=measure.font;
    canvas.remove();measure.font='2em serif';
    document.documentElement.style.fontSize='';
    return [root,connected,measure.font];
  })()`),['34px serif','26px serif','20px serif']);
  assert.deepEqual(await renderer.evaluate(`[document.createElement('canvas'),new OffscreenCanvas(1,1)].map(canvas=>{
    const other=canvas.getContext('2d');other.font='2em serif';return other.font;
  })`),["20px serif","20px serif"]);
  await renderer.evaluate(`ctx.save();ctx.letterSpacing='1EM';ctx.wordSpacing='5px';
    ctx.fontKerning='none';ctx.textRendering='optimizeSpeed';ctx.font='small-caps condensed 20px serif'`);
  assert.deepEqual(await renderer.evaluate("[ctx.font,ctx.fontKerning,ctx.fontStretch,ctx.fontVariantCaps,ctx.letterSpacing,ctx.wordSpacing]"),
    ["small-caps 20px serif","none","condensed","small-caps","1em","5px"]);
  await renderer.evaluate(`ctx.font='10px sans-serif';ctx.letterSpacing='initial';ctx.fontKerning='Normal';
    window.spaced=ctx.measureText('ABC DEF').width;ctx.restore()`);
  assert.deepEqual(await renderer.evaluate("[ctx.fontKerning,ctx.fontStretch,ctx.fontVariantCaps,ctx.letterSpacing,ctx.wordSpacing,ctx.textRendering]"),
    ["auto","normal","normal","0px","0px","auto"]);
  assert.ok(await renderer.evaluate("Math.abs(spaced-ctx.measureText('ABC DEF').width-75)<.1"));
  await renderer.evaluate("ctx.font='32px sans-serif';window.width=ctx.measureText('Canvas text').width;ctx.fillText('Canvas text',10,50)");
  assert.ok(await renderer.evaluate("width > 150 && width < 190"));
  const left = await renderer.evaluate("ink()");
  assert.ok(left.left >= 10 && left.right > 160 && left.bottom <= 51);
  await renderer.evaluate("ctx.clearRect(0,0,500,200);ctx.textAlign='right';ctx.fillText('Canvas text',300,50)");
  const right = await renderer.evaluate("ink()");
  assert.ok(right.right >= 295 && right.right <= 300);
  assert.ok(right.left > 125 && right.left < 150);
  await renderer.evaluate("ctx.clearRect(0,0,500,200);ctx.textAlign='left';ctx.fillText('Canvas text',10,50,80)");
  const scaled = await renderer.evaluate("ink()");
  assert.ok(scaled.right <= 90 && scaled.right >= 85);
  assert.deepEqual(await renderer.evaluate(`[ctx.lang, (ctx.lang='tr',ctx.lang),
    (ctx.save(),ctx.lang='en-US',ctx.lang), (ctx.restore(),ctx.lang)]`), ["inherit","tr","en-US","tr"]);
  await renderer.evaluate("ctx.save();ctx.font='48px serif';ctx.textAlign='center';ctx.textBaseline='top';ctx.direction='rtl';ctx.restore()");
  assert.deepEqual(await renderer.evaluate("[ctx.font,ctx.textAlign,ctx.textBaseline,ctx.direction]"), ["32px sans-serif", "left", "alphabetic", "inherit"]);
  await renderer.evaluate("ctx.font='not a font';ctx.textAlign='invalid'");
  assert.deepEqual(await renderer.evaluate("[ctx.font,ctx.textAlign]"), ["32px sans-serif", "left"]);
  await renderer.evaluate("ctx.translate(12,18);ctx.scale(2,3)");
  assert.deepEqual(await renderer.evaluate("const m=ctx.getTransform();[m.a,m.b,m.c,m.d,m.e,m.f]"), [2,0,0,3,12,18]);
  await renderer.evaluate("c.width=500");
  assert.equal(await renderer.evaluate("ctx.lang"), "inherit");
  assert.deepEqual(await renderer.evaluate("[ctx.font,ctx.textAlign,ctx.textBaseline,ctx.direction]"), ["10px sans-serif", "start", "alphabetic", "inherit"]);
  await renderer.evaluate("ctx.font='32px sans-serif';ctx.fillText('測試 🙂',10,50)");
  assert.ok((await renderer.evaluate("ink()")).right > 60, "Unicode text uses browser fallback fonts");
  await renderer.evaluate(`ctx.clearRect(0,0,500,200);window.gradient=ctx.createLinearGradient(0,0,150,0);
    gradient.addColorStop(0,'red');gradient.addColorStop(1,'blue');ctx.strokeStyle=gradient;ctx.lineWidth=2;
    ctx.strokeText('Gradient',10,50)`);
  assert.ok((await renderer.evaluate("ink()")).right > 100, "shaped strokeText accepts a branded gradient without reading the native color-only getter");
  assert.equal(await renderer.evaluate("ctx.strokeStyle===gradient && gradient.Td===undefined && gradient.pe===undefined"), true);
} finally { renderer.dispose(); }
