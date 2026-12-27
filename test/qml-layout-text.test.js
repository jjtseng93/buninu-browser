import { test, expect } from 'bun:test';
import { RendererHost } from '../lib/renderer/host.js';
import { loadGraphics } from '../lib/renderer/page-renderer.js';
async function fixture(source, run) {
  const host = new RendererHost({ timeout: 20000 });
  try {
    await host.start();
    await host.call('loadDocument', {
      url: 'data:text/x-qml,layout',
      contentType: 'text/x-qml',
      source,
    });
    await host.call('whenLoaded');
    await run(host);
  } finally {
    host.close();
  }
}
test('Flow wraps dialog buttons and baseline anchors align different font sizes', async () => {
  await fixture(
    `import QtQuick
Item {width:400;height:300
 Flow {id:flow;width:150;spacing:10
  Rectangle {id:a;width:100;height:20}
  Rectangle {id:b;width:80;height:30}
  Rectangle {id:c;width:50;height:10}
 }
 Text {id:large;y:100;text:"Large";font.pixelSize:30}
 Text {id:small;x:120;anchors.baseline:large.baseline;text:"Small";font.pixelSize:12}
 Text {id:status;y:200;text:b.x+":"+b.y+":"+c.x+":"+c.y+":"+flow.height+":"+Math.round(small.y+small.baselineOffset-large.y-large.baselineOffset)}
}`,
    async (h) => {
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("status").textContent',
        ),
      ).toBe('0:30:90:30:60:0');
    },
  );
}, 30000);
test('RowLayout shrinks and fills bounded children without losing alignment', async () => {
  await fixture(
    `import QtQuick
import QtQuick.Layouts
Item {width:400;height:200
 RowLayout {width:200;height:40;spacing:10
  Rectangle {id:a;implicitWidth:40;implicitHeight:20;Layout.alignment:Qt.AlignVCenter}
  Rectangle {id:b;implicitWidth:50;implicitHeight:10;Layout.fillWidth:true;Layout.maximumWidth:60;Layout.alignment:Qt.AlignBottom}
  Rectangle {id:c;implicitWidth:10;implicitHeight:10;Layout.fillWidth:true;Layout.fillHeight:true}
 }
 Text {id:status;y:100;text:a.width+":"+a.y+":"+b.width+":"+b.y+":"+c.width+":"+c.height}
}`,
    async (h) => {
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("status").textContent',
        ),
      ).toBe('40:10:60:30:80:40');
    },
  );
}, 30000);
test('StyledText creates inert styled DOM, emits link activation and PlainText stays literal', async () => {
  await fixture(
    `import QtQuick
Item {id:root;width:400;height:200;property string link:""
 Text {id:rich;width:300;height:40;textFormat:Text.StyledText;text:"<b>Bold</b> <a href='https://example.com'>link</a><script>globalThis.bad=true</script>";onLinkActivated:function(link){root.link=link}}
 Text {id:plain;y:50;text:"<b>literal</b>";textFormat:Text.PlainText}
 Text {id:status;y:100;text:root.link}
}`,
    async (h) => {
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("rich").querySelector("b").textContent',
        ),
      ).toBe('Bold');
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("rich").querySelector("script")===null&&globalThis.bad===undefined',
        ),
      ).toBe(true);
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("plain").textContent',
        ),
      ).toBe('<b>literal</b>');
      await h.call('evaluate', 'document.querySelector("a").click()');
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("status").textContent',
        ),
      ).toBe('https://example.com');
    },
  );
}, 30000);

test('ShapePath gradients and solid paths retain their rendered colors through shared SVG', async () => {
  await fixture(
    `import QtQuick
import QtQuick.Shapes
Item {width:200;height:100
 Shape {width:100;height:40
  ShapePath {strokeWidth:0;fillGradient:LinearGradient {x1:0;y1:0;x2:100;y2:0
   GradientStop {position:0;color:"red"} GradientStop {position:1;color:"blue"}}
   PathSvg {path:"M0 0 H100 V40 H0 Z"}
  }
 }
 Shape {x:110;width:40;height:40;ShapePath {fillColor:"green";strokeWidth:0;PathSvg {path:"M0 0H40V40H0Z"}}}
}`,
    async (h) => {
      const {CanvasKit: kit} = await loadGraphics();
      const image = kit.MakeImageFromEncoded(Buffer.from(await h.call('screenshot', {format:'png'}), 'base64'));
      let pixels;
      try {
        pixels = [5,95,125].map(x => Array.from(image.readPixels(x,20,{
          width:1,height:1,colorType:kit.ColorType.RGBA_8888,
          alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB,
        })));
      } finally {image?.delete();}
      expect(pixels[2]).toEqual([0,128,0,255]);
      expect(pixels[0][0]).toBeGreaterThan(220);
      expect(pixels[0][2]).toBeLessThan(35);
      expect(pixels[1][2]).toBeGreaterThan(220);
      expect(
        await h.call(
          'evaluate',
          'document.querySelectorAll("svg path").length',
        ),
      ).toBe(2);
    },
  );
}, 30000);

test('empty Text keeps the font line height and baseline without reserving a glyph advance', async () => {
  await fixture(
    `import QtQuick
Item {width:400;height:160
 Text {id:blank;font.pixelSize:16;text:""}
 Text {id:caption;font.pixelSize:16;text:"Caption"}
 Text {id:status;y:80;text:[blank.implicitWidth,blank.contentWidth,blank.implicitHeight,blank.contentHeight,blank.baselineOffset,caption.implicitHeight,caption.baselineOffset].join(",")}
}`,
    async (host) => {
      const values = await host.call('evaluate', 'document.getElementById("status").textContent');
      const [width, advance, height, content, baseline, line, ascent] = values.split(',').map(Number);
      expect(line).toBeGreaterThan(0);
      expect(ascent).toBeGreaterThan(0);
      expect([width, advance, height, content, baseline]).toEqual([0, 0, line, line, ascent]);
    },
  );
}, 30000);

test('Text reports laid-out lineCount and keeps wrapped or explicit multiline captions when eliding', async () => {
  await fixture(
    `import QtQuick
Item {width:400;height:240
 Text {id:empty;text:""}
 Text {id:single;y:40;text:"one"}
 Text {id:multi;y:80;text:"one\\ntwo"}
 Text {id:clipped;y:140;text:"one\\ntwo\\nthree";maximumLineCount:2;elide:Text.ElideRight}
 Text {id:wrapped;x:100;width:70;text:"one two three four five";wrapMode:Text.WordWrap;elide:Text.ElideRight}
 Text {id:status;y:210;text:empty.implicitWidth+":"+empty.lineCount+":"+single.lineCount+":"+multi.lineCount+":"+clipped.lineCount+":"+clipped.truncated+":"+wrapped.truncated}
}`,
    async (h) => {
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("status").textContent',
        ),
      ).toBe('0:1:1:2:2:true:false');
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("clipped").style.whiteSpace',
        ),
      ).toBe('pre');
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("wrapped").style.whiteSpace',
        ),
      ).toBe('pre-wrap');
    },
  );
}, 30000);

test('Text defaults to AutoText, recognizes multi-letter tags and preserves plain trailing newlines', async () => {
  await fixture(
    `import QtQuick
Item {width:300;height:200
 Text {id:auto;text:"<strong>Bold</strong><br/>next"}
 Text {id:plain;y:60;text:"line\\n"}
 Text {id:status;y:120;text:plain.lineCount}
}`,
    async (h) => {
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("auto").querySelector("strong").textContent',
        ),
      ).toBe('Bold');
      expect(
        await h.call('evaluate', 'document.getElementById("auto").textContent'),
      ).toBe('Boldnext');
      expect(
        await h.call(
          'evaluate',
          'document.getElementById("status").textContent',
        ),
      ).toBe('2');
    },
  );
}, 30000);

test('markup formatting newlines after blocks do not add phantom text lines',async()=>{
 await fixture(`import QtQuick
Item {width:400;height:200
 Text {id:rich;width:300;text:"<p>one</p>\\n<p>two</p>\\n";textFormat:Text.RichText}
 Text {id:plain;y:80;text:"one\\ntwo\\n";textFormat:Text.PlainText}
 Text {id:status;y:150;text:rich.lineCount+":"+plain.lineCount}
}`,async host=>{
  expect(await host.call('evaluate','document.getElementById("status").textContent')).toBe('2:3');
 });
});

test('RichText measures heading boxes, block spacing and wrapping without overlapping paragraphs', async () => {
 await fixture(`import QtQuick
Item {width:640;height:480
 Text {id:rich;width:220;wrapMode:Text.Wrap;font.pixelSize:12;textFormat:Text.RichText
  text:"<h1 style='margin-bottom:0.6em'>My First Heading</h1><p style='margin-bottom:0.6em'>My first paragraph.</p><p>Long text that wraps onto several lines in a narrow preview pane.</p>"
 }
 Component.onCompleted:globalThis.rich=rich
}`,async host=>{
 const inspect=()=>host.call('evaluate',`(()=>{const e=__qmlRuntime.element(rich),h=e.querySelector('h1').getBoundingClientRect(),ps=[...e.querySelectorAll('p')].map(p=>p.getBoundingClientRect());return {height:rich.implicitHeight,top:e.getBoundingClientRect().top,hBottom:h.bottom,pTop:ps[0].top,bottom:ps[1].bottom}})()`);
 const wide=await inspect();
 expect(wide.pTop).toBeGreaterThan(wide.hBottom);
 expect(wide.height).toBeGreaterThanOrEqual(wide.bottom-wide.top-0.1);
 await host.call('evaluate','rich.width=100');
 const narrow=await inspect();
 expect(narrow.height).toBeGreaterThan(wide.height);
 expect(narrow.height).toBeGreaterThanOrEqual(narrow.bottom-narrow.top-0.1);
 await host.call('evaluate','rich.font.pixelSize=20');
 expect((await inspect()).height).toBeGreaterThan(narrow.height);
 });
},30000);

test('RichText measured height matches painted blocks across fallback fonts and line-height modes', async () => {
 await fixture(`import QtQuick
Item {width:640;height:600
 Text {id:rich;width:240;wrapMode:Text.Wrap;font.pixelSize:16;textFormat:Text.RichText
  text:"<p>中文第一行 第二行</p><p><b>Bold text</b><br>next line</p><p><span style='font-size:24px'>Large text</span> end</p>"
 }
 Component.onCompleted:globalThis.rich=rich
}`,async host=>{
  const inspect=()=>host.call('evaluate',`(()=>{const e=__qmlRuntime.element(rich),ps=[...e.querySelectorAll('p')].map(p=>p.getBoundingClientRect());return {height:rich.contentHeight,implicit:rich.implicitHeight,bottom:ps.at(-1).bottom-e.getBoundingClientRect().top,gaps:ps.slice(1).map((p,i)=>p.top-ps[i].bottom),line:e.style.lineHeight}})()`);
  for(const change of ['', 'rich.font.bold=true;rich.font.italic=true', 'rich.font.pixelSize=22;rich.width=150', 'rich.lineHeight=1.5', 'rich.lineHeightMode=1;rich.lineHeight=32']) {
   if(change)await host.call('evaluate',change);
   const actual=await inspect();
   expect(actual.height).toBeGreaterThan(0);
   expect(actual.height).toBeCloseTo(actual.bottom,4);
   expect(actual.implicit).toBeCloseTo(actual.height,4);
   for(const gap of actual.gaps)expect(gap).toBeGreaterThanOrEqual(-0.01);
   if(change.includes('lineHeightMode'))expect(actual.line).toBe('32px');
   else expect(actual.line.endsWith('px')).toBe(false);
  }
 });
},30000);
